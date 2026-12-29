// Which refusals end the bridge's answer to a stop order (graph @nks/nks-dev, nodes #7509, #15410):
// a final one is not repeated for ever, a request still under way is.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { sendAck } from "../bridge/orderack.ts";

const ENTRY = {
  id: "r5-o40",
  standing: "r5/s10",
  holder_gen: 1,
  state: "stopped",
  base: "http://127.0.0.1:1/api",
  acked: false,
  at: 0,
};

for (const [status, rule, outcome] of [
  [409, "order_closed", "taken"],
  [409, "holder_changed", "taken"],
  [422, "idempotency_key_reused", "taken"],
  [404, "order_not_found", "taken"],
  [409, "request_in_flight", "later"],
  [429, "rate_limited", "later"],
  [401, "unauthorized", "later"],
  [503, "unavailable", "later"],
])
  test(`an answer refused ${status} ${rule} is ${outcome}`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "order-answer-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    setConfig(readArgs(["http://127.0.0.1:1/mcp", "--auth-dir", dir]));
    let sent = 0;
    t.mock.method(globalThis, "fetch", async () => {
      sent++;
      return Response.json({ errors: [{ rule, code: rule }] }, { status });
    });
    assert.equal(await sendAck(ENTRY), outcome);
    assert.equal(sent, 1);
  });
