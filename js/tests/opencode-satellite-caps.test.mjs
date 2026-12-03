// A satellite session under graph,case in one OpenCode instance with its root (graph @nks/nks-dev,
// #12111, #12113): what the root has and the satellite has not must not leak either way.
// Built plugin + built bridge over the fake server; ISKRON_OPENCODE_PLUGIN aims it at any copy.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

/** A delivery set as `npx skills add` lays it: the bridge's skill, a corpus skill, their lock. */
function deliverySet() {
  const home = mkdtempSync(join(SANDBOX, "caps-set-"));
  const set = join(home, ".agents", "skills");
  mkdirSync(set, { recursive: true });
  writeFileSync(
    join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      skills: {
        "establish-mcp": { source: "iskron-ai/skills" },
        writing: { source: "iskron-ai/skills" },
      },
    }),
  );
  const skill = (id) => {
    mkdirSync(join(set, id, "references"), { recursive: true });
    const path = join(set, id, "SKILL.md");
    writeFileSync(path, `---\nname: ${id}\nslash: true\ndescription: "x"\n---\n`);
    writeFileSync(join(set, id, "references", "notes.md"), "# notes\n");
    return { id, name: id, description: id, path: realpathSync(path), content: "" };
  };
  const skills = [skill("establish-mcp"), skill("writing")];
  mkdirSync(join(set, "establish-mcp", "scripts"));
  writeFileSync(join(set, "establish-mcp", "scripts", "iskron.mjs"), "");
  return { skills, ref: (id) => join(realpathSync(set), id, "references", "notes.md") };
}

let calls = 0;
/** A skill load by a session: the tool hook alone, as OpenCode fires it. */
async function load(rec, sessionID, id) {
  const call = { tool: "skill", sessionID, agent: "build", messageID: "m", id: `l${++calls}` };
  for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb({ ...call, input: { id } });
}
/** A read of a file outside the working copy by a session: the tool hook, then its ask. */
async function read(rec, sessionID, filePath) {
  const id = `r${++calls}`;
  const call = { tool: "read", sessionID, agent: "build", messageID: "m", id };
  for (const cb of rec.hooks["tool.execute.before"] ?? [])
    await cb({ ...call, input: { filePath } });
  const e = {
    sessionID,
    action: "external_directory",
    resources: [`${dirname(filePath)}/*`],
    effect: "ask",
    source: { type: "tool", messageID: "m", id },
  };
  for (const cb of rec.hooks["permission.evaluate"] ?? []) await cb(e);
  return e.effect;
}

/** A root seated and its child stood as a satellite, both through the real bridge. */
async function pair(t, { stand = true, skills = [] } = {}) {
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
      skills,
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
  await fake.control({
    mind: { rules: [{ name: "Итог одной строкой", seq: 31, text: "Фрагмент правила" }] },
  });
  await rec.context("child", "compaction");
  const system = await Promise.race([
    rec.context("child"),
    new Promise((_, no) => setTimeout(() => no(new Error("context hung")), 8000)),
  ]);
  assert.match(system, /Итог одной строкой \(#31\)/, "the rule is in the satellite's context");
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

test("a child of a seated root, before it stands, loads and reads only the satellite corpus", async (t) => {
  const { skills, ref } = deliverySet();
  const { rec } = await pair(t, { stand: false, skills });
  await assert.rejects(load(rec, "child", "establish-mcp"), /establish-mcp.*writing/s);
  assert.equal(await read(rec, "child", ref("establish-mcp")), "ask", "its files keep the ask");
  await load(rec, "child", "writing");
  assert.equal(await read(rec, "child", ref("writing")), "allow", "a corpus skill's files read");
  await load(rec, "root", "establish-mcp");
  assert.equal(await read(rec, "root", ref("establish-mcp")), "allow", "the root reads any");
});

test("a child of a seated root, before it stands, cannot call a root's tool through the root's bridge", async (t) => {
  const { fake, rec } = await pair(t, { stand: false });
  const realms = () => fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  const before = realms();
  await assert.rejects(
    rec.call("iskron_realm", { action: "list" }, "child"),
    /iskron_realm.*settings.*graph,case/s,
  );
  assert.equal(realms(), before, "the call reached no bridge");
});

// #6695: a child moved alone into another folder before it stands; the root's seat is held by the
// first folder's instance. Reads find the root there (moves.ts farRoot) — so does the satellite judge.
test("a child moved into another folder before it stands is a satellite by the root seated in the first folder", async (t) => {
  const { fake, cwd } = await setup(t);
  fake.state.tools = TOOLS;
  const { skills } = deliverySet();
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-moved-"));
  const sessions = [
    { id: "root", location: { directory: cwd } },
    { id: "child", parentID: "root", location: { directory: elsewhere } },
  ];
  const env = {
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  const A = await plugin(env, { skills, location: { directory: cwd }, sessions });
  const B = await plugin(env, { skills, location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_stand") && B.tools().has("iskron_stand"), "stand tools");
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "moved-root" }, "root");
  const realms = () => fake.state.calls.filter((c) => c.name === "iskron_realm").length;
  const before = realms();
  await assert.rejects(
    B.call("iskron_realm", { action: "list" }, "child"),
    /iskron_realm.*settings.*graph,case/s,
  );
  assert.equal(realms(), before, "the call reached no bridge");
  await assert.rejects(load(B, "child", "establish-mcp"), /establish-mcp.*writing/s);
  await load(B, "child", "writing");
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
