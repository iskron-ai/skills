// A narrow mediator root and its children (graph @nks/nks-dev, node #13267): the plugin's
// one shared catalog comes from the root bridge's narrow list, so a child with its own
// satellite bridge (the server's graph,case) saw only iskron_stand. Every narrow landing
// merges a satellite listing under the root's entries; the root session's own profile —
// never the shared catalog — refuses the root's calls before any bridge; a child without
// its own satellite is refused the same way instead of falling to the root's bridge; the
// hidden-skill guard is the root's alone. Built plugin + built bridge over the fake server;
// ISKRON_OPENCODE_PLUGIN aims it at any copy.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { delay, plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const READ = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
];
const TOOLS = [
  "iskron_stand",
  ...READ,
  "iskron_add_vimarsha",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_me",
].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));

/** This process's own bridge children (pids), with their command lines. */
function ownBridges() {
  try {
    return execFileSync("pgrep", ["-P", String(process.pid), "-f", REAL_BRIDGE], {
      encoding: "utf8",
    })
      .split(/\s+/)
      .filter(Boolean)
      .map((pid) => execFileSync("ps", ["-o", "args=", "-p", pid], { encoding: "utf8" }));
  } catch {
    return [];
  }
}

/**
 * One scenario's own grant dir and narrow switch. The dev switch narrows the ROOT bridge
 * alone: a satellite's `--satellite` skips the dev fallback, so children stay graph,case.
 * `beforeLoad` — a hand on the fake before the plugin loads.
 */
async function scene(t, narrow, beforeLoad) {
  const wasDev = process.env.ISKRON_DEV_ORACLE;
  if (narrow) process.env.ISKRON_DEV_ORACLE = narrow;
  else delete process.env.ISKRON_DEV_ORACLE;
  t.after(() => {
    if (wasDev === undefined) delete process.env.ISKRON_DEV_ORACLE;
    else process.env.ISKRON_DEV_ORACLE = wasDev;
  });
  const wasAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = mkdtempSync(join(SANDBOX, "narrow-grant-"));
  t.after(() => (process.env.ISKRON_BRIDGE_AUTH_DIR = wasAuth));
  const { fake, cwd } = await setup(t);
  fake.state.tools = TOOLS;
  // The cover the rites' hidden-skill guard needs (a plain binding, as in the field).
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  beforeLoad?.(fake);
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
  return { fake, rec, cwd };
}

/** The skill tool's execute.before hooks, as OpenCode runs them for a session. */
async function loadSkill(rec, sessionID, id) {
  const call = {
    tool: "skill",
    sessionID,
    agent: "build",
    messageID: "m",
    id: `n-${id}`,
    input: { id },
  };
  for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(call);
}

// The narrow root's catalog: the satellite's reads and the case pair merged under the root's
// own profile; the root's own call outside it is refused before any bridge, with the bridge's
// narrow wording — and its oracle keeps its own path.
test("a narrow root's catalog carries the satellite set; the root's own call outside it is refused before any bridge, oracle untouched", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await until(
    () => rec.tools().has("iskron_oracle") && rec.tools().has("iskron_collab"),
    "the root's profile",
  );
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  for (const name of READ) assert.ok(rec.tools().has(name), `${name} merged in`);
  assert.ok(rec.tools().has("iskron_case"), "the case tool merged in");
  assert.ok(rec.tools().has("iskron_channel"), "the channel tool merged in");
  assert.ok(!rec.tools().has("iskron_add_vimarsha"), "a write tool stays hidden");
  assert.ok(!rec.tools().has("iskron_realm"), "a settings tool stays hidden");
  const before = fake.state.calls.length;
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root"),
    /скрыт профилем \(oracle,collab\)/,
    "the root's own read is refused with the bridge's narrow word",
  );
  await assert.rejects(
    rec.call("iskron_case", { realm: "@nks/nks-dev", action: "at" }, "root"),
    /скрыт профилем/,
    "the merged case tool is not the root's either",
  );
  assert.equal(
    fake.state.calls.length,
    before,
    "no call reached the server — refused before any bridge",
  );
  // The oracle keeps its own path: its refusal, when one comes, is the oracle's, not the profile's.
  await assert.rejects(
    rec.call(
      "iskron_oracle",
      { realm: "@nks/nks-dev", what: "карта", why: "проба", provenance: "проба" },
      "root",
    ),
    (err) => !/скрыт профилем/.test(String(err?.message ?? err)),
    "the oracle call fails for the oracle's own reason",
  );
});

// The child with its own satellite: its read reaches the server — only a satellite bridge
// could serve it, the root's would refuse the call before the server — and its door skill
// load is not fenced, while the root's still is.
test("a stood child reads the graph by its own satellite bridge and loads a door skill unfenced", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "narrow-root" },
    "root",
  );
  const sats = fake.state.capsHeaders.filter((h) => h === "graph,case").length;
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  assert.ok(
    fake.state.capsHeaders.filter((h) => h === "graph,case").length > sats,
    "the child's bridge came up as a satellite (graph,case)",
  );
  const before = fake.state.calls.filter((c) => c.name === "iskron_look").length;
  const out = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child");
  assert.ok(out, "the child's read answers");
  assert.equal(
    fake.state.calls.filter((c) => c.name === "iskron_look").length,
    before + 1,
    "one read reached the server — by the child's own bridge; the root's would refuse it before the server",
  );
  await assert.rejects(
    loadSkill(rec, "root", "writing"),
    /узкий режим|narrow mode/i,
    "the root is fenced",
  );
  await loadSkill(rec, "child", "writing"); // a child session is not the narrow main session
  await loadSkill(rec, "child", "iskron"); // the door itself too
});

// The child without its own satellite: the same refusal, never a fall-through to the root's
// bridge; standing is what opens its own.
test("a child without its own satellite is refused the narrow word and never sent by the root's bridge; standing opens its own", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "slot-root" },
    "root",
  );
  const before = fake.state.calls.length;
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child"),
    /скрыт профилем \(oracle,collab\)/,
    "no satellite of its own — the same refusal as the root's",
  );
  assert.equal(fake.state.calls.length, before, "no call reached the server");
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  const out = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child");
  assert.ok(out, "having stood, the child reads");
  assert.ok(
    fake.state.calls.some((c) => c.name === "iskron_look"),
    "its read reached the server",
  );
});

// A full root is unchanged: no satellite listing for its landing, the catalog stays the
// server's, its own read goes through, and only the child's satellite bridge is raised.
test("a full root is unchanged: no listing bridge, the catalog the server's, the root's own read goes through", async (t) => {
  const { rec } = await scene(t, null);
  await until(() => rec.tools().has("iskron_look"), "the server's list");
  for (const s of ["iskron_realm", "iskron_me"]) assert.ok(rec.tools().has(s), `${s} kept`);
  assert.ok(!rec.tools().has("iskron_oracle"), "no oracle profile, no oracle tool");
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "full-root" },
    "root",
  );
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  const out = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root");
  assert.ok(out, "the root reads directly");
  const sats = ownBridges().filter((args) => /--satellite/.test(args));
  assert.equal(sats.length, 1, "only the child's satellite — no listing bridge for a full root");
});

// A capability pin in the plugin's environment narrows the ROOT bridge alone: the catalogue
// bridge and a child's own satellite must still open graph,case — the pin must not ride their
// inheritance (#13267).
test("a pinned environment narrows the root alone: satellites still open graph,case", async (t) => {
  const was = process.env.ISKRON_BRIDGE_CAPABILITIES;
  process.env.ISKRON_BRIDGE_CAPABILITIES = "oracle,collab";
  t.after(() => {
    if (was === undefined) delete process.env.ISKRON_BRIDGE_CAPABILITIES;
    else process.env.ISKRON_BRIDGE_CAPABILITIES = was;
  });
  const { fake, rec } = await scene(t, null);
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "pin-root" }, "root");
  const sats = fake.state.capsHeaders.filter((h) => h === "graph,case").length;
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  assert.ok(
    fake.state.capsHeaders.filter((h) => h === "graph,case").length > sats,
    "the child's bridge came up as a satellite (graph,case)",
  );
  const out = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child");
  assert.ok(out, "the child reads by its own satellite");
  assert.ok(
    fake.state.calls.some((c) => c.name === "iskron_look"),
    "its read reached the server",
  );
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root"),
    /скрыт профилем \(oracle,collab\)/,
    "the root itself stays pinned and narrow",
  );
});

// A hung catalogue bridge must not hold the root's own tools: the narrow list publishes at
// once — the cold window (#8742) never waits on the satellite listing — and the merge rides
// behind it, landing when (if) the listing answers.
test("a hanging catalogue bridge delays no root tool: the cold window gets the root's list at once", async (t) => {
  const { rec } = await scene(t, "collab", (fake) => {
    // Hold every satellite's opening (X-Capabilities exactly graph,case) but the root's own
    // fallback try, which follows its refused wider set: the catalogue bridge's listing
    // never answers.
    fake.state.requestHook = (req, _res, u) => {
      if (u.pathname !== "/mcp" || req.method !== "POST") return false;
      if (req.headers["x-capabilities"] !== "graph,case") return false;
      const history = fake.state.capsHeaders;
      return history[history.length - 1] !== "graph,case,oracle,collab";
    };
  });
  assert.ok(
    rec.tools().has("iskron_stand"),
    "iskron_stand is published — the cold window did not wait",
  );
  assert.ok(rec.tools().has("iskron_oracle"), "the profile's own tools too");
  assert.ok(rec.tools().has("iskron_collab"), "collab too");
  assert.ok(!rec.tools().has("iskron_look"), "the merge still rides behind the hung listing");
});

// The root's launcher's revoke under a narrow profile: the call is outside the root's own
// set, so it is refused before ANY side effect — no seat released, no end event, nothing on
// the server (#13267).
test("the root's revoke under a narrow profile is refused before any side effect", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "revoke-root" },
    "root",
  );
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  const seat = [...fake.state.places.keys()].find((k) => k.endsWith(".sub-1"));
  assert.ok(seat, "the child's satellite seat is on the board");
  const ends = fake.state.endEvents.length;
  await assert.rejects(
    rec.call(
      "iskron_channel",
      { realm: "@nks/nks-dev", action: "revoke", standing: "@tester:revoke-root.sub-1" },
      "root",
    ),
    /скрыт профилем \(oracle,collab\)/,
    "the revoke is refused with the narrow word, not answered with a release",
  );
  assert.equal(fake.state.endEvents.length, ends, "no end event was made");
  assert.ok(fake.state.places.has(seat), "the child's seat stays on the board");
  assert.ok(
    !fake.state.calls.some((c) => c.arguments?.action === "revoke"),
    "no revoke reached the server",
  );
});

// A warm relist under a narrow root: the immediate re-publish of the root's own list must
// carry the grant's last known satellite set — a child that already reads through the
// merged tools does not lose them while the new satellite listing answers (or never
// answers, as here: only the new catalogue bridge's opening is held) (#13267).
test("a warm relist keeps the merged reads: the last known satellite set rides the immediate publish", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await until(() => rec.tools().has("iskron_look"), "the merged catalog", 8000);
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "warm-root" },
    "root",
  );
  await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
  const read = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child");
  assert.ok(read, "the child reads through the merged catalog");
  // Hold every NEW satellite opening — the warm relist's catalogue bridge never answers;
  // the root's bridge relists fine (its tools/list carries no capability header).
  fake.state.requestHook = (req, _res, u) => {
    if (u.pathname !== "/mcp" || req.method !== "POST") return false;
    if (req.headers["x-capabilities"] !== "graph,case") return false;
    const history = fake.state.capsHeaders;
    return history[history.length - 1] !== "graph,case,oracle,collab";
  };
  const lists = () => fake.state.mcpRequests.filter((r) => r.msg?.method === "tools/list").length;
  const before = lists();
  await fake.control({ list_changed: true });
  await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "child"); // the child's bridge hears it
  await until(() => lists() > before, "the root's bridge relisted", 8000);
  await delay(400); // the immediate publish and its reload; the held listing cannot merge
  assert.ok(rec.tools().has("iskron_look"), "the child's read tool stays registered");
  assert.ok(rec.tools().has("iskron_orient"), "the whole satellite set stays");
});
