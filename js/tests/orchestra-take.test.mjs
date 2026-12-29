// The orchestrator takes the call before launch (graph @nks/nks-dev, nodes #12742, #12746; the
// door — word of #48 in case №6432): POST /cases/v1/realms/{realm}/invites/take {room, invite}
// by the machine's account, no seat, before the agent is launched. 409 call_not_open and 404
// call_unknown hold the launch — the row stays refused with that code; an api without the door
// (a route's 404/405) is not served since public-addresses-v1 (#15405, #15413): a call is taken
// before its launch, so an unconfirmed take launches nothing; a dry tact takes nothing.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge: before #12742 nothing was taken.
import assert from "node:assert/strict";
import { test } from "node:test";

import { cli, GOOD, invite, leading, RN, ROOM } from "./orchestra-raise-kit.mjs";

const KEY = `${RN}|${ROOM}|9`;

test("a launch: the call taken by the machine's account before the agent is launched", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  let launchedAtTake = null;
  o.fake.state.onTake = () => (launchedAtTake = o.launches().length);
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.err + r.out);
  assert.equal(o.fake.state.takes.length, 1, JSON.stringify(o.fake.state.takes));
  const [take] = o.fake.state.takes;
  assert.equal(take.realm, RN);
  assert.deepEqual(take.body, { room: Number(ROOM), invite: 9 });
  assert.equal(take.bearer, "probe-pat", "the machine's account");
  assert.equal(take.session, null, "no seat's session");
  assert.equal(launchedAtTake, 0, "taken before the launch");
  assert.equal(o.launches().length, 1);
});

for (const [status, code] of [
  [409, "call_not_open"],
  [404, "call_unknown"],
])
  test(`a take answered ${status} ${code}: not launched, the row refused with the code`, async (t) => {
    const o = await leading(t);
    o.fake.state.takeAnswer = { status, body: { code } };
    await o.queue([invite(9, GOOD)]);
    const r = await o.step();
    assert.match(r.out, new RegExp(`invite 9: ${code}`), r.err + r.out);
    assert.equal(o.fake.state.takes.length, 1);
    assert.equal(o.launches().length, 0, "no launch");
    assert.equal(o.runs()[KEY]?.state, "refused", JSON.stringify(o.runs()));
    assert.equal(o.runs()[KEY]?.why, code);
    assert.equal(o.runs()[KEY]?.tree, undefined, "no tree laid for a call not ours");
  });

for (const status of [404, 405])
  test(`an api without the take door (${status}, no code): the take is not confirmed, nothing launched`, async (t) => {
    const o = await leading(t);
    o.fake.state.takeAnswer = { status, body: { title: "Not Found" } };
    await o.queue([invite(9, GOOD)]);
    const r = await o.step();
    assert.match(r.out, /invite 9: take_unconfirmed/, r.err + r.out);
    assert.equal(o.fake.state.takes.length, 1, "the take tried");
    assert.equal(o.launches().length, 0, "no launch");
    assert.equal(o.runs()[KEY]?.state, "refused", JSON.stringify(o.runs()));
    assert.equal(o.runs()[KEY]?.why, "take_unconfirmed");
    assert.equal(o.runs()[KEY]?.tree, undefined, "no tree laid for a call not taken");
  });

test("a dry tact takes nothing and launches nothing", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  const dry = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.deepEqual(o.fake.state.takes, []);
  assert.equal(o.launches().length, 0);
});
