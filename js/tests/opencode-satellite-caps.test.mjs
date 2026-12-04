// A satellite session under graph,case in one OpenCode instance with its root (graph @nks/nks-dev,
// #12111, #12113, #12115): what the root has and the satellite has not must not leak either way.
// The narrowing of skills and settings tools is agent configuration (subagents.ts); the bridge side
// keeps the rest. Built plugin + built bridge over the fake server; ISKRON_OPENCODE_PLUGIN aims it
// at any copy.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { SETTINGS_PERMISSION, SETTINGS_SKILLS } from "../delivery/index.ts";
import { AGENTS, plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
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

/**
 * One scenario's fake and its own grant dir — shared by the scenario's instances, not by the
 * next scenario: a later probe does not wait on an earlier one's closed sockets and markers.
 */
async function scene(t) {
  const was = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = mkdtempSync(join(SANDBOX, "caps-grant-"));
  t.after(() => (process.env.ISKRON_BRIDGE_AUTH_DIR = was));
  return setup(t);
}

/** This process's own bridge children (pids): a parallel test file's bridges are never touched. */
function ownBridges() {
  try {
    return execFileSync("pgrep", ["-P", String(process.pid), "-f", REAL_BRIDGE], {
      encoding: "utf8",
    })
      .split(/\s+/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** A root seated and its child stood as a satellite, both through the real bridge. */
async function pair(t, { stand = true } = {}) {
  const { fake, cwd } = await scene(t);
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

/** OpenCode's judgement of an agent's rules as observed on 2.4.3: the last matching rule wins. */
function effect(agent, action, resource) {
  const esc = (x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const glob = (p, s) => new RegExp(`^${p.split("*").map(esc).join(".*")}$`).test(s);
  let got = null;
  for (const r of agent.permissions ?? [])
    if (glob(r.action, action) && glob(r.resource, resource)) got = r.effect;
  return got;
}

test("a subagent-mode agent is denied the delivery's settings skills and the settings tools, not the user's own skills; primary and all agents get only an allow on the settings action", async (t) => {
  const { rec } = await pair(t, { stand: false });
  const agents = rec.agents();
  for (const id of ["general", "explore"]) {
    const a = agents.get(id);
    assert.equal(effect(a, "skill", "establish-mcp"), "deny", `${id}: establish-mcp`);
    assert.equal(effect(a, "skill", "minding"), "deny", `${id}: minding`);
    assert.equal(effect(a, "skill", "writing"), "allow", `${id}: writing`);
    assert.equal(effect(a, "skill", "architect"), "allow", `${id}: architect`);
    assert.equal(effect(a, "skill", "my-own-skill"), "allow", `${id}: the user's own skill`);
    assert.equal(effect(a, SETTINGS_PERMISSION, "iskron_realm"), "deny", `${id}: settings`);
    assert.equal(effect(a, "read", "x"), "allow", `${id}: its other rules stand`);
  }
  const before = (id) => AGENTS.find((a) => a.id === id).permissions;
  const allow = { action: SETTINGS_PERMISSION, resource: "*", effect: "allow" };
  for (const id of ["build", "plan", "ally"])
    assert.deepEqual(agents.get(id).permissions, [...before(id), allow], `${id}: one rule added`);
  for (const id of ["general", "explore"]) {
    const added = agents.get(id).permissions.slice(before(id).length);
    assert.deepEqual(before(id), agents.get(id).permissions.slice(0, before(id).length), id);
    assert.deepEqual(
      added,
      [
        ...SETTINGS_SKILLS.map((s) => ({ action: "skill", resource: s, effect: "deny" })),
        { action: SETTINGS_PERMISSION, resource: "*", effect: "deny" },
      ],
      `${id}: the subagent rules as before`,
    );
  }
  for (const s of SETTINGS)
    assert.equal(rec.tools().get(s)?.options?.permission, SETTINGS_PERMISSION, `${s} names it`);
  assert.equal(rec.tools().get("iskron_orient")?.options?.permission, undefined, "graph unnamed");
});

test("the user's own agent rules are never taken out, and ours are laid once across reloads", async (t) => {
  const mine = { action: "skill", resource: "minding", effect: "deny" };
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") },
    {
      agentOpts: {
        persist: true,
        userRules: {
          build: [{ action: "skill", resource: "minding", effect: "allow" }, mine],
          general: [mine],
        },
      },
    },
  );
  t.after(() => rec.stop());
  await rec.ctx.agent.reload();
  await rec.ctx.agent.reload();
  const agents = rec.agents();
  assert.equal(effect(agents.get("build"), "skill", "minding"), "deny", "the user's deny stands");
  assert.ok(
    agents.get("build").permissions.some((r) => JSON.stringify(r) === JSON.stringify(mine)),
    "build keeps the user's rule",
  );
  assert.ok(
    agents.get("general").permissions.filter((r) => JSON.stringify(r) === JSON.stringify(mine))
      .length >= 1,
    "general keeps the user's rule",
  );
  const count = (id, r) =>
    agents.get(id).permissions.filter((x) => JSON.stringify(x) === JSON.stringify(r)).length;
  const settingsDeny = { action: SETTINGS_PERMISSION, resource: "*", effect: "deny" };
  const settingsAllow = { action: SETTINGS_PERMISSION, resource: "*", effect: "allow" };
  assert.equal(count("general", settingsDeny), 1, "subagent rules laid once");
  assert.equal(count("build", settingsAllow), 1, "the root's rule laid once");
});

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

test("a satellite's list_changed is not lost: the catalog is relisted by the root's bridge while only the child is active", async (t) => {
  const { fake, rec } = await pair(t);
  const fresh = { name: "iskron_fresh", description: "fresh", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only the child hears it
  await until(() => rec.tools().has("iskron_fresh"), "the relisted catalog", 8000);
  for (const s of SETTINGS) assert.ok(rec.tools().has(s), `${s} kept`);
});

test("two changes heard only by a satellite both reach the catalog", async (t) => {
  const { fake, rec } = await pair(t);
  const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
  for (const name of ["iskron_first", "iskron_second"]) {
    fake.state.tools = [...fake.state.tools, tool(name)];
    await fake.control({ list_changed: true });
    await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only the child hears it
    await until(() => rec.tools().has(name), `${name} in the catalog`, 8000);
  }
});

// #6695: the child moved to another folder; its root is seated by the first folder's instance, and
// the second instance has no root slot and no spare left. The change still reaches the catalog: the
// root's bridge is found across instances, as the child's reads find it.
test("a moved satellite's list_changed relists by its root's bridge in the other instance", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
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
    ISKRON_BRIDGE_IDLE_MS: "800", // the idle spare goes soon
    ISKRON_BRIDGE_REAP_MS: "100",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_stand") && B.tools().has("iskron_stand"), "tools");
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "moved-root" }, "root");
  await B.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  assert.ok(fake.state.capsHeaders.includes("graph,case"), "the child stood as a satellite in B");
  await new Promise((r) => setTimeout(r, 1500)); // B's spare is reaped
  const fresh = { name: "iskron_moved", description: "moved", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only the child hears it
  await until(() => B.tools().has("iskron_moved"), "the new tool in B's catalog", 8000);
  // A's root bridge answered that list and its session's mark is cleared: A's catalog gets it too.
  await until(() => A.tools().has("iskron_moved"), "the new tool in A's catalog", 8000);
});

// A moved satellite hears list_changed while its root's bridge is down and no spare stands: the
// change stays pending in the satellite's instance. The root back, the next calls relist by it —
// both instances' catalogs get the new tool.
test("a moved satellite's change heard while the root is down reaches both catalogs once the root is back", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-down-"));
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
    ISKRON_BRIDGE_IDLE_MS: "800",
    ISKRON_BRIDGE_REAP_MS: "100",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_stand") && B.tools().has("iskron_stand"), "tools");
  await new Promise((r) => setTimeout(r, 1500)); // both spares are reaped
  const before = new Set(ownBridges());
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "down-root" }, "root");
  const rootPids = ownBridges().filter((p) => !before.has(p));
  assert.ok(rootPids.length > 0, "the root's bridge is seen");
  await B.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  await new Promise((r) => setTimeout(r, 1500)); // B's spare is reaped
  for (const p of rootPids) process.kill(Number(p), "SIGKILL"); // the root's bridge is down
  await new Promise((r) => setTimeout(r, 500));
  const fresh = { name: "iskron_down", description: "down", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only the child hears it
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!B.tools().has("iskron_down"), "no full bridge: the change waits");
  // The root is back: its calls come through a new bridge.
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "root").catch(() => {});
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "child");
  await until(() => B.tools().has("iskron_down"), "the new tool in B's catalog", 8000);
  await until(() => A.tools().has("iskron_down"), "the new tool in A's catalog", 8000);
});

// A's satellite hears the change while A's root bridge is down and no spare stands: A keeps it
// pending. B starts later on the same grant: its first list carries the new tool — A gets it too.
test("a pending change in A is settled by B's first list", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-first-"));
  const sessions = [
    { id: "root", location: { directory: cwd } },
    { id: "child", parentID: "root", location: { directory: cwd } },
  ];
  const env = {
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_IDLE_MS: "800",
    ISKRON_BRIDGE_REAP_MS: "100",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  t.after(() => A.stop());
  await until(() => A.tools().has("iskron_stand"), "tools");
  await new Promise((r) => setTimeout(r, 1500)); // A's spare is reaped
  const before = new Set(ownBridges());
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "first-root" }, "root");
  const rootPids = ownBridges().filter((p) => !before.has(p));
  assert.ok(rootPids.length > 0, "the root's bridge is seen");
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  await new Promise((r) => setTimeout(r, 1500)); // a spare raised meanwhile is reaped
  for (const p of rootPids) process.kill(Number(p), "SIGKILL"); // A's root bridge is down
  await new Promise((r) => setTimeout(r, 500));
  const fresh = { name: "iskron_first", description: "first", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // A's satellite hears it
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!A.tools().has("iskron_first"), "no full bridge in A: the change waits");
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(() => B.stop());
  await until(() => B.tools().has("iskron_first"), "B's first list", 8000);
  await until(() => A.tools().has("iskron_first"), "the new tool in A's catalog", 8000);
});

// The owner instance publishes a list fetched through its bridge by another instance through its
// own queue: a failed reload there leaves that instance pending, and its next call publishes.
test("the owner instance's failed publish is retried by its own next call", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-owner-"));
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
    ISKRON_BRIDGE_IDLE_MS: "800",
    ISKRON_BRIDGE_REAP_MS: "100",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_stand") && B.tools().has("iskron_stand"), "tools");
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "owner-root" }, "root");
  await B.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  await new Promise((r) => setTimeout(r, 1500)); // B's spare is reaped
  const reload = A.ctx.tool.reload;
  let fail = true;
  A.ctx.tool.reload = async () => {
    if (fail) {
      fail = false;
      throw new Error("A's reload refused");
    }
    return reload();
  };
  const fresh = { name: "iskron_owner", description: "o", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only B's child hears it
  await until(() => B.tools().has("iskron_owner"), "B's catalog", 8000);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!fail, "A's publish was tried and refused");
  assert.ok(!A.tools().has("iskron_owner"), "A not published yet");
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "root"); // A's own next call
  await until(() => A.tools().has("iskron_owner"), "A's retried publish", 8000);
});

// Two publishes into A's catalog overlap: an older list handed over from B's relist (through A's
// bridge) is still reloading when A's own relist brings a newer one; the older reload then fails.
// Publication is one queue per instance and a restore never covers a newer list: A stays new.
test("an older publish whose reload fails after a newer one does not undo it", async (t) => {
  const { fake, cwd } = await scene(t);
  const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
  fake.state.tools = TOOLS;
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-overlap-"));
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
    ISKRON_BRIDGE_IDLE_MS: "800",
    ISKRON_BRIDGE_REAP_MS: "100",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_stand") && B.tools().has("iskron_stand"), "tools");
  await A.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "ovl-root" }, "root");
  await B.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  await new Promise((r) => setTimeout(r, 1500)); // B's spare is reaped
  const reload = A.ctx.tool.reload;
  let started = false;
  A.ctx.tool.reload = async () => {
    if (!started) {
      started = true;
      await new Promise((r) => setTimeout(r, 800)); // the old list's reload: slow, then refused
      throw new Error("old reload refused");
    }
    return reload();
  };
  fake.state.tools = [...TOOLS, tool("iskron_old")];
  await fake.control({ list_changed: true });
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // B relists through A's bridge
  await until(() => started, "A's publish of the old list under way", 8000);
  fake.state.tools = [...TOOLS, tool("iskron_new")];
  await fake.control({ list_changed: true });
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "root"); // A relists: the new list
  await until(() => A.tools().has("iskron_new"), "A's new catalog", 8000);
  await new Promise((r) => setTimeout(r, 1200)); // past the old reload's refusal
  await A.ctx.tool.reload(); // the catalog as A's state holds it now
  assert.ok(A.tools().has("iskron_new"), "A's catalog stays new");
  assert.ok(!A.tools().has("iskron_old"), "the old list did not land");
});

// A changed list is committed only once the catalog's reload published it: a failed reload keeps
// the change, and the next full-bridge call publishes it.
test("a relist whose reload rejects once is published by the next call", async (t) => {
  const { fake, rec } = await pair(t);
  const fresh = { name: "iskron_published", description: "p", inputSchema: { type: "object" } };
  const reload = rec.ctx.tool.reload;
  let fail = true;
  rec.ctx.tool.reload = async () => {
    if (fail) {
      fail = false;
      throw new Error("reload refused");
    }
    return reload();
  };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!fail, "the reload was tried and refused");
  assert.ok(!rec.tools().has("iskron_published"), "not published yet");
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await until(() => rec.tools().has("iskron_published"), "the published catalog", 8000);
});

// A change heard by a satellite while no full bridge stands (the root's bridge down, the spare gone)
// is kept pending and relisted by the next full bridge a call goes through.
test("a satellite's list_changed while the root's bridge is down reaches the catalog once it is back", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_IDLE_MS: "800", // the idle spare goes soon
      ISKRON_BRIDGE_REAP_MS: "100",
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
    { realm: "@nks/nks-dev", karta: "931", name: "down-root" },
    "root",
  );
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  await new Promise((r) => setTimeout(r, 1500)); // the spare is reaped
  // The root's bridge goes down: the one bridge of this process not started as a satellite.
  const kids = execFileSync("pgrep", ["-P", String(process.pid)], { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean);
  const args = (pid) => execFileSync("ps", ["-o", "args=", "-p", pid], { encoding: "utf8" });
  const roots = kids.filter(
    (pid) => /iskron\.mjs/.test(args(pid)) && !/--satellite/.test(args(pid)),
  );
  assert.equal(roots.length, 1, `one root bridge: ${kids.map(args).join("\n")}`);
  process.kill(Number(roots[0]), "SIGKILL");
  await new Promise((r) => setTimeout(r, 500));
  const fresh = { name: "iskron_later", description: "later", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "child"); // only the child hears it
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!rec.tools().has("iskron_later"), "no full bridge yet — the change waits");
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root").catch(() => {}); // the root's bridge is back
  await until(() => rec.tools().has("iskron_later"), "the kept change in the catalog", 8000);
});

// Two changes, the first one's list answering last: relists go one at a time, so the older answer
// never lands after the newer one.
test("two relists in a row: the older list answering last does not overwrite the newer catalog", async (t) => {
  const { fake, rec } = await pair(t);
  const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
  fake.state.tools = [...TOOLS, tool("iskron_old")];
  fake.state.listDelays = [1500]; // the first relist's list ("old") answers late
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await new Promise((r) => setTimeout(r, 200)); // the "old" list is asked, its answer held
  fake.state.tools = [...TOOLS, tool("iskron_new")];
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await until(() => rec.tools().has("iskron_new"), "the new catalog", 8000);
  await new Promise((r) => setTimeout(r, 2000)); // past the late "old" answer
  assert.ok(rec.tools().has("iskron_new"), "the catalog ends new");
  assert.ok(!rec.tools().has("iskron_old"), "the old answer did not land last");
});

// The catalog's disk cache is shared by the grant's instances: a list asked earlier, answering
// last in one instance, is not written over the newer list another instance asked later.
test("two instances: an older list answering last does not overwrite the newer one on disk", async (t) => {
  const { fake, cwd } = await scene(t);
  const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
  fake.state.tools = TOOLS;
  const elsewhere = mkdtempSync(join(SANDBOX, "caps-disk-"));
  const sessions = [
    { id: "rootA", location: { directory: cwd } },
    { id: "rootB", location: { directory: elsewhere } },
  ];
  const env = {
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  const A = await plugin(env, { location: { directory: cwd }, sessions });
  const B = await plugin(env, { location: { directory: elsewhere }, sessions });
  t.after(async () => (await B.stop(), await A.stop()));
  await until(() => A.tools().has("iskron_orient") && B.tools().has("iskron_orient"), "tools");
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "rootA");
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "rootB");
  const cache = join(process.env.ISKRON_BRIDGE_AUTH_DIR, "opencode-tools.json");
  fake.state.tools = [...TOOLS, tool("iskron_old")];
  fake.state.listDelays = [1500]; // A asks first; its "old" answer comes last
  await fake.control({ list_changed: true });
  await A.call("iskron_orient", { realm: "@nks/nks-dev" }, "rootA");
  await new Promise((r) => setTimeout(r, 200));
  fake.state.tools = [...TOOLS, tool("iskron_new")];
  await B.call("iskron_orient", { realm: "@nks/nks-dev" }, "rootB"); // B hears the same change later
  await until(() => B.tools().has("iskron_new"), "B's new catalog", 8000);
  await new Promise((r) => setTimeout(r, 2000)); // past A's late answer
  const disk = readFileSync(cache, "utf8");
  assert.match(disk, /iskron_new/, "the disk keeps B's newer list");
  assert.doesNotMatch(disk, /iskron_old/, "A's older answer did not land on disk");
});

// Every write of the catalog goes through one choke point: the first list, answering after a relist
// asked later, does not replace the newer catalog.
// The first catalog's publish fails (reload rejects once) with no cache: no call can come through an
// empty catalog, so the first-list loop retries the publish on its own until it lands.
test("a first publish refused once, no cache: the first-list loop retries it", async (t) => {
  const { fake, cwd } = await scene(t);
  fake.state.tools = TOOLS;
  rmSync(join(process.env.ISKRON_BRIDGE_AUTH_DIR, "opencode-tools.json"), { force: true });
  let refused = false;
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_MCP_AUTH_POLL_MS: "200",
    },
    {
      location: { directory: cwd },
      sessions: [{ id: "root", location: { directory: cwd } }],
      beforeSetup: (r) => {
        const reload = r.ctx.tool.reload;
        r.ctx.tool.reload = async () => {
          if (!refused) {
            refused = true;
            throw new Error("first reload refused");
          }
          return reload();
        };
      },
    },
  );
  t.after(() => rec.stop());
  await until(() => refused, "the first publish tried and refused", 8000);
  await until(() => rec.tools().has("iskron_orient"), "the first catalog on retry", 8000);
});

test("a delayed first list after a fresh relist: the catalog stays new", async (t) => {
  const { fake, cwd } = await scene(t);
  const tool = (name) => ({ name, description: name, inputSchema: { type: "object" } });
  fake.state.tools = [...TOOLS, tool("iskron_old")];
  fake.state.listDelays = [2500]; // the first list ("old") answers late
  // A cached catalog: setup does not wait for the first list.
  const cache = join(process.env.ISKRON_BRIDGE_AUTH_DIR, "opencode-tools.json");
  mkdirSync(dirname(cache), { recursive: true });
  writeFileSync(cache, JSON.stringify(TOOLS));
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    { location: { directory: cwd }, sessions: [{ id: "root", location: { directory: cwd } }] },
  );
  t.after(() => rec.stop());
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await new Promise((r) => setTimeout(r, 300)); // the first list is asked, its answer held
  fake.state.tools = [...TOOLS, tool("iskron_new")];
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await until(() => rec.tools().has("iskron_new"), "the relisted catalog", 8000);
  await new Promise((r) => setTimeout(r, 3000)); // past the late first list
  assert.ok(rec.tools().has("iskron_new"), "the catalog stays new");
  assert.ok(!rec.tools().has("iskron_old"), "the older first list did not land");
});

// A relist the full bridge refused keeps the change pending: the next full-bridge call retries.
test("a root relist refused once is retried by the next root call", async (t) => {
  const { fake, rec } = await pair(t);
  const fresh = { name: "iskron_retried", description: "retried", inputSchema: { type: "object" } };
  fake.state.tools = [...TOOLS, fresh];
  fake.state.listError = true; // the relist's tools/list is refused
  await fake.control({ list_changed: true });
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!rec.tools().has("iskron_retried"), "refused — the change waits");
  fake.state.listError = false;
  await rec.call("iskron_orient", { realm: "@nks/nks-dev" }, "root");
  await until(() => rec.tools().has("iskron_retried"), "the retried relist", 8000);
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
