#!/usr/bin/env node
// A substitute `pi` for the orchestrator's headless probes (graph @nks/nks-dev, #12904; surface
// #12902, pi 1.8.0): records its argv, cwd and the spawned-for environment, then answers as
// `pi -p --mode json` does — the session header {type:"session", id}, the assistant's
// message_end, agent_end — and exits 0 even when the model failed (stopReason error).
// FAKE_HEADLESS_LOG — the record file; FAKE_PI_MODE — ok | error (stopReason error, exit 0) |
// fail-continue (a `--session` continuation exits 1 before any event) | hang | mismatch (the
// header names another session than assigned); FAKE_HEADLESS_HOLD_MS
// — the time between the session header and the turn's end.
import { appendFileSync } from "node:fs";

import { seated } from "./fake-seat.mjs";

const argv = process.argv.slice(2);
const after = (flag) => {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
};
appendFileSync(
  process.env.FAKE_HEADLESS_LOG,
  JSON.stringify({
    bin: "pi",
    argv,
    cwd: process.cwd(),
    spawned_for: process.env.ISKRON_SPAWNED_FOR ?? null,
    orchestra: process.env.ISKRON_ORCHESTRA ?? null,
    auth_dir: process.env.ISKRON_BRIDGE_AUTH_DIR ?? null,
  }) + "\n",
);
const mode = process.env.FAKE_PI_MODE || "ok";
const resumed = after("--session");
// pi 1.8.0: an unknown id under --session is exit 1.
if (mode === "fail-continue" && resumed) process.exit(1);
const id = after("--session-id") ?? resumed;
if (!id) process.exit(2);
const say = (e) => process.stdout.write(JSON.stringify(e) + "\n");
// mismatch: the header names another session than the one the launch assigned.
const told = mode === "mismatch" ? "11111111-2222-4333-8444-555555555555" : id;
say({
  type: "session",
  version: 3,
  id: told,
  timestamp: new Date().toISOString(),
  cwd: process.cwd(),
});
say({ type: "agent_start" });
await seated(process.env.FAKE_SEAT_NAME || `pi-${process.pid}`);
const message = {
  role: "assistant",
  content: [{ type: "text", text: "ok" }],
  stopReason: mode === "error" ? "error" : "stop",
  ...(mode === "error" ? { errorMessage: "probe refusal" } : {}),
};
if (mode === "hang") setInterval(() => {}, 1000);
else
  setTimeout(
    () => {
      say({ type: "message_end", message });
      say({ type: "agent_end", messages: [{ role: "user", content: "brief" }, message] });
      process.exit(0);
    },
    Number(process.env.FAKE_HEADLESS_HOLD_MS || 200),
  );
