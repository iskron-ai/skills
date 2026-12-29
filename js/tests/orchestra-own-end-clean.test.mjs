// A bridge-own run that exited by itself, cleanly (graph @nks/nks-dev, #12941, #12863; case №6456
// [50]; LAB 10.12 on 412b0b68, verify-12941 pi U1: exit 0, final completed, no open share — our
// client_exited stop went to the seat, nobody alive confirmed it, it expired: the api's person's
// end and the stop trace on the case–role pair). Once our process is gone by its pair, no stop
// order of ours goes to its seat: an open share sleeps; no open share or a closed case — the same
// one revoke by the seat's own session as a crash; a share not read — the sleep with the share
// pending, nothing sent. The row carries the share's judgment and its reason.
import assert from "node:assert/strict";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { readRuns, runIdentity } from "../bridge/orchestra-runs.ts";
import { api, CLEAN, crashed, SEAT, SEAT_SESSION } from "./own-end-kit.mjs";

const sent = (a) => a.stops.length + a.events.length + a.revokes.length;
// The share decides only a sleep off the composition rule (orchestra-dsh-cases.ts; #5042, #7493 v9,
// #12963): a Claude Code run returns to its session and sleeps whatever its share says, as dsh
// does. The share's judgment and the own revoke after it stay under probe on the live carrier the
// rule does not lead and the own revoke serves — a bb thread's row (r.bb; bbSleepable, markDue).
const OFF_RULE = {
  ...CLEAN,
  harness: "opencode",
  dsh: undefined,
  bb: {
    provider: "acp-opencode",
    project: "p",
    dispatched_at: "t",
    thread: "th-1",
    final: "completed",
    exit: "0",
  },
};

test("clean exit, no open share: one revoke by the seat's own session, no stop order (#12941)", async (t) => {
  const a = await api(t, { verdict: "ok" });
  const f = await crashed(t, a, OFF_RULE);
  await observeExec(f.auth, a.url, "synthetic");
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "no stop order on the seat of a gone process");
  assert.equal(a.events.length, 0);
  assert.deepEqual(a.revokes, [{ session: SEAT_SESSION, realm: f.row.realm }]);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.own_revoke, "revoked");
  assert.equal(own.share_judgment?.open, false, JSON.stringify(own.share_judgment));
  assert.equal(own.share_judgment.why, "line k1 closed ok (3)");
});

test("clean exit, the case closed: the same own revoke, judged closed (#12941)", async (t) => {
  const a = await api(t, { closed: true });
  const f = await crashed(t, a, OFF_RULE);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0);
  assert.equal(a.revokes.length, 1);
  assert.deepEqual(
    (({ open, why }) => ({ open, why }))(readRuns(f.auth).own.share_judgment ?? {}),
    { open: false, why: "case closed" },
  );
});

test("clean exit with an open share: the row sleeps, nothing is sent (#12863)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a, OFF_RULE);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(sent(a), 0);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "dormant", JSON.stringify(own));
  assert.equal(own.share_judgment?.open, true);
  assert.equal(own.share_judgment.why, "partial line k1 open (3)");
});

test("clean exit, the share not read (R2): asleep with the share pending, nothing sent (#12941)", async (t) => {
  const a = await api(t, { unread: true });
  const f = await crashed(t, a, CLEAN);
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(sent(a), 0);
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "dormant", JSON.stringify(own));
  assert.equal(own.dormant?.share_pending, true);
  assert.equal(own.share_judgment?.open, "unknown");
  assert.match(own.share_judgment.why, /^read failed: /);
});

test("clean exit, the run's seat not known: the share is unknown, not «no line»; nothing sent (#12941)", async (t) => {
  const a = await api(t, { verdict: "ok" });
  const f = await crashed(t, a, { ...CLEAN, standing_id: undefined });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(sent(a), 0);
  const own = readRuns(f.auth).own;
  assert.deepEqual(
    (({ open, why }) => ({ open, why }))(own.share_judgment ?? {}),
    { open: "unknown", why: "the run's seat is not known" },
    JSON.stringify(own),
  );
});

test("a registration proven while the run lived, laid after its exit ended the row: the seat binds, one own revoke (#12941)", async (t) => {
  const { applyRegistered } = await import("../bridge/orchestra-register-bind.ts");
  const a = await api(t, { verdict: "ok" });
  const f = await crashed(t, a, {
    ...CLEAN,
    standing_id: undefined,
    state: "ended",
    why: "claude_ended_completed",
  });
  const identity = runIdentity(readRuns(f.auth).own);
  assert.equal(applyRegistered(f.auth, { key: "own", identity, seat: SEAT, holder_gen: 1 }), true);
  await observeExec(f.auth, a.url, "synthetic");
  await observeExec(f.auth, a.url, "synthetic");
  assert.deepEqual(a.revokes, [{ session: SEAT_SESSION, realm: f.row.realm }]);
  assert.equal(a.stops.length + a.events.length, 0);
  const own = readRuns(f.auth).own;
  assert.equal(own.standing_id, SEAT);
  assert.equal(own.own_revoke, "revoked", JSON.stringify(own));
  assert.equal(own.why, "claude_ended_completed", "the end itself stands");
});

test("clean exit, a person's order on the seat: nothing is sent (#12941, U6)", async (t) => {
  const a = await api(t, { verdict: "ok" });
  const f = await crashed(t, a, {
    ...CLEAN,
    foreign_stop: { id: "p1", state: "issued", at: "t" },
  });
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(sent(a), 0);
});
