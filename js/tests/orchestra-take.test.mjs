// The orchestrator takes the call before launch (graph @nks/nks-dev, nodes #12742, #12746; the
// door — word of #48 in case №6432): POST /cases/v1/realms/{realm}/invites/take {room, invite}
// by the machine's account, no seat, before the agent is launched. 409 call_not_open and 404
// call_unknown hold the launch — the row stays refused with that code; an api without the door
// (a route's 404/405) is not served since public-addresses-v1 (#15405, #15413): a call is taken
// before its launch, so an unconfirmed take launches nothing and is asked again, bounded; a dry
// tact takes nothing.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge: before #12742 nothing was taken.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite as dshInvite } from "./dsh-kit.mjs";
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

// The api said neither yes nor no: nothing is launched and nothing laid, and the row takes again
// on the next tacts within the bound of a launch that never began (#14522) — then, once, the case
// is told. The call stays in the queue all the while: it was never taken.
for (const [what, status, body] of [
  ["an api without the take door (404, no code)", 404, { title: "Not Found" }],
  ["an api without the take door (405, no code)", 405, { title: "Not Found" }],
  ["a take answered 503 without end", 503, { title: "Service Unavailable" }],
])
  test(`${what}: the take is not confirmed, nothing launched, the case told once after the bound`, async (t) => {
    const o = await leading(t);
    o.fake.state.takeAnswer = { status, body };
    o.fake.state.refuseAnswer = { status: 201 };
    await o.queue([invite(9, GOOD)]);
    for (const tact of [1, 2, 3]) {
      const r = await o.step();
      const said =
        tact < 3 ? /invite 9: take_unconfirmed, retry$/m : /invite 9: take_unconfirmed$/m;
      assert.match(r.out, said, r.err + r.out);
      const row = o.runs()[KEY];
      assert.equal(row?.state, tact < 3 ? "preparing" : "refused", JSON.stringify(row));
      assert.equal(row.why, "take_unconfirmed");
      assert.equal(row.tree, undefined, "no tree laid for a call not taken");
      assert.equal(o.fake.state.takes.length, tact, "one take a tact");
      assert.equal(o.fake.state.refuses.length, tact < 3 ? 0 : 1);
    }
    await o.step();
    assert.equal(o.fake.state.takes.length, 3, "no take past the bound");
    assert.deepEqual(
      o.fake.state.refuses.map((r) => r.body.reason),
      ["take_unconfirmed"],
    );
    assert.equal(o.launches().length, 0, "no launch");
  });

test("a take answered 503, then 201: launched exactly once, in a tree of its own", async (t) => {
  const o = await leading(t);
  o.fake.state.takeAnswer = { status: 503, body: {} };
  await o.queue([invite(9, GOOD)]);
  assert.match((await o.step()).out, /invite 9: take_unconfirmed, retry/);
  o.fake.state.takeAnswer = null;
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.err + r.out);
  const row = o.runs()[KEY];
  assert.equal(row.state, "launched");
  assert.equal(row.why, undefined);
  assert.equal(row.relaunch, undefined);
  assert.equal(row.tree.state, "ready");
  await o.queue([]);
  await o.step();
  assert.equal(o.launches().length, 1);
  assert.equal(o.fake.state.takes.length, 2);
  assert.deepEqual(o.fake.state.refuses, []);
});

test("a take answered 503, then 409 call_not_open: final, nothing launched", async (t) => {
  const o = await leading(t);
  o.fake.state.takeAnswer = { status: 503, body: {} };
  await o.queue([invite(9, GOOD)]);
  await o.step();
  o.fake.state.takeAnswer = { status: 409, body: { code: "call_not_open" } };
  const r = await o.step();
  assert.match(r.out, /invite 9: call_not_open$/m, r.err + r.out);
  assert.equal(o.runs()[KEY].state, "refused");
  await o.step();
  assert.equal(o.fake.state.takes.length, 2);
  assert.equal(o.launches().length, 0);
});

test("bb: a take answered 503, then 201 makes one thread", async (t) => {
  const o = await bb(t);
  o.fake.state.takeAnswer = { status: 503, body: {} };
  await o.queue([dshInvite(1, CALL)]);
  assert.match((await o.step()).out, /invite 1: take_unconfirmed, retry/);
  assert.equal(o.spawns().length, 0);
  o.fake.state.takeAnswer = null;
  const r = await o.step();
  assert.match(r.out, /invite 1: launched/, r.err + r.out);
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).bb.thread, o.spawns()[0].id);
});

test("the repeat of a taken call whose take is then not confirmed waits, and launches in the same tree", async (t) => {
  const hide = join(mkdtempSync(join(tmpdir(), "iskron-retake-")), "hide");
  writeFileSync(hide, "");
  t.after(() => rmSync(dirname(hide), { recursive: true, force: true }));
  const o = await leading(t, {
    env: { FAKE_ORCA_TREE_HIDE: hide, ISKRON_ORCA_TREE_WAIT_MS: "500" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  const { worktree, relaunch } = o.runs()[KEY];
  assert.equal(relaunch.fails, 1);
  await o.queue([]);
  rmSync(hide);
  o.fake.state.takeAnswer = { status: 503, body: {} };
  assert.match((await o.step()).out, /invite 9: take_unconfirmed, retry/);
  o.fake.state.takeAnswer = null;
  assert.match((await o.step()).out, /invite 9: launched/);
  assert.equal(o.runs()[KEY].worktree, worktree);
  assert.equal(o.launches().length, 1);
});

test("a dry tact takes nothing and launches nothing", async (t) => {
  const o = await leading(t);
  await o.queue([invite(9, GOOD)]);
  const dry = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(dry.code, 0, dry.err + dry.out);
  assert.deepEqual(o.fake.state.takes, []);
  assert.equal(o.launches().length, 0);
});
