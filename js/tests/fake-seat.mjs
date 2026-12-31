// A real seat for the headless stand-ins (graph @nks/nks-dev, #12904): the harness stand-in raises
// the built bridge as its own child — as pi's extension and Claude Code's MCP entry do — through
// the daemon its environment names (ISKRON_BRIDGE_AUTH_DIR, handed by the launch: the stand-in
// adds nothing of its own), and stands the call's role with the spawned-for pair the environment
// carries. The daemon then holds the seat by this child's pid, inside the run's tree.
// FAKE_SEAT_BRIDGE — the bridge file; FAKE_SEAT_SERVER — the MCP address; FAKE_SEAT_REALM,
// FAKE_SEAT_KARTA — the role. Without FAKE_SEAT_BRIDGE no seat is stood. FAKE_SEAT_PULSE — as
// pi's extension (extension/pulse.ts): the turn's word goes to the bridge the moment it says the
// seat is held, mid-stand; then one later tool call, its outcome recorded as `later`. The bridge
// itself — started, guarded, initialized — is fake-bridge-client.mjs's.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

import { bridgeClient, logProc } from "./fake-bridge-client.mjs";

export { bridgeClient, logProc };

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

/** The seat as the bridge names it: "r5/s812" (graph @nks/nks-dev, #15405). */
export const seatName = (s) => (s?.standing_seq ? `${s.realm}/s${s.standing_seq}` : null);

/** The fake's own id of the seat the bridge names "r5/s812": what its state keeps. */
export const innerSeat = (fake, key) => {
  const [realm, seq] = key.split("/");
  return fake.state.addresses.seatRef(realm, seq) ?? key;
};

/** The stood seat's id (null — none), and the child to end with the stand-in. */
export async function standSeat(name, env = process.env, entry) {
  const client = await bridgeClient(env, entry);
  if (!client.child)
    return { standing: null, child: null, ...(client.why ? { why: client.why } : {}) };
  const { child, call, pulses } = client;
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
    standing: seatName(seat),
    child,
    ...(why ? { why: why.slice(0, 400) } : {}),
    ...(later !== undefined ? { later } : {}),
  };
}
