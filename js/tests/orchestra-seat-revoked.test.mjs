import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { revokedForRole } from "../bridge/orchestra-seat-revoked.ts";
import { GOOD, invite, leading, leftEntry, ROOM } from "./orchestra-raise-kit.mjs";

const role = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const seat = "33333333-3333-4333-8333-333333333333";
const entries = (reason, authorRole = role) =>
  parseCasePage({
    cursor: 3,
    items: [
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
  }).entries;

test("revoked seat blocks only its role in the same case", () => {
  assert.equal(revokedForRole(entries("revoked"), role).revoked, true);
  assert.equal(revokedForRole(entries("expired"), role).revoked, false);
  assert.equal(revokedForRole(entries("leave"), role).revoked, false);
  assert.equal(revokedForRole(entries("revoked", other), role).revoked, false);
  const missing = entries("revoked").slice(1);
  assert.deepEqual(revokedForRole(missing, role).unmatched, [seat]);
  assert.equal(revokedForRole(entries("revoked"), role, new Set([seat])).revoked, false);
  assert.equal(
    revokedForRole(entries("revoked"), role, new Set([seat]), new Set([seat])).revoked,
    true,
  );
  const self = entries("revoked");
  self[1].author_standing_id = seat;
  assert.equal(revokedForRole(self, role).revoked, false);
  assert.equal(revokedForRole(self, role, new Set(), new Set([seat])).revoked, true);
  self[1].author_standing_id = other;
  assert.equal(revokedForRole(self, role, new Set([seat])).revoked, true);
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

test("left's by: own account defers to the registry, another account is foreign", () => {
  const j = { ...joined, author_user_id: user };
  const mine = page([j, leftEntry(2, seat, "revoked", { karta: role, by: user })]);
  assert.equal(revokedForRole(mine, role, new Set([seat])).revoked, false);
  assert.equal(revokedForRole(mine, role).revoked, true);
  const theirs = page([j, leftEntry(2, seat, "revoked", { karta: role, by: stranger })]);
  assert.equal(revokedForRole(theirs, role, new Set([seat])).revoked, true);
  const old = page([j, leftEntry(2, seat, "revoked")]);
  assert.equal(revokedForRole(old, role, new Set([seat])).revoked, false);
  assert.equal(revokedForRole(old, role).revoked, true);
});

// The journal as LAB wrote it (stand run, 2026-12-06, case №6338; one account holds every seat):
// a2 was revoked by the person's seat — the left is the platform's, `by` names the account.
const LAB = {
  account: "1a5fd3d0-9db7-40e4-b27d-99e050335f42",
  role: "841e8256-f131-4420-9b6b-da560f991e3a",
  a2: "a4f9d0c7-f5e5-48c6-b75c-08370fb38dca",
};
const labJoined = {
  id: 8,
  at: "2026-12-06T08:33:14.458250Z",
  kind: "joined",
  author_kind: "standing",
  author_standing_id: LAB.a2,
  author_user_id: LAB.account,
  author_karta_node_id: LAB.role,
  to_standing_id: LAB.a2,
  line: { key: `member:${LAB.a2}`, verdict: "ok" },
  payload: { heir: true, via: "invite" },
};
const labLeft = (user = LAB.account) => ({
  id: 9,
  at: "2026-12-06T08:33:18.910689Z",
  kind: "left",
  author_kind: "platform",
  author_standing_id: null,
  author_user_id: null,
  author_karta_node_id: null,
  to_standing_id: LAB.a2,
  line: { key: `member:${LAB.a2}`, verdict: "bad" },
  payload: {
    by: { handle: "@stand-run-7061a0379dcd", name: "stand-run-7061a0379dcd", user },
    karta: { id: LAB.role, seq: 5 },
    reason: "revoked",
  },
});

test("LAB journal: the left's karta names the role, another account's by is foreign", () => {
  // No joined entry: the role is the left's own karta.
  assert.deepEqual(revokedForRole(page([labLeft()]), LAB.role), { revoked: true, unmatched: [] });
  assert.equal(revokedForRole(page([labLeft()]), other).revoked, false);
  // Same account: the registry decides as before — an own exit there is not counted.
  const own = new Set([LAB.a2]);
  assert.equal(revokedForRole(page([labJoined, labLeft()]), LAB.role, own).revoked, false);
  assert.equal(revokedForRole(page([labJoined, labLeft()]), LAB.role).revoked, true);
  // Another account in `by` is foreign whatever the registry says.
  const theirs = page([labJoined, labLeft(stranger)]);
  assert.equal(revokedForRole(theirs, LAB.role, own).revoked, true);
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
