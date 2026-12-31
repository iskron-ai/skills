// Which refusals end the bridge's answer to a stop order (graph @nks/nks-dev, nodes #7509, #15410):
// a final one is not repeated for ever, a request still under way is. The journal tells an answer
// the api took from one it refused for good: the latter keeps its rule and is not `acked`.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { answerOutcome, sendAck } from "../bridge/orderack.ts";
import * as journal from "../bridge/orderjournal.ts";

const ENTRY = {
  id: "r5-o40",
  standing: "r5/s10",
  holder_gen: 1,
  state: "stopped",
  base: "http://127.0.0.1:1/api",
  acked: false,
  at: Date.now(),
};
const kept = () => journal.readOrder(ENTRY.base, ENTRY.id);

/** A home with the entry on disk and an api answering `answer()`; the count of what was sent. */
function scene(t, answer) {
  const dir = mkdtempSync(join(tmpdir(), "order-answer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir]));
  const api = { sent: 0 };
  t.mock.method(globalThis, "fetch", async () => (api.sent++, answer()));
  assert.ok(journal.writeOrder(ENTRY));
  return api;
}
const refusal = (status, rule) => () =>
  Response.json(rule ? { errors: [{ rule, code: rule }] } : {}, { status });
const taken = () =>
  Response.json({
    realm: "r5",
    order_seq: 40,
    standing_seq: 10,
    holder_gen: 1,
    state: "stopped",
  });

for (const [status, rule, kind] of [
  [409, "order_closed", "for good"],
  [409, "holder_changed", "for good"],
  [422, "idempotency_key_reused", "for good"],
  [404, "order_not_found", "for good"],
  [404, undefined, "for good"],
  [409, "request_in_flight", "for now"],
  [429, "rate_limited", "for now"],
  [401, "unauthorized", "for now"],
  [503, "unavailable", "for now"],
])
  test(`an answer refused ${status} ${rule ?? "without a rule"} is refused ${kind}, and the journal says so`, async (t) => {
    const api = scene(t, refusal(status, rule));
    const why = rule ?? `http_${status}`;
    assert.deepEqual(await sendAck(ENTRY), kind === "for good" ? { refused: why } : "later");
    assert.equal(api.sent, 1);
    await answerOutcome(ENTRY);
    assert.equal(kept().acked, false, "the api did not take it");
    assert.equal(kept().refusal, kind === "for good" ? why : undefined);
    assert.equal(journal.unanswered().left.length, kind === "for good" ? 0 : 1, "to be repeated");
  });

test("an answer the api took is acked, with no refusal left of an earlier try", async (t) => {
  scene(t, taken);
  journal.writeOrder({ ...ENTRY, refusal: "order_closed" });
  assert.equal(await sendAck(ENTRY), "taken");
  await answerOutcome(ENTRY);
  assert.deepEqual(kept(), { ...ENTRY, acked: true });
  assert.deepEqual(journal.unanswered().left, []);
});
