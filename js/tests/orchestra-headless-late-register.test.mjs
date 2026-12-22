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

// Claude Code's `--resume` returns to the same session: its clean exit sleeps on the parked seat
// (orchestra-dsh-cases.ts; #5042, #7493 v9, #12963) — the seat bound, nothing revoked.
test("a fast turn registered during a long tact: the row learns its seat and sleeps on it", async (t) => {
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
  const row = await o.until(fast, (r) => r.state === "dormant", 40_000);
  assert.equal(row.standing_id, seat, `the row learned its seat: ${JSON.stringify(row)}`);
  assert.deepEqual(row.dormant.seats, [seat], JSON.stringify(row));
  assert.deepEqual(o.fake.state.orders.human, [], "no revoke, no stop");
});
