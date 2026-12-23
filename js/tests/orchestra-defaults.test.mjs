// The table of the default launcher (js/bridge/orchestra-defaults.ts; graph @nks/nks-dev, #14646,
// #14655): every card it makes is one the bridge takes, none raises an agent without
// confirmations, and `default` reaches each harness's launch as no model at all.
import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultCard } from "../bridge/orchestra-autoreg.ts";
import { bbSpawnArgv } from "../bridge/orchestra-bb.ts";
import { capabilities } from "../bridge/orchestra-capabilities.ts";
import { DEFAULT_MODEL, LAUNCHER_DEFAULTS } from "../bridge/orchestra-defaults.ts";
import { modelPatch } from "../bridge/orchestra-dsh.ts";
import { harnessRefusal } from "../bridge/orchestra-harnesses.ts";
import { HEADLESS } from "../bridge/orchestra-headless.ts";
import { parseLauncher } from "../bridge/orchestra-launchers.ts";
import { launchArgv } from "../bridge/orchestra-orca.ts";

const cardOf = (adapter) =>
  parseLauncher(
    JSON.stringify(
      defaultCard({ adapter, harnesses: Object.keys(LAUNCHER_DEFAULTS.offers[adapter]) }, "box"),
    ),
  );
const launch = (harness, spec, model, resume = false) =>
  HEADLESS[harness].argv({
    spec,
    found: { node: "node", bridge: "b.mjs", extension: "e.js" },
    model,
    brief: "brief",
    session: "s",
    resume,
    mark: "m",
    gitDir: null,
    bridge: {},
  });

for (const adapter of Object.keys(LAUNCHER_DEFAULTS.offers))
  test(`${adapter}: the default card is taken whole, its harnesses are the adapter's`, () => {
    const card = cardOf(adapter);
    assert.equal(card.code, undefined);
    assert.deepEqual([card.launcher, card.host, card.limit], [`${adapter}-box`, "box", 3]);
    for (const [h, offer] of Object.entries(card.harnesses)) {
      assert.equal(harnessRefusal(adapter, h), null, h);
      assert.deepEqual(offer.models, [DEFAULT_MODEL]);
    }
  });

test("no default offer raises an agent without confirmations", () => {
  const bb = cardOf("bb").harnesses;
  assert.deepEqual(Object.keys(bb).sort(), ["agy", "claude", "codex", "opencode"], "pi is out");
  for (const [h, o] of Object.entries(bb)) assert.notEqual(o.bb.permission_mode, "full", h);
  const bridge = cardOf("bridge").harnesses;
  assert.deepEqual(Object.keys(bridge).sort(), ["claude", "codex", "dsh"], "agy and pi are out");
  const free = /dangerous|bypass|danger-full-access|dontAsk/i;
  for (const h of ["claude", "codex"])
    assert.doesNotMatch(launch(h, bridge[h].headless, DEFAULT_MODEL).join(" "), free, h);
});

test("the default model is no model flag at any adapter; a named one still goes", () => {
  const named = "p/one";
  const argvs = (model) => [
    ...["pi", "claude", "codex", "agy"].flatMap((h) =>
      [false, true].map((resume) => launch(h, { harness: h, bin: null }, model, resume)),
    ),
    bbSpawnArgv({ provider: "codex", permission_mode: "auto" }, "p", "/w", model, "t"),
    launchArgv("opencode", "/w", model, "brief"),
  ];
  for (const argv of argvs(DEFAULT_MODEL)) {
    assert.ok(!argv.includes("--model") && !argv.includes("-m"), argv.join(" "));
    assert.ok(!argv.includes(DEFAULT_MODEL), argv.join(" "));
  }
  for (const argv of argvs(named)) assert.ok(argv.includes(named), argv.join(" "));
  for (const h of Object.keys(HEADLESS)) assert.ok(HEADLESS[h].model(DEFAULT_MODEL), h);
  assert.equal(modelPatch(DEFAULT_MODEL), "[]\n");
  assert.match(modelPatch(named), /model: "one"/);
});

test("bb alone where it stands; else Orca and the harnesses found; nothing — nothing", async () => {
  const look = (over) => ({
    bb: () => null,
    providers: async () => null,
    orca: async () => false,
    bridged: () => false,
    ...over,
  });
  const both = { orca: async () => true, bridged: (h) => h !== "dsh" };
  const of = async (over) =>
    (await capabilities(undefined, look(over))).map((c) => [c.adapter, c.harnesses]);
  assert.deepEqual(await of({}), []);
  assert.deepEqual(await of(both), [
    ["orca", ["opencode"]],
    ["bridge", ["claude", "codex"]],
  ]);
  const withBb = { ...both, bb: () => "/bb", providers: async () => ["codex", "pi"] };
  assert.deepEqual(await of(withBb), [["bb", ["codex"]]]);
});
