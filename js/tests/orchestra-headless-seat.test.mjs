// Which seat is a headless run's (graph @nks/nks-dev, #12904; review of the headless batch,
// finding 4): the pair spawned_for alone does not bind a seat to the run — another seat may
// register with the same pair. The run's seat is the one a bridge inside the run's own proven
// process tree holds through this daemon; only that seat gets the run's stop orders.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const FOREIGN = "77777777-7777-4777-8777-777777777777";
const signal = (n, standing, extra = {}) => ({
  cursor: `s-${n}-${standing.slice(0, 4)}`,
  spawned_for: { invite: n, room: ROOM },
  standing,
  ...extra,
});
const stopsTo = (o, seat) => o.fake.state.orders.human.filter((h) => h.id === seat);

test("headless seat: a seat with our pair that no bridge of the run's tree holds is not bound — no stop order to it", async (t) => {
  const o = await leadingHeadless(t, "pi", {
    seat: false,
    env: { FAKE_HEADLESS_HOLD_MS: "30000" },
  });
  await o.queue([headlessInvite("pi", 93)]);
  assert.match((await o.step()).out, /invite 93: launched/);
  await o.queue([], [signal(93, FOREIGN, { n: 1, cause: "idle_due", rooms: [] })]);
  await o.step();
  await new Promise((d) => setTimeout(d, 6_000)); // an observer pass of the daemon
  await o.step();
  const run = o.run(93);
  assert.equal(run.standing_id, undefined, JSON.stringify(run));
  assert.equal(stopsTo(o, FOREIGN).length, 0, "no stop order to a seat not proven the run's");
});

test("headless seat: the seat a bridge of the run's own tree stood is bound to the run", async (t) => {
  const o = await leadingHeadless(t, "pi", { env: { FAKE_HEADLESS_HOLD_MS: "30000" } });
  await o.queue([headlessInvite("pi", 94)]);
  assert.match((await o.step()).out, /invite 94: launched/);
  const deadline = Date.now() + 20_000;
  while (!o.seats().length && Date.now() < deadline) await new Promise((d) => setTimeout(d, 200));
  const [seat] = o.seats();
  assert.ok(seat?.standing, JSON.stringify(o.seats()));
  await o.queue([], [signal(94, FOREIGN), signal(94, seat.standing)]);
  await o.step();
  const bound = await o.until(94, (r) => r.standing_id === seat.standing, 20_000);
  assert.equal(bound.state, "raised");
});
