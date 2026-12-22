#!/usr/bin/env node
// A substitute `agy` for the orchestrator's headless probes (graph @nks/nks-dev, #12904; surface
// #12903, Antigravity 1.5.27): records its argv, cwd and the spawned-for environment, then
// answers as `agy --output-format stream-json … -p <prompt>` does — {event:"init",
// conversation_id} first, {event:"result", result:{status}} at the turn's end. The bridge is a
// direct child in agy's environment (the global MCP entry). `--conversation <id>` returns.
// FAKE_HEADLESS_LOG — the record file; FAKE_AGY_MODE — ok | error (result ERROR, exit 3) |
// error-hang (result ERROR and no exit, #12907) | tool (a tool command in a group of its own
// runs through the turn); FAKE_HEADLESS_HOLD_MS — the time between init and the result.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

import { seated, toolChild } from "./fake-seat.mjs";

const argv = process.argv.slice(2);
const after = (flag) => {
  const at = argv.indexOf(flag);
  return at >= 0 ? argv[at + 1] : undefined;
};
appendFileSync(
  process.env.FAKE_HEADLESS_LOG,
  JSON.stringify({
    bin: "agy",
    argv,
    cwd: process.cwd(),
    spawned_for: process.env.ISKRON_SPAWNED_FOR ?? null,
    orchestra: process.env.ISKRON_ORCHESTRA ?? null,
    auth_dir: process.env.ISKRON_BRIDGE_AUTH_DIR ?? null,
  }) + "\n",
);
// As agy 1.5.27: -p takes the next word as the prompt; a flag after it is eaten (exit 2).
if (argv.indexOf("-p") !== argv.length - 2) process.exit(2);
const resumed = after("--conversation");
const id = resumed ?? randomUUID();
const mode = process.env.FAKE_AGY_MODE || "ok";
// fail-continue: a `--conversation` continuation exits 1 before any event.
if (mode === "fail-continue" && resumed) process.exit(1);
const say = (e) => process.stdout.write(JSON.stringify(e) + "\n");
say({ event: "init", conversation_id: id, init: { cwd: process.cwd(), tools: [] } });
await seated(process.env.FAKE_SEAT_NAME || `agy-${process.pid}`);
if (mode === "tool") toolChild();
const result = (status) =>
  say({ event: "result", result: { conversation_id: id, status, response: "ok" } });
if (mode === "tool" || mode === "hang") setInterval(() => {}, 1000);
else
  setTimeout(
    () => {
      if (mode === "error-hang") return (result("ERROR"), setInterval(() => {}, 1000));
      if (mode === "log-429-hang") {
        const logFile = after("--log-file");
        if (logFile)
          appendFileSync(
            logFile,
            "E1214 01:10:39.344896 11425 errorreport.go:282] agent executor error: generating and executing: transport error (ResourceExhausted, HTTP 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 2h16m2s.: RESOURCE_EXHAUSTED (code 429): 5-hour third-party usage limit reached.\n",
          );
        return setInterval(() => {}, 1000);
      }
      result(mode === "error" ? "ERROR" : "SUCCESS");
      process.exit(mode === "error" ? 3 : 0);
    },
    Number(process.env.FAKE_HEADLESS_HOLD_MS || 200),
  );
