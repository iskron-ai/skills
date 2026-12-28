import assert from "node:assert/strict";
import { test } from "node:test";

import { answeredRepeat, noteCardAnswer } from "../bridge/cardanswered.ts";
import { accountOfWhoami, authorOf, sameAccount } from "../bridge/orchestra-account.ts";
import { addresseeOf, inviteMine, seatIs } from "../shared/room-fields.ts";

test("nested seat addresses outrank repeating display names and role numbers", () => {
  const to = { realm: "r5", standing_seq: 12 };
  const other = { ...to, realm: "r6", standing: "@user:runner" };
  const f = { realm: "r5", karta_seq: 5, to, to_standing: other.standing };
  assert.equal(seatIs(f, other), false);
  assert.equal(seatIs(f, to), true);
  assert.equal(
    inviteMine({ ...f, line: { fields: { standing: other, karta: { realm: "r5", seq: 5 } } } }),
    false,
  );
  assert.equal(addresseeOf({ id: "12345678123412341234123456789012" }), null);
});
import { startRow } from "../bridge/demand-rows.ts";
import { seatField } from "../bridge/fields.ts";
import { mediatorKey } from "../bridge/mediator-outcome.ts";
import { clockNoticeFrame, clockNoticeText } from "../shared/clock-notices.ts";
import { caseOf } from "../shared/frame-text.ts";
import { eventKeyOf, recordKeyOf } from "../shared/seen.ts";
import { launchEnvelope, mergeSpawn, spawnJson, spawnReceipt } from "../shared/spawned-for.ts";

const old = "12345678-1234-4234-8234-123456789012";
test("the public author number survives launch without a handle; internal ids confer no identity", () => {
  const row = { realm: "r5", room_seq: 42, entry_id: 7, karta_seq: 3, author_user_seq: 17 };
  const own = accountOfWhoami("user_seq: 17");
  assert.equal(sameAccount(own, authorOf(startRow(row, "r5"))), true);
  assert.throws(() => startRow({ ...row, author_user_id: old }, "r5"));
  assert.throws(() => accountOfWhoami(`id ${old}`));
  assert.equal(authorOf({ author_user_id: old }), null);
});
test("a private fallback cannot suppress a card in another graph", () => {
  const mark = (room) =>
    noteCardAnswer(
      {
        params: {
          name: "iskron_case",
          arguments: { action: "answer", realm: "r5", room, in_reply_to: "[7]" },
        },
      },
      { result: {} },
    );
  const repeat = (realm) =>
    answeredRepeat({ type: "message", repeat: true, room: { realm, seq: 42, entry_id: 7 } });
  mark(old);
  assert.equal(repeat("r5"), false);
  mark("№42");
  assert.equal(repeat("r5"), true);
  assert.equal(repeat("r6"), false);
});
test("registration selects a public seat in the requested realm and echoes the numeric pair", () => {
  const expected = { realm: "r1", room: 42, invite: 7 };
  const own = {
    realm: "r1",
    standing_seq: 3,
    channel_seq: 9,
    holder_gen: 2,
    standing: "@probe:agent",
    spawned_for: { room: 42, invite: 7 },
  };
  const other = { ...own, realm: "r2" };
  const field = (secretary) =>
    seatField({ action: "register", seats: [{ ...own, secretary }] }, "register");
  assert.equal(field({ realm: "r2", standing_seq: 3 })?.secretary, "r2/s3");
  assert.equal(field(old), null);
  const read = (...seats) =>
    spawnReceipt({ action: "register", seats }, expected, { name: "agent" });
  assert.equal(read(other), null);
  for (const field of ["holder_gen", "channel_seq"])
    assert.equal(read({ ...own, [field]: undefined }), null);
  assert.deepEqual(read(other, own), own);
  assert.equal(read({ ...own, standing_seq: undefined, seat_id: old }), null);
});
const frame = (realm, kind = "ask") => ({
  type: "message",
  realm,
  room: { realm, seq: 42 },
  line: { kind },
  entry_id: 7,
});
test("launch is graph scoped even for a single foreign pair", () => {
  const pair = (r) => spawnJson(JSON.stringify(launchEnvelope(r, "42", 7)));
  assert.throws(() => mergeSpawn(pair("r1"), pair("r2")));
  const row = { realm: "r1", room_seq: 42, entry_id: 7, karta_seq: 3 };
  assert.throws(() => startRow(row, "r2"));
  const start = startRow(row, "r1");
  assert.equal(start.room_seq, 42);
  assert.equal("room" in start, false);
  for (const room of [0, null, "42", old, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => spawnJson(JSON.stringify({ realm: "r1", spawned_for: { room, invite: 7 } })),
      (e) => !e.message.includes(old),
    );
  }
});
test("record and event effects stay in their graph and phase", () => {
  const key = (...args) => recordKeyOf(frame(...args));
  assert.ok(key("r1"));
  assert.notEqual(key("r1"), key("r2"));
  assert.notEqual(key("r1"), key("r1", "answer"));
  const event = (realm) =>
    eventKeyOf({ ...frame(realm), provenance: { via: "room" }, event_id: 9 });
  assert.notEqual(event("r1"), event("r2"));
});
test("no private room fallback", () => {
  assert.equal(caseOf({ room: { realm: "r1", id: old } }), null);
});
test("reminders keep public addresses only", () => {
  const notice = {
    type: "message",
    provenance: {
      via: "platform",
      auth: "none",
      notice: "line_due",
      notice_data: {
        room: { seq: 42, realm: "r1", id: old },
        entry_id: 7,
        holder: { realm: "r2", standing_seq: 5, standing_id: old },
      },
    },
  };
  const clean = clockNoticeFrame(notice);
  assert.ok(!JSON.stringify(clean).includes(old));
  assert.match(clockNoticeText(clean), /№42/);
  assert.match(clockNoticeText(clean), /r2.*s5/);
});
test("mediator operation key survives retry", () => {
  const key = mediatorKey(undefined);
  assert.match(key, /^k_[A-Za-z0-9_-]{22}$/);
  assert.equal(mediatorKey(key), key);
  assert.notEqual(mediatorKey(undefined), key);
});
