// A real seat for the headless stand-ins (graph @nks/nks-dev, #12904): the harness stand-in raises
// the built bridge as its own child — as pi's extension and Claude Code's MCP entry do — through
// the daemon its environment names (ISKRON_BRIDGE_AUTH_DIR, handed by the launch: the stand-in
// adds nothing of its own), and stands the call's role with the spawned-for pair the environment
// carries. The daemon then holds the seat by this child's pid, inside the run's tree.
// FAKE_SEAT_BRIDGE — the bridge file; FAKE_SEAT_SERVER — the MCP address; FAKE_SEAT_REALM,
// FAKE_SEAT_KARTA — the role. Without FAKE_SEAT_BRIDGE no seat is stood.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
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
export async function seated(name, env = process.env) {
  const seat = await standSeat(name, env);
  if (seat.child || seat.why)
    appendFileSync(
      `${process.env.FAKE_HEADLESS_LOG}.seats`,
      JSON.stringify({
        harness: process.pid,
        bridge: seat.child?.pid ?? null,
        standing: seat.standing,
        spawned_for: env.ISKRON_SPAWNED_FOR ?? null,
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

/** The stood seat's id (null — none), and the child to end with the stand-in. `env` — the
 * bridge child's environment (Codex hands its MCP server only what its config names). */
export async function standSeat(name, env = process.env) {
  const file = process.env.FAKE_SEAT_BRIDGE;
  if (!file) return { standing: null, child: null };
  // The bridge finds its daemon only by the environment the harness hands it — as a real MCP
  // entry does; with no auth dir there it would open the machine's own home: never here.
  if (!env.ISKRON_BRIDGE_AUTH_DIR)
    return { standing: null, child: null, why: "no ISKRON_BRIDGE_AUTH_DIR for the bridge" };
  const child = spawn(process.execPath, [file, process.env.FAKE_SEAT_SERVER, "--no-browser"], {
    stdio: ["pipe", "pipe", "ignore"],
    env,
  });
  logProc(process.pid);
  logProc(child.pid);
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (l) => {
    let m;
    try {
      m = JSON.parse(l);
    } catch {
      return;
    }
    waiting.get(m.id)?.(m);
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
  return { standing: seat?.seat_id ?? null, child, ...(why ? { why: why.slice(0, 400) } : {}) };
}
