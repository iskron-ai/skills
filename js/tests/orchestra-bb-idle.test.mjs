// A thread of OpenCode raised through bb between its turns (graph @nks/nks-dev, #14753, #14373,
// #13431): the orchestrator unloaded the runtime at the first idle, so the background work of the
// session died with it, and the seat was left with no holder — a word to it woke nobody. Now the
// runtime stays while the session says it has work beside the turn; the seat of an unloaded one is
// held by the daemon (dshpark.ts) and any word to it wakes the thread; work bb itself cut short
// wakes the thread too. ISKRON_BRIDGE_PATH points the probes at another build.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite } from "./dsh-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const pause = (ms) => new Promise((d) => setTimeout(d, ms));

const entry = (id, kind, extra = {}) => ({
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

async function waitFor(fn, why, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(100)) {
    const got = await fn();
    if (got) return got;
  }
  throw new Error(`timed out waiting for ${why}`);
}

/** A run whose first turn stood its seat and ended on an open share. */
async function raised(t, env = {}) {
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
  // The stand-in's worker finds this daemon by it; the daemon's own environment names no auth dir.
  o.set({ authDir: o.dir });
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  await o.queue([invite(1, CALL)]);
  const first = await o.step();
  assert.match(first.out, /invite 1: launched/, first.out + first.err);
  const seats = () => {
    const f = `${o.log}.seats`;
    return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map(JSON.parse) : [];
  };
  const seat = await waitFor(() => seats()[0], "the first turn's seat");
  assert.ok(seat.standing, JSON.stringify(seat));
  const entries = [
    entry(1, "invite", { to_karta_node_id: KARTA }),
    entry(2, "joined", { author_standing_id: seat.standing, in_reply_to: 1 }),
    entry(3, "progress", {
      author_standing_id: seat.standing,
      line: {
        key: "probe",
        verdict: "partial",
        due: new Date(Date.now() + 60 * 60_000).toISOString(),
      },
      payload: { verdict: "partial" },
    }),
  ];
  await o.room("open", entries);
  await o.queue([]);
  seat.name = seat.seatName.replace(/^.*:/, "");
  const held = () =>
    [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === seat.name).length;
  /** Steps until a tact says `re`; the whole said on a miss. */
  const said = async (re) => {
    let out = "";
    for (const end = Date.now() + 20_000; Date.now() < end; await pause(300)) {
      out += (await o.step()).out;
      if (re.test(out)) return out;
    }
    assert.match(out, re);
  };
  return { o, seat, seats, entries, held, said };
}

/** The second turn's session took the first one's seat back. */
async function back(seats, seat) {
  const second = await waitFor(() => seats()[1], "the second turn's seat");
  assert.ok(String(second.resumed).startsWith(`${seat.name}--931--`), JSON.stringify(seats()));
}

test("bb opencode: the sleeping thread's seat stays held, and a channel word to it wakes the thread on the same seat", async (t) => {
  const { o, seat, seats, held, said } = await raised(t);
  await o.until(1, (r) => r.state === "dormant", 30_000);
  assert.equal(o.calls("thread stop").length, 1, "an idle runtime with nothing beside is unloaded");
  await pause(1_500);
  assert.equal(held(), 1, `the daemon holds the seat's socket:\n${o.daemonLog().slice(-2500)}`);
  assert.deepEqual(
    o.fake.state.endEvents.filter((e) => e.event === "session_ended"),
    [],
    "no end notice for the seat",
  );
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-1" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  assert.equal(o.calls("thread tell").length, 1, "woken once");
  await back(seats, seat);
  await waitFor(() => /handover spool: 1 frame/.test(o.daemonLog()), "the word in the thread");
});

test("bb opencode: the runtime stays while the session works beside its turn, and goes once it is over", async (t) => {
  const { o, held } = await raised(t, { FAKE_BB_BACKGROUND_MS: "14000" });
  // Two observer passes past the turn's end: the build before unloads the runtime on the first.
  await pause(11_000);
  assert.equal(o.calls("thread stop").length, 0, "background work is not cut by the turn's end");
  assert.equal(o.run(1).state, "raised");
  assert.equal(held(), 1, "the seat hears by its own session meanwhile");
  await o.until(1, (r) => r.state === "dormant", 45_000);
  assert.equal(o.calls("thread stop").length, 1);
  await o.step();
  assert.equal(o.calls("thread tell").length, 0, "work that ended by itself wakes nothing");
});

test("bb opencode: work bb cut short by unloading the runtime wakes the thread", async (t) => {
  const { o, seat, seats, said } = await raised(t, { FAKE_BB_BACKGROUND_MS: "600000" });
  await o.until(1, (r) => r.bb?.background === true, 30_000);
  // bb's own sweep of an idle provider session: the process goes, the thread stays idle.
  const { runtimePid } = JSON.parse(readFileSync(o.state, "utf8")).threads[o.run(1).bb.thread];
  process.kill(runtimePid, "SIGKILL");
  await o.until(1, (r) => r.state === "dormant", 30_000);
  await said(/invite 1: dormant_woken_background_cut, launched/);
  await back(seats, seat);
  await o.until(1, (r) => r.state === "dormant", 30_000);
  await o.step();
  assert.equal(o.calls("thread tell").length, 1, "one wake for one cut");
});

test("bb opencode: a thread the person woke takes its seat back, and a case word there is not told twice", async (t) => {
  const { o, seat, seats, entries, held } = await raised(t);
  await o.until(1, (r) => r.state === "dormant", 30_000);
  await pause(5_500); // past the unloaded session's own leave
  await o.tell(o.run(1).bb.thread, "a person's word");
  await back(seats, seat);
  await waitFor(() => held() === 1, "the one holder of the seat");
  await o.room("open", [...entries, entry(4, "ask", { to_standing_id: seat.standing })]);
  const tells = o.calls("thread tell").length;
  await o.step();
  await o.step();
  assert.equal(o.run(1).state, "dormant", `the sleep stands: ${JSON.stringify(o.run(1))}`);
  assert.equal(o.calls("thread tell").length, tells, "the live session has the word already");
  // Its share closed in that turn: the thread is not ended under the live session.
  await o.room("open", [
    ...entries,
    entry(4, "ask", { to_standing_id: seat.standing }),
    entry(5, "answer", { author_standing_id: seat.standing, in_reply_to: 4 }),
    entry(6, "progress", {
      author_standing_id: seat.standing,
      line: { key: "probe", verdict: "ok" },
      payload: { verdict: "ok" },
    }),
  ]);
  await o.step();
  assert.equal(o.run(1).state, "dormant", JSON.stringify(o.run(1)));
  assert.equal(o.calls("thread archive").length, 0, "a live turn is not archived");
});

test("bb opencode: an outcome in a case the sleeping run opened wakes the thread on the same seat, once", async (t) => {
  const { o, seat, seats, entries, said } = await raised(t);
  await o.until(1, (r) => r.state === "dormant", 30_000);
  const [room] = Object.keys(o.fake.state.caseRooms);
  const kid = "44444444-4444-4444-8444-444444444444";
  const under = (list) =>
    o.fake.control({
      caseRooms: {
        [room]: { status: "open", entries },
        [kid]: { status: "open", parent: room, by: seat.standing, entries: list },
      },
    });
  const taken = entry(1, "progress", { line: { key: "errand", verdict: "partial" } });
  await under([taken]);
  await o.step();
  assert.equal(o.calls("thread tell").length, 0, "work still going on opens no turn");
  await under([taken, entry(2, "progress", { line: { key: "errand", verdict: "ok" } })]);
  await said(/invite 1: dormant_woken_child_2, launched/);
  assert.match(o.calls("thread tell")[0].msg, new RegExp(kid));
  await back(seats, seat);
  await o.until(1, (r) => r.state === "dormant", 30_000);
  await o.step();
  assert.equal(o.calls("thread tell").length, 1, "one wake for one outcome");
});
