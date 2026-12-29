// How far the orchestrator goes when nobody switched it on (graph @nks/nks-dev, #14646, #7507):
// the graphs where a root agent of the person's lives on this machine, by calls of their own
// account. A subagent's seat, a raised agent's, a fresh hold record of nobody alive open no graph;
// under the person's own word every place of the machine does, as before.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { invite, REALM, ROOM } from "./dsh-kit.mjs";
import { launchEnv } from "./fake-addresses.mjs";
import { card, HOST, machine, manual } from "./orchestra-default-kit.mjs";

const at = "2026-12-23T00:00:00Z";
const WORD = { on: true, realms: [], consent: { by: "terminal", at } };
const DEFAULT = { on: true, realms: [], consent: { by: "default", at } };

/** What stands in the graph with no root of the person's alive. */
const PLACES = {
  "a subagent's satellite": async (m) => {
    const root = await m.seat();
    await m.seat({ args: ["--satellite"], more: { satellite_of: root.name } });
    await root.leave();
  },
  "an agent the orchestrator raised": (m) =>
    m.seat({ env: { ISKRON_SPAWNED_FOR: launchEnv({ room: Number(ROOM), invite: 9 }) } }),
  "a fresh hold record of nobody alive": (m) => {
    const url = `${m.fake.base}/channel/ws/p`;
    const hold = { realm: REALM, karta: 931, name: "gone", url, at: Date.now() };
    writeFileSync(join(m.dir, "standings", "gone.hold"), JSON.stringify(hold));
  },
};

for (const [what, stand] of Object.entries(PLACES))
  test(`${what}: no tact by default, a tact by the person's word`, async (t) => {
    for (const flag of [DEFAULT, WORD]) {
      const m = await machine(t, { root: false, flag });
      await stand(m);
      const r = await m.step();
      const led = flag === WORD;
      assert.match(r.out, led ? /@nks\/nks-dev/ : /the tact is empty/, r.out + r.err);
      assert.equal(m.written(), led ? 1 : 0);
    }
  });

test("the variable in the daemon's environment is the person's word too", async (t) => {
  const m = await machine(t, { root: false, flag: DEFAULT, env: { ISKRON_ORCHESTRA: "1" } });
  PLACES["a fresh hold record of nobody alive"](m);
  assert.match((await m.step()).out, /@nks\/nks-dev/);
  assert.doesNotMatch(await m.status(), /on by default/);
});

test("the person's root left: the raised agent is led on, a new call raises nobody", async (t) => {
  const m = await machine(t, { root: false, flag: DEFAULT });
  const root = await m.seat();
  const named = { launcher: `bb-${HOST}`, harness: "claude", model: "default" };
  await m.queue([invite(1, named)]);
  assert.match((await m.step()).out, /invite 1: launched/);
  await root.leave();
  await m.queue([invite(2, named)]);
  const r = await m.step();
  assert.match(r.out, /@nks\/nks-dev: invites 1/, r.out);
  assert.doesNotMatch(r.out, /invite 2/, r.out);
  assert.equal(m.spawns().length, 1);
  await m.seat();
  assert.match((await m.step()).out, /invite 2: launched/);
});

test("another account's call: a card's callers wait for the person's word", async (t) => {
  for (const flag of [DEFAULT, WORD]) {
    const m = await machine(t, { flag, cards: [card(77, manual({ callers: ["@pal"] }))] });
    const call = invite(1, { launcher: "mine", harness: "claude", model: "m" });
    await m.queue([{ ...call, author: "@pal:lead" }]);
    const r = await m.step();
    assert.match(r.out, flag === WORD ? /invite 1: launched/ : /invite 1: caller_not_allowed/);
  }
});

const only = (m, n, ...more) =>
  m.cli(["step", "--only", `${ROOM}/${n}`, "--realm", REALM, ...more]);

test("one chosen call goes no further than the tact: neither the graph the root left nor another account", async (t) => {
  const m = await machine(t, { root: false, flag: DEFAULT });
  const root = await m.seat();
  const named = { launcher: `bb-${HOST}`, harness: "claude", model: "default" };
  await m.queue([invite(1, named)]);
  assert.match((await m.step()).out, /invite 1: launched/);
  await root.leave();
  await m.queue([invite(2, named)]);
  const left = await only(m, 2);
  assert.equal(left.code, 1, left.out);
  assert.match(left.err, /^outside_default/);
  assert.doesNotMatch((await only(m, 2, "--dry-run")).out, /would launch/);
  assert.equal(m.spawns().length, 1);

  const p = await machine(t, { flag: DEFAULT, cards: [card(77, manual({ callers: ["@pal"] }))] });
  const call = invite(1, { launcher: "mine", harness: "claude", model: "m" });
  await p.queue([{ ...call, author: "@pal:lead" }]);
  assert.match((await only(p, 1)).err, /caller_not_allowed/);
  assert.match((await only(p, 1, "--dry-run")).out, /caller_not_allowed/);
  assert.deepEqual(p.spawns(), []);
});

test("one chosen call by the person's word is raised as before", async (t) => {
  const m = await machine(t, { flag: WORD, cards: [card(77, manual({ callers: ["@pal"] }))] });
  const call = invite(1, { launcher: "mine", harness: "claude", model: "m" });
  await m.queue([{ ...call, author: "@pal:lead" }]);
  const r = await only(m, 1);
  assert.match(r.out, /invite 1: launched/, r.err);
});

const raisedBy = (m) => m.spawns().filter((s) => !s.error);

test("a launch that never began is not begun once the root left; the root back, it is", async (t) => {
  const m = await machine(t, { root: false, flag: DEFAULT });
  const root = await m.seat();
  const named = { launcher: `bb-${HOST}`, harness: "claude", model: "default" };
  m.control({ spawn: "refuse" });
  await m.queue([invite(1, named)]);
  assert.match((await m.step()).out, /invite 1: bb_spawn_failed_1, retry/);
  await m.queue([]); // a taken call is not handed out again
  m.control({});
  await root.leave();
  assert.match((await m.step()).out, /invite 1: outside_default/);
  assert.deepEqual(raisedBy(m), [], "a process that was not there is a new agent");
  await m.seat();
  assert.match((await m.step()).out, /invite 1: launched/);
  assert.equal(raisedBy(m).length, 1);
});

test("another account's launch that never began is not begun by the default", async (t) => {
  const cards = [card(77, manual({ callers: ["@pal"] }))];
  const m = await machine(t, { flag: WORD, cards });
  m.control({ spawn: "refuse" });
  const call = invite(1, { launcher: "mine", harness: "claude", model: "m" });
  await m.queue([{ ...call, author: "@pal:lead" }]);
  assert.match((await m.step()).out, /invite 1: bb_spawn_failed_1, retry/);
  await m.queue([]);
  m.control({});
  writeFileSync(join(m.dir, "run", "orchestra.json"), JSON.stringify(DEFAULT));
  assert.match((await m.step()).out, /invite 1: caller_not_allowed/);
  assert.deepEqual(raisedBy(m), []);
  assert.deepEqual(
    m.fake.state.refuses.map((r) => r.body.reason),
    ["caller_not_allowed"],
  );
});
