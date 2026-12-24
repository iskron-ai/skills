// The bb side of the parked word rule (graph @nks/nks-dev, node #14861): another seat's ok
// verdict closing the sleeping thread's share ends the run by the tact's own judgment — the
// progress line the seat merely sits for does not wake a model turn. The same line goes to the
// journal and to the parked seat's socket: only the journal's judgment may act on it.
// ISKRON_BRIDGE_PATH points the probes at another build.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite, REALM, ROOM } from "./dsh-kit.mjs";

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

/** A run whose first turn stood its seat and ended on an open share; the row sleeps parked. */
async function raised(t) {
  const o = await bb(t, {
    env: {
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_SEAT_KEEP: "1",
      FAKE_BB_HOLD_MS: "800",
      FAKE_CLIENT_NAME: "opencode-iskron",
      ISKRON_BRIDGE_DEATH_MS: "300",
      ISKRON_BB_LOST_MS: "2000",
    },
  });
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
  seat.name = seat.seatName.replace(/^.*:/, "");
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
  return { o, seat, seats, entries };
}

test("bb park words: another seat closing the share ends the thread without a model turn", async (t) => {
  const { o, seat, entries } = await raised(t);
  await pause(5_500); // past the unloaded session's own leave
  // The same line twice: in the journal (the share judgment's own matter) and as the frame the
  // parked seat merely sits for — only the journal's word may act.
  const closed = entry(4, "progress", {
    author_standing_id: LEAD,
    line: { key: "probe", verdict: "ok" },
    payload: { verdict: "ok" },
  });
  await o.room("open", [...entries, closed]);
  const frame = {
    type: "message",
    id: "bb-pw-4",
    room: { id: ROOM, seq: 7, realm: REALM, zachin: "probe", status: "open" },
    entry_id: 4,
    event_kind: "room.progress",
    to_standing_id: seat.standing,
    to_standing: seat.seatName,
    line: {
      entry_id: 4,
      at: "2026-12-24T12:00:00Z",
      kind: "progress",
      key: "probe",
      verdict: "ok",
      author: { kind: "standing", standing: "@tester:lead", name: "lead", karta: { seq: 931 } },
      fields: {},
    },
    body: "",
    provenance: { from_standing: "@tester:lead", from_karta_seq: 931, auth: "pat", via: "room" },
  };
  await o.fake.control({ ws_send_name: { name: seat.name, text: JSON.stringify(frame) } });
  let out = "";
  for (const end = Date.now() + 30_000; Date.now() < end;) {
    out += (await o.step()).out;
    if (/dormant_no_open_share/.test(out)) break;
    await pause(300);
  }
  assert.match(out, /invite 1: dormant_no_open_share/, out);
  assert.equal(o.run(1).state, "ended", JSON.stringify(o.run(1)));
  assert.equal(o.calls("thread tell").length, 0, "no model turn for another seat's line");
});
