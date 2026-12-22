#!/usr/bin/env node
// A substitute `codex` for the orchestrator's headless probes (graph @nks/nks-dev, #12904;
// surface #12901, codex-cli 0.153.4): records its argv and cwd, then answers as `codex exec --json`
// does — thread.started {thread_id} first, turn.completed at a clean end (exit 0), turn.failed and
// exit 1 when the model failed. As Codex, it hands its MCP server only the environment its config
// names (#12905): the bridge child gets the pair from `-c mcp_servers.<n>.env.ISKRON_SPAWNED_FOR=`,
// never the parent's. `exec resume <id> <word>` returns to the same thread. (fake-codex.mjs is
// another stand-in: the app-server socket of the Codex watchdog.)
// FAKE_HEADLESS_LOG — the record file; FAKE_CODEX_MODE — ok | error | hang | tool (a tool command
// in a group of its own runs through the turn; a SIGTERM leaves it, as Codex does);
// FAKE_HEADLESS_HOLD_MS — the time between thread.started and the turn's end.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

import { seated, toolChild } from "./fake-seat.mjs";

const argv = process.argv.slice(2);
const configs = argv.flatMap((a, i) => (argv[i - 1] === "-c" ? [a] : []));
const toml = (v) => {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};
const config = Object.fromEntries(
  configs.map((c) => [c.slice(0, c.indexOf("=")), toml(c.slice(c.indexOf("=") + 1))]),
);
appendFileSync(
  process.env.FAKE_HEADLESS_LOG,
  JSON.stringify({ bin: "codex", argv, cwd: process.cwd(), config }) + "\n",
);
const resume = argv[0] === "exec" && argv[1] === "resume";
// exec resume [OPTIONS] <id> <prompt>: the id is the last but one word.
const id = resume ? argv.at(-2) : randomUUID();
const mode = process.env.FAKE_CODEX_MODE || "ok";
// fail-continue: an `exec resume` continuation exits 1 before any event.
if (mode === "fail-continue" && resume) process.exit(1);
const APPROVAL = "MCP tool call requires approval, but approval policy is never";
const say = (e) => process.stdout.write(JSON.stringify(e) + "\n");
say({ type: "thread.started", thread_id: id });
say({ type: "turn.started" });
// The MCP server as Codex starts it (#12905): its config's command and args exactly, and an
// environment of only the variables its config's env names — nothing of the parent's (observed
// live, a parent's variable did not reach the server; LAB: the daemon's server did not either).
const env = {};
let entry;
let approved = false;
for (const [k, v] of Object.entries(config)) {
  const m = /^mcp_servers\.([^.]+)\.env\.([A-Z0-9_]+)$/.exec(k);
  if (m) env[m[2]] = String(v);
  const c = /^mcp_servers\.([^.]+)\.command$/.exec(k);
  if (c) {
    entry = { command: String(v), args: config[`mcp_servers.${c[1]}.args`] ?? [] };
    approved = config[`mcp_servers.${c[1]}.default_tools_approval_mode`] === "approve";
  }
}
// `codex exec` runs under approval policy never: a server's tool not approved outright is refused
// at every call (LAB) — no tool reaches the bridge, no seat stands.
if (entry && !approved)
  appendFileSync(
    `${process.env.FAKE_HEADLESS_LOG}.seats`,
    JSON.stringify({ harness: process.pid, bridge: null, standing: null, why: APPROVAL }) + "\n",
  );
else await seated(process.env.FAKE_SEAT_NAME || `codex-${process.pid}`, env, entry);
if (mode === "tool") toolChild();
if (mode === "hang" || mode === "tool") setInterval(() => {}, 1000);
else
  setTimeout(
    () => {
      if (mode === "error") {
        say({ type: "turn.failed", error: { message: "probe refusal" } });
        process.exit(1);
      }
      say({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "ok" } });
      say({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
      process.exit(0);
    },
    Number(process.env.FAKE_HEADLESS_HOLD_MS || 200),
  );
