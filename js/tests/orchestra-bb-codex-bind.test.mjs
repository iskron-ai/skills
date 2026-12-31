// Codex/BB orchestrator launch binding and live-worktree guard (graph @nks/nks-dev, #14982):
// 1. Non-OpenCode BB prompts carry explicit cwd + spawned_for for iskron_stand.
// 2. Global Codex MCP started in a non-git plugin cache dir (no BB_THREAD_ID, no cwd/spawned_for)
//    still resolves the unique fresh unseated codex BB run and its worktree, while a normal git
//    repo cwd never steals an unseated run.
// 3. An unseated BB run whose turn ends cleanly while a seat is active in the open case is marked
//    ambiguity (bb_unseated_case_active) and never archives its thread or deletes its worktree.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { claimResult } from "../bridge/claimdelivery.ts";
import { readArgs, setConfig } from "../bridge/config.ts";
import { observeExec } from "../bridge/exec-exit.ts";
import { noteStandCwd } from "../bridge/hold.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { launchBasis, runWorktreeForBasis } from "../bridge/spawned-for.ts";
import { ORCHESTRA, serverProtocol } from "../delivery/index.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite } from "./dsh-kit.mjs";
import { caseAsked, casePage, caseStatus } from "./fake-cases.mjs";
import { removeDir } from "./teardown-kit.mjs";

const ROOM = "1317";
const PAIR = (invite) => ({ realm: "r5", invite, room: Number(ROOM) });

test("#14982: non-OpenCode BB spawn prompt passes explicit cwd and spawned_for", async (t) => {
  const o = await bb(t, { mapped: true });
  o.describe((body) => {
    body.harnesses.codex = { models: ["gpt-6.3-astra"], bin: body.harnesses.opencode.bin };
  });
  await o.queue([invite(7, { ...CALL, harness: "codex", model: "gpt-6.3-astra" })]);
  const r = await o.step();
  assert.match(r.out, /invite 7: launched/, r.out);
  const spawned = o.spawns()[0];
  assert.ok(spawned, "expected bb thread spawn");
  assert.ok(spawned.prompt.includes(JSON.stringify(spawned.environment)), spawned.prompt);
  assert.ok(
    spawned.prompt.includes(JSON.stringify({ room: Number(o.run(7).room), invite: 7 })),
    spawned.prompt,
  );
  assert.match(
    ORCHESTRA.en.bbStandBrief("/wt", JSON.stringify({ room: Number(ROOM), invite: 7 })),
    /spawned_for=.*"invite":7/,
  );
});

test("#14982: global Codex MCP from non-git cache dir resolves unique unseated codex BB run and worktree", (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-codex-bind-"));
  t.after(() => removeDir(box));
  const authDir = join(box, "auth");
  const cacheDir = join(box, ".codex", "plugins", "cache", "iskron", "8.43.0");
  const homeDir = join(box, "home");
  const repoDir = join(box, "human-repo");
  const worktree = join(box, "nks-ui", ".worktrees", "orchestra-op_nCTOdJwpT4Gc4CWdd7d4oA");
  mkdirSync(authDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(join(repoDir, ".git"), { recursive: true });
  mkdirSync(worktree, { recursive: true });

  const makeRun = (inviteN, room) => ({
    realm: "r5",
    room,
    invite: inviteN,
    karta: 2816,
    launcher: "bb",
    harness: "codex",
    model: "gpt-6.3-astra",
    worktree,
    state: "launched",
    at: new Date().toISOString(),
    bb: {
      project: "proj_1",
      provider: "codex",
      thread: `thr_${inviteN}`,
      dispatched_at: new Date().toISOString(),
    },
  });

  writeRuns(authDir, { k1: makeRun(9, ROOM) });

  const inScope = (cwd, env, fn) =>
    runIn(
      newScope(
        "s1",
        { cwd, env: { ISKRON_BRIDGE_AUTH_DIR: authDir, ...env }, pid: process.pid, path: "" },
        () => true,
      ),
      () => {
        setConfig(readArgs(["--auth-dir", authDir]));
        return fn();
      },
    );

  // Without proven pair/thread/worktree, plugin cache dir, ordinary non-git dir, and human repo
  // must NEVER steal an unseated codex BB run by (realm, karta) alone (#14982).
  inScope(cacheDir, {}, () => {
    assert.equal(launchBasis({ realm: "r5", karta: "#2816" }), undefined);
  });

  inScope(homeDir, { CODEX_THREAD_ID: "ordinary", CODEX_SANDBOX: "yes" }, () => {
    assert.equal(launchBasis({ realm: "r5", karta: "#2816" }), undefined);
  });

  inScope(repoDir, {}, () => {
    assert.equal(launchBasis({ realm: "r5", karta: "#2816" }), undefined);
  });

  // Proven thread or worktree cwd -> matches & resolves worktree.
  inScope(cacheDir, { BB_THREAD_ID: "thr_9" }, () => {
    const basis = launchBasis({ realm: "r5", karta: "#2816" });
    assert.deepEqual(basis, PAIR(9));
    assert.equal(runWorktreeForBasis(basis), worktree);
  });

  // Explicit spawned_for without cwd -> still resolves worktree.
  inScope(cacheDir, {}, () => {
    const basis = launchBasis({
      realm: "r5",
      karta: "#2816",
      spawned_for: { invite: 9, room: Number(ROOM) },
    });
    assert.deepEqual(basis, PAIR(9));
    assert.equal(runWorktreeForBasis(basis), worktree);
  });

  // Two unseated codex BB runs for the same (realm, karta) -> ambiguous, returns undefined.
  writeRuns(authDir, {
    k1: makeRun(9, ROOM),
    k2: makeRun(10, "1318"),
  });
  inScope(cacheDir, {}, () => {
    assert.equal(launchBasis({ realm: "r5", karta: "#2816" }), undefined);
  });
});

test("#14982: unseated BB clean exit with active joined seat in open case keeps thread and worktree", async (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-bb-guard-"));
  t.after(() => removeDir(box));
  const authDir = join(box, "auth");
  const worktree = join(box, "repo", ".worktrees", "orchestra-op_nCTOdJwpT4Gc4CWdd7d4oA");
  mkdirSync(authDir, { recursive: true });
  mkdirSync(worktree, { recursive: true });

  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url?.includes("/history")) {
      const at = caseAsked(req);
      const seen = { author_standing_id: "r5/s802", author_karta_node_id: "r5#2816" };
      const entries = [
        { id: 5, kind: "invite", to_karta_node_id: "r5#2816" },
        { id: 8, kind: "joined", ...seen },
        { id: 9, kind: "answer", ...seen },
      ];
      res.end(JSON.stringify(casePage(entries, at)));
      return;
    }
    if (req.url?.includes("/cases/v1/rooms/")) {
      res.end(JSON.stringify(caseStatus(caseAsked(req))));
      return;
    }
    res.end(JSON.stringify({ items: [], stop_orders: [], signals: [] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const key = "run_codex_1";
  writeRuns(authDir, {
    [key]: {
      realm: "r5",
      room: ROOM,
      invite: 5,
      karta: 2816,
      launcher: "bb",
      harness: "codex",
      model: "gpt-6.3-astra",
      worktree,
      state: "launched",
      closed: "client_exited",
      at: new Date().toISOString(),
      tree: {
        state: "ready",
        operation: "op_nCTOdJwpT4Gc4CWdd7d4oA",
        source: join(box, "repo"),
        path: worktree,
        baseOID: "a".repeat(40),
        commonDir: join(box, "repo", ".git"),
        realm: "r5",
        room: ROOM,
        invite: 5,
        exit: new Date().toISOString(),
      },
      bb: {
        project: "proj_1",
        provider: "codex",
        thread: "thr_codex_live",
        dispatched_at: new Date().toISOString(),
        final: "completed",
        exit: "0",
        stopped: new Date().toISOString(),
      },
    },
  });

  await observeExec(authDir, base, "tok");
  const after = readRuns(authDir)[key];
  assert.equal(after.state, "ambiguity", JSON.stringify(after));
  assert.equal(after.why, "bb_unseated_case_active");
  assert.equal(after.bb?.archived, undefined, "live thread must not be archived");
  assert.equal(after.tree?.state, "ready", "live worktree must not be removed");

  // Another seat took the invite. A terminal refusal for this exact thread distinguishes
  // the losing launch from the unlinked winner (#15196).
  const bin = join(box, "bb");
  writeFileSync(bin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const runs = readRuns(authDir);
  runs[key].bb.bin = bin;
  writeRuns(authDir, runs);
  const reject = (thread, status, rule = "spawned_for_unknown", cwd = box, standCwd) =>
    runIn(
      newScope("s", { cwd, env: { BB_THREAD_ID: thread }, pid: process.pid, path: "" }, () => true),
      () => {
        setConfig(readArgs(["--auth-dir", authDir]));
        if (standCwd) noteStandCwd(standCwd);
        claimResult(
          { action: "register", realm: "r5", spawned_for: { invite: 5, room: Number(ROOM) } },
          {
            result: {
              isError: true,
              content: [],
              _meta: { [serverProtocol.refusal]: { status, rule } },
            },
          },
        );
      },
    );
  reject("thr_other", 422, "spawned_for_unknown", worktree);
  reject("", 409, "spawned_for_claimed");
  reject("", 409, "spawned_for_claimed", worktree, box);
  reject("thr_codex_live", 503);
  await observeExec(authDir, base, "tok");
  assert.equal(readRuns(authDir)[key].state, "ambiguity");
  for (const args of [
    ["thr_codex_live", 422],
    ["thr_codex_live", 409, "spawned_for_claimed"],
    ["", 422, "spawned_for_unknown", worktree],
    ["", 422, "spawned_for_unknown", box, worktree],
  ]) {
    reject(...args);
    const marked = readRuns(authDir);
    assert.equal(marked[key].bb_refused_thread, "thr_codex_live", JSON.stringify(args));
    delete marked[key].bb_refused_thread;
    writeRuns(authDir, marked);
  }
  reject("", 409, "spawned_for_claimed", box, worktree);
  await observeExec(authDir, base, "tok");
  const ended = readRuns(authDir)[key];
  assert.equal(ended.state, "ended");
  assert.ok(ended.bb.archived);
  assert.equal(ended.tree.state, "retained", "unverified tree protected");
});
