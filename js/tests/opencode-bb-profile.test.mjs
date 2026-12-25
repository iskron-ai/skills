// One bb thread of OpenCode called with the narrow profile (graph @nks/nks-dev, node #14720):
// the plugin finds its launch in the registry — by the thread, before the id is written by the
// launch's worktree — and narrows the root's own bridge alone. A neighbour thread stays broad,
// the machine's catalog cache is neither read nor written, a child's satellite keeps graph,case.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const TOOLS = [
  "oracle",
  "collab",
  "stand",
  "orient",
  "look",
  "search",
  "semantic_search",
  "history",
  "add_vimarsha",
  "case",
  "channel",
  "realm",
  "me",
].map((s) => ({
  name: `iskron_${s}`,
  description: s,
  inputSchema: { type: "object" },
}));
const LOOK = { realm: "@nks/nks-dev", node_id: "#1" };

/** The plugin of thread `thread`, the registry holding one narrow launch as `run` says. */
async function scene(t, thread, run, cache) {
  const auth = mkdtempSync(join(SANDBOX, "bb-profile-"));
  const saved = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  delete process.env.ISKRON_DEV_ORACLE;
  delete process.env.ISKRON_BRIDGE_CAPABILITIES;
  process.env.ISKRON_BRIDGE_AUTH_DIR = auth;
  const { fake, cwd } = await setup(t);
  fake.state.tools = TOOLS;
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  mkdirSync(join(auth, "run"), { recursive: true });
  const row = { harness: "opencode", worktree: cwd, bb_capabilities: "oracle,collab", ...run };
  writeFileSync(
    join(auth, "run", "orchestra-runs.json"),
    run ? JSON.stringify({ runs: { one: row }, clones: {} }) : "{half",
  );
  const file = join(auth, "opencode-tools.json");
  if (cache) writeFileSync(file, cache);
  const rec = await plugin(
    {
      BB_THREAD_ID: thread,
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
  return { fake, rec, file };
}

const wide = JSON.stringify({ asked_at: 1, tools: TOOLS });

/** What a session's model request offers of the delivery, as OpenCode builds it: the code mode
 * catalog is one for all sessions, the direct tools pass the request's hook. */
async function offered(rec, sessionID, hook = "context") {
  const all = [...rec.tools().values()].filter((x) => x.name.startsWith("iskron_"));
  const direct = all.filter((x) => x.options?.codemode === false);
  const tools = { execute: {}, ...Object.fromEntries(direct.map((x) => [x.name, {}])) };
  const req = { sessionID, system: [], messages: [], tools, options: {} };
  for (const cb of rec.hooks[hook] ?? []) await cb(req);
  assert.ok(req.tools.execute, "another tool of the request stays");
  const listed = all.filter((x) => !direct.includes(x)).map((x) => x.name);
  return [...listed, ...Object.keys(req.tools).filter((n) => n !== "execute")].sort();
}
const THREE = ["iskron_collab", "iskron_oracle", "iskron_stand"];

for (const [what, run] of [
  ["by its thread", { state: "launched", bb: { thread: "thr_one" } }],
  ["before the thread id is written", { state: "preparing", bb: {} }],
  ["woken again", { state: "launched", wakes: 1, bb: { thread: "thr_one" } }],
])
  test(`the launch found ${what} narrows its root and leaves the shared cache alone`, async (t) => {
    const { fake, rec, file } = await scene(t, "thr_one", run, wide);
    // Setup waited for the server's own list: the first prompt sees no neighbour's write tool.
    assert.ok(rec.tools().has("iskron_oracle"), [...rec.tools().keys()].join());
    assert.ok(rec.tools().has("iskron_collab"));
    assert.ok(!rec.tools().has("iskron_add_vimarsha"));
    const caps = fake.state.capsHeaders;
    assert.ok(
      caps.some((h) => h.includes("oracle,collab")),
      caps.join("|"),
    );
    await until(() => rec.tools().has("iskron_look"), "the children's reads", 8000);
    await assert.rejects(rec.call("iskron_look", LOOK, "root"), /скрыт профилем \(oracle,collab\)/);
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "r" }, "root");
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "931" }, "child");
    assert.ok(await rec.call("iskron_look", LOOK, "child"), "the child reads by its satellite");
    assert.deepEqual(await offered(rec, "root"), THREE, "the root is offered its three alone");
    assert.deepEqual(await offered(rec, "root", "compaction"), THREE);
    const child = await offered(rec, "child");
    for (const s of ["look", "orient", "search", "semantic_search", "history", "case", "channel"])
      assert.ok(child.includes(`iskron_${s}`), `the child is offered ${s}`);
    assert.equal(readFileSync(file, "utf8"), wide, "the machine's cache as it was");
    assert.equal(process.env.ISKRON_DEV_ORACLE, undefined, "nothing for the thread's shell");
    assert.equal(process.env.ISKRON_BRIDGE_CAPABILITIES, undefined);
  });

test("the plugin loaded again after the launch's row ended stays narrow", async (t) => {
  const live = { state: "launched", bb: { thread: "thr_again" } };
  await (await scene(t, "thr_again", live)).rec.stop();
  const { rec } = await scene(t, "thr_again", { ...live, state: "ended" });
  await until(() => rec.tools().has("iskron_oracle"), "the server's list");
  assert.deepEqual(await offered(rec, "root"), THREE);
});

test("an unreadable registry is said aloud and leaves the thread its tools", async (t) => {
  const { rec } = await scene(t, "thr_unread", null);
  await until(() => rec.tools().has("iskron_add_vimarsha"), "the server's list");
  assert.match(rec.said(), /orchestra-runs\.json/);
});

test("a neighbour thread in the same tree stays broad and keeps its cache", async (t) => {
  const { rec, file } = await scene(t, "thr_other", {
    state: "launched",
    bb: { thread: "thr_one" },
  });
  await until(() => rec.tools().has("iskron_add_vimarsha"), "the server's list");
  assert.ok(rec.tools().has("iskron_oracle"));
  assert.ok(await rec.call("iskron_look", LOOK, "root"));
  const names = await offered(rec, "root");
  for (const t of TOOLS) assert.ok(names.includes(t.name), `${t.name} is offered as before`);
  assert.equal(rec.tools().get("iskron_case").options?.codemode, undefined);
  await until(() => existsSync(file), "the cache");
});
