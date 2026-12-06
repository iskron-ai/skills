import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { revokedForRole } from "../bridge/orchestra-seat-revoked.ts";
import { GOOD, invite, leading, leftEntry, ROOM } from "./orchestra-raise-kit.mjs";

const role = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const seat = "33333333-3333-4333-8333-333333333333";
/** This bridge's own order on the seat, sent before the left's time (LAB's 08:33:02). */
const ownAt = [{ seat, at: "2026-12-06T08:33:00Z" }];
const entries = (reason, authorRole = role) =>
  parseCasePage({
    cursor: 3,
    items: [
      { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: authorRole },
      {
        id: 2,
        at: "2026-12-06T08:33:02.604155Z",
        kind: "left",
        author_standing_id: null,
        line: { key: `member:${seat}` },
        payload: { reason },
      },
      { id: 3, kind: "invite", to_karta_node_id: role },
    ],
  }).entries;

test("revoked seat blocks only its role in the same case", () => {
  assert.equal(revokedForRole(entries("revoked"), role).revoked, true);
  assert.equal(revokedForRole(entries("expired"), role).revoked, false);
  assert.equal(revokedForRole(entries("leave"), role).revoked, false);
  assert.equal(revokedForRole(entries("revoked", other), role).revoked, false);
  const missing = entries("revoked").slice(1);
  assert.deepEqual(revokedForRole(missing, role).unmatched, [seat]);
  assert.equal(revokedForRole(entries("revoked"), role, ownAt).revoked, false);
  assert.equal(revokedForRole(entries("revoked"), role, ownAt, new Set([seat])).revoked, true);
  // A process exit is no own release: only the own order before the left is.
  const late = [{ seat, at: "2026-12-06T08:34:00Z" }];
  assert.equal(revokedForRole(entries("revoked"), role, late).revoked, true);
  const self = entries("revoked");
  self[1].author_standing_id = seat;
  assert.equal(revokedForRole(self, role).revoked, true);
  assert.equal(revokedForRole(self, role, ownAt).revoked, false);
  assert.equal(revokedForRole(self, role, ownAt, new Set([seat])).revoked, true);
  self[1].author_standing_id = other;
  assert.equal(revokedForRole(self, role, ownAt).revoked, true);
});

const user = "44444444-4444-4444-8444-444444444444";
const stranger = "55555555-5555-4555-8555-555555555555";
const page = (items) => parseCasePage({ cursor: items.length, items }).entries;
const joined = { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: role };

test("left's own karta names the role without a joined entry", () => {
  const r = revokedForRole(page([leftEntry(1, seat, "revoked", { karta: role })]), role);
  assert.deepEqual(r, { revoked: true, unmatched: [] });
  const o = revokedForRole(page([leftEntry(1, seat, "revoked", { karta: other })]), role);
  assert.deepEqual(o, { revoked: false, unmatched: [] });
  const stale = page([joined, leftEntry(2, seat, "revoked", { karta: other })]);
  assert.equal(revokedForRole(stale, role).revoked, false);
});

test("left's by: own account defers to the own order, another account is foreign", () => {
  const j = { ...joined, author_user_id: user };
  const mine = page([j, leftEntry(2, seat, "revoked", { karta: role, by: user })]);
  assert.equal(revokedForRole(mine, role, ownAt).revoked, false);
  assert.equal(revokedForRole(mine, role).revoked, true);
  const theirs = page([j, leftEntry(2, seat, "revoked", { karta: role, by: stranger })]);
  assert.equal(revokedForRole(theirs, role, ownAt).revoked, true);
  const old = page([j, leftEntry(2, seat, "revoked")]);
  assert.equal(revokedForRole(old, role, ownAt).revoked, false);
  assert.equal(revokedForRole(old, role).revoked, true);
});

test("fresh invite: left with karta and no joined entry is seat_revoked", async (t) => {
  const o = await leading(t);
  await o.queue([invite(3, GOOD)]);
  o.fake.state.caseRooms[ROOM] = {
    status: "open",
    entries: [
      leftEntry(2, seat, "revoked", { karta: role, by: user }),
      { id: 3, kind: "invite", to_karta_node_id: role },
    ],
  };
  const r = await o.step();
  assert.match(r.out, /invite 3: seat_revoked/, r.out);
  assert.doesNotMatch(r.out, /seat_revoked_unmatched/, r.out);
  assert.equal(o.launches().length, 0);
});

for (const [reason, authorRole, blocked] of [
  ["revoked", role, true],
  ["expired", role, false],
  ["revoked", other, false],
]) {
  test(`fresh invite: ${reason} seat of ${authorRole === role ? "same" : "another"} role`, async (t) => {
    const o = await leading(t);
    await o.queue([invite(3, GOOD)]);
    o.fake.state.caseRooms[ROOM] = {
      status: "open",
      entries: [
        { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: authorRole },
        {
          id: 2,
          kind: "left",
          author_standing_id: null,
          line: { key: `member:${seat}` },
          payload: { reason },
        },
        { id: 3, kind: "invite", to_karta_node_id: role },
      ],
    };
    const r = await o.step();
    assert.match(r.out, blocked ? /invite 3: seat_revoked/ : /invite 3: launched/, r.out);
    assert.equal(o.launches().length, blocked ? 0 : 1);
  });
}
