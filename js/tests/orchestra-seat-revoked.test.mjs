import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parseCasePage } from "../bridge/orchestra-case-read.ts";
import { revokedForRole } from "../bridge/orchestra-seat-revoked.ts";
import { casePage } from "./fake-cases.mjs";
import { GOOD, invite, leading, leftEntry, RN, ROOM } from "./orchestra-raise-kit.mjs";

const role = "r5#931";
const other = "r5#932";
const seat = "r5/s803";
const entries = (reason, authorRole = role) =>
  parseCasePage(
    casePage(
      [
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
      { realm: "r5" },
    ),
  ).entries;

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
  self[1].author_standing_id = "r5/s802";
  assert.equal(revokedForRole(self, role, new Set([seat])).revoked, true);
});

const user = "44";
const stranger = "55";
const third = "r5/s805";
const page = (items) => parseCasePage(casePage(items, { realm: "r5" })).entries;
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

test("left's by.id: only the seat itself is its own release, any other seat is foreign", () => {
  const sat = "r5/s806";
  const left = (who, by) => page([joined, leftEntry(2, who, "revoked", { karta: role, byId: by })]);
  // The fifth argument is the run-seat groups an earlier rule took as parenthood: ignored now,
  // passed so the probe fails on that rule.
  const rev = (who, by, own = new Set(), groups = []) =>
    revokedForRole(left(who, by), role, own, new Set(), groups).revoked;
  // Self: not counted, with or without the registry.
  assert.equal(rev(seat, seat), false);
  assert.equal(rev(seat, seat, new Set([seat])), false);
  // (i) A registered run's seat revoking an unrelated seat: foreign.
  assert.equal(rev(third, seat, new Set(), [[seat]]), true);
  // (ii) A satellite revoking its parent: foreign.
  assert.equal(rev(seat, sat, new Set([seat]), [[seat, sat]]), true);
  // A parent revoking its satellite, the left without satellite_of: foreign — nothing links the two.
  assert.equal(rev(sat, seat, new Set(), [[seat]]), true);
  // Another seat: foreign, even with an own exit in the registry.
  assert.equal(rev(seat, third, new Set([seat]), [[seat]]), true);
  // A foreign stop order on the seat still counts it.
  assert.equal(revokedForRole(left(seat, seat), role, new Set(), new Set([seat])).revoked, true);
});

test("left's satellite_of: the parent revoking its satellite is own, a third seat is not", () => {
  const sat = "r5/s806";
  const left = (who, by, satelliteOf) =>
    page([joined, leftEntry(2, who, "revoked", { karta: role, byId: by, satelliteOf })]);
  const rev = (who, by, satelliteOf) => revokedForRole(left(who, by, satelliteOf), role).revoked;
  assert.equal(left(sat, seat, seat)[1].satellite_of, seat);
  // The parent named by satellite_of revokes its satellite: own.
  assert.equal(rev(sat, seat, seat), false);
  // satellite_of present, a third seat revokes: foreign.
  assert.equal(rev(sat, third, seat), true);
  // A satellite revokes its parent; the parent's left has no satellite_of: foreign.
  assert.equal(rev(seat, sat), true);
  // Self with satellite_of: still own; a foreign stop order still counts it.
  assert.equal(rev(sat, sat, seat), false);
  const stopped = revokedForRole(left(sat, seat, seat), role, new Set(), new Set([sat]));
  assert.equal(stopped.revoked, true);
  // Only a seat's address {realm, standing_seq} is satellite_of; any other shape is absent: the parent is foreign.
  for (const shape of [{ realm: "r5" }, "@tester:seat", 42, null]) {
    const e = page([joined, leftEntry(2, sat, "revoked", { karta: role, byId: seat })]);
    e[1] = parseLeftWith(sat, seat, shape);
    assert.equal(e[1].satellite_of, null, JSON.stringify(shape));
    assert.equal(revokedForRole(e, role).revoked, true, JSON.stringify(shape));
  }
});

const parseLeftWith = (gone, by, satelliteOf) =>
  page([
    {
      id: 2,
      kind: "left",
      author_standing_id: null,
      line: { key: `member:${gone}` },
      payload: {
        reason: "revoked",
        by: { id: by },
        karta: { id: role },
        satellite_of: satelliteOf,
      },
    },
  ])[0];

// The lefts as LAB wrote them with nks-api b1e5fdcd (stand run 2026-12-07, case №6338):
// satellite_of is the parent seat's id as a plain string.
test("LAB journal with satellite_of: the parent's revoke is own, a third seat's is foreign", () => {
  const R = "r5#901";
  const p = "r5/s902";
  const lead = "r5/s903";
  const lab = (gone, by) => ({
    id: 6,
    kind: "left",
    author_standing_id: null,
    line: { key: `member:${gone}` },
    payload: {
      by: { id: by },
      karta: { id: R, seq: Number(R.slice(3)) },
      reason: "revoked",
      satellite_of: p,
    },
  });
  const s1 = "r5/s904";
  const s2 = "r5/s905";
  assert.equal(page([lab(s1, p)])[0].satellite_of, p);
  assert.equal(revokedForRole(page([lab(s1, p)]), R).revoked, false);
  assert.equal(revokedForRole(page([lab(s2, lead)]), R).revoked, true);
});

// The left as LAB wrote it with nks-api cdffdc29 (stand run 2026-12-07, case №6338): by = {id}
// of the revoking seat's session — the seat itself, another seat, or a satellite's parent.
const LAB2 = {
  role: "r5#906",
  lead: "r5/s907",
  a1: "r5/s908",
  a2: "r5/s909",
  p4: "r5/s910",
  s4: "r5/s911",
};
const labLeftById = (gone, by) => ({
  id: 6,
  kind: "left",
  author_kind: "platform",
  author_standing_id: null,
  author_user_id: null,
  author_karta_node_id: null,
  to_standing_id: gone,
  line: { key: `member:${gone}`, verdict: "bad" },
  payload: {
    by: { id: by },
    karta: { id: LAB2.role, seq: Number(LAB2.role.slice(3)) },
    reason: "revoked",
  },
});

test("LAB journal with by.id: self is own, another seat and a satellite's parent are foreign", () => {
  const rev = (gone, by, own = new Set(), groups = []) =>
    revokedForRole(page([labLeftById(gone, by)]), LAB2.role, own, new Set(), groups).revoked;
  assert.equal(page([labLeftById(LAB2.a1, LAB2.a1)])[0].by_standing, LAB2.a1);
  assert.equal(rev(LAB2.a1, LAB2.a1), false);
  assert.equal(rev(LAB2.a2, LAB2.lead, new Set([LAB2.a2]), [[LAB2.a2]]), true);
  assert.equal(rev(LAB2.s4, LAB2.p4, new Set(), [[LAB2.p4]]), true);
  assert.equal(rev(LAB2.s4, LAB2.p4), true);
});

// The journal as LAB wrote it (stand run, 2026-12-06, case №6338; one account holds every seat):
// a2 was revoked by the person's seat — the left is the platform's, `by` names the account.
const LAB = {
  account: "912",
  role: "r5#913",
  a2: "r5/s914",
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
    karta: { id: LAB.role, seq: Number(LAB.role.slice(3)) },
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

// At the step boundary, a fresh invite of the role after its satellite's revoke, the left in
// LAB's shape (nks-api b1e5fdcd: by = {id}, satellite_of a string id).
const parent = "r5/s807";
for (const [what, by, satelliteOf, blocked] of [
  ["the parent revokes its satellite, satellite_of its address: launched", parent, parent, false],
  ["a third seat revokes, satellite_of the parent: seat_revoked", third, parent, true],
  [
    "satellite_of without the seat's number: absent, the parent is foreign: seat_revoked",
    parent,
    { realm: "r5" },
    true,
  ],
]) {
  test(`fresh invite: ${what}`, async (t) => {
    const o = await leading(t);
    await o.queue([invite(3, GOOD)]);
    o.fake.state.caseRooms[ROOM] = {
      status: "open",
      entries: [
        { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: role },
        {
          id: 2,
          kind: "left",
          author_kind: "platform",
          author_standing_id: null,
          line: { key: `member:${seat}` },
          payload: {
            by: { id: by },
            karta: { id: role, seq: 931 },
            reason: "revoked",
            satellite_of: satelliteOf,
          },
        },
        { id: 3, kind: "invite", to_karta_node_id: role },
      ],
    };
    const r = await o.step();
    assert.match(r.out, blocked ? /invite 3: seat_revoked/ : /invite 3: launched/, r.out);
    assert.doesNotMatch(r.out, blocked ? /launched/ : /seat_revoked/, r.out);
    assert.equal(o.launches().length, blocked ? 0 : 1);
  });
}

// Live 09.12, case №6418 [205]: our own stop order on the seat of the earlier run reads in the
// journal as a person's (#10052) — it is our end, the role is raised again; a person's stop
// recorded on the row, or a seat we never ordered, still blocks.
const earlier = (fields) => ({
  realm: RN,
  room: ROOM,
  invite: 2,
  karta: 931,
  state: "ended",
  at: "2026-12-09T10:00:00.000Z",
  standing_id: seat,
  ...fields,
});
for (const [what, row, blocked] of [
  [
    "our own stop order recorded sent on the seat: launched",
    earlier({ sent: [{ order: "r5-o1", seat, reason: "client_exited" }] }),
    false,
  ],
  [
    "our own order of an earlier build (order_id among orders): launched",
    earlier({ order_id: "r5-o1", orders: ["r5-o1"] }),
    false,
  ],
  [
    "a person's stop recorded on the row beside our order: seat_revoked",
    earlier({
      sent: [{ order: "r5-o1", seat, reason: "client_exited" }],
      foreign_stop: { id: "p1", state: "done", at: "t" },
    }),
    true,
  ],
  ["no order of ours on the seat: seat_revoked", earlier({}), true],
])
  test(`fresh invite after a left by person: ${what} (#12863)`, async (t) => {
    const o = await leading(t);
    writeFileSync(
      join(o.dir, "run", "orchestra-runs.json"),
      JSON.stringify({ runs: { [`${RN}|${ROOM}|2`]: row } }) + "\n",
    );
    await o.queue([invite(3, GOOD)]);
    o.fake.state.caseRooms[ROOM] = {
      status: "open",
      entries: [
        { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: role },
        {
          id: 2,
          kind: "left",
          author_kind: "platform",
          author_standing_id: null,
          line: { key: `member:${seat}` },
          payload: { karta: { id: role, seq: 931 }, reason: "revoked", ended_by: "person" },
        },
        { id: 3, kind: "invite", to_karta_node_id: role },
      ],
    };
    const r = await o.step();
    assert.match(r.out, blocked ? /invite 3: seat_revoked/ : /invite 3: launched/, r.out);
    assert.equal(o.launches().length, blocked ? 0 : 1);
  });

// Case №6388, nks-api f55a8162 (#4949): the left says who ended the seat. A process death —
// ended_by self, harness_event process_died, no by — is the seat's own end: the role is raised
// again; a person's revoke from another seat is foreign; a left without the fields — as before.
const ENDS = [
  [
    "process death (ended_by self, process_died, no by): launched",
    { ended_by: "self", ended_reason: "session_ended", harness_event: "process_died" },
    false,
  ],
  [
    "a person's revoke from another seat: seat_revoked",
    { ended_by: "person", by: { id: third } },
    true,
  ],
  // LAB 08.12 (stand run, ~/.iskron-review/lab-6388): a revoke from another seat's session.
  [
    "another seat's revoke as LAB writes it (ended_by self, by.id that seat): seat_revoked",
    { ended_by: "self", by: { id: third } },
    true,
  ],
  ["a platform end, reason gone: launched", { ended_reason: "gone" }, false],
  ["no new fields, no registry exit: seat_revoked as before", {}, true],
];
for (const [what, fields, blocked] of ENDS)
  test(`fresh invite: ${what}`, async (t) => {
    const o = await leading(t);
    await o.queue([invite(3, GOOD)]);
    o.fake.state.caseRooms[ROOM] = {
      status: "open",
      entries: [
        { id: 1, kind: "joined", author_standing_id: seat, author_karta_node_id: role },
        {
          id: 2,
          kind: "left",
          author_kind: "platform",
          author_standing_id: null,
          line: { key: `member:${seat}` },
          payload: { karta: { id: role, seq: 931 }, reason: "revoked", ...fields },
        },
        { id: 3, kind: "invite", to_karta_node_id: role },
      ],
    };
    const r = await o.step();
    assert.match(r.out, blocked ? /invite 3: seat_revoked/ : /invite 3: launched/, r.out);
    assert.doesNotMatch(r.out, blocked ? /launched/ : /seat_revoked/, r.out);
    assert.equal(o.launches().length, blocked ? 0 : 1);
  });

test("only the stopping seat's later explicit invite can replace a stopped worker", () => {
  const rows = entries("revoked");
  rows[1].by_standing = other;
  const call = rows[2];
  call.author_standing_id = other;
  const blocked = (e) => revokedForRole(rows, role, undefined, undefined, [], e).revoked;
  assert.equal(blocked(call), false);
  assert.equal(blocked({ ...call, n: 1 }), true);
  assert.equal(blocked({ ...call, author_standing_id: null }), true);
  assert.equal(blocked({ ...call, author_standing_id: stranger }), true);
  assert.equal(blocked({ ...call, cause: "ownerless" }), true);
  rows[1].by_standing = null;
  assert.equal(blocked(call), true);
});
