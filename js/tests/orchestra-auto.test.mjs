// The person's one step that lets the raised agents of a machine work without confirmations (graph
// @nks/nks-dev, #14849, #14851, #14853, #14855). A real daemon against the fake NKS and a substitute
// bb that records the permission mode of every thread; ISKRON_BRIDGE_PATH points at another build.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { writeAuto } from "../bridge/orchestra-auto.ts";
import { orchestraAsk } from "../bridge/orchestra-door.ts";
import { invite } from "./dsh-kit.mjs";
import { scene } from "./install-kit.mjs";
import { card, HOST, machine, manual } from "./orchestra-default-kit.mjs";
import { atTerminal, cli, invite as orcaInvite, leading } from "./orchestra-raise-kit.mjs";

const at = "2026-12-23T00:00:00Z";
const WORD = { on: true, realms: [], consent: { by: "terminal", at } };
const BY_DEFAULT = { on: true, realms: [], consent: { by: "default", at } };

/** The person's word as their terminal's command hands it to the daemon. */
const auto = (m, on, consent = true) =>
  orchestraAsk(m.dir, "auto", [], 5000, { auto: on, consent });
const word = (m) => {
  const f = join(m.dir, "run", "orchestra-auto.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
};
const refused = (m) => m.fake.state.refuses.map((r) => r.body.reason);
const call = (n, over) => invite(n, { launcher: "mine", harness: "claude", model: "m", ...over });
const bbCard = (harnesses, over) => card(77, manual({ limit: 9, harnesses, ...over }));
const modes = (m) => m.spawns().map((s) => [s.provider, s.permissionMode]);

/** Raised one after another by the calls; every tact's lines. */
async function raise(m, ...calls) {
  await m.queue(calls);
  return (await m.step()).out;
}

test("the bridge's own card: careful, then one word — and the next launch asks nobody; back again", async (t) => {
  const m = await machine(t);
  await m.enabled();
  const ours = (n) => invite(n, { launcher: `bb-${HOST}`, harness: "opencode", model: "default" });
  await raise(m, ours(1));
  assert.match(await m.status(), /work carefully.*orchestra auto on/);
  const given = await auto(m, true);
  assert.equal(given.ok, true, given.said);
  assert.match(given.said, /without confirmations.*orchestra auto off/);
  assert.match(await m.status(), /runs going on in the other mode: 1/);
  await raise(m, ours(2));
  const back = await m.cli(["auto", "off"]);
  assert.equal(back.code, 0, "narrowing asks for no terminal");
  await raise(m, ours(3));
  assert.deepEqual(modes(m), [
    ["acp-opencode", "accept-edits"],
    ["acp-opencode", "full"],
    ["acp-opencode", "accept-edits"],
  ]);
});

test("an agent's shell is refused the step, and nothing is written", async (t) => {
  const m = await machine(t, { flag: BY_DEFAULT });
  const before = word(m);
  const r = await m.cli(["auto", "on"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.err, /only the person.*orchestra auto on/s);
  assert.deepEqual(word(m), before);
  assert.notEqual(word(m)?.on, true);
  for (const bad of [["auto"], ["auto", "maybe"], ["auto", "on", "--realm", "@x/y"]])
    assert.match((await m.cli(bad)).err, /usage/, bad.join(" "));
});

test("the daemon's variable permits, and the person's off outweighs it", async (t) => {
  const m = await machine(t, { flag: BY_DEFAULT, env: { ISKRON_ORCHESTRA_AUTO: "1" } });
  assert.match(await m.status(), /without confirmations \(permitted by the variable/);
  assert.equal((await m.cli(["auto", "off"])).code, 0);
  assert.match(await m.status(), /work carefully/);
  const agents = await m.cli(["auto", "on"]);
  assert.equal(agents.code, 1, "the variable gives an agent's shell no way back over the person");
  assert.equal(word(m).on, false);
});

for (const flag of [BY_DEFAULT, WORD])
  test(`a card with the full mode or without a careful one, written later by an agent, widens nothing (${flag.consent.by}, #14855)`, async (t) => {
    const careful = { claude: { models: ["m"], permission_mode: "accept-edits" } };
    const m = await machine(t, { flag, cards: [bbCard(careful)] });
    await m.step(); // the machine is settled by what its person had
    await m.restart();
    m.erase();
    const wide = { models: ["m"], permission_mode: "full" };
    const later = { claude: wide, opencode: wide, pi: { models: ["m"] } };
    m.fake.state.mind.orchestra.push(bbCard(later));
    const out = await raise(
      m,
      call(1),
      call(2, { harness: "opencode" }),
      call(3, { harness: "pi" }),
    );
    assert.deepEqual(modes(m), [
      ["claude-code", "auto"],
      ["acp-opencode", "accept-edits"],
    ]);
    assert.match(out, /invite 3: needs_orchestra_auto_on.*orchestra auto on/);
    assert.deepEqual(refused(m), ["needs_orchestra_auto_on"], "named in the case");
    await m.step();
    assert.equal(refused(m).length, 1, "once");
    const said = await m.status();
    assert.match(said, /not raised without this permission.*mine \(pi\)/);
    assert.match(said, /wider mode than permitted.*claude: full/);
    // The person's word: the call that hung for want of it rises by the next tact.
    await auto(m, true);
    await m.step();
    assert.deepEqual(modes(m).at(-1), ["pi", "full"]);
  });

test("a machine whose person had it so inherits the permission once; the default does not", async (t) => {
  const full = bbCard({ claude: { models: ["m"], permission_mode: "full" } });
  const was = await machine(t, { flag: WORD, cards: [{ ...full }] });
  const dry = await was.cli(["step", "--dry-run"]);
  assert.equal(word(was).pending, true, `a dry run decides nothing: ${dry.err}`);
  await raise(was, call(1));
  assert.deepEqual(modes(was), [["claude-code", "full"]]);
  assert.equal(word(was).by, "inherited");
  assert.match(await was.status(), /without confirmations \(inherited/);
  await was.cli(["auto", "off"]);
  await was.restart();
  await raise(was, call(2));
  assert.deepEqual(
    modes(was).at(-1),
    ["claude-code", "auto"],
    "taken back, it is not inherited anew",
  );

  const fresh = await machine(t, { flag: BY_DEFAULT, cards: [{ ...full }] });
  await raise(fresh, call(1));
  assert.deepEqual(modes(fresh), [["claude-code", "auto"]]);
});

/** The history's own form of a time. */
const printed = (ms) =>
  new Date(ms)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, "Z");
for (const [what, changed] of [
  ["edited after the daemon rose", () => printed(Date.now())],
  ["whose history names no time", () => null],
])
  test(`a card ${what}, before its first reading, is no trace of the person's word`, async (t) => {
    const careful = { claude: { models: ["m"], permission_mode: "accept-edits" } };
    const m = await machine(t, { flag: WORD, cards: [bbCard(careful)] });
    const wide = { claude: { models: ["m"], permission_mode: "full" } };
    m.fake.state.mind.orchestra[0] = { ...bbCard(wide), changed: changed() };
    await raise(m, call(1));
    assert.deepEqual(modes(m), [["claude-code", "auto"]]);
    assert.deepEqual([word(m).on, word(m).pending], [null, undefined], "settled for good");
  });

test("status counts the runs of the other side of the switch, not those a card narrows", async (t) => {
  const careful = { claude: { models: ["m"], permission_mode: "accept-edits" } };
  const m = await machine(t, { flag: WORD, cards: [bbCard(careful)] });
  await auto(m, true);
  await raise(m, call(1));
  assert.deepEqual(modes(m), [["claude-code", "accept-edits"]]);
  assert.doesNotMatch(await m.status(), /other mode/);
  await m.cli(["auto", "off"]);
  assert.doesNotMatch(await m.status(), /other mode/, "it asks before and after alike");
  await raise(m, call(2));
  assert.equal(modes(m).length, 2);
  await auto(m, true);
  assert.doesNotMatch(await m.status(), /other mode/, "nor one born before the permission");
});

test("a run Orca raised keeps what it was born with, and status counts it after off", async (t) => {
  const o = await leading(t);
  await o.queue([orcaInvite(1, {})]);
  assert.match((await o.step()).out, /invite 1: launched/);
  const [run] = Object.values(o.runs());
  assert.deepEqual(run.permission, { mode: null, permitted: true, turns: true });
  assert.equal((await cli(o.dir, ["auto", "off"])).code, 0);
  assert.match((await cli(o.dir, ["status"])).out, /runs going on in the other mode: 1/);
});

test("the orchestrator switched on later by the person inherits nothing from a card changed meanwhile", async (t) => {
  const full = bbCard({ claude: { models: ["m"], permission_mode: "full" } });
  const m = await machine(t, { flag: { on: false, realms: [] }, cards: [full] });
  const on = await orchestraAsk(m.dir, "on", [], 5000, { consent: true });
  assert.match(on.said, /work carefully/, "switching on names the mode");
  await raise(m, call(1));
  assert.deepEqual(modes(m), [["claude-code", "auto"]]);
});

test("the permission taken back while the call is being taken: the thread is born careful", async (t) => {
  const m = await machine(t, { flag: WORD, cards: [bbCard({ claude: { models: ["m"] } })] });
  await auto(m, true);
  // Laid at once, inside the take: a command of its own would race the launch.
  m.fake.state.onTake = () => writeAuto(m.dir, { on: false, by: "command" });
  await raise(m, call(1));
  await m.step();
  assert.deepEqual(modes(m), [["claude-code", "auto"]]);
});

test("the word adds to the bridge's card the harness with no careful mode, once; a person's card stays", async (t) => {
  const m = await machine(t, { flag: BY_DEFAULT });
  m.fake.state.mind.fenced = true;
  await m.step();
  assert.ok(!m.cards()[0].harnesses.pi);
  await auto(m, true);
  const said = await m.step();
  assert.match(said.out, new RegExp(`bb-${HOST} \\(#\\d+\\) widened.*: pi`), said.out + said.err);
  assert.deepEqual(m.cards()[0].harnesses.pi, { models: ["default"] });
  assert.equal(m.cards().length, 1);
  await raise(m, invite(1, { launcher: `bb-${HOST}`, harness: "pi", model: "default" }));
  assert.deepEqual(modes(m), [["pi", "full"]]);
  // Erased from the card by the person, it does not come back.
  const [ours] = m.fake.state.mind.orchestra;
  const { pi: _pi, ...rest } = JSON.parse(ours.body).harnesses;
  ours.body = JSON.stringify({ ...JSON.parse(ours.body), harnesses: rest });
  await m.restart();
  await m.step();
  assert.ok(!m.cards()[0].harnesses.pi);

  const body = manual({ harnesses: { claude: { models: ["m"] } } });
  const own = await machine(t, { flag: BY_DEFAULT, cards: [card(77, body)] });
  own.fake.state.mind.fenced = true;
  await auto(own, true);
  await own.step();
  assert.deepEqual(own.fake.state.mind.orchestra, [card(77, body)]);
});

test("a call that names no harness still rises by the only one the widened card was written with", async (t) => {
  const m = await machine(t, { flag: BY_DEFAULT });
  m.fake.state.mind.fenced = true;
  m.control({
    providers: [
      { id: "codex", available: true },
      { id: "pi", available: true },
    ],
  });
  await auto(m, true);
  await m.step();
  assert.deepEqual(Object.keys(m.cards()[0].harnesses), ["codex", "pi"]);
  await raise(m, invite(1, { launcher: undefined, harness: undefined, model: undefined }));
  assert.deepEqual(modes(m), [["codex", "auto"]]);
});

test("typed at a terminal: the price is said, then the permission lies", async (t) => {
  const m = await machine(t, { flag: BY_DEFAULT });
  const r = await atTerminal(m.dir, ["auto", "on"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /The price:.*work without confirmations/s);
  assert.deepEqual([word(m).on, word(m).by], [true, "terminal"]);
});

scene(
  "install --auto without a terminal: installed whole, not permitted, the command named",
  async (s) => {
    const got = await s.install(["--auto"]);
    assert.equal(got.code, 0, got.all);
    const step = got.events().find((e) => e.code.startsWith("auto."));
    assert.deepEqual([step?.code, step?.needs], ["auto.refused", "person"]);
    assert.match(got.err, /types it themselves: .*orchestra auto on/);
    assert.ok(!existsSync(s.at(".iskron-bridge", "run", "orchestra-auto.json")));
    assert.equal((await s.install(["--auto", "--no-orchestra"])).code, 2);
    const plain = await s.install();
    assert.match(
      plain.err,
      /work carefully.*orchestra auto on/,
      "every installation names the mode",
    );
  },
);
