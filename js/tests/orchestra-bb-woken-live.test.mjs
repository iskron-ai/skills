// The end-to-end shape of the woken bb seat (graph @nks/nks-dev, node #14806, unit probe
// orchestra-bb-woken-raised.test.mjs): a woken thread whose seat returned from disk and is held
// by a live session of the same thread (FAKE_BB_SEAT_KEEP) goes raised and survives a short
// raise window; a thread whose seat nobody holds ends by the window. The woken turn is kept
// busy past the window by the control's holdMs, so only the binding — not the turn's own end —
// can take the row out of "launched". ISKRON_BRIDGE_PATH points the probe at another build.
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

/** A bb run raised on a short raise window, its first turn over and its seat parked. */
async function raisedLive(t) {
  const o = await bb(t, {
    env: {
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_SEAT_KEEP: "1",
      FAKE_BB_HOLD_MS: "800",
      FAKE_CLIENT_NAME: "opencode-iskron",
      ISKRON_BRIDGE_DEATH_MS: "300",
      ISKRON_BB_LOST_MS: "2000",
      ISKRON_ORCHESTRA_RAISE_WINDOW_MS: "5000",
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
      line: { key: "probe", verdict: "partial" },
      payload: { verdict: "partial" },
    }),
  ];
  await o.room("open", entries);
  await o.queue([]);
  await o.until(1, (r) => r.state === "dormant", 40_000);
  seat.name = seat.seatName.replace(/^.*:/, "");
  const said = async (re, ms = 30_000) => {
    let out = "";
    for (const end = Date.now() + ms; Date.now() < end;) {
      out += (await o.step()).out;
      if (re.test(out)) return out;
      await pause(300);
    }
    assert.match(out, re);
  };
  return { o, seat, seats, said };
}

test("bb woken live: the seat returned from disk binds the woken thread raised, past the raise window", async (t) => {
  const { o, seat, seats, said } = await raisedLive(t);
  // The woken turn stays busy past the short window: only the binding can leave "launched".
  o.set({ holdMs: 60_000 });
  // The register gate is down at the wake: the seat returns by its record without a new
  // registration (#14806 — «вернулось с диска … без новой регистрации»), so no registration
  // proof can raise the row; only the live holder of the same thread can.
  o.fake.state.registerRefuseNext = [{ status: 503, text: "register down", rule: "unavailable" }];
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-c1" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  // The seat returned from disk by its hold record, held by the live session of the same thread.
  const second = await waitFor(() => seats()[1], "the woken turn's seat");
  assert.ok(String(second.resumed).startsWith(`${seat.name}--931--`), JSON.stringify(seats()));
  // Past the short raise window the row survives: the live seat of the same thread keeps it raised.
  await pause(6000);
  const out = (await o.step()).out + (await o.step()).out;
  assert.doesNotMatch(out, /bb_no_seat_terminated/, out);
  assert.equal(o.run(1).state, "raised", JSON.stringify(o.run(1)));
  assert.equal(o.calls("thread tell").length, 1, "one tell for one word");
});

test("bb woken live: a thread whose seat nobody holds ends by the raise window", async (t) => {
  const { o, seat, said } = await raisedLive(t);
  o.set({ holdMs: 60_000 });
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-c2" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  // The woken runtime dies at once, before its bridge holds anything: nobody holds the seat.
  const { runtimePid } = JSON.parse(readFileSync(o.state, "utf8")).threads[o.run(1).bb.thread];
  process.kill(runtimePid, "SIGKILL");
  await pause(6000); // past the short window, no tact in between
  const out = await o.step();
  assert.match(out.out, /invite 1: bb_no_seat_terminated/, out.out);
  assert.equal(o.run(1).state, "no_seat", JSON.stringify(o.run(1)));
  assert.equal(o.run(1).why, "bb_no_seat_terminated");
});
