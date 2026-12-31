// A headless run killed mid-turn with its share open, through the daemon end to end (graph
// @nks/nks-dev, #12941; case №6456 [23], [25], [28]): the seat the run's own bridge registered
// goes by one revoke carrying that seat's own MCP session — the fake models the api's rule
// (fake-orders.mjs): the seat's own session — ended_by self and the ownerless call; another or
// none — a person's. No stop order, no end event. The platform's ownerless call then raises the
// role again by inheritance.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { innerSeat } from "./fake-seat.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const KARTA = "r5#931";
const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: "r5/s804",
  author: "@tester:lead",
  payload: {},
  ...extra,
});
const share = (n, seat) =>
  entry(n - 1, "progress", {
    author_standing_id: seat,
    line: { key: "probe-share", verdict: "partial" },
    payload: { verdict: "partial" },
  });
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });

test("a LIVE headless run's empty composition still gets its stop order (#12941: only a gone process gets none)", async (t) => {
  const n = 312;
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "120000" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  const signal = (i, rooms, cause) => ({
    id: `s${i}`,
    standing: { id: seat, standing: `@tester:${seat}` },
    n: i,
    spawned_for: { invite: n, room: ROOM },
    cause: cause ?? (rooms.length ? "joined" : "left"),
    room: { id: ROOM },
    rooms: rooms.map((id) => ({ id })),
    at: `2026-11-09T10:00:0${i}Z`,
    cursor: `c${i}`,
  });
  await o.queue([], [signal(1, [ROOM])]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat && r.sat === true, 20_000);
  await o.queue([], [signal(1, [ROOM]), signal(2, []), signal(3, [], "idle_due")]);
  await o.step();
  const stops = o.fake.state.orders.human.filter((h) => h.method === "POST");
  assert.equal(stops.length, 1, JSON.stringify(o.fake.state.orders.human));
  assert.equal(stops[0].id, innerSeat(o.fake, seat));
  assert.equal(stops[0].body.reason_code, "composition_empty");
  assert.equal(o.fake.state.orders.human.filter((h) => h.method === "DELETE").length, 0);
});

// Claude Code returns to the same session, so its seat is parked when the session ends
// (orchestra-dsh-cases.ts; #5042, #7493 v9, #12963): the crashed run's seat then ends by the park's own token —
// the seat itself, as the own revoke — not by a DELETE.
test("headless crash with an open share: one own end of the seat, then the ownerless call inherits", async (t) => {
  const n = 302;
  const call = n + 2;
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "120000" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  const st = o.fake.state;
  // The harness dies mid-turn; nothing else is done.
  process.kill(o.seats()[0].harness, "SIGKILL");
  const ended = await o.until(
    n,
    (r) => r.state === "ended" && !!r.own_revoke && r.own_revoke !== "due",
    30_000,
  );
  assert.equal(ended.own_revoke, "revoked", JSON.stringify(ended));
  const own = st.endEvents.filter(
    (e) => e.event === "session_deleted" || e.reason === "harness_session_deleted",
  );
  assert.equal(own.length, 1, `one own end: ${JSON.stringify(st.endEvents)}`);
  assert.deepEqual(st.orders.human, [], "no DELETE, no stop order");
  // The api writes the ownerless call for the seat's own end.
  st.caseRooms[ROOM].entries.push(
    entry(n + 1, "left", {
      author_standing_id: seat,
      payload: { reason: "revoked", ended_by: "self", by: { id: seat } },
    }),
    entry(call, "invite", {
      author_standing_id: null,
      author: null,
      to_karta_node_id: KARTA,
      payload: { cause: "ownerless", gone_standing: seat },
    }),
  );
  assert.equal(
    st.endEvents.filter((e) => e.event === "process_died").length,
    0,
    "no end event that only marks the holder gone",
  );
  // The next tact: the platform's ownerless call raises the role by the ended row's admission.
  await o.queue([{ ...headlessInvite("claude", call), author: null, attrs: {} }]);
  const next = await o.step();
  assert.match(next.out, new RegExp(`invite ${call}: launched`), next.out + next.err);
  assert.doesNotMatch(next.out, /caller_unknown/);
});
