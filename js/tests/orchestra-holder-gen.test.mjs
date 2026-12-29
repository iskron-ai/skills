// The holder's generation of a run's own seat (graph @nks/nks-dev, nodes #15404, #15447): a seat
// returned from disk with no harness session of its own is the same seat under a greater
// holder_gen. The row follows it — its stops name the present holder, a person's order for it is
// heard; a lesser generation is a word of a former holder and changes nothing.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { foreignStops } from "../bridge/orchestra-foreign.ts";
import { bindSeat } from "../bridge/orchestra-headless-seat.ts";
import { foldTape } from "../bridge/orchestra-quench.ts";
import { applyRegistered, proveRegistered } from "../bridge/orchestra-register-bind.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { orderRow, seatOf } from "./fake-cases.mjs";
import { GOOD, idleSignal, invite, leading, RN, ROOM, signal } from "./orchestra-raise-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const SEAT = "r5/s801";
const KEY = `${RN}|${ROOM}|9`;
const row = (over = {}) => ({
  realm: RN,
  room: ROOM,
  invite: 9,
  karta: 931,
  harness: "opencode",
  state: "raised",
  at: new Date().toISOString(),
  standing_id: SEAT,
  holder_gen: 1,
  ...over,
});
const heard = (holder_gen, n, over = {}) => ({
  standing: { ...seatOf(SEAT), standing: "@tester:a", channel_seq: 3, holder_gen },
  room: { realm: RN, seq: Number(ROOM) },
  spawned_for: { room: Number(ROOM), invite: 9 },
  n,
  rooms: [],
  ...over,
});
function box(t) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-gen-"));
  t.after(() => removeDir(dir));
  return dir;
}

test("holder: our seat returned under a new generation is led, and its stop names that one", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([], [signal(1, 9, [ROOM])]);
  await o.step();
  assert.equal(o.runs()[KEY].holder_gen, 1);
  // The return with no harness session of its own (#15447): the same seat, the next holder.
  o.fake.state.addresses.holder("seat-raised").gen = 2;
  await o.fake.control({ orders_stop_answer: { status: 201, body: { id: "ord-g" } } });
  await o.queue([], [signal(2, 9, []), idleSignal(3, 9, "idle_due")]);
  const r = await o.step();
  assert.match(r.out, /invite 9: stop_ordered(?!_elsewhere)/, r.err + r.out);
  const stops = o.fake.state.orders.human.filter((h) => h.method === "POST");
  assert.deepEqual(
    stops.map((s) => [s.realm, s.id, s.body.holder_gen]),
    [[RN, "seat-raised", 2]],
  );
  assert.equal(o.runs()[KEY].holder_gen, 2);
});

test("holder: a signal of a former holder changes nothing", () => {
  const r = row({ rooms: 1, sat: true, n: 4 });
  foldTape(RN, [heard(2, 5, { rooms: [{ realm: RN, seq: 1 }] })], { [KEY]: r });
  assert.deepEqual([r.holder_gen, r.n, r.rooms], [2, 5, 1]);
  foldTape(RN, [heard(1, 6, { cause: "idle_due" })], { [KEY]: r });
  assert.deepEqual([r.holder_gen, r.n, r.rooms, r.idle_due], [2, 5, 1, undefined]);
});

test("holder: a headless run's claim follows its seat's holder the same way", () => {
  const r = row({ harness: "codex", state: "launched", standing_id: undefined });
  foldTape(RN, [heard(1, 1), heard(2, 2, { cause: "idle_due" }), heard(1, 3)], { [KEY]: r });
  assert.deepEqual(r.seat_claims[SEAT], { holder_gen: 2, n: 2, rooms: 0, idle_due: true });
});

/** The account's orders as the api lists them; → the rows after one reading. */
async function read(t, runs, orders) {
  const server = createServer((req, res) => {
    const since = Number(new URL(req.url, "http://x").searchParams.get("since"));
    const items = since ? [] : orders.map((o) => orderRow({ standing_id: SEAT, ...o }));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ items, next_since: items.length ? 1 : since }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return (await foreignStops(box(t), base, "synthetic", runs)).said;
}
const issued_at = new Date().toISOString();

test("holder: a person's stop for the present holder is heard before the tape names it", async (t) => {
  const r = row();
  const said = await read(t, { [KEY]: r }, [
    { id: "r5-o7", holder_gen: 2, state: "issued", issued_at },
  ]);
  assert.match(said.join("\n"), /9: stop_ordered_elsewhere/);
  assert.deepEqual([r.state, r.order_id, r.holder_gen], ["stopping", "r5-o7", 2]);
});

test("holder: a person's stop of a former holder is not the run's", async (t) => {
  const r = row({ holder_gen: 2 });
  await read(t, { [KEY]: r }, [{ id: "r5-o7", holder_gen: 1, state: "issued", issued_at }]);
  assert.deepEqual([r.state, r.order_id, r.holder_gen], ["raised", undefined, 2]);
});

test("holder: our own order laid for the former holder still tells its outcome", async (t) => {
  const r = row({
    state: "stopping",
    holder_gen: 2,
    order_id: "r5-o7",
    orders: ["r5-o7"],
    stopping_at: issued_at,
    tree: { state: "ready" },
  });
  await read(t, { [KEY]: r }, [{ id: "r5-o7", holder_gen: 1, state: "stopped", issued_at }]);
  assert.equal(r.stop_outcome, "stopped");
  assert.equal(r.foreign_stop, undefined);
});

test("holder: a woken continuation registering its seat under a new generation is raised on it", async (t) => {
  const dir = box(t);
  const woken = row({ state: "launched", bb: { thread: "thr_a" } });
  const reg = (holder_gen) => ({
    realm: RN,
    seat: SEAT,
    holder_gen,
    pair: { realm: RN, room: Number(ROOM), invite: 9 },
    pid: 888_888,
    session: "s1",
  });
  writeRuns(dir, { [KEY]: { ...woken, holder_gen: 3 } });
  assert.equal(applyRegistered(dir, await proveRegistered(dir, reg(2))), false, "a former holder");
  assert.equal(readRuns(dir)[KEY].state, "launched");
  assert.equal(applyRegistered(dir, await proveRegistered(dir, reg(4))), true);
  const r = readRuns(dir)[KEY];
  assert.deepEqual([r.state, r.standing_id, r.holder_gen], ["raised", SEAT, 4]);
});

test("holder: another seat bound to the run does not inherit the former one's generation", () => {
  const r = row({ state: "launched", holder_gen: 3 });
  assert.equal(bindSeat(r, "r5/s805"), true);
  assert.deepEqual([r.standing_id, r.holder_gen], ["r5/s805", undefined]);
});
