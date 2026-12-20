// Whose revoke a seat_revoked names (graph @nks/nks-dev, #12607, #12745, #5042, #4911; case
// №6688, 20.12, machine daemon 8.38.0): our run's seat was ended by the platform at [13] («стояние
// отозвано», no author; the left carries ended_reason session_ended and no ended_by), the role was
// invited ownerless [14], the run's continuation took it on a new seat and lives — and a fresh
// invite [24] of the same role was refused seat_revoked. The platform's own end reason now marks
// the revoke as no person's. Without such a mark the left is a person's unless our registry holds
// the seat's clean exit: the machine and the person share one account, so a live run's seat
// revoked with no ended_by stays seat_revoked.
import assert from "node:assert/strict";
import { test } from "node:test";

import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const OLD = "11111111-1111-4111-8111-111111111111";
const NEW = "55555555-5555-4555-8555-555555555555";
const ACCOUNT = "66666666-6666-4666-8666-666666666666";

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
const joined = (n, seat, via) =>
  entry(n, "joined", {
    author_standing_id: seat,
    author_karta_node_id: KARTA,
    author_user_id: ACCOUNT,
    in_reply_to: via,
  });
/** A revoke's left as the journal carries it; `payload` — its end fields. */
const left = (n, seat, payload) =>
  entry(n, "left", {
    author_standing_id: null,
    author: null,
    line: { key: `member:${seat}` },
    payload: { reason: "revoked", ...payload },
  });

test("a fresh invite of the role is raised past the platform's revoke (session_ended) of our own row's earlier seat", async (t) => {
  const first = 5;
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    limit: 3,
    caseRoom: { status: "open", entries: [inviteEntry(first)] },
  });
  await o.queue([invite(first)]);
  assert.match((await o.step()).out, new RegExp(`invite ${first}: launched`));
  const lines = [
    inviteEntry(first),
    joined(6, OLD, first),
    entry(7, "progress", {
      author_standing_id: OLD,
      line: { key: "share", verdict: "partial" },
      payload: { verdict: "partial" },
    }),
  ];
  await o.room("open", lines);
  await o.queue([], [{ cursor: "s1", spawned_for: { invite: first, room: ROOM }, standing: OLD }]);
  await o.step();
  await o.until(first, (r) => r.state === "dormant", 30_000);
  // [13]: the platform ends the old seat (its own reason, no ended_by); [14]: the role invited
  // ownerless; a word wakes the run.
  const ownerless = entry(14, "invite", {
    to_karta_node_id: KARTA,
    author_standing_id: null,
    author: null,
    payload: { cause: "ownerless", gone_standing: OLD, holon: null },
  });
  const history = [...lines, left(13, OLD, { ended_reason: "session_ended" }), ownerless];
  await o.room("open", [...history, entry(15, "ask", { to_karta_node_id: KARTA })]);
  const woke = (await o.step()).out;
  assert.match(woke, new RegExp(`invite ${first}: dormant_woken_15, launched`), woke);
  // The continuation stands on the ownerless pair with a new seat and lives.
  const live = [...history, entry(15, "ask", { to_karta_node_id: KARTA }), joined(16, NEW, 14)];
  await o.room("open", live);
  await o.queue([], [{ cursor: "s2", spawned_for: { invite: 14, room: ROOM }, standing: NEW }]);
  await o.step();
  await o.until(first, (r) => r.standing_id === NEW && r.pair === 14, 20_000);
  // [24]: a fresh invite of the same role — raised, not refused seat_revoked.
  await o.room("open", [...live, inviteEntry(24)]);
  await o.queue([invite(24)]);
  const out = (await o.step()).out;
  assert.doesNotMatch(out, /seat_revoked/, out);
  assert.match(out, /invite 24: launched/, out);
});

// The review of 7ac5dc63: counting every seat of a live row as ours read a revoke by the account's
// person — no ended_by, no by.id, the seat's own account — as our release, and raised the role
// again against #12607.
test("a same-account revoke with no ended_by of a live run's seat stays seat_revoked", async (t) => {
  const first = 5;
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "30000" },
    limit: 3,
    caseRoom: { status: "open", entries: [inviteEntry(first)] },
  });
  await o.queue([invite(first)]);
  assert.match((await o.step()).out, new RegExp(`invite ${first}: launched`));
  const lines = [inviteEntry(first), joined(6, OLD, first)];
  await o.room("open", lines);
  await o.queue([], [{ cursor: "s1", spawned_for: { invite: first, room: ROOM }, standing: OLD }]);
  await o.step();
  await o.until(first, (r) => r.state === "raised" && r.standing_id === OLD, 20_000);
  await o.room("open", [...lines, left(9, OLD, { by: { user: ACCOUNT } }), inviteEntry(24)]);
  await o.queue([invite(24)]);
  const out = (await o.step()).out;
  assert.match(out, /invite 24: seat_revoked/, out);
  assert.doesNotMatch(out, /invite 24: launched/, out);
});
