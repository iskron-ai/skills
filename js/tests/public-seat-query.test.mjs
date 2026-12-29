// The account's seats asked by number (graph @nks/nks-dev, node #15404): the api reads `sN` in the
// graph the query names — `realm=rN` beside `standing=sN`; the X-NKS-Realm header alone is
// refused 422 «Expected realm for standing» (observed on the stand, api 0.254.0).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { myStanding, seatHolds } from "../shared/api/places.ts";

/** The api's rule for the query, as observed; the seat r7/s12 stands and holds nothing. */
async function withApi(fn) {
  const server = createServer((req, res) => {
    const q = new URL(req.url, "http://x").searchParams;
    const say = (code, v) =>
      res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (q.has("standing") && !q.has("realm"))
      return say(422, { status: 422, detail: "Expected realm for standing" });
    const mine = q.get("realm") === "r7" && q.get("standing") === "s12";
    const row = {
      realm: "r7",
      standing_seq: 12,
      holds: { cases: 0, open_lines: [], asked_of: [] },
    };
    say(200, { items: mine ? [row] : [] });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test("a seat's row is asked with its graph in the query", () =>
  withApi(async (base) => {
    const res = await myStanding(base, "r7/s12", {});
    assert.equal(res.status, 200);
    assert.equal((await res.json()).items[0].standing_seq, 12);
  }));

test("a seat's holdings are asked with its graph in the query", () =>
  withApi(async (base) => {
    const res = await seatHolds(base, "r7/s12", {});
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { cases: 0, lines: 0, asked: 0 });
    assert.equal(await (await seatHolds(base, "r7/s13", {})).json(), "gone");
  }));
