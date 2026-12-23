// The rules of a stage by the harness's hooks (graph @nks/nks-dev, nodes #14597, #14600): the built
// hooks of Claude Code and Codex over a live daemon stop the first push and let the repeat go, an
// edit is told after; a hook under another harness process, or a cold cache, stops nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE, BUILT_RITUALS_HOOK } from "./built.mjs";
import { sleep, textOf, withMux } from "./mux-kit.mjs";

const rule = (seq, stage, body) => ({ seq, holon: "1506", slice: "agents", stage, body });
const RULES = [
  rule(70, "start", "Читай граф до кода."),
  rule(71, "push", "Прогони гейт."),
  rule(72, "edit", "Не длиннее 150 строк."),
];

/** A hook as the harness runs it: JSON on stdin, this process above it. */
async function hook(kind, dir, input) {
  const argv = kind === "codex" ? [BUILT_BRIDGE, "codex-hook"] : [BUILT_RITUALS_HOOK];
  const p = spawn(process.execPath, argv, {
    cwd: input.cwd,
    env: {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: dirname(dirname(BUILT_RITUALS_HOOK)),
      ISKRON_BRIDGE_AUTH_DIR: dir,
      ISKRON_SESSION_HOOK_TIMEOUT_MS: "3000",
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  p.stdin.end(JSON.stringify(input));
  await new Promise((r) => p.once("close", r));
  return out.trim() ? JSON.parse(out.trim().split("\n").at(-1)).hookSpecificOutput : null;
}

for (const [kind, client] of [
  ["claude", "claude-code"],
  ["codex", "codex-mcp-client"],
])
  test(`${client}: the first push waits for its rules, an edit is told after`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "stage-hook-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 1506\nagent_role: 931\n");
    await withMux(async ({ fake, dir, session }) => {
      fake.state.agentRecords = RULES;
      const init = {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: client, version: "1" },
      };
      const of = (event, tool, input) =>
        hook(kind, dir, {
          hook_event_name: event,
          cwd,
          source: "startup",
          session_id: "s-1",
          tool_name: tool,
          tool_input: input,
          tool_response: { stdout: "", exit_code: 0 },
        });
      // The start's hook comes before the seat: the seat's answer leaves the calls to their hooks.
      await of("SessionStart");
      const a = await session([], init);
      const seat = textOf(await a.stand({ realm: "nks-dev", karta: 931, name: "hooked" }));
      assert.match(seat, /Читай граф до кода/);
      assert.doesNotMatch(seat, /Прогони гейт|150 строк/);
      const push = { command: "git push -u origin fix/x" };
      const first = await of("PreToolUse", "Bash", push);
      assert.equal(first?.permissionDecision, "deny", textOf(first));
      assert.match(first.permissionDecisionReason, /Прогони гейт\.[\s\S]*Вызов не исполнен/);
      assert.equal(await of("PreToolUse", "Bash", push), null);
      assert.equal(await of("PreToolUse", "Bash", { command: "git status" }), null);
      const edited = await of("PostToolUse", "Edit", { file_path: "a.ts" });
      assert.match(edited?.additionalContext ?? "", /150 строк[\s\S]*Правка уже сделана/);
      assert.equal(await of("PostToolUse", "Edit", { file_path: "a.ts" }), null);
      await sleep(50);
    });
  });

test("no hook has come from this harness process: the rules of its calls go with the seat", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "stage-hook-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 1506\nagent_role: 931\n");
  await withMux(async ({ fake, session }) => {
    fake.state.agentRecords = RULES;
    const a = await session([], {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "claude-code", version: "1" },
    });
    const seat = textOf(await a.stand({ realm: "nks-dev", karta: 931, name: "bare" }));
    assert.match(seat, /Прогони гейт[\s\S]*150 строк/);
  });
});
