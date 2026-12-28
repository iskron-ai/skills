// The typed answers of the api's area modules (graph @nks/nks-dev, nodes #12838, #12640): each
// module reads its door's answer into the type it declares, and anything else is null — the
// callers reason over the type and name a null by their own code.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

import { caseOf, caseViewOf } from "../shared/api/cases.ts";
import { realmsPageOf } from "../shared/api/graph.ts";
import { inviteQueueOf, raisedPageOf } from "../shared/api/orchestra.ts";
import { orderViewOf } from "../shared/api/orders.ts";
import { revokeStanding, standingViewOf } from "../shared/api/places.ts";

test("graph list: a page with its next cursor, a bare array whole, junk items dropped", () => {
  const realm = { id: "u", short_id: 5, slug: "dev", name: "Dev", owner_handle: "nks", x: 1 };
  assert.deepEqual(realmsPageOf({ items: [realm, null, "junk"], next_cursor: "200" }), {
    items: [{ id: "u", short_id: 5, slug: "dev", name: "Dev", owner_handle: "nks" }],
    cursor: "200",
  });
  assert.equal(realmsPageOf({ items: [], cursor: "c" }).cursor, "c");
  assert.equal(realmsPageOf([realm]).cursor, null, "a bare array is one whole page");
  assert.equal(realmsPageOf({ items: [{ slug: 7 }] }).items[0].slug, undefined, "typed fields");
  assert.equal(realmsPageOf({ items: "no" }), null);
  assert.equal(realmsPageOf(null), null);
});

test("invites: the queue of objects, anything else null", () => {
  assert.deepEqual(inviteQueueOf({ items: [{ room_id: "r" }], numbering: "case" }), {
    items: [{ room_id: "r" }],
  });
  assert.equal(inviteQueueOf({ items: [null] }), null);
  assert.equal(inviteQueueOf([{ room_id: "r" }]), null, "the contract's queue is an object");
});

test("raised: signals and the cursor where the page ended", () => {
  assert.deepEqual(raisedPageOf({ items: [{ cause: "joined" }], cursor: "c1" }), {
    items: [{ cause: "joined" }],
    cursor: "c1",
  });
  assert.equal(raisedPageOf({ items: [] }).cursor, null);
  assert.equal(raisedPageOf({ items: [], cursor: "" }), null);
  assert.equal(raisedPageOf({ items: [], cursor: 4 }), null);
  assert.equal(raisedPageOf({ items: [[]] }), null);
});

test("case, seat and order views: the fields read, typed", () => {
  assert.deepEqual(caseViewOf({ id: "x", status: "closing" }), { status: "closing" });
  assert.equal(caseViewOf({ status: "wednesday" }), null);
  const seat = { realm: "r5", standing_seq: 12, holder_gen: 2 };
  assert.deepEqual(standingViewOf({ ...seat, status: "active", model: "m", attrs: {} }), {
    id: "r5/s12",
    status: "active",
    model: "m",
  });
  assert.equal(standingViewOf({ ...seat, status: "active" }).model, null);
  assert.equal(standingViewOf({ standing_id: "s" }), null);
  assert.deepEqual(
    orderViewOf({ ...seat, order_seq: 7, state: "accepted", idempotent_noop: true }),
    {
      id: "r5-o7",
      state: "accepted",
      idempotent_noop: true,
    },
  );
  assert.equal(orderViewOf({ id: "o" }), null);
});

test("a read door: a 2xx parsed, not JSON or a refusal — null, the refusal's text the caller's", async (t) => {
  const answers = [
    [200, JSON.stringify({ realm: "r5", seq: 42, status: "open" })],
    [200, JSON.stringify({ realm: "r6", seq: 42, status: "closed" })],
    [200, "not json"],
    [409, JSON.stringify({ errors: [{ rule: "r" }] })],
    [204, ""],
  ];
  const server = createServer((_req, res) => {
    const [status, body] = answers.shift();
    res.writeHead(status, { "content-type": "application/json" }).end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = () => caseOf(base, "42", { headers: { "x-nks-realm": "r5" } });
  assert.deepEqual(await (await get()).json(), { status: "open" });
  assert.equal(await (await get()).json(), null);
  assert.equal(await (await get()).json(), null);
  const refused = await get();
  assert.equal(await refused.json(), null);
  assert.match(await refused.text(), /"rule":"r"/, "the refusal's body is left to the caller");
  const revoked = await revokeStanding(base, "r5/s12", {});
  assert.equal(revoked.status, 204);
  assert.equal(await revoked.json(), null, "the revoke declares no body");
});
