// The orchestrator is on unless the person refused, and the launcher of what the machine can
// raise lies in mind without a manual step (graph @nks/nks-dev, #14646, #7507, #10096). A real
// daemon against the fake NKS and a substitute bb; ISKRON_BRIDGE_PATH points at another build.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { invite } from "./dsh-kit.mjs";
import { card, HOST, machine, manual } from "./orchestra-default-kit.mjs";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test("no flag: the daemon switches on by default, and widening it still asks for a terminal", async (t) => {
  const m = await machine(t);
  const flag = await m.enabled();
  assert.equal(flag.on, true);
  assert.deepEqual(flag.realms, []);
  assert.equal(flag.consent.by, "default");
  const wide = await m.cli(["on", "--realm", "@x/other"]);
  assert.equal(wide.code, 1, wide.out);
  assert.match(wide.err, /not admitted/);
  assert.deepEqual(m.flag(), flag, "the refusal moved nothing");
  const again = await m.cli(["on"]);
  assert.equal(again.code, 0, again.err);
  assert.equal(m.flag().consent.by, "default", "an agent's on is no person's word");
});

test("a refusal outlives a restart, and an agent does not lift it", async (t) => {
  const m = await machine(t);
  await m.enabled();
  assert.equal((await m.cli(["off"])).code, 0);
  await m.restart();
  await pause(1500);
  assert.deepEqual(m.flag(), { on: false, realms: [] });
  assert.equal((await m.cli(["on"])).code, 1);
  assert.equal(m.flag().on, false);
  await m.step();
  assert.equal(m.written(), 0, "nothing is registered under a refusal");
});

test("the default switched off by its variable writes no flag", async (t) => {
  const m = await machine(t, { env: { ISKRON_ORCHESTRA_DEFAULT: "0" } });
  await pause(1500);
  assert.equal(m.flag(), null);
});

test("the first tact registers bb alone with careful defaults, the second writes nothing", async (t) => {
  const m = await machine(t);
  await m.enabled();
  const first = await m.step();
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, new RegExp(`bb-${HOST}`));
  const [got, ...more] = m.cards();
  assert.equal(more.length, 0);
  assert.deepEqual(
    { ...got, seq: undefined },
    {
      seq: undefined,
      launcher: `bb-${HOST}`,
      host: HOST,
      adapter: "bb",
      auto: true,
      limit: 3,
      harnesses: {
        opencode: { models: ["default"], permission_mode: "accept-edits" },
        agy: { models: ["default"], permission_mode: "accept-edits" },
        claude: { models: ["default"], permission_mode: "auto" },
        codex: { models: ["default"], permission_mode: "auto" },
      },
    },
  );
  await m.step();
  assert.equal(m.written(), 1);
});

test("a harness bb does not offer on this machine is not described", async (t) => {
  const m = await machine(t);
  m.control({
    providers: [
      { id: "codex", available: true },
      { id: "claude-code", available: false },
    ],
  });
  await m.enabled();
  await m.step();
  assert.deepEqual(Object.keys(m.cards()[0].harnesses), ["codex"]);
});

test("another machine of the account keeps its card, this one gets its own name", async (t) => {
  const other = manual({ launcher: "bb-other", host: "other-machine" });
  const m = await machine(t, { cards: [card(77, other)] });
  await m.enabled();
  await m.step();
  assert.deepEqual(
    m.cards().map((c) => c.launcher),
    ["bb-other", `bb-${HOST}`],
  );
});

for (const [what, body] of [
  ["a person's own", manual()],
  ["one that answers any machine", manual({ host: undefined })],
  ["a broken one of the same adapter", manual({ limit: "many" })],
  ["one that is not JSON at all", "launcher: mine"],
])
  test(`${what} card is left as it lies and no second one appears`, async (t) => {
    const laid = card(77, body);
    const m = await machine(t, { cards: [{ ...laid }] });
    await m.enabled();
    await m.step();
    await m.step();
    assert.deepEqual(m.fake.state.mind.orchestra, [laid]);
    assert.equal(m.written(), 0);
  });

test("a card erased by the person is not written again — the bridge's or their own", async (t) => {
  for (const cards of [[], [card(77, manual())]]) {
    const m = await machine(t, { cards });
    await m.enabled();
    await m.step();
    const before = m.written();
    m.erase();
    await m.restart();
    await m.step();
    const gone = await m.status();
    await m.cli(["off"]);
    await m.step();
    assert.equal(m.written(), before);
    assert.deepEqual(m.cards(), []);
    assert.doesNotMatch(gone, /launchers of this machine/, "an erased card is not claimed");
  }
});

test("nobody signed in: nothing is written; the first key brings the registration", async (t) => {
  const m = await machine(t, { key: false });
  await m.enabled();
  await m.step();
  assert.equal(m.written(), 0);
  m.signIn();
  await m.seat();
  await m.step();
  assert.deepEqual(
    m.cards().map((c) => c.launcher),
    [`bb-${HOST}`],
  );
});

test("a call by the registered launcher rises in the same tact, with no model named to bb", async (t) => {
  const m = await machine(t);
  await m.enabled();
  await m.queue([invite(1, { launcher: `bb-${HOST}`, harness: "claude", model: "default" })]);
  const r = await m.step();
  assert.match(r.out, /invite 1: launched/, r.out + r.err);
  const [spawned] = m.spawns();
  assert.ok(!spawned.argv.includes("--model"), spawned.argv.join(" "));
  assert.equal(spawned.permissionMode, "auto");
});

test("status names whose word it is, the launchers and the way out", async (t) => {
  const m = await machine(t);
  await m.enabled();
  await m.step();
  const said = await m.status();
  assert.match(said, /on by default/);
  assert.match(said, new RegExp(`bb-${HOST}`));
  assert.match(said, /orchestra off/);
  await m.cli(["off"]);
  assert.doesNotMatch(await m.status(), /on by default/);
});

test("the default admits no launcher of an agent's own making", async (t) => {
  const m = await machine(t);
  await m.enabled();
  const args = ["on", "--launcher", "mine", "--adapter", "bb", "--harness", "claude"];
  const r = await m.cli([...args, "--model", "m"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.err, /not admitted/);
  assert.equal(m.written(), 0);
});

test("a call that names no launcher: silence by default, a refusal in the case by the person's word", async (t) => {
  const refused = (m) => m.fake.state.refuses.map((r) => r.body.reason);
  const bare = { launcher: undefined, harness: undefined, model: undefined };
  const quiet = await machine(t);
  await quiet.enabled();
  await quiet.queue([invite(1, bare)]);
  const r = await quiet.step();
  assert.doesNotMatch(r.out, /invite 1/, r.out);
  assert.deepEqual([refused(quiet), quiet.fake.state.takes], [[], []]);
  // One that names this machine's launcher asked for it: answered whoever switched it on.
  await quiet.queue([invite(2, { ...bare, launcher: `bb-${HOST}` })]);
  await quiet.step();
  assert.deepEqual(refused(quiet), ["harness_ambiguous"]);

  const consent = { by: "terminal", at: "2026-12-23T00:00:00Z" };
  const word = await machine(t, { flag: { on: true, realms: [], consent } });
  await word.queue([invite(1, bare)]);
  await word.step();
  assert.deepEqual(refused(word), ["harness_ambiguous"]);
});

const unnamed = invite(1, { launcher: undefined, harness: undefined, model: undefined });

test("a call that names no launcher rises by the only offer", async (t) => {
  const m = await machine(t);
  m.control({ providers: [{ id: "codex", available: true }] });
  await m.enabled();
  await m.queue([unnamed]);
  const r = await m.step();
  assert.match(r.out, /invite 1: launched/, r.out);
  assert.equal(m.spawns()[0].provider, "codex");
});

test("a call that names no launcher goes to the person's card before the bridge's newer one", async (t) => {
  const own = manual({ adapter: "orca", harnesses: { opencode: { models: ["m"] } } });
  const m = await machine(t, { cards: [card(77, own)] });
  m.control({ providers: [{ id: "codex", available: true }] });
  await m.enabled();
  await m.queue([unnamed]);
  const r = await m.step();
  assert.equal(m.written(), 1, "bb is described beside the person's Orca");
  // Orca is the person's choice: with no careful mode and no permission here (#14845) it refuses,
  // and bb is not taken in its stead.
  assert.match(r.out, /invite 1: needs_orchestra_auto_on/, r.out);
  assert.deepEqual(m.spawns(), []);
});

test("status names what the default leaves out: Orca and the harnesses with no careful mode", async (t) => {
  const m = await machine(t);
  await m.enabled();
  await m.step();
  assert.match(await m.status(), /not in the default launcher: pi —/);
  const memory = { settled: { bridge: { launcher: "bridge-x", at: "2026-12-23", auto: true } } };
  writeFileSync(join(m.dir, "run", "orchestra-default.json"), JSON.stringify(memory));
  assert.match(await m.status(), /not in the default launcher: opencode \(Orca\), pi, agy —/);
});
