import "./built.mjs";

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { opencodeSleepable } from "../bridge/orchestra-sleepable.ts";
import { execTestEnvironment } from "./exec-test-env.mjs";
import { caseAsked, casePage, caseStatus, realmList, stopOrder } from "./fake-cases.mjs";

async function fixture(t, changes = {}, share = true, status = "open", journal = 200) {
  const dir = mkdtempSync(join(tmpdir(), "opencode-sleep-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const row = {
    realm: "r5",
    room: "42",
    invite: 1,
    karta: 3,
    launcher: "l",
    harness: "opencode",
    model: "m",
    repository: "repo",
    worktree: "/tree",
    at: "start",
    state: "raised",
    standing_id: "r5/s801",
    holder_gen: 1,
    closed: "client_exited",
    tree: { state: "ready", exit: "exit" },
    process_end: { kind: "unknown", at: "exit", session: "ses_1" },
    ...changes,
  };
  writeRuns(dir, { own: row });
  const stops = [];
  const extra = [];
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/cases/v1/realms/") && req.url.includes("/raised?"))
      return res.end(JSON.stringify({ cursor: "c", items: [] }));
    if (req.url.startsWith("/places/v1/me/orders"))
      return res.end(JSON.stringify({ items: [], next_since: 0 }));
    if (req.url.startsWith("/graph/v1/realms"))
      return res.end(JSON.stringify(realmList({ 5: "@x/one" })));
    if (req.url === "/places/v1/standings/s801/stop") {
      stops.push(req.url);
      let body = "";
      req.on("data", (c) => (body += c));
      return req.on("end", () => res.end(JSON.stringify(stopOrder("r5/s801", JSON.parse(body)))));
    }
    const at = caseAsked(req);
    if (at?.seq === 42 && !at.history) return res.end(JSON.stringify(caseStatus(at, status)));
    if (at?.seq === 42) {
      if (journal !== 200) return res.writeHead(journal).end("{}");
      const entries = [
        ...(share
          ? [
              {
                id: 2,
                kind: "progress",
                author_standing_id: "r5/s801",
                line: { key: "work", verdict: "partial" },
              },
            ]
          : []),
        ...extra,
      ];
      return res.end(JSON.stringify(casePage(entries, at)));
    }
    res.writeHead(404).end("{}");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const reads = (j, s) => {
    journal = j;
    share = s;
  };
  return { dir, base: `http://127.0.0.1:${server.address().port}`, stops, extra, reads };
}

test("OpenCode sleep excludes stopped, foreign, quenched and unrelated sessions", () => {
  const r = { harness: "opencode", exec: { session: "ses_1" }, process_end: { kind: "unknown" } };
  assert.equal(opencodeSleepable(r), true);
  assert.equal(opencodeSleepable({ ...r, process_end: { kind: "quenched" } }), false);
  assert.equal(opencodeSleepable({ ...r, stop_outcome: "stopped" }), false);
  assert.equal(opencodeSleepable({ ...r, foreign_stop: { id: "stop" } }), false);
  for (const harness of ["claude", "codex", "pi"])
    assert.equal(opencodeSleepable({ ...r, harness }), false);
});

test("OpenCode exit with an open share sleeps before any exit stop", async (t) => {
  const f = await fixture(t);
  await observeExec(f.dir, f.base, "token");
  const r = readRuns(f.dir).own;
  assert.equal(r.state, "dormant");
  assert.deepEqual(r.dormant.seats, ["r5/s801"]);
  assert.equal(r.dormant.cursor, 2);
  assert.deepEqual(f.stops, []);
});

for (const [label, changes, share, status] of [
  ["no open share", {}, false, "open"],
  ["closed case", {}, true, "closed"],
  ["no session", { process_end: { kind: "unknown", at: "exit" } }, true, "open"],
  ["quenched", { process_end: { kind: "quenched", at: "exit", session: "ses_1" } }, true, "open"],
  ["other harness", { harness: "claude" }, true, "open"],
]) {
  test(`${label} keeps the exit stop`, async (t) => {
    const f = await fixture(t, changes, share, status);
    await observeExec(f.dir, f.base, "token");
    assert.equal(readRuns(f.dir).own.state, "stopping");
    assert.equal(f.stops.length, 1);
  });
}

// PR #999 review (Sol): a transient journal failure is no proof the share is over — only a
// confirmed read without an open share permits the stop; the run waits and the tact rereads.
test("an OpenCode exit whose case journal answers 503 sends no stop and waits", async (t) => {
  const f = await fixture(t, {}, true, "open", 503);
  await observeExec(f.dir, f.base, "token");
  const r = readRuns(f.dir).own;
  assert.notEqual(r.state, "stopping");
  assert.equal(r.state, "dormant");
  assert.equal(r.dormant.share_pending, true);
  assert.deepEqual(f.stops, [], "no POST /stop");
  // The journal back, the share confirmed over: the exit stop the failed read held goes now.
  f.reads(200, false);
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  writeRuns(f.dir, runs);
  assert.equal(runs.own.state, "raised");
  await observeExec(f.dir, f.base, "token");
  assert.equal(readRuns(f.dir).own.state, "stopping");
  assert.equal(f.stops.length, 1);
});

test("an OpenCode sleep expires without a continuation", async (t) => {
  const f = await fixture(t, {
    state: "dormant",
    dormant: { since: "2020-01-01T00:00:00Z", cursor: 1, seats: ["r5/s801"], asks: {} },
  });
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.equal(runs.own.state, "ended");
  assert.equal(runs.own.why, "dormant_window");
});

test("an addressed word remains waiting; unsupported continuation never launches dsh", async (t) => {
  const f = await fixture(t);
  await observeExec(f.dir, f.base, "token");
  f.extra.push({ id: 3, kind: "said", author_standing_id: "r5/s802", to_standing_id: "r5/s801" });
  const runs = readRuns(f.dir);
  let launches = 0;
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() }, undefined, Date.now(), () => {
    launches++;
  });
  assert.equal(launches, 0);
  assert.equal(runs.own.state, "dormant");
  assert.equal(runs.own.dormant.cursor, 2);
});

// #12835 after #12845: an exec run's session lives in the launcher's `opencode serve`. While that
// server answers, its plugin carries the word — nothing is raised; once nothing listens at its
// address, the daemon raises `opencode --session <id> <tree>` through Orca, once; a raise that
// fails ends the run without return. The Orca and OpenCode here are the exec fakes.
async function sleepingExec(t, server, orca = {}) {
  const env = execTestEnvironment();
  t.after(() => env.restore());
  writeFileSync(join(env.root, "control.json"), JSON.stringify(orca));
  const f = await fixture(t, {
    state: "dormant",
    worktree: join(env.root, "checkout"),
    exec: { attempt: "a", receipt: "r", server: server ?? "", model: {}, session: "ses_1" },
    terminal: "term_old",
    runtime: "runtime",
    dormant: { since: new Date().toISOString(), cursor: 2, seats: ["r5/s801"], asks: {} },
  });
  f.extra.push({ id: 3, kind: "said", author_standing_id: "r5/s802", to_standing_id: "r5/s801" });
  return { ...f, root: env.root };
}
const raises = (root) =>
  existsSync(join(root, "orca-calls.jsonl"))
    ? readFileSync(join(root, "orca-calls.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
        .filter((a) => a[0] === "terminal" && a[1] === "create")
    : [];
async function goneUrl() {
  const s = createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const url = `http://127.0.0.1:${s.address().port}`;
  await new Promise((r) => s.close(r));
  return url;
}

test("a dormant exec run whose server lives: a word raises nothing, the sleep stands", async (t) => {
  const probe = await fixture(t);
  const f = await sleepingExec(t, probe.base);
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.equal(runs.own.state, "dormant");
  assert.equal(runs.own.dormant.cursor, 2, "the word waits for the plugin's door");
  assert.deepEqual(raises(f.root), []);
});

test("a dormant exec run whose server is gone: one raise of opencode --session on the same session", async (t) => {
  const f = await sleepingExec(t, await goneUrl());
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  writeRuns(f.dir, runs);
  assert.equal(raises(f.root).length, 1, JSON.stringify(raises(f.root)));
  const tui = JSON.parse(readFileSync(join(f.root, "tui.json"), "utf8"));
  assert.deepEqual(tui, ["--session", "ses_1", join(f.root, "checkout")]);
  const r = readRuns(f.dir).own;
  assert.equal(r.state, "raised");
  assert.equal(r.terminal, "term_own");
  assert.equal(r.exec.incarnation, "incarnation");
  assert.equal(r.dormant.cursor, 3);
  assert.equal(r.process_end, undefined, "the slept life's exit marks go");
  assert.equal(r.wakes, 1);
  // The next tact: the row is no longer dormant — no second raise.
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.equal(raises(f.root).length, 1);
});

test("a dormant exec run cannot restart in an unverified temporary folder", async (t) => {
  const f = await sleepingExec(t, await goneUrl());
  const runs = readRuns(f.dir);
  runs.own.tree.temporary = { dev: "1", ino: "2", birth: "3" };
  writeRuns(f.dir, runs);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.deepEqual(raises(f.root), []);
  assert.equal(runs.own.why, "dormant_wake_tree_identity_unverified");
});

test("a dormant exec run whose raise fails ends without return", async (t) => {
  const f = await sleepingExec(t, await goneUrl(), { createUnknown: true });
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.equal(runs.own.state, "ended");
  assert.equal(runs.own.why, "dormant_wake_exec_terminal_create_unknown");
});
