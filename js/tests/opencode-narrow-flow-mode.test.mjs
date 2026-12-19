// Built OpenCode plugin + built bridge integration probes for flow_mode=mediated (oracle+collab)
// (#12993, #13003, #13172, #13046):
//   1. Live flow_mode switches (mediated -> classic -> mediated) never lock out both raw tools
//      and oracle/collab simultaneously in OpenCode (rootProfileRefusal, oracle-guard, and rites
//      all follow the root bridge's relisted profile).
//   2. OpenCode compaction + context hooks in narrow flow_mode=mediated instruct loading
//      oracle/work/collab and re-verifying via iskron_oracle/iskron_collab — never demanding
//      raw iskron + recall.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { writeServerFlowMode } from "../shared/flow-mode.ts";
import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const TOOLS = [
  "iskron_stand",
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_add_vimarsha",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_me",
].map((name) => ({ name, description: name, inputSchema: { type: "object" } }));

async function runHook(rec, hook, sessionID) {
  const req = { sessionID, system: [], messages: [], tools: {}, options: {} };
  for (const cb of rec.hooks[hook] ?? []) await cb(req);
  return req.system.map((p) => p.text).join("\n");
}

async function runSkillBefore(rec, sessionID, id) {
  const call = {
    tool: "skill",
    sessionID,
    agent: "build",
    messageID: "m",
    id: `sk-${id}-${Date.now()}`,
    input: { id },
  };
  for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(call);
}

test("OpenCode live flow_mode switch mediated -> classic -> mediated keeps callable tools and updates rites + compaction", async (t) => {
  const wasAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const wasDev = process.env.ISKRON_DEV_ORACLE;
  const wasCaps = process.env.ISKRON_BRIDGE_CAPABILITIES;
  const authDir = mkdtempSync(join(SANDBOX, "oc-flow-"));
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  delete process.env.ISKRON_DEV_ORACLE;
  delete process.env.ISKRON_BRIDGE_CAPABILITIES;
  t.after(() => {
    if (wasAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = wasAuth;
    if (wasDev === undefined) delete process.env.ISKRON_DEV_ORACLE;
    else process.env.ISKRON_DEV_ORACLE = wasDev;
    if (wasCaps === undefined) delete process.env.ISKRON_BRIDGE_CAPABILITIES;
    else process.env.ISKRON_BRIDGE_CAPABILITIES = wasCaps;
  });

  const { fake, cwd } = await setup(t);
  fake.state.tools = TOOLS;
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  writeServerFlowMode(authDir, "mediated", fake.mcpUrl);

  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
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

  // 1. Starts in mediated: root prompt latches oracle,collab; catalog has oracle, collab + merged reads.
  await until(
    () =>
      rec.tools().has("iskron_oracle") &&
      rec.tools().has("iskron_collab") &&
      rec.tools().has("iskron_look"),
    "narrow + satellite merged catalog",
    8000,
  );
  await rec.prompt("root", "начинаем работу");
  await rec.call(
    "iskron_stand",
    { realm: "@nks/nks-dev", karta: "931", name: "oc-flow-root" },
    "root",
  );
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root"),
    /скрыт профилем/,
    "root cannot call raw iskron_look while mediated",
  );
  await assert.rejects(
    runSkillBefore(rec, "root", "writing"),
    /узкий режим|narrow mode/i,
    "root skill(writing) fenced while mediated",
  );

  // 2. Compaction in mediated mode MUST NOT demand iskron / recall; it must name oracle/work/collab.
  const narrowOrder = await runHook(rec, "compaction", "root");
  assert.match(narrowOrder, /oracle/i, `compaction order must mention oracle: ${narrowOrder}`);
  assert.match(narrowOrder, /collab/i, `compaction order must mention collab: ${narrowOrder}`);
  assert.doesNotMatch(
    narrowOrder,
    /загрузить iskron|reread the door/i,
    `narrow compaction order must not demand iskron door: ${narrowOrder}`,
  );
  const narrowBack = await runHook(rec, "context", "root");
  assert.match(narrowBack, /oracle/i, `post-compaction context must mention oracle: ${narrowBack}`);
  assert.match(narrowBack, /collab/i, `post-compaction context must mention collab: ${narrowBack}`);
  assert.doesNotMatch(
    narrowBack,
    /загрузи iskron|load the door|\brecall\b/i,
    `narrow post-compaction context must not demand raw iskron or recall: ${narrowBack}`,
  );

  // 3. Switch flow_mode: mediated -> classic while session is live.
  writeServerFlowMode(authDir, "classic", fake.mcpUrl);
  // Trigger bridge hot-reload on root's bridge (calling oracle returns refusal + list_changed).
  await assert.rejects(
    rec.call(
      "iskron_oracle",
      { realm: "@nks/nks-dev", what: "карта", why: "проба", provenance: "проба" },
      "root",
    ),
    /скрыт профилем|hidden under this session/i,
  );
  await until(
    () => !rec.tools().has("iskron_oracle") && !rec.tools().has("iskron_collab"),
    "oracle/collab dropped from OpenCode catalog after switch to classic",
    8000,
  );
  assert.ok(rec.tools().has("iskron_look"), "raw iskron_look present in classic catalog");
  assert.ok(rec.tools().has("iskron_case"), "raw iskron_case present in classic catalog");

  // Crucial invariant: root MUST be able to call raw tools immediately (not trapped by stale latch!).
  const lookOut = await rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root");
  assert.ok(lookOut, "iskron_look succeeds for root after mediated -> classic");
  const caseOut = await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "at" }, "root");
  assert.ok(caseOut, "iskron_case succeeds for root after mediated -> classic");
  // Raw skills are unfenced in classic mode.
  await runSkillBefore(rec, "root", "writing");

  // Compaction in classic mode uses standard iskron + recall wording.
  const classicOrder = await runHook(rec, "compaction", "root");
  assert.match(classicOrder, /загрузить iskron|reread the door/i, classicOrder);
  const classicBack = await runHook(rec, "context", "root");
  assert.match(classicBack, /загрузи iskron|load the door/i, classicBack);
  assert.match(classicBack, /recall/i, classicBack);

  // 4. Switch flow_mode back: classic -> mediated while session is live.
  writeServerFlowMode(authDir, "mediated", fake.mcpUrl);
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root"),
    /скрыт профилем|hidden under this session/i,
  );
  await until(
    () => rec.tools().has("iskron_oracle") && rec.tools().has("iskron_collab"),
    "oracle/collab restored in OpenCode catalog after switch back to mediated",
    8000,
  );
  // Oracle call must NOT be blocked by stale classic/command guard; raw look is fenced again for root.
  await assert.rejects(
    rec.call(
      "iskron_oracle",
      { realm: "@nks/nks-dev", what: "карта", why: "проба", provenance: "проба" },
      "root",
    ),
    (err) =>
      !/скрыт профилем|предназначен дочернему|reserved for the oracle-architect/i.test(
        String(err?.message ?? err),
      ),
    "iskron_oracle reaches oracle execution after classic -> mediated",
  );
  await assert.rejects(
    rec.call("iskron_look", { realm: "@nks/nks-dev", node_id: "#1" }, "root"),
    /скрыт профилем/,
    "root raw iskron_look fenced again after classic -> mediated",
  );
});
