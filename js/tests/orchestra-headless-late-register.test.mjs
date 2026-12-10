// A run's registration is laid before its exit is judged (graph @nks/nks-dev, #12904, #12941;
// LAB 10.12 on 32ad69f5, Claude U10 and run 124828Z: a turn of a few seconds stood its first seat
// by name while a long tact ran; the observer's pass, queued before the registration's proof, saw
// the exit first and ended the row unseated — `late registration … not bound`: seat null, no own
// revoke, the share judged «no line»). Here the tact is long because a second launch names its
// session late; the first run's register is slow, so the observer's pass is queued before it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const inviteEntry = (n) => ({
  id: n,
  kind: "invite",
  to_standing_id: null,
  to_karta_node_id: KARTA,
  in_reply_to: null,
  author_standing_id: "33333333-3333-4333-8333-333333333333",
  author: "@tester:lead",
  payload: {},
});

test("a fast turn registered during a long tact: the row learns its seat, its clean exit takes one own revoke", async (t) => {
  const [fast, slow] = [402, 404];
  const o = await leadingHeadless(t, "claude", {
    env: {
      FAKE_HEADLESS_HOLD_MS: "1500",
      FAKE_CLAUDE_SLOW_INVITE: String(slow),
      FAKE_CLAUDE_SLOW_MS: "14000",
    },
    caseRoom: { status: "open", entries: [inviteEntry(fast), inviteEntry(slow)] },
  });
  o.fake.state.standingRegisterDelayMs = 6000; // the registration comes after an observer tick
  await o.queue([headlessInvite("claude", fast), headlessInvite("claude", slow)]);
  const step = await o.step();
  assert.match(step.out, new RegExp(`invite ${fast}: launched`), step.out + step.err);
  const seat = await o.seat(0, 30_000);
  const row = await o.until(fast, (r) => r.state === "ended", 40_000);
  assert.equal(row.standing_id, seat, `the row learned its seat: ${JSON.stringify(row)}`);
  assert.equal(row.own_revoke, "revoked", JSON.stringify(row));
  const revokes = o.fake.state.orders.human.filter((h) => h.method === "DELETE" && h.id === seat);
  assert.equal(revokes.length, 1, JSON.stringify(o.fake.state.orders.human));
  assert.equal(revokes[0].ended_by, "self", "with the seat's own session");
  assert.equal(o.fake.state.orders.human.filter((h) => h.method === "POST").length, 0);
});
