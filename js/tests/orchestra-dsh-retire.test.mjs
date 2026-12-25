// A sleeping dsh run is retired as a live raised agent is (graph @nks/nks-dev, #5042, #5041,
// #10995 v15; case №6685, the owner's word of 20.12): the orchestrator counts no wakes and judges
// no open share — no window, no closed case ends the sleep. The platform's "to stop" on the raised
// tape (idle_due) is followed by the re-read and a stop order composition_empty; besides it, only
// an explicit stop order on the seat or the agent's own leave ends it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const SEAT = "11111111-1111-4111-8111-111111111111";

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
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const share = (n) =>
  entry(n, "progress", {
    author_standing_id: SEAT,
    line: {
      key: "probe-share",
      verdict: "partial",
      due: new Date(Date.now() + 60 * 60_000).toISOString(),
    },
    payload: { verdict: "partial" },
  });

async function asleep(t, n, env = {}) {
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n), share(n + 1)] },
  });
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 30_000);
  return o;
}

test("dsh retire: the sleep outlives the old 3 h window — no window ends it", async (t) => {
  const n = 501;
  const o = await asleep(t, n, { ISKRON_ORCHESTRA_DORMANT_WINDOW_MS: "500" });
  await new Promise((d) => setTimeout(d, 1200));
  const out = (await o.step()).out;
  assert.doesNotMatch(out, /dormant_window/, out);
  assert.equal(o.run(n).state, "dormant");
});

test("dsh retire: a closed calling case does not end the sleep, and a word still wakes it", async (t) => {
  const n = 511;
  const o = await asleep(t, n);
  await o.room("closed", [inviteEntry(n), share(n + 1)]);
  const quiet = (await o.step()).out;
  assert.doesNotMatch(quiet, /dormant_case_closed/, quiet);
  assert.equal(o.run(n).state, "dormant");
  await o.room("closed", [
    inviteEntry(n),
    share(n + 1),
    entry(n + 2, "said", { to_standing_id: SEAT }),
  ]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: dormant_woken_${n + 2}, launched`));
});

test("dsh retire: the platform's idle_due on the raised tape — re-read, stop order composition_empty, ended", async (t) => {
  const n = 521;
  const o = await asleep(t, n);
  const sig = (i, extra) => ({
    id: `s${i}`,
    cursor: `c${i}`,
    n: i,
    standing: SEAT,
    spawned_for: { invite: n, room: ROOM },
    room: { id: ROOM },
    rooms: [],
    ...extra,
  });
  await o.queue([], [sig(2, { cause: "left" }), sig(3, { cause: "idle_due" })]);
  const out = (await o.step()).out;
  assert.match(out, new RegExp(`invite ${n}: dormant_composition_empty`), out);
  const stops = o.fake.state.orders.human.filter((h) => h.method === "POST" && h.id === SEAT);
  assert.equal(stops.length, 1, JSON.stringify(o.fake.state.orders.human));
  assert.equal(stops[0].body.reason_code, "composition_empty");
  assert.equal(stops[0].body.if_signal_n, 3);
  const ended = o.run(n);
  assert.equal(ended.state, "ended");
  assert.equal(ended.why, "dormant_composition_empty");
  assert.equal(o.dshCalls().length, 1, "no continuation");
});

test("dsh retire: an explicit stop order on the sleeping seat ends it", async (t) => {
  const n = 531;
  const o = await asleep(t, n);
  await o.stopOrder(SEAT);
  await o.step();
  const ended = await o.until(n, (r) => r.state === "ended");
  assert.equal(ended.why, "stop_ordered_elsewhere");
  assert.equal(o.dshCalls().length, 1, "a stop order does not wake a continuation");
});
