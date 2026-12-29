// A signal of our own call whose seat came without its full address (graph @nks/nks-dev, nodes
// #15405, #6010): the tape goes on, the signal is not lost in silence — the seat is read from the
// account's list, else the row says so once in a tact and in status until it is.
import assert from "node:assert/strict";
import { test } from "node:test";

import { CFG } from "../bridge/config.ts";
import { parkSeat, unpark } from "../bridge/dshpark.ts";
import { orchestraStatus } from "../bridge/orchestra-status.ts";
import {
  ago,
  CASE,
  KEY,
  machine,
  MIN,
  nameOf,
  row,
  seat,
  signal,
  treeOf,
} from "./orchestra-legacy-kit.mjs";

const SEAT = seat(7, nameOf(CASE, 9));
const { holder_gen: _gen, ...NO_GEN } = SEAT;
const UNREAD = /42\b.*raised_seat_incomplete/;
const launched = (over = {}) =>
  row({
    ...{ realm: "r5", room: "42", state: "launched", standing_id: undefined, n: undefined },
    ...{
      rooms: undefined,
      sat: undefined,
      author_user_id: undefined,
      at: new Date().toISOString(),
    },
    ...over,
  });
const account = (over = {}) => ({ ...SEAT, spawned_for: { room: 42, invite: 9 }, ...over });
const times = (text) => text.split("raised_seat_incomplete").length - 1;

test("a seat without its generation is read whole from the account's seats", async (t) => {
  const tape = [signal("joined", 2, { who: NO_GEN, rooms: [42] })];
  const m = await machine(
    t,
    { [KEY]: launched() },
    { tape, standings: [account({ holder_gen: 3 })] },
  );
  const got = await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual(
    [r.state, r.standing_id, r.holder_gen, r.n],
    ["raised", "r5/s7", 3, 2],
    got.said,
  );
  assert.equal(r.seat_unread, undefined);
  assert.doesNotMatch(got.said, UNREAD);
});

test("not read whole: told once, shown by status, the tape goes on, and the seat is taken later", async (t) => {
  const tape = [
    signal("joined", 2, { who: NO_GEN, rooms: [42] }),
    signal("raised", 1, { room: 77, invite: 3 }),
  ];
  const m = await machine(t, { [KEY]: launched() }, { tape });
  const first = await m.tact();
  assert.equal(first.ok, true, "the graph is not held");
  assert.equal(times(first.said), 1, first.said);
  assert.match(orchestraStatus(m.dir, []).said, UNREAD);
  const second = await m.tact();
  assert.equal(times(second.said), 0, "said once");
  assert.equal(m.of("/raised").at(-1).since, 2, "the cursor passed the signal");
  assert.match(orchestraStatus(m.dir, []).said, UNREAD, "status says it while it is so");
  m.world.standings = [account()];
  await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual([r.state, r.standing_id, r.n, r.rooms], ["raised", "r5/s7", 2, 1]);
  assert.doesNotMatch(orchestraStatus(m.dir, []).said, UNREAD);
});

test("a row of another call or an incomplete one proves no seat", async (t) => {
  for (const standings of [
    [account({ spawned_for: { room: 42, invite: 8 } })],
    [account({ spawned_for: null })],
    [NO_GEN],
  ]) {
    const tape = [signal("raised", 1, { who: NO_GEN })];
    const m = await machine(t, { [KEY]: launched() }, { tape, standings });
    const got = await m.tact();
    assert.match(got.said, UNREAD);
    assert.equal(m.runs()[KEY].standing_id, undefined);
  }
});

test("a later whole signal of the seat takes the mark away", async (t) => {
  const tape = [signal("raised", 1, { who: { realm: "r5" } })];
  const m = await machine(t, { [KEY]: launched() }, { tape });
  assert.match((await m.tact()).said, UNREAD);
  m.world.tape.push(signal("joined", 2, { rooms: [42] }));
  await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual([r.standing_id, r.seat_unread], ["r5/s7", undefined]);
});

test("the exit observer marks it too, while raising is off", async (t) => {
  const tape = [signal("raised", 1, { who: NO_GEN })];
  const tree = { state: "ready", realm: "r5", room: "42", invite: 9, path: "/nowhere" };
  const m = await machine(t, { [KEY]: launched({ tree }) }, { tape });
  await m.observe();
  assert.match(orchestraStatus(m.dir, []).said, UNREAD);
});

/** A raised run that never sat, its window long past: the composition last heard is empty. */
const idle = (over = {}) =>
  launched({
    ...{ state: "raised", standing_id: "r5/s7", seat_pair: 9, holder_gen: 1, n: 1, rooms: 0 },
    ...{ at: ago(60 * MIN), ...over },
  });
const joined = signal("joined", 2, { who: NO_GEN, rooms: [42] });

test("no stop while a signal of the seat is unread; read whole and truly idle, it is stopped", async (t) => {
  const m = await machine(t, { [KEY]: idle() }, { tape: [signal("raised", 1), joined] });
  m.readTo(1);
  for (let i = 0; i < 3; i++) {
    const got = await m.tact();
    assert.equal(m.of("/stop").length, 0, got.said);
    assert.equal(m.runs()[KEY].state, "raised");
  }
  assert.match(orchestraStatus(m.dir, []).said, UNREAD, "it does not wait unseen");
  m.world.standings = [account()];
  await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual([r.rooms, r.sat, r.seat_unread], [1, true, undefined], "it sits in the case");
  assert.equal(m.of("/stop").length, 0);
  m.world.tape.push(signal("left", 3), signal("idle_due", 4));
  await m.tact();
  assert.deepEqual(
    m.of("/stop").map((c) => c.body.if_signal_n),
    [4],
  );
});

test("a signal come incomplete on the very re-read before the order holds the stop", async (t) => {
  const m = await machine(t, { [KEY]: idle() }, { tape: [signal("raised", 1)] });
  m.readTo(1);
  m.world.late = joined;
  const got = await m.tact();
  assert.equal(m.of("/raised").length, 2, "the tact's reading and the re-read");
  assert.equal(m.of("/stop").length, 0, got.said);
  assert.match(got.said, UNREAD);
  assert.equal(m.runs()[KEY].seat_unread.signal.n, 2);
});

test("a run that never joined is stopped with the count of its signals, and a refusal is heeded", async (t) => {
  const tape = [signal("raised", 1)];
  const m = await machine(t, { [KEY]: idle() }, { tape, stopStatus: 409 });
  m.readTo(1);
  const got = await m.tact();
  assert.deepEqual(
    m.of("/stop").map((c) => [c.body.reason_code, c.body.if_signal_n]),
    [["composition_empty", 1]],
  );
  assert.match(got.said, /composition_changed/);
  await m.tact();
  assert.equal(m.of("/stop").length, 1, "the platform saw it at work: not asked again");
  assert.equal(m.runs()[KEY].state, "raised");
});

/** A dsh run asleep, its seat parked at this daemon: an empty composition retires it at once. */
function asleep(t) {
  const holder = { handOff() {}, close() {} };
  const pair = { invite: 9, room: "42" };
  const of = { name: "x", realm: "r5", karta: 931, holder_gen: 1 };
  parkSeat(holder, "park-key", "ws://127.0.0.1:1/x", "r5/s7", pair, of);
  t.after(() => unpark("r5/s7", "probe"));
  return idle({
    ...{ state: "dormant", harness: "dsh", sat: true, closed: "client_exited" },
    dsh: { pid: 999_999, events: "/nowhere", session: "s", exit: "0", final: "completed" },
    dormant: { since: ago(MIN), cursor: 9, seats: ["r5/s7"] },
  });
}

test("a sleeping run is not retired over an unread signal; once read and empty, it is", async (t) => {
  const m = await machine(t, {}, { tape: [signal("raised", 1), joined] });
  m.lay({ [KEY]: asleep(t) });
  m.readTo(1);
  assert.ok(CFG.authDir);
  const got = await m.tact();
  assert.equal(m.of("/stop").length, 0, got.said);
  assert.equal(m.runs()[KEY].state, "dormant");
  m.world.standings = [account()];
  m.world.tape.push(signal("left", 3));
  await m.tact();
  assert.equal(m.of("/stop").length, 1);
  assert.equal(m.runs()[KEY].why, "dormant_composition_empty");
});

test("a seat the account says is over ends the waiting: the run is no longer held", async (t) => {
  const over = { ...NO_GEN, ended_at: ago(MIN) };
  const given = { tape: [signal("raised", 1), joined], standings: [over] };
  const m = await machine(t, { [KEY]: idle({ tree: treeOf("/nowhere") }) }, given);
  m.readTo(1);
  const got = await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual([r.seat_ended, r.seat_unread], [true, undefined], got.said);
  assert.match(got.said, /seat_ended/);
  assert.equal(m.of("/stop").length, 0);
});

test("a launch whose seat the tape named incomplete is not ended as one without a seat", async (t) => {
  const old = launched({
    at: ago(60 * MIN),
    tree: treeOf("/nowhere", { realm: "r5", room: "42" }),
  });
  const m = await machine(t, { [KEY]: old }, { tape: [joined] });
  for (let i = 0; i < 2; i++) await m.tact();
  assert.equal(m.runs()[KEY].state, "launched");
  m.world.standings = [{ ...NO_GEN, ended_at: ago(MIN) }];
  await m.tact();
  assert.equal(m.runs()[KEY].why, "tree_no_seat_unverified", "its seat over, the window ends it");
});

test("what the row has heard, or another seat says, holds nothing", async (t) => {
  const other = { realm: "r5", standing_seq: 30 };
  for (const [what, who, n] of [
    ["the same signal, incomplete this time", NO_GEN, 1],
    ["another seat on the run's own invite", other, 5],
  ]) {
    const m = await machine(t, { [KEY]: idle() }, { tape: [signal("raised", n, { who })] });
    const got = await m.tact();
    assert.equal(m.of("/stop").length, 1, `${what}: ${got.said}`);
  }
});
