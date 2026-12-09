// A real seat for the headless stand-ins (graph @nks/nks-dev, #12904): the harness stand-in raises
// the built bridge as its own child — as pi's extension and Claude Code's MCP entry do — through
// the daemon its environment names (ISKRON_BRIDGE_AUTH_DIR, handed by the launch: the stand-in
// adds nothing of its own), and stands the call's role with the spawned-for pair the environment
// carries. The daemon then holds the seat by this child's pid, inside the run's tree.
// FAKE_SEAT_BRIDGE — the bridge file; FAKE_SEAT_SERVER — the MCP address; FAKE_SEAT_REALM,
// FAKE_SEAT_KARTA — the role. Without FAKE_SEAT_BRIDGE no seat is stood. FAKE_SEAT_PULSE — as
// pi's extension (extension/pulse.ts): the turn's word goes to the bridge the moment it says the
// seat is held, mid-stand; then one later tool call, its outcome recorded as `later`.
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { bornOf } from "./teardown-kit.mjs";

const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: { experimental: { "iskron/structured": {} } },
  clientInfo: { name: "headless-probe", version: "0" },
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

/** Stand the seat and record it beside the launch log: harness pid, bridge pid, seat id. */
export async function seated(name, env = process.env, entry) {
  const seat = await standSeat(name, env, entry);
  if (seat.child || seat.why)
    appendFileSync(
      `${process.env.FAKE_HEADLESS_LOG}.seats`,
      JSON.stringify({
        harness: process.pid,
        bridge: seat.child?.pid ?? null,
        standing: seat.standing,
        spawned_for: env.ISKRON_SPAWNED_FOR ?? null,
        ...(seat.later !== undefined ? { later: seat.later } : {}),
        ...(seat.why ? { why: seat.why } : {}),
      }) + "\n",
    );
  return seat;
}

/** A tool command of the stand-in's turn, leading a group of its own as Codex's and agy's do
 * (#12906): lives until killed; its pid recorded beside the launch log. */
export function toolChild() {
  // FAKE_TOOL_STUBBORN — the command pays no heed to SIGTERM.
  const body = process.env.FAKE_TOOL_STUBBORN
    ? "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"
    : "setInterval(() => {}, 1000)";
  const tool = spawn(process.execPath, ["-e", body], { detached: true, stdio: "ignore" });
  tool.unref();
  logProc(tool.pid);
  appendFileSync(
    `${process.env.FAKE_HEADLESS_LOG}.tools`,
    JSON.stringify({ harness: process.pid, tool: tool.pid }) + "\n",
  );
  return tool;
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

/** The stand-in's own bridge, initialized: {child, call}, or {why} it was not started. `env` — the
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
  return { child, call };
}

/** The stood seat's id (null — none), and the child to end with the stand-in. */
export async function standSeat(name, env = process.env, entry) {
  const client = await bridgeClient(env, entry);
  if (!client.child)
    return { standing: null, child: null, ...(client.why ? { why: client.why } : {}) };
  const { child, call } = client;
  const r = await call("tools/call", {
    name: "iskron_stand",
    arguments: {
      realm: process.env.FAKE_SEAT_REALM,
      karta: process.env.FAKE_SEAT_KARTA,
      name,
    },
  });
  const seat = r.result?.structuredContent?.seats?.[0];
  // A refused stand says why in the record, for the probe that waits on it.
  const why = seat ? undefined : JSON.stringify(r.error ?? r.result?.content?.[0]?.text ?? r);
  let later;
  if (process.env.FAKE_SEAT_PULSE) {
    await Promise.all(pulses);
    const l = await call("tools/call", {
      name: "iskron_channel",
      arguments: { action: "list", realm: process.env.FAKE_SEAT_REALM },
    });
    later = l.result && !l.result.isError ? "ok" : JSON.stringify(l).slice(0, 300);
  }
  return {
    standing: seat?.seat_id ?? null,
    child,
    ...(why ? { why: why.slice(0, 400) } : {}),
    ...(later !== undefined ? { later } : {}),
  };
}
