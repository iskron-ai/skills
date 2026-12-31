import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { operationKey } from "../bridge/operation-key.ts";
import { stopStanding } from "../shared/api/places.ts";
import { clientKey } from "../shared/client-key.ts";
import { loadOutbox, saveOutbox } from "../watchdog/openclaw-outbox.ts";

test("pending effects keep their original key across restarts and distinguish graph and phase", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "public-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = (graph, phase) => operationKey(dir, "case", graph, 42, 7, "r1/s12", phase);
  const first = key("r1", "say");
  assert.notEqual(first, key("r2", "say"));
  assert.notEqual(first, key("r1", "begin"));
  const path = join(dir, "outbox");
  const row = { message: "hello", keys: ["r1/c2/f1"], idempotencyKey: first };
  saveOutbox(path, [row]);
  assert.equal(loadOutbox(path)[0].idempotencyKey, key("r1", "say"));
  // A former build's key stays its item's own: the hook may have taken the item under it, and a new
  // key would deliver it twice. It is a random retry key to a local hook, not a database id.
  for (const old of ["12345678123412341234123456789012", "12345678-1234-4234-8234-123456789012"]) {
    writeFileSync(path, JSON.stringify([{ ...row, idempotencyKey: old }]));
    assert.equal(loadOutbox(path)[0].idempotencyKey, old);
  }
  // An item with none was never sent under one.
  writeFileSync(path, JSON.stringify([{ ...row, idempotencyKey: undefined }]));
  assert.match(loadOutbox(path)[0].idempotencyKey, /^k_[A-Za-z0-9_-]{21}[AQgw]$/);
  for (const broken of [
    "{",
    JSON.stringify({ items: [] }),
    JSON.stringify([row, { keys: [] }]),
    JSON.stringify([{ ...row, idempotencyKey: 7 }]),
    JSON.stringify([{ ...row, idempotencyKey: "a\nb" }]),
  ]) {
    writeFileSync(path, broken);
    assert.throws(() => loadOutbox(path), { message: "outbox_unreadable" });
    assert.equal(readFileSync(path, "utf8"), broken, "kept as it was");
  }
});
test("a lost stop result, pending repeat or wrong generation never proves the seat ended", async (t) => {
  let reply;
  t.mock.method(globalThis, "fetch", async () => reply);
  const stop = () =>
    stopStanding(
      "http://fake/api",
      "r5/s12",
      { reason_code: "person_request", holder_gen: 2, client_key: clientKey() },
      {},
    );
  reply = Response.json({ errors: [{ rule: "result_lost" }] }, { status: 410 });
  await assert.rejects(stop(), /stop_result_unconfirmed/);
  reply = Response.json({ errors: [{ rule: "request_in_flight" }] }, { status: 409 });
  await assert.rejects(stop(), /request_in_flight/);
  reply = Response.json({
    kind: "stop",
    realm: "r5",
    standing_seq: 12,
    order_seq: 3,
    holder_gen: 3,
  });
  await assert.rejects(stop(), /stop_receipt_mismatch/);
});
