// A headless stand-in's own bridge, as a harness raises its MCP server (graph @nks/nks-dev,
// #12904): started exactly as the harness's entry names it, with the environment the harness hands
// it — never a bridge told no server (it would reach the default production one) — and
// initialized. FAKE_SEAT_PULSE — as pi's extension (extension/pulse.ts): the turn's word goes to the
// bridge the moment it says the seat is held, mid-stand (`pulses`, awaited by the stand).
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { bornOf } from "./teardown-kit.mjs";

const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: { experimental: { "iskron/structured": {} } },
  clientInfo: { name: process.env.FAKE_CLIENT_NAME || "headless-probe", version: "0" },
};

/** Every process a stand-in starts, and the stand-in itself, as pairs (pid, birth) the moment it
 * exists — the kit's teardown puts them down before the dir goes (teardown-kit.mjs). */
export function logProc(pid) {
  if (!pid || !process.env.FAKE_HEADLESS_LOG) return;
  appendFileSync(
    `${process.env.FAKE_HEADLESS_LOG}.procs`,
    JSON.stringify({ pid, born: bornOf(pid) }) + "\n",
  );
}

/** The server a bridge started so would reach, as the bridge chooses it with no flag: an address
 * among its arguments, else its environment's, else its auth dir's server file; null — none: the
 * default production server, which a probe must never reach. */
function serverOf(args, env) {
  const url = args.slice(1).find((a) => /^https?:\/\//.test(a));
  if (url) return url;
  if (env.ISKRON_BRIDGE_URL) return env.ISKRON_BRIDGE_URL;
  try {
    return readFileSync(join(env.ISKRON_BRIDGE_AUTH_DIR, "server"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** The bridge, initialized: {child, call, pulses}, or {why} it was not started. `env` — the
 * bridge child's environment (Codex hands its MCP server only what its config names); `entry` —
 * the MCP server as the harness's config names it ({command, args}), started exactly so. */
export async function bridgeClient(env = process.env, entry) {
  const file = process.env.FAKE_SEAT_BRIDGE;
  if (!file) return { why: null };
  // The bridge finds its daemon only by the environment the harness hands it — as a real MCP
  // entry does; with no auth dir there it would open the machine's own home: never here.
  if (!env.ISKRON_BRIDGE_AUTH_DIR) return { why: "no ISKRON_BRIDGE_AUTH_DIR for the bridge" };
  const [command, args] = entry
    ? [entry.command, entry.args]
    : [process.execPath, [file, process.env.FAKE_SEAT_SERVER, "--no-browser"]];
  // A bridge told no server would fall to the default production one: never started here.
  if (!serverOf(args, env)) return { why: "bridge_would_reach_default_server" };
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], env });
  logProc(process.pid);
  logProc(child.pid);
  const waiting = new Map();
  const pulses = [];
  createInterface({ input: child.stdout }).on("line", (l) => {
    let m;
    try {
      m = JSON.parse(l);
    } catch {
      return;
    }
    waiting.get(m.id)?.(m);
    const ev = m.method === "notifications/message" && m.params?.logger === "iskron-channel";
    if (ev && process.env.FAKE_SEAT_PULSE && m.params.data?.kind === "held")
      pulses.push(call("iskron/pulse", { state: "busy" }));
  });
  let seq = 0;
  const call = (method, params) =>
    new Promise((done) => {
      const id = ++seq;
      waiting.set(id, done);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  await call("initialize", INIT);
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  return { child, call, pulses };
}
