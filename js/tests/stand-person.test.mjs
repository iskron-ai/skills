// The live run's readers of the server's forms (scripts/stand-person.mjs; graph @nks/nks-dev,
// nodes #7636, #15405): the board's `id sN` line, an order's address, the holder's seat row. A form
// they do not know reads as none — a driver's check then fails, it never passes on a neighbour's id.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { apiAs, mySeat, orderAddress, seatNumber } from "../../scripts/stand-person.mjs";

const head = (name) => `  #4 🧪 Проба 能 · @me:${name} — живой · простой 6h`;

test("the seat's number is read under its own head line only", () => {
  const board = [head("run.a"), "     🪪 stand-run", "     id s3871", head("run.b"), "     id s9"];
  assert.equal(seatNumber(board.join("\n"), "run.a"), "s3871");
  assert.equal(seatNumber(board.join("\n"), "run.b"), "s9");
  assert.equal(seatNumber(board.join("\n"), "run.c"), null);
  assert.equal(seatNumber([head("run.a"), head("run.b"), "     id s9"].join("\n"), "run.a"), null);
});

test("an internal id on the board is no address", () => {
  const board = `${head("run.a")}\n     id 00000000-0000-4000-8000-000000000001`;
  assert.equal(seatNumber(board, "run.a"), null);
});

test("an order is addressed rN-oM, anything else is none", () => {
  assert.equal(orderAddress({ realm: "r7", order_seq: 12 }), "r7-o12");
  for (const o of [null, {}, { realm: "@me/run", order_seq: 1 }, { realm: "r7", order_seq: "1" }])
    assert.equal(orderAddress(o), "");
});

test("a request names the format, the graph by rN and a POST its key; the seat row is of that graph", async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, h: req.headers });
    const items = req.url.startsWith("/graph/")
      ? [{ realm: "r7", reference: "@me/run" }]
      : [
          { realm: "r8", standing_seq: 3, holder_gen: 9 },
          { realm: "r7", standing_seq: 3, holder_gen: 2 },
        ];
    res.end(JSON.stringify({ items }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const me = apiAs({ api: `http://127.0.0.1:${server.address().port}`, token: "t" });
    assert.equal((await mySeat(me, "@me/run", "s3")).holder_gen, 2);
    assert.equal(await mySeat(me, "@me/run", "s4"), null);
    await me.raw("POST", "/places/v1/x", { realm: "@me/run", body: {} });
    await assert.rejects(me.realmNumber("@me/other"), /not in the account's list/);
  } finally {
    server.close();
  }
  assert.ok(seen.every((x) => x.h["x-nks-public-addresses"] === "public-addresses-v1"));
  assert.ok(
    seen.filter((x) => !x.url.startsWith("/graph/")).every((x) => x.h["x-nks-realm"] === "r7"),
  );
  assert.match(seen.find((x) => x.method === "POST").h["idempotency-key"], /^k_[\w-]{22}$/);
});
