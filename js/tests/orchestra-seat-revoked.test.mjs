import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { revokedForRole } from "../bridge/orchestra-seat-revoked.ts";
import { GOOD, invite, leading, ROOM } from "./orchestra-raise-kit.mjs";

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
