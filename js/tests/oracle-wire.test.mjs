// Client dispatch through the bridge to fake MCP (#15094 v2, #12984).
// Session envelopes: #12751 (pi/Claude), #11537 (agy), #12932 (Codex),
// #13137 (OpenCode). Synthetic turns, not recordings or end-to-end harness acceptance.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { startEngine } from "../bridge/engine.ts";
import { noteHarnessSession } from "../bridge/holdrecord.ts";
import { initializeSession } from "../bridge/initialize.ts";
import { runOracleCall } from "../bridge/oracle.ts";
import { bindSource } from "../bridge/oracle-source.ts";
import { runPulse } from "../bridge/pulse.ts";
import { letGo, post } from "../bridge/transport.ts";
import { openCodeEvents } from "../opencode/evidence.ts";
import { sessionCall } from "../opencode/oracle-guard.ts";
import { OPENCODE_CLIENT, PI_CLIENT } from "../shared/clients.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { SERVICE_ID } from "../shared/serviceid.ts";
import { FILE, PAT, setup } from "./ownseat-kit.mjs";
const names = {
  pi: PI_CLIENT,
  claude: "claude-code",
  agy: "antigravity",
  codex: "codex-mcp-client",
  opencode: OPENCODE_CLIENT,
};
function rows(s) {
  const content = "private-marker";
  return {
    pi: { id: s, message: { role: "user", content } },
    claude: { sessionId: s, uuid: s, message: { role: "user", content } },
    agy: { type: "USER_INPUT", source: "USER_EXPLICIT", step_index: Number(s), content },
    codex: { type: "turn_context", payload: { turn_id: s } },
    opencode: { role: "user", id: s, content },
  };
}
test("five adapters, two sessions in one directory each, only the matching turn reaches Oracle", async (t) => {
  const { fake, dir, cwd } = await setup(t);
  fake.state.tools = [{ name: "iskron_oracle", inputSchema: { type: "object" } }];
  fake.state.callReply = (n) =>
    n === "iskron_oracle" ? { content: [{ type: "text", text: "accepted" }] } : null;
  for (const [adapter, name] of Object.entries(names)) {
    const sessions = ["1", "2"].map((session) => {
      const path = join(cwd, adapter + session + ".jsonl");
      writeFileSync(path, JSON.stringify(rows(session)[adapter]));
      const env = {
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_HARNESS_TRANSCRIPT: path,
      };
      return {
        scope: newScope(adapter + session, { env, cwd, pid: process.pid, path: FILE }, () => true),
        session,
        path,
      };
    });
    for (const { scope, session, path } of sessions)
      await runIn(scope, async () => {
        const cfg = readArgs(["--auth-dir", dir, "--capabilities", "oracle", fake.mcpUrl]);
        setConfig(cfg);
        startEngine(cfg);
        const init = {
          clientInfo: { name, version: "1" },
          protocolVersion: "2025-03-26",
          capabilities: {},
        };
        initializeSession(init);
        await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: init }, () => {}, true);
        try {
          noteHarnessSession(session);
          bindSource(adapter, session, path);
          const args = {
            realm: "@nks/nks-dev",
            what: "сборка",
            why: "проверка",
            provenance: "тест",
            client_context: {
              evidence_v1: { session: "forged" },
              turn_id: "forged",
              saw_exec: true,
            },
          };
          const slot = {
            session,
            bridge: {
              request: async (method, params) =>
                runPulse({ method, params, id: SERVICE_ID + "1", jsonrpc: "2.0" }).result,
            },
          };
          const params =
            adapter === "opencode"
              ? await sessionCall(
                  "iskron_oracle",
                  args,
                  session,
                  slot,
                  async () => cwd,
                  () => openCodeEvents(session, [rows(session).opencode]),
                )
              : { name: "iskron_oracle", arguments: args, _meta: { leaf: session } };
          const before = fake.state.calls.length;
          await runOracleCall({ jsonrpc: "2.0", id: 2, method: "tools/call", params });
          const ctx = fake.state.calls.slice(before).find((c) => c.name === "iskron_oracle")
            ?.arguments.client_context;
          assert.equal(ctx?.evidence_v1?.adapter, adapter);
          assert.equal(ctx.evidence_v1.session, session);
          assert.equal(ctx.evidence_v1.turn, session);
          assert.equal(ctx.saw_exec, false);
          assert.doesNotMatch(JSON.stringify(ctx), /private-marker|forged/);
        } finally {
          await letGo("test");
        }
      });
  }
});
