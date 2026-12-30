// The repeat of a failed bb launch (graph @nks/nks-dev, #13826; the cold review of PR #1118): it
// goes only when bb's whole list shows no thread of the launch, and only through the gates a
// fresh raise passes — by the description, the role, the cover and the switch as they are now.
import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { pauseModel } from "../shared/provider-limit.ts";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite, REALM } from "./dsh-kit.mjs";
import { coverOf } from "./orchestra-raise-kit.mjs";

/** A call taken whose launch failed; bb works again, the queue no longer hands the call out. */
async function failed(t, { how = "refuse", calls = [invite(1, CALL)], ...over } = {}) {
  const o = await bb(t, { mapped: true, env: { FAKE_BB_HOLD_MS: "20000" }, ...over });
  o.set({ spawn: how });
  await o.queue(calls);
  await o.step();
  await o.queue([]);
  o.set({ spawn: undefined });
  assert.equal(o.spawns().length, calls.length);
  return o;
}

/** The admission withdrawn: nothing launched, the case told, the tree and the slot free. */
async function withdrawn(o, code) {
  const tree = o.run(1).worktree;
  const r = await o.step();
  assert.match(r.out, new RegExp(`invite 1: ${code}`), r.out);
  assert.equal(o.spawns().length, 1, "no launch past a withdrawn admission");
  assert.deepEqual(o.reasons(), [code]);
  assert.deepEqual([o.run(1).state, o.run(1).tree.state], ["refused", "removed"]);
  assert.equal(existsSync(tree), false);
}

/** The take laid nine minutes back: the api is about to hand the call out anew. */
function pastTerm(o) {
  const file = join(o.dir, "run", "orchestra-runs.json");
  const lay = JSON.parse(readFileSync(file, "utf8"));
  for (const row of Object.values(lay.runs))
    row.relaunch.taken = new Date(Date.now() - 9 * 60_000).toISOString();
  writeFileSync(`${file}.probe`, JSON.stringify(lay));
  renameSync(`${file}.probe`, file);
}

test("bb repeat: a thread past the first page of bb's list is found, never raised twice", async (t) => {
  const o = await failed(t, { how: "lost" });
  o.set({ others: 250 });
  const r = await o.step();
  assert.match(r.out, /invite 1: launched \(bb_thread_found\)/, r.out);
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).bb.thread, o.spawns()[0].id);
});

test("bb repeat: a list that moved between its pages is unread, not a missing thread", async (t) => {
  const o = await failed(t, { how: "lost" });
  // 200 newer threads fill the first page; 60 of them leave, and ours slips into the read part.
  o.set({ others: 210, list: "moving" });
  pauseModel(o.dir, o.run(1).model);
  assert.match((await o.step()).out, /invite 1: bb_threads_unreadable, retry/);
  assert.equal(o.spawns().length, 1);
  o.set({ list: undefined });
  assert.match((await o.step()).out, /invite 1: launched \(bb_thread_found\)/);
  assert.equal(o.spawns().length, 1);
});

test("bb repeat: a model withdrawn from the description refuses the call", async (t) => {
  const o = await failed(t);
  o.describe((d) => (d.harnesses.opencode.models = ["other/allowed"]));
  await withdrawn(o, "model_not_offered");
});

test("bb repeat: switching adapter refuses before an Orca gate or a second take", async (t) => {
  const o = await failed(t);
  const before = o.fake.state.takes.length;
  o.describe((d) => (d.adapter = "orca"));
  await withdrawn(o, "harness_not_offered");
  assert.equal(o.fake.state.takes.length, before);
  assert.equal(o.orcaCalls().length, 0);
});

test("bb repeat: a caller no longer named by the description refuses the call", async (t) => {
  const calls = [{ ...invite(1, CALL), author: "@other:lead" }];
  const o = await bb(t, { mapped: true });
  o.describe((d) => (d.callers = ["@other"]));
  o.set({ spawn: "refuse" });
  await o.queue(calls);
  await o.step();
  assert.equal(o.spawns().length, 1);
  o.set({ spawn: undefined });
  o.describe((d) => (d.callers = []));
  await withdrawn(o, "caller_not_allowed");
});

test("bb repeat: a checkout whose cover names another role now refuses the call", async (t) => {
  const o = await failed(t);
  writeFileSync(join(o.checkout, "AGENTS.md"), coverOf(REALM, 932));
  await withdrawn(o, "checkout_other_seat");
});

test("bb repeat: a project removed from bb refuses the call with the command that adds it", async (t) => {
  const o = await failed(t);
  o.set({ projects: [] });
  await withdrawn(o, "bb_project_missing");
});

test("bb repeat: a full limit waits and is no failure; the row does not stand in its own way", async (t) => {
  const o = await failed(t);
  o.describe((d) => (d.limit = 0));
  for (let i = 0; i < 4; i++)
    assert.match((await o.step()).out, /invite 1: limit_reached/, `tact ${i}`);
  assert.equal(o.run(1).relaunch.fails, 1);
  assert.equal(o.spawns().length, 1);
  assert.deepEqual(o.reasons(), []);
  o.describe((d) => (d.limit = 1));
  assert.match((await o.step()).out, /invite 1: launched/);
  assert.equal(o.spawns().length, 2);
});

test("bb repeat: two waiting rows under a limit cut to one — one goes, the other waits", async (t) => {
  const o = await failed(t, { calls: [invite(1, CALL), invite(2, CALL)] });
  o.describe((d) => (d.limit = 1));
  const r = await o.step();
  assert.match(r.out, /invite 1: launched/, r.out);
  assert.match(r.out, /invite 2: limit_reached/, r.out);
  assert.equal(o.spawns().length, 3);
});

test("bb repeat: a waiting row with an unread list still holds its slot for another repeat", async (t) => {
  const o = await failed(t, { calls: [invite(1, CALL), invite(2, CALL)] });
  o.describe((d) => (d.limit = 1));
  o.set({ list: "down" });
  const r = await o.step();
  assert.match(r.out, /invite 1: bb_threads_unreadable, retry/);
  assert.match(r.out, /invite 2: limit_reached/);
  assert.equal(o.spawns().length, 2);
});

test("bb repeat: a wait past the take's term is refused in the case", async (t) => {
  const o = await failed(t);
  o.describe((d) => (d.limit = 0));
  pastTerm(o);
  await withdrawn(o, "bb_spawn_failed_1");
});

test("bb repeat: switched off — nothing is launched; on again — the row goes on", async (t) => {
  const o = await failed(t);
  const flag = join(o.dir, "run", "orchestra.json");
  const on = readFileSync(flag, "utf8");
  writeFileSync(flag, JSON.stringify({ ...JSON.parse(on), on: false }));
  await o.step();
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).state, "preparing");
  writeFileSync(flag, on);
  assert.match((await o.step()).out, /invite 1: launched/);
});

test("bb repeat: a withdrawn admission does not refuse over a thread that may exist", async (t) => {
  const o = await failed(t, { how: "lost" });
  o.describe((d) => (d.harnesses.opencode.models = ["other/allowed"]));
  o.set({ list: "down" });
  assert.match((await o.step()).out, /invite 1: bb_threads_unreadable, retry/);
  assert.deepEqual([o.run(1).state, o.reasons()], ["preparing", []]);
  o.set({ list: undefined });
  assert.match((await o.step()).out, /invite 1: launched \(bb_thread_found\)/);
  assert.equal(o.spawns().length, 1);
});

for (const how of ["lost", "refuse"])
  test(`bb repeat: an unread thread list after ${how} blocks a second call before its take`, async (t) => {
    const o = await failed(t, { how });
    o.set({ list: "down" });
    await o.queue([invite(2, CALL)]);
    const r = await o.step();
    assert.match(r.out, /invite 2: launch_unclear/);
    assert.deepEqual(o.reasons(), ["launch_unclear"]);
    assert.equal(o.fake.state.takes.length, 1);
    assert.equal(o.spawns().length, 1);
    await o.queue([]);
    await o.step();
    await o.step();
    assert.equal(o.run(1).state, "ambiguity");
    assert.equal(o.run(1).launch_unclear, true);
    assert.deepEqual(o.reasons(), ["launch_unclear"]);
  });

test("bb repeat: a role no longer an agent's refuses the call; an unread one is only a failure", async (t) => {
  const o = await failed(t);
  o.fake.state.roleStatus = 503;
  assert.match((await o.step()).out, /invite 1: role_unreadable, retry/);
  assert.deepEqual([o.spawns().length, o.run(1).relaunch.fails], [1, 2]);
  o.fake.state.roleStatus = 0;
  o.fake.state.roleNode = {
    seq: 931,
    node_type: "karta",
    is_active: true,
    manifested_as: "svatantra",
    edges: [],
    neighbors: [],
  };
  await withdrawn(o, "human_role_not_executable");
});

test("bb repeat: a graph out of the boundary is not launched in; past the term the case is told", async (t) => {
  const o = await failed(t);
  const flag = join(o.dir, "run", "orchestra.json");
  const other = "@nks/drugoy";
  await o.fake.control({ orchestra: { realms: { [other]: { invites: [], signals: [] } } } });
  writeFileSync(flag, JSON.stringify({ on: true, realms: [other] }));
  // The machine's live place widens the boundary too: it stands in the other graph now.
  const hold = join(o.dir, "standings", "probe-1.hold");
  const place = JSON.parse(readFileSync(hold, "utf8"));
  writeFileSync(hold, JSON.stringify({ ...place, realm: other }) + "\n");
  const r = await o.step();
  assert.match(r.out, /invite 1: outside_boundary/, r.out);
  assert.equal(o.spawns().length, 1);
  pastTerm(o);
  await withdrawn(o, "bb_spawn_failed_1");
});

test("provider rejected before spawn: immediate case refusal", async (t) => {
  const o = await bb(t, { mapped: true });
  o.set({ spawn: "auth" });
  await o.queue([invite(1, CALL)]);
  await o.step();
  assert.deepEqual(o.reasons(), ["bb_provider_unauthenticated"]);
  assert.equal(o.run(1).state, "refused");
});
