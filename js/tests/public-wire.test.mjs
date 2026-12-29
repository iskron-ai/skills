import assert from "node:assert/strict";
import { test } from "node:test";

import { startRow } from "../bridge/demand-rows.ts";
import { readCaseHistory } from "../bridge/orchestra-case-read.ts";
import { ORCHESTRA_SESSION_ID } from "../bridge/orchestra-session.ts";
import { takeCall } from "../bridge/orchestra-take.ts";

// The receipt's form here ({realm, room, entry_id}, 201) is taken from no named observation: this
// repository and the commits that laid this probe name no recorded answer of a live server. It is
// the bridge's own reading of the contract (#15405), so this probe proves the bridge's check, not the server's answer.
test("take requires an exact receipt before launch", async (t) => {
  const calls = [];
  let reply = { realm: "r6", room: 42, entry_id: 8 };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    return Response.json(reply, { status: 201 });
  });
  const take = takeCall("http://fake/api", "fake");
  assert.ok(await take("r5", "42", 7));
  reply.realm = "r5";
  assert.equal(await take("r5", "42", 7), null);
  assert.deepEqual(JSON.parse(calls.at(-1).init.body), { room: 42, invite: 7 });
  assert.equal(calls.at(-1).init.headers.get("x-nks-public-addresses"), "public-addresses-v1");
});
test("case journal checks the graph on every page", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    calls.push(init.headers);
    return Response.json({
      realm: calls.length === 1 ? "r5" : "r6",
      room_seq: 42,
      numbering: "case",
      cursor: 8,
      items:
        calls.length === 1
          ? [{ id: 8, kind: "joined", author_standing: { realm: "r5", standing_seq: 12 } }]
          : [],
    });
  });
  await assert.rejects(
    readCaseHistory("http://fake/api", "fake", { realm: "r5", room: "42" }, 7),
    /case_address_mismatch/,
  );
  assert.equal(calls.length, 2);
  for (const h of calls) assert.equal(h.get("x-nks-realm"), "r5");
  assert.match(ORCHESTRA_SESSION_ID, /^sess_[\w-]{43}$/);
});
test("invitation retains repository and rejects ambiguous launch inputs", () => {
  const item = {
    realm: "r5",
    room_seq: 42,
    entry_id: 7,
    karta_seq: 48,
    payload: { holon: { seq: 34, name: "test", repository: "git.example/p/q" } },
  };
  assert.equal(startRow(item, "r5").repository, item.payload.holon.repository);
  const project = (holon) => startRow({ ...item, payload: { holon } }, "r5");
  assert.equal(project(null).repository, null);
  assert.equal(project({ ...item.payload.holon, repository: null }).repository, null);
  for (const change of [{ id: "legacy" }, { seq: 0 }, { seq: "34" }, { repository: 1 }])
    assert.throws(() => project({ ...item.payload.holon, ...change }));
  assert.throws(() => startRow({ ...item, payload: { holon: "34" } }, "r5"));
});
