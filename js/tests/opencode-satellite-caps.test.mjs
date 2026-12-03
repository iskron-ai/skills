// A satellite session under graph,case in one OpenCode instance with its root (graph @nks/nks-dev,
// #12111, #12113): what the root has and the satellite has not must not leak either way.
// Built plugin + built bridge over the fake server; ISKRON_OPENCODE_PLUGIN aims it at any copy.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";

import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const SETTINGS = ["iskron_realm", "iskron_org", "iskron_admin", "iskron_me"];
const TOOLS = [
  "iskron_stand",
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_add_vimarsha",
  "iskron_case",
  "iskron_channel",
  ...SETTINGS,
].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));

/** A root seated and its child stood as a satellite, both through the real bridge. */
async function pair(t, { stand = true } = {}) {
  const { fake, cwd } = await setup(t);
  fake.state.tools = TOOLS;
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    {
      location: { directory: cwd },
      sessions: [
        { id: "root", location: { directory: cwd } },
        { id: "child", parentID: "root", location: { directory: cwd } },
      ],
    },
  );
  t.after(() => rec.stop());
  await until(() => rec.tools().has("iskron_stand"), "stand tool");
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "caps-root" },
    "root",
  );
  if (stand) await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  return { fake, rec };
}

test("a satellite's compaction reads the human's rules by the root's bridge: no settings call on its own", async (t) => {
  const { fake, rec } = await pair(t);
  assert.ok(fake.state.capsHeaders.includes("graph,case"), "the child's bridge is a satellite");
  await rec.context("child", "compaction");
  const system = await Promise.race([
    rec.context("child"),
    new Promise((_, no) => setTimeout(() => no(new Error("context hung")), 8000)),
  ]);
  assert.equal(typeof system, "string");
  assert.deepEqual(fake.state.capsUnknown ?? [], [], "no settings tool reached the satellite");
});

test("a satellite's list_changed does not narrow the shared catalog: the root keeps its settings tools", async (t) => {
  const { fake, rec } = await pair(t);
  for (const s of SETTINGS) assert.ok(rec.tools().has(s), `${s} before`);
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // the child hears it first
  await new Promise((r) => setTimeout(r, 1500));
  for (const s of SETTINGS)
    assert.ok(rec.tools().has(s), `${s} after the satellite's list_changed`);
});

test("a satellite's call of a root's tool is refused by the plugin before its bridge", async (t) => {
  const { fake, rec } = await pair(t);
  await assert.rejects(
    rec.call("iskron_realm", { action: "list" }, "child"),
    /iskron_realm.*settings.*graph,case/s,
  );
  assert.deepEqual(
    fake.state.capsUnknown ?? [],
    [],
    "the call never reached the satellite's bridge",
  );
  await rec.call("iskron_realm", { action: "list" }, "root"); // the root's own goes through
});
