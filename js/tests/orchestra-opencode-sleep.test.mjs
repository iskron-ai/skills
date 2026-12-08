import "./built.mjs";

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { opencodeSleepable } from "../bridge/orchestra-sleepable.ts";

async function fixture(t, changes = {}, share = true, status = "open", journal = 200) {
  const dir = mkdtempSync(join(tmpdir(), "opencode-sleep-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const row = {
    realm: "@x/one",
    room: "room",
    invite: 1,
    karta: 3,
    launcher: "l",
    harness: "opencode",
    model: "m",
    repository: "repo",
    worktree: "/tree",
    at: "start",
    state: "raised",
    standing_id: "seat",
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
    if (req.url.includes("/raised?")) return res.end(JSON.stringify({ cursor: "c", items: [] }));
    if (req.url.startsWith("/me/orders"))
      return res.end(JSON.stringify({ items: [], next_since: 0 }));
    if (req.url === "/standings/seat/stop") {
      stops.push(req.url);
      return res.end(JSON.stringify({ id: "order" }));
    }
    if (req.url === "/rooms/room") return res.end(JSON.stringify({ status }));
    if (req.url.startsWith("/rooms/room/history")) {
      if (journal !== 200) return res.writeHead(journal).end("{}");
      const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
      const entries = [
        ...(share
          ? [
              {
                id: 2,
                kind: "progress",
                author_standing_id: "seat",
                line: { key: "work", verdict: "partial" },
              },
            ]
          : []),
        ...extra,
      ];
      const items = entries.filter((entry) => entry.id > since);
      return res.end(JSON.stringify({ items, cursor: items.at(-1)?.id ?? since }));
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
  assert.deepEqual(r.dormant.seats, ["seat"]);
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
    dormant: { since: "2020-01-01T00:00:00Z", cursor: 1, seats: ["seat"], asks: {} },
  });
  const runs = readRuns(f.dir);
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() });
  assert.equal(runs.own.state, "ended");
  assert.equal(runs.own.why, "dormant_window");
});

test("an addressed word remains waiting; unsupported continuation never launches dsh", async (t) => {
  const f = await fixture(t);
  await observeExec(f.dir, f.base, "token");
  f.extra.push({ id: 3, kind: "said", author_standing_id: "other", to_standing_id: "seat" });
  const runs = readRuns(f.dir);
  let launches = 0;
  await stepDormant(f.dir, f.base, "token", runs, { own: new Map() }, undefined, Date.now(), () => {
    launches++;
  });
  assert.equal(launches, 0);
  assert.equal(runs.own.state, "dormant");
  assert.equal(runs.own.dormant.cursor, 2);
});
