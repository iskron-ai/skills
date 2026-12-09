import "./built.mjs";

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { exits } from "../bridge/orchestra-dsh-proc.ts";
import { ownKey } from "../bridge/orchestra-own-proof.ts";
import { processEnd } from "../bridge/orchestra-process-end.ts";
import { readRuns, recordRunClosed, writeRuns } from "../bridge/orchestra-runs.ts";
import { orchestraStatus } from "../bridge/orchestra-status.ts";

const row = { realm: "r5", room: "room", invite: 1, state: "raised", at: "start" };
for (const [run, expected] of [
  [{ dsh: { exit: "0", session: "s" } }, { kind: "exited", code: 0, session: "s" }],
  [{ dsh: { exit: "23" } }, { kind: "crashed", code: 23 }],
  [{ dsh: { exit: "SIGTERM" } }, { kind: "crashed", signal: "SIGTERM" }],
  [
    { dsh: { exit: "SIGTERM", terminated: "stopped" } },
    { kind: "quenched", signal: "SIGTERM", by: "stopped" },
  ],
  [{ dsh: { exit: "0", terminated: "stopped" } }, { kind: "quenched", code: 0, by: "stopped" }],
  [{ dsh: { exit: "unknown" } }, { kind: "unknown" }],
  [{ exec: { session: "ses_exec" } }, { kind: "unknown", session: "ses_exec" }],
  [{ tree: {} }, { kind: "unknown" }],
]) {
  test(`classifies ${JSON.stringify(run)}`, () => {
    assert.deepEqual(processEnd(run, "now"), { ...expected, at: "now" });
  });
}
function fixture(t, run) {
  const dir = mkdtempSync(join(tmpdir(), "process-end-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeRuns(dir, { own: { ...row, ...run } });
  return dir;
}

test("observeExec persists the observed dsh exit and session", async (t) => {
  const dir = fixture(t, { tree: {}, dsh: { pid: 987654, events: join(tmpdir(), "no-events") } });
  const events = join(dir, "events");
  writeFileSync(events, '{"type":"session","sessionId":"ses_dsh"}\n');
  const runs = readRuns(dir);
  runs.own.dsh.events = events;
  writeRuns(dir, runs);
  const own = ownKey(987654, undefined, events); // the child's exit, by its run (no birth read)
  exits.set(own, "7");
  t.after(() => exits.delete(own));
  await observeExec(dir, "", null);
  const result = readRuns(dir).own;
  assert.equal(result.closed, "client_exited");
  assert.deepEqual(result.process_end, {
    kind: "crashed",
    code: 7,
    session: "ses_dsh",
    at: result.tree.exit,
  });
});

test("recordRunClosed retains its first process end through stale writes and replacement", (t) => {
  const dir = fixture(t, { dsh: { pid: 1, events: "", exit: "0" } });
  const stale = readRuns(dir);
  assert.equal(recordRunClosed(dir, "own", stale.own), true);
  const first = readRuns(dir).own.process_end;
  assert.equal(first?.kind, "exited");
  assert.equal(first.code, 0);
  assert.equal(recordRunClosed(dir, "own", stale.own), true);
  stale.own.process_end = { kind: "unknown", at: "later" };
  writeRuns(dir, stale);
  assert.deepEqual(readRuns(dir).own.process_end, first);
  const replacement = readRuns(dir);
  replacement.own.wakes = 1;
  writeRuns(dir, replacement);
  assert.equal(readRuns(dir).own.process_end, undefined);
});

// A confirmed OpenCode close by a stop order is ours (#12822, PR #999 review): quenched, never
// a sleepable exit.
test("recordRunClosed by an order records the OpenCode close as quenched", (t) => {
  const dir = fixture(t, { harness: "opencode", exec: { session: "ses_oc" } });
  assert.equal(recordRunClosed(dir, "own", readRuns(dir).own, "order"), true);
  const end = readRuns(dir).own.process_end;
  assert.deepEqual(end, { kind: "quenched", by: "order", session: "ses_oc", at: end.at });
});

test("status names the process end kind alongside a retained tree's client exit", (t) => {
  const dir = fixture(t, {
    tree: { state: "retained", path: "/checkout" },
    closed: "client_exited",
    process_end: { kind: "crashed", at: "now" },
  });
  assert.match(orchestraStatus(dir, []).said, /client_exited \(crashed\)/);
});
