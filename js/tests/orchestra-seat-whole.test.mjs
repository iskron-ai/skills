// A signal of our own call whose seat came without its full address (graph @nks/nks-dev, nodes
// #15405, #6010): the tape goes on, the signal is not lost in silence — the seat is read from the
// account's list, else the row says so once in a tact and in status until it is.
import assert from "node:assert/strict";
import { test } from "node:test";

import { orchestraStatus } from "../bridge/orchestra-status.ts";
import { CASE, KEY, machine, nameOf, row, seat, signal } from "./orchestra-legacy-kit.mjs";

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
