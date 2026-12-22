// A sleep that ends is «session not returnable» (graph @nks/nks-dev, #12741 v5, #12941, #12946;
// LAB 10.12 on 32ad69f5, verify-8261 U12946, all three harnesses: a refused wake ended the row
// `wake_failed_<h>_exit_1` at once, but the daemon made no call on the seat — only the dead
// session's notice, answered `waiting`, the seat held for its holder an hour: no ownerless call,
// no new launch). The seat now goes by its own hand — for a harness whose seat is parked while it
// sleeps (#5042, #7493 v9), by the handed socket's own token (dshparkhand.ts) — and the platform's
// ownerless call raises the role again by the ended row's admission.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: "33333333-3333-4333-8333-333333333333",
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

/** A headless run asleep on its open share, then woken by a word its harness refuses. */
async function refusedWake(t, n, env = {}) {
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "1000", FAKE_CLAUDE_MODE: "fail-continue", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  // As LAB's api: the dead session's notice keeps the seat waiting for its holder.
  o.fake.state.endVest = true;
  await o.queue([headlessInvite("claude", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  return { o, seat };
}

const wake = async (o, n, seat) => {
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: seat }),
  ]);
  const woke = await o.step();
  assert.match(
    woke.out,
    new RegExp(`invite ${n}: dormant_woken_${n + 1}, claude_exit_1`),
    woke.out,
  );
};

// LAB 10.12 on b25f5c62, pi U12946: the dead session's death window had closed its MCP session
// and laid the end notice (holder_gone) before the wake; the revoke carried that session and the
// api read it as a person's — the stop trace, no ownerless call. The sleeping seat is parked now
// (#7493 v9, #12963): no death window closes it, and the refused wake ends it by its own token — never
// a DELETE a person's hand would be.
const ownEnds = (st) =>
  st.endEvents.filter(
    (e) => e.event === "session_deleted" || e.reason === "harness_session_deleted",
  );

test("headless: a refused wake past the death window sends no revoke a person's hand would be", async (t) => {
  const n = 252;
  const { o, seat } = await refusedWake(t, n, { ISKRON_BRIDGE_DEATH_MS: "300" });
  const st = o.fake.state;
  await new Promise((d) => setTimeout(d, 1000));
  assert.ok(!st.holderGone?.has(seat), "the parked seat does not wait for a holder");
  await wake(o, n, seat);
  const ended = await o.until(
    n,
    (r) => r.state === "ended" && !!r.own_revoke && r.own_revoke !== "due",
    30_000,
  );
  assert.equal(ended.own_revoke, "revoked", JSON.stringify(ended));
  assert.equal(ownEnds(st).length, 1, JSON.stringify(st.endEvents));
  assert.deepEqual(st.orders.human, [], "no DELETE, no stop");
});

test("headless: a refused wake ends the run and its seat goes by one own revoke; the ownerless call raises anew", async (t) => {
  const n = 242;
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "1000", FAKE_CLAUDE_MODE: "fail-continue" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  // As LAB's api: the dead session's notice keeps the seat waiting for its holder.
  o.fake.state.endVest = true;
  await o.queue([headlessInvite("claude", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: seat }),
  ]);
  const woke = await o.step();
  assert.match(
    woke.out,
    new RegExp(`invite ${n}: dormant_woken_${n + 1}, claude_exit_1`),
    woke.out,
  );
  const ended = await o.until(n, (r) => r.own_revoke === "revoked", 30_000);
  assert.equal(ended.why, "wake_failed_claude_exit_1");
  const st = o.fake.state;
  // The parked seat went to the continuation; refused, it ends by its own token (#12946).
  assert.equal(ownEnds(st).length, 1, JSON.stringify(st.endEvents));
  assert.deepEqual(st.orders.human, [], "no DELETE, no stop order");
  // The platform's ownerless call of the role in the same case: a new launch.
  const call = n + 2;
  await o.queue([{ ...headlessInvite("claude", call), author: null, attrs: {} }]);
  const next = await o.step();
  assert.match(next.out, new RegExp(`invite ${call}: launched`), next.out + next.err);
  assert.doesNotMatch(next.out, /caller_unknown/);
});
