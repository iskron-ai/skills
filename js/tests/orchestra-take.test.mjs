// The orchestrator takes the call before launch (graph @nks/nks-dev, nodes #12742, #12746): a
// journal entry of the case answering the invite itself (in_reply_to — the invite's number), by
// the machine's account under the orchestrator's identity, before the agent is launched. An api
// that does not take it yet refuses, and the launch goes as before; a dry tact writes nothing.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge: before #12742 nothing was taken.
import assert from "node:assert/strict";
import { test } from "node:test";

import { cli, GOOD, invite, leading, ROOM } from "./orchestra-raise-kit.mjs";

test("a launch: the call taken in its case before the agent is launched", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  let launchedAtTake = null;
  o.fake.state.onCaseEntry = () => (launchedAtTake = o.launches().length);
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.err + r.out);
  assert.equal(o.fake.state.caseEntries.length, 1, JSON.stringify(o.fake.state.caseEntries));
  const [take] = o.fake.state.caseEntries;
  assert.equal(take.room, ROOM);
  assert.equal(take.body.kind, "taken");
  assert.equal(take.body.in_reply_to, 9, "the entry answers the invite itself");
  assert.equal(typeof take.body.client_id, "string");
  assert.equal(take.bearer, "probe-pat", "the machine's account");
  assert.ok(take.session, "the orchestrator's identity, not a seat's session");
  assert.equal(launchedAtTake, 0, "taken before the launch");
  assert.equal(o.launches().length, 1);
});

for (const [status, rule] of [
  [404, "not_found"],
  [405, "method_not_allowed"],
  [422, "kind_not_yet_served"],
])
  test(`an api that refuses the take (${status} ${rule}): the launch goes as before`, async (t) => {
    const o = await leading(t);
    o.fake.state.caseEntryAnswer = { status, rule };
    await o.queue([invite(9, GOOD)]);
    const r = await o.step();
    assert.match(r.out, /invite 9: launched/, r.err + r.out);
    assert.equal(o.fake.state.caseEntries.length, 1, "the take tried");
    assert.equal(o.launches().length, 1);
  });

test("a dry tact takes nothing and launches nothing", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  const dry = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.deepEqual(o.fake.state.caseEntries, []);
  assert.equal(o.launches().length, 0);
});
