import assert from "node:assert/strict";
import { test } from "node:test";

import { PUBLIC, PUBLIC_HEADER } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";

const entry = (id, kind = "said") => ({ id, kind, payload: {} });

test("fake case REST serves the holder's page form: items, cursor, numbering", async (t) => {
  const fake = await startFakeNks({ pat: "secret" });
  t.after(() => fake.stop());
  await fake.control({
    caseRooms: {
      "room-1": {
        status: "open",
        entries: [entry(1, "invite"), entry(2, "closed"), entry(3, "line")],
      },
    },
  });
  // A case is named by its number in the graph of the header (#15405), under the agreed version (#15413).
  const seq = fake.state.addresses.room("room-1");
  const rooms = `${fake.base}/api/cases/v1/rooms`;
  const probe = { "user-agent": "probe", [PUBLIC_HEADER]: PUBLIC, "x-nks-realm": "r5" };
  const headers = { ...probe, authorization: "Bearer secret" };
  const room = await fetch(`${rooms}/${seq}`, { headers });
  assert.equal(room.status, 200);
  assert.deepEqual(await room.json(), { realm: "r5", seq, status: "open" });
  const page = await (await fetch(`${rooms}/${seq}/history?since=1&limit=1`, { headers })).json();
  const of = { realm: "r5", room_seq: seq };
  assert.deepEqual(page, { ...of, items: [entry(2, "closed")], cursor: 2, numbering: "case" });
  // The end is an empty items with the cursor unmoved.
  const end = await (await fetch(`${rooms}/${seq}/history?since=3`, { headers })).json();
  assert.deepEqual(end, { ...of, items: [], cursor: 3, numbering: "case" });
  assert.equal((await fetch(`${rooms}/${seq}`, { headers: probe })).status, 401);
  assert.equal((await fetch(`${rooms}/${seq + 1000}`, { headers })).status, 404);
  // The former form is refused before any effect: no version, no graph.
  const { [PUBLIC_HEADER]: _v, ...unversioned } = headers;
  const { "x-nks-realm": _r, ...graphless } = headers;
  assert.equal((await fetch(`${rooms}/${seq}`, { headers: unversioned })).status, 400);
  assert.equal((await fetch(`${rooms}/${seq}`, { headers: graphless })).status, 400);
});
