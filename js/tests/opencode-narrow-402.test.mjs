// A narrow root in OpenCode after its balance ran out, and what it is told of graph reads (graph
// @nks/nks-dev, node #14618). The bridge opens the direct tools with its 402 answer, while the
// plugin judges the root's calls by the last list it read: a call right after the answer must not
// be refused by a list already out of date. And the shared catalog carries graph reads for the
// children's sake (#13267): the word «call them directly» is not for a root whose profile hides them.
// Built plugin + built bridge over the fake server; ISKRON_OPENCODE_PLUGIN aims it at any copy.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { rootProfileRefusal } from "../opencode/narrow-catalog.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { PAT } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_case",
  "iskron_channel",
  "iskron_oracle",
  "iskron_collab",
].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));
const READ = { realm: "@nks/nks-dev", node_id: "#1" };
const DIRECT = /вызывается напрямую/;

async function scene(t, narrow) {
  const set = (key, value) => {
    const was = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (was === undefined) delete process.env[key];
      else process.env[key] = was;
    });
  };
  set("ISKRON_DEV_ORACLE", narrow);
  set("ISKRON_BRIDGE_AUTH_DIR", mkdtempSync(join(SANDBOX, "quota-grant-")));
  const cwd = mkdtempSync(join(SANDBOX, "quota-cwd-"));
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\n");
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_collab: () => ({
        isError: true,
        content: [{ type: "text", text: "HTTP 402: usage_quota_exhausted (balance_out)" }],
      }),
      iskron_look: () => ({ content: [{ type: "text", text: "узел прочитан" }] }),
    },
  });
  t.after(() => fake.stop());
  fake.state.tools = TOOLS;
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_LANG: "ru",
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
  await until(() => rec.tools().has("iskron_look"), "the catalog with the graph reads", 8000);
  return { fake, rec };
}

/** The system words of a model request that offers `execute` and the graph reads. */
async function systemOf(rec, sessionID) {
  const req = { sessionID, system: [], messages: [], tools: { execute: {}, iskron_look: {} } };
  for (const cb of rec.hooks.context ?? []) await cb(req);
  return req.system.map((p) => p.text).join("\n");
}

test("a direct read right after the 402 answer that opened it is not refused by the list read before", async (t) => {
  const { fake, rec } = await scene(t, "collab");
  await assert.rejects(rec.call("iskron_look", READ, "root"), /скрыт профилем \(oracle,collab\)/);
  fake.state.listDelays = [1500]; // the relist the bridge's word starts is still on its way
  const said = await rec
    .call("iskron_collab", { realm: "@nks/nks-dev", what: "мои дела" }, "root")
    .then(
      (r) => JSON.stringify(r),
      (e) => String(e?.message ?? e),
    );
  assert.match(said, /iskron_orient/, "the answer names the tools it opened");
  assert.match(JSON.stringify(await rec.call("iskron_look", READ, "root")), /узел прочитан/);
});

test("a relist landing while the refusal waits is judged by, though the refresh itself brought nothing", async () => {
  let profile = "oracle,collab";
  const listed = [{ name: "iskron_oracle" }, { name: "iskron_collab" }];
  const judge = (refresh) =>
    rootProfileRefusal("iskron_look", "root", async () => null, SANDBOX, {
      profile: () => profile,
      listed,
      refresh,
    });
  assert.match(await judge(async () => {}), /скрыт профилем/);
  assert.equal(await judge(async () => void (profile = "raw")), null);
});

test("a narrow root is not told to call the graph reads directly; its child and a full root are", async (t) => {
  const { rec } = await scene(t, "collab");
  assert.doesNotMatch(await systemOf(rec, "root"), DIRECT);
  assert.match(await systemOf(rec, "child"), DIRECT);
});

test("a full root keeps the word about direct graph reads", async (t) => {
  const { rec } = await scene(t, undefined);
  assert.match(await systemOf(rec, "root"), DIRECT);
});
