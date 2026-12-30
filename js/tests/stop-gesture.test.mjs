// One gesture of `stop` against the next one (graph @nks/nks-dev, nodes #7518, #15410): the key keeps
// a repeat of a lost answer the same order; after the api answered, the person's next stop is another
// gesture and lays another order. The api here keeps the contract's memory: a key names its order
// for good and answers it in whatever state it is now.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { stopSeat } from "../cli/stopapi.ts";

const PLACE = { name: "gesture", realm: "r5", standing_id: "r5/s10", holder_gen: 1 };

function scene(t) {
  const dir = mkdtempSync(join(tmpdir(), "stop-gesture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir]));
  const api = { orders: new Map(), keys: [], next: null };
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const { client_key } = JSON.parse(init.body);
    api.keys.push(client_key);
    const how = api.next;
    api.next = null;
    if (how?.status) return Response.json(how.body ?? {}, { status: how.status });
    if (!api.orders.has(client_key))
      api.orders.set(client_key, { order_seq: 40 + api.orders.size, state: "issued" });
    if (how === "lost") throw new TypeError("fetch failed");
    const seat = { realm: "r5", standing_seq: 10, holder_gen: 1, kind: "stop" };
    // Longer than a line of a refusal: the order is read from the whole answer.
    return Response.json({ note: "x".repeat(400), ...seat, ...api.orders.get(client_key) });
  });
  api.stop = () => stopSeat(PLACE, "r5/s10", "http://127.0.0.1:1/api", "test-token");
  api.end = (state) => {
    for (const o of api.orders.values()) if (o.state === "issued") o.state = state;
  };
  return api;
}

for (const state of ["failed", "refused"])
  test(`a new stop after an order that ended ${state} lays a new order`, async (t) => {
    const api = scene(t);
    const first = await api.stop();
    assert.equal(first.ok, true, first.said);
    assert.match(first.said, /приказ останова выдан/);
    api.end(state);
    const second = await api.stop();
    assert.equal(second.ok, true, second.said);
    assert.match(second.said, /приказ останова выдан/);
    assert.equal(api.orders.size, 2, "the second gesture is another order");
    assert.notEqual(api.keys[0], api.keys[1]);
  });

test("a lost answer is repeated under its key; the order it finds ended is not called issued, and the next stop is new", async (t) => {
  const api = scene(t);
  api.next = "lost";
  const lost = await api.stop();
  assert.equal(lost.ok, false, lost.said);
  api.next = { status: 503 };
  assert.equal((await api.stop()).ok, false, "a 503 settles nothing");
  api.next = {
    status: 409,
    body: { errors: [{ rule: "request_in_flight" }] },
  };
  assert.equal((await api.stop()).ok, false);
  api.end("failed");
  const found = await api.stop();
  assert.equal(new Set(api.keys).size, 1, "one gesture — one key till the answer");
  assert.equal(api.orders.size, 1);
  assert.equal(found.ok, false, found.said);
  assert.doesNotMatch(found.said, /выдан/);
  assert.match(found.said, /без останова \(failed\)/);
  const next = await api.stop();
  assert.equal(next.ok, true, next.said);
  assert.equal(api.orders.size, 2);
});

test("a lost answer whose order stopped the seat is told as the seat gone", async (t) => {
  const api = scene(t);
  api.next = "lost";
  await api.stop();
  api.end("stopped");
  const r = await api.stop();
  assert.equal(r.ok, true);
  assert.match(r.said, /уже снято/);
});

test("a result the api keeps no more frees the next gesture", async (t) => {
  const api = scene(t);
  api.next = { status: 410, body: { errors: [{ rule: "result_lost" }] } };
  assert.equal((await api.stop()).ok, false);
  assert.equal((await api.stop()).ok, true);
  assert.notEqual(api.keys[0], api.keys[1]);
});
