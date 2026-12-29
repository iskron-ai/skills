import assert from "node:assert/strict";
import { test } from "node:test";

import { fixture } from "./demands-fixture.mjs";

const empty = { body: { items: [] } };
// GET /realms: orders and calls name their graph rN, a full name is read by this list (#15405).
const listed = {
  body: {
    items: [
      { short_id: 5, owner_handle: "probe", slug: "one" },
      { short_id: 6, owner_handle: "probe", slug: "two" },
    ],
  },
};
const isList = (path) => path.includes("/realms?");

// Orders used to name @owner/slug, so a request by rN could silently match none and was refused;
// now they name rN, and the name that cannot be compared is the one the list does not know.
test("demands: a graph name the list does not know cannot hide the account's stop orders", async () => {
  const order = { realm: "r9", order_seq: 1, standing_seq: 2, holder_gen: 1, karta_seq: 1 };
  const f = await fixture(
    (path) => {
      if (isList(path)) return listed;
      if (path.includes("/orders?") && !path.includes("since="))
        return { body: { items: [{ ...order, state: "issued" }], next_since: 1 } };
      return empty;
    },
    ["@probe/gone"],
  );
  try {
    const r = await f.read("@probe/gone");
    assert.equal(r.code, 1);
    const data = JSON.parse(r.out);
    assert.equal(data.complete, false);
    assert.deepEqual(data.errors, [
      { source: "scope", realm: "@probe/gone", code: "realm_unknown" },
    ]);
    assert.ok(
      f.calls.every((c) => isList(c.path)),
      "refused before reading incomparable rows",
    );
  } finally {
    await f.close();
  }
});

test("demands: empty queues are complete only after both sources answered", async () => {
  const f = await fixture((path) => (isList(path) ? listed : empty));
  try {
    const r = await f.read("@probe/one", "@probe/two");
    assert.equal(r.code, 0, r.err);
    const data = JSON.parse(r.out);
    assert.equal(data.complete, true);
    assert.deepEqual(data.start, []);
    assert.deepEqual(data.stop, []);
    assert.equal(f.calls.filter((c) => c.path.includes("invites")).length, 2);
    assert.equal(f.calls.filter((c) => c.path.includes("orders")).length, 1);
  } finally {
    await f.close();
  }
});

test("demands: malformed source is not silently coerced to an empty list", async () => {
  const f = await fixture((path) =>
    isList(path) ? listed : path.includes("invites") ? empty : { body: { items: "not-a-list" } },
  );
  try {
    const r = await f.read("@probe/one");
    assert.equal(r.code, 1);
    const data = JSON.parse(r.out);
    assert.equal(data.complete, false);
    assert.deepEqual(data.errors, [{ source: "orders", code: "invalid_items" }]);
  } finally {
    await f.close();
  }
});

test("demands: redirects are not followed, even with a valid bearer", async () => {
  const away = { status: 302, headers: { location: "/exfiltrate" }, body: {} };
  for (const moved of ["/orders?", "/invites", "/realms?"]) {
    const f = await fixture((path) =>
      path.includes(moved) ? away : isList(path) ? listed : empty,
    );
    try {
      const r = await f.read("@probe/one");
      assert.equal(r.code, 1);
      assert.equal(JSON.parse(r.out).complete, false);
      assert.ok(
        f.calls.some((c) => c.path.includes(moved)),
        "the redirecting door was asked",
      );
      assert.ok(!f.calls.some((c) => c.path.includes("exfiltrate")));
    } finally {
      await f.close();
    }
  }
});

test("demands: a malformed invite makes its realm incomplete without discarding another realm", async () => {
  const invite = { realm: "r5", room_seq: 1, entry_id: 1, karta_seq: 2, payload: {} };
  const f = await fixture(
    (path) => {
      if (path.includes("/r5/")) return { body: { items: [invite] } };
      if (path.includes("invites"))
        return { body: { items: [{ ...invite, realm: "r6", entry_id: "bad" }] } };
      return empty;
    },
    ["r5", "r6"],
  );
  try {
    const r = await f.read("r5", "r6");
    assert.equal(r.code, 1);
    const data = JSON.parse(r.out);
    assert.equal(data.complete, false);
    assert.equal(data.start.length, 1);
    assert.equal(data.start[0].repository, null);
    assert.equal(data.errors[0].realm, "r6");
  } finally {
    await f.close();
  }
});
