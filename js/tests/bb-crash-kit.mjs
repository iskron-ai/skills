// The shared shape of the bb crash probes (graph @nks/nks-dev, node #14888): a bb run raised,
// its seat stood and slept on an open share, and the crash of bb's host daemon mid-turn — the
// runtime dies, the thread reads error, its journal says the cut. ISKRON_BRIDGE_PATH points the
// probes at another build.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite } from "./dsh-kit.mjs";

export const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
export const pause = (ms) => new Promise((d) => setTimeout(d, ms));

/** The case journal's entry shape the fake NKS serves. */
export const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: LEAD,
  author: "@tester:lead",
  payload: {},
  ...extra,
});

export async function waitFor(fn, why, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(100)) {
    const got = await fn();
    if (got) return got;
  }
  throw new Error(`timed out waiting for ${why}`);
}

/** The thread journal shapes as bb 0.52.0 writes them (`bb thread log`, old events first). */
const ev = (seq, type, data) => ({ seq, type, createdAt: "2026-12-20T10:00:00Z", data });
export const journals = {
  restarted: [
    ev(1, "turn/started", {}),
    ev(2, "turn/completed", { status: "interrupted" }),
    ev(3, "system/error", {
      code: "thread_command_failed",
      message: "Thread interrupted because the host daemon disconnected",
    }),
    ev(4, "system/thread/interrupted", { reason: "host-daemon-restarted" }),
  ],
  provider: [
    ev(1, "turn/started", {}),
    ev(2, "provider/error", { message: "provider refused the turn" }),
    ev(3, "turn/completed", { status: "failed" }),
  ],
  manualStop: [
    ev(1, "turn/started", {}),
    ev(2, "turn/completed", { status: "interrupted" }),
    ev(3, "system/thread/interrupted", { reason: "manual-stop" }),
  ],
};

/** A bb run whose first turn stood its seat and ended on an open share; the row sleeps parked. */
export async function raised(t, env = {}, { prepare, waiting = false } = {}) {
  const o = await bb(t, {
    env: {
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_SEAT_KEEP: "1",
      FAKE_BB_HOLD_MS: "800",
      FAKE_CLIENT_NAME: "opencode-iskron",
      ISKRON_BRIDGE_DEATH_MS: "300",
      ISKRON_BB_LOST_MS: "2000",
      ...env,
    },
  });
  o.set({ authDir: o.dir });
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  prepare?.(o.fake);
  await o.queue([invite(1, CALL)]);
  const first = await o.step();
  assertLaunched(first);
  const seats = () => {
    const f = `${o.log}.seats`;
    return existsSync(f)
      ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
      : [];
  };
  const seat = await waitFor(() => seats()[0], "the first turn's seat");
  const entries = [
    entry(1, "invite", { to_karta_node_id: KARTA }),
    entry(2, "joined", { author_standing_id: seat.standing, in_reply_to: 1 }),
    entry(3, "progress", {
      author_standing_id: seat.standing,
      line: { key: "probe", verdict: "partial" },
      payload: { verdict: "partial" },
    }),
  ];
  if (waiting) entries.push(entry(4, "ask", { author_standing_id: seat.standing }));
  await o.room("open", entries);
  await o.queue([]);
  await o.until(1, (r) => r.state === "dormant", 40_000);
  seat.name = seat.seatName.replace(/^.*:/, "");
  const held = () =>
    [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === seat.name).length;
  const said = async (re, ms = 30_000) => {
    let out = "";
    for (const end = Date.now() + ms; Date.now() < end;) {
      out += (await o.step()).out;
      if (re.test(out)) return out;
      await pause(300);
    }
    assertMatch(out, re);
  };
  return { o, seat, seats, entries, held, said };
}

const assertLaunched = (r) => {
  if (!/invite 1: launched/.test(r.out)) throw new Error(`not launched: ${r.out}\n${r.err}`);
};
const assertMatch = (out, re) => {
  if (!re.test(out)) throw new Error(`not said: ${out}`);
};

/** bb's host restarts mid-turn: the runtime dies, the thread reads error with this journal, its
 * events stamped now: a cut before the last told word would be the former life's. */
export function crash(o, journal) {
  const log = journal.map((e) => ({ ...e, createdAt: Date.now() }));
  const id = o.run(1).bb.thread;
  const state = JSON.parse(readFileSync(o.state, "utf8"));
  const th = state.threads[id];
  if (th.runtimePid) {
    try {
      process.kill(th.runtimePid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  writeFileSync(
    o.state,
    JSON.stringify(
      { ...state, threads: { ...state.threads, [id]: { ...th, status: "error", log } } },
      null,
      2,
    ),
  );
  return id;
}
