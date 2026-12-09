// The bridge session ends by the end of its main seat's hold (graph @nks/nks-dev, nodes #12779,
// #12761, #12759): when the bridge itself ends the hold — an own revoke, an own close of the
// channel, a confirmed stop — the vest session_ended {reason: main_seat_hold_ended:<who>} goes by
// the seat's token before the move that ends the seat: after it the token is dead. Vest only: an
// api that knows no vest gets no today's event, which would end the seat itself.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge: before #12779 no vest went at all.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channel, setup, stand, textOf, until } from "./ownseat-kit.mjs";
import { acks, standing } from "./stoporder-kit.mjs";

const before = (trail, a, b) => {
  const i = trail.indexOf(a);
  const j = trail.indexOf(b);
  assert.ok(i >= 0 && j >= 0 && i < j, `${a} before ${b}: ${JSON.stringify(trail)}`);
};
const vests = (fake) => fake.state.endEvents.filter((e) => e.event === "session_ended");

async function held(t, name) {
  const env = await setup(t);
  env.fake.state.endVest = true;
  const b = await env.up();
  const r = await stand(b, { realm: "nks-dev", karta: 931, name });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => env.fake.state.ws.size === 1, "the socket");
  return { ...env, b };
}

for (const action of ["revoke", "close"])
  test(`an own ${action} of the main seat: the vest by its token before the ${action}`, async (t) => {
    const { fake, b } = await held(t, `own-${action}`);
    const args = { action, realm: "nks-dev", karta: 931 };
    const r = await channel(b, action === "revoke" ? { ...args, standing: `own-${action}` } : args);
    assert.ok(!r.result?.isError, textOf(r));
    before(fake.state.trail, "event:main_seat_hold_ended:self", `call:iskron_channel:${action}`);
    assert.equal(vests(fake).length, 1, JSON.stringify(fake.state.endEvents));
    assert.equal(vests(fake)[0].reason, "main_seat_hold_ended:self");
  });

test("a confirmed stop of the main seat: the vest before the stopped outcome that ends the seat", async (t) => {
  const { fake, id } = await standing(t, "stopped-hold");
  fake.state.endVest = true;
  await fake.control({ stop_order: { id: "ord-h", standing_id: id, by: "person" } });
  await until(() => acks(fake, "ord-h").length === 2, "the outcome");
  before(fake.state.trail, "event:main_seat_hold_ended:person", "ack:stopped");
  assert.equal(vests(fake).length, 1, JSON.stringify(fake.state.endEvents));
  assert.equal(fake.state.channels.size, 0, "the outcome ended the seat, not the vest");
});

test("an own revoke repeated after a lost session: the vest goes once", async (t) => {
  const { fake, b } = await held(t, "retried");
  await fake.control({ kill_session: true }); // the revoke meets 404, the bridge reopens and repeats it
  const r = await channel(b, {
    action: "revoke",
    realm: "nks-dev",
    karta: 931,
    standing: "retried",
  });
  assert.ok(!r.result?.isError, textOf(r));
  assert.ok(fake.state.closedPlaces.has("931:retried"), "the repeated revoke ended the seat");
  assert.equal(vests(fake).length, 1, JSON.stringify(fake.state.trail));
});

test("an api that knows no vest: nothing else goes, the own revoke ends the seat as before", async (t) => {
  const { fake, b } = await held(t, "old-api");
  fake.state.endVest = false;
  const r = await channel(b, {
    action: "revoke",
    realm: "nks-dev",
    karta: 931,
    standing: "old-api",
  });
  assert.ok(!r.result?.isError, textOf(r));
  assert.deepEqual(fake.state.endEvents, [], "no today's event: it would end the seat itself");
  assert.equal(fake.state.vestsRefused.length, 1, "the vest tried");
  assert.ok(fake.state.closedPlaces.has("931:old-api"), "the revoke ended the seat");
});

test("a seat beside revoked: the main hold goes on, no vest", async (t) => {
  const { fake, b } = await held(t, "main-stays");
  const r = await stand(b, { realm: "drugoy", karta: 48, name: "beside" });
  assert.ok(!r.result?.isError, textOf(r));
  const rv = await channel(b, { action: "revoke", realm: "drugoy", karta: 48, standing: "beside" });
  assert.ok(!rv.result?.isError, textOf(rv));
  assert.deepEqual(vests(fake), []);
});
