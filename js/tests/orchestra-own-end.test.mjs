// A headless run's process crashed mid-turn with an open share (graph @nks/nks-dev, #12941,
// #12741; LAB 10.12 on 8.26.0, lab-12899-need */A-crash; case №6456 [20], [23], [25], [28]): the
// daemon's own client_exited stop on the seat of a process already dead had nobody to confirm it,
// the order expired, the api ended the seat as a person's revoke and wrote no ownerless call. An
// end event process_died is no answer either: the api only marks the holder gone and its sweeper
// ends the seat an hour later. The daemon revokes the seat itself as the seat's own hand — DELETE
// with the seat's own session: ended_by self, and the ownerless call is written at once. The
// guards — orchestra-own-end-guards.test.mjs; the stand-in api — own-end-kit.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { observeExec } from "../bridge/exec-exit.ts";
import { inheritCall } from "../bridge/orchestra-inherit.ts";
import { readRuns } from "../bridge/orchestra-runs.ts";
import { quenchedSeats, seatRevoked } from "../bridge/orchestra-seat-revoked.ts";
import { api, crashed, KARTA, platformCall, SEAT, SEAT_SESSION } from "./own-end-kit.mjs";

test("crash with an open share: one revoke by the seat's own session, no stop, no event; the ownerless call inherits (#12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a);
  await observeExec(f.auth, a.url, "synthetic");
  await observeExec(f.auth, a.url, "synthetic");
  assert.equal(a.stops.length, 0, "no stop order on the seat of a dead process");
  assert.equal(a.events.length, 0, "no end event that only marks the holder gone");
  assert.deepEqual(a.revokes, [{ session: SEAT_SESSION, realm: f.row.realm }], "one own revoke");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.why, "claude_exit_SIGKILL");
  assert.ok(quenchedSeats([own]).has(SEAT), "our own end for the seat_revoked rule");
  // The next tact: the platform's ownerless call is raised by inheritance, the seat not revoked.
  assert.ok(
    a.entries.some((e) => e.payload.cause === "ownerless"),
    "the api wrote the call",
  );
  const got = inheritCall(platformCall(f), readRuns(f.auth));
  assert.ok("row" in got, JSON.stringify(got));
  assert.equal(got.row.launcher, "lab-claude");
  assert.equal(
    await seatRevoked(a.url, "synthetic", { realm: f.row.realm, room: "42" }, 5, KARTA, [own]),
    null,
  );
});

test("an own exit stop that expired is never a person's stop for a headless run (#12863, #12941)", async (t) => {
  const a = await api(t);
  const f = await crashed(t, a, {
    state: "stopping",
    stopping_at: "2026-01-01T00:00:00.000Z",
    order_id: "r5-o90",
    orders: ["r5-o90"],
    stop_outcome: "expired",
    sent: [{ order: "r5-o90", seat: SEAT, reason: "client_exited" }],
  });
  await observeExec(f.auth, a.url, "synthetic");
  const own = readRuns(f.auth).own;
  assert.equal(own.state, "ended", JSON.stringify(own));
  assert.equal(own.why, "own_stop_expired");
  assert.ok(quenchedSeats([own]).has(SEAT));
  assert.ok("row" in inheritCall(platformCall(f), readRuns(f.auth)));
});
