// What the daemon's own revoke of a dead run's seat never does (graph @nks/nks-dev, #12941; case
// №6456 [23], [28]): a person's stop order on the seat keeps its trace (U6); a process not proven
// ours — a session started by hand — is untouched (U5); a reading that failed sends nothing (R2);
// without the seat's own session no revoke goes — it would be a person's; a refused revoke is
// not repeated. The stand-in api — own-end-kit.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { observeExec } from "../bridge/exec-exit.ts";
import { birthOf } from "../bridge/orchestra-dsh-proc.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { api, crashed } from "./own-end-kit.mjs";

test("a person's stop order on the seat: no revoke — the trace stands (#12941, U6)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a, { foreign_stop: { id: "p1", state: "issued", at: "t" } });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.revokes.length + a.events.length, 0);
});

test("the process state not read (R2): nothing is sent (#12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a);
  delete f.row.dsh.born; // a headless row without its birth has no pair to prove gone
  writeRuns(f.auth, f.runs);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length + a.events.length + a.revokes.length, 0);
  assert.notEqual(readRuns(f.auth).own.state, "ended");
});

test("a process not proven ours (a session started by hand): untouched (#12941, U5)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a);
  // A living pair whose command line carries no mark of ours: not our process.
  Object.assign(f.row.dsh, { pid: process.pid, born: await birthOf(process.pid) });
  writeRuns(f.auth, f.runs);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.revokes.length + a.events.length, 0);
});

test("the seat's own session not known: never a revoke without it, no stop either (#12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a, {}, { session: null });
  setConfig(readArgs([`${a.url}/mcp`, "--auth-dir", f.auth, "--no-browser"]));
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.revokes.length, 0, "a revoke without the seat's session is a person's");
  assert.equal(a.stops.length, 0);
  assert.deepEqual(a.events, [
    { event: "session_ended", harness_session_id: "ses", reason: "harness_session_deleted" },
  ]);
  assert.equal(readRuns(f.auth).own.state, "ended");
});

test("a refused revoke is not repeated: the holder's wait is the fallback (#12941)", async (t) => {
  const a = await api(t, { refuse: 403 });
  const f = await crashed(t, a);
  await observeExec(f.auth, a.url, "synthetic");
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.revokes.length, 1);
  assert.equal(a.stops.length + a.events.length, 0);
});
