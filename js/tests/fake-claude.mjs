#!/usr/bin/env node
// A substitute `claude` for the orchestrator's headless probes (graph @nks/nks-dev, #12904;
// surface #12900, Claude Code 2.1.339): records its argv, cwd, the spawned-for environment and
// the --mcp-config it was given, then answers as `claude -p --output-format stream-json
// --verbose` does — {type:"system", subtype:"init", session_id} first, a `result` last; an API
// error is `result` with is_error true and exit 1.
// FAKE_HEADLESS_LOG — the record file; FAKE_CLAUDE_MODE — ok | error | fail-continue (a
// `--resume` continuation exits 1 before any event) | empty-continue (exits 0 with none) | hang; FAKE_HEADLESS_HOLD_MS — the time
// between init and the result.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

import { seated } from "./fake-seat.mjs";
import { woken } from "./fake-woken.mjs";

const argv = process.argv.slice(2);
const after = (flag) => {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
};
const config = after("--mcp-config");
const mcpOf = () => {
  try {
    return config ? JSON.parse(existsSync(config) ? readFileSync(config, "utf8") : config) : null;
  } catch {
    return "unreadable";
  }
};
const mcp = mcpOf();
appendFileSync(
  process.env.FAKE_HEADLESS_LOG,
  JSON.stringify({
    bin: "claude",
    argv,
    cwd: process.cwd(),
    spawned_for: process.env.ISKRON_SPAWNED_FOR ?? null,
    orchestra: process.env.ISKRON_ORCHESTRA ?? null,
    auth_dir: process.env.ISKRON_BRIDGE_AUTH_DIR ?? null,
    mcp,
  }) + "\n",
);
const mode = process.env.FAKE_CLAUDE_MODE || "ok";
const resumed = after("--resume");
if (mode === "fail-continue" && resumed) process.exit(1);
// empty-continue: a `--resume` continuation starts and exits 0 with no event — no session named.
if (mode === "empty-continue" && resumed) process.exit(0);
const id = after("--session-id") ?? resumed;
if (!id) process.exit(2);
// FAKE_CLAUDE_SLOW_INVITE / FAKE_CLAUDE_SLOW_MS — the launch for that invite names its session
// this much later: the tact that launched it waits so long (a long tact, LAB 10.12).
const slow = Number(process.env.FAKE_CLAUDE_SLOW_INVITE || 0);
if (slow && !resumed && JSON.parse(process.env.ISKRON_SPAWNED_FOR || "{}").invite === slow)
  await new Promise((d) => setTimeout(d, Number(process.env.FAKE_CLAUDE_SLOW_MS || 0)));
const say = (e) => process.stdout.write(JSON.stringify(e) + "\n");
say({ type: "system", subtype: "init", session_id: id, cwd: process.cwd(), tools: [] });
// The MCP entry's bridge, as Claude Code raises it: a direct child standing the call's seat. A
// continuation under FAKE_CLAUDE_WOKEN=case stands nothing: its agent goes straight to the case.
if (resumed && process.env.FAKE_CLAUDE_WOKEN === "case") await woken();
else await seated(process.env.FAKE_SEAT_NAME || `claude-${process.pid}`);
// FAKE_HEADLESS_HOLD_FILE — once seated, the turn waits while this file exists: a probe acts
// between the seat and the turn's end, however fast that end comes after.
const holdFile = process.env.FAKE_HEADLESS_HOLD_FILE;
while (holdFile && existsSync(holdFile)) await new Promise((d) => setTimeout(d, 20));
const failed = mode === "error";
if (mode === "hang") setInterval(() => {}, 1000);
else
  setTimeout(
    () => {
      say({
        type: "result",
        subtype: "success",
        is_error: failed,
        result: failed ? "API Error: 403" : "ok",
        session_id: id,
      });
      process.exit(failed ? 1 : 0);
    },
    Number(process.env.FAKE_HEADLESS_HOLD_MS || 200),
  );
