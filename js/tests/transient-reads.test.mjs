// Service reads survive a transport reset by retrying (graph @nks/nks-dev, #13631).
import assert from "node:assert/strict";
import { test } from "node:test";

import { isTransient, retryingReads } from "../shared/transient.ts";

test("retryingReads does not retry an unreachable server", async () => {
  let n = 0;
  const call = retryingReads(
    async () => (n++, { isError: true, text: "connect ECONNREFUSED" }),
    3,
    1,
  );
  await call("x", {});
  assert.equal(n, 1);
});

test("retryingReads retries a reset and returns the read", async () => {
  let n = 0;
  const call = retryingReads(
    async () => {
      n++;
      if (n === 1) throw new Error("upstream stream broke mid-response: ECONNRESET");
      if (n === 2) return { isError: true, text: "socket hang up" };
      return { text: "ok" };
    },
    3,
    1,
  );
  assert.deepEqual(await call("iskron_search", {}), { text: "ok" });
  assert.equal(n, 3);
  assert.ok(!isTransient("Недостаточно прав"));
});

test("retryingReads does not repeat a refusal", async () => {
  let n = 0;
  const call = retryingReads(async () => (n++, { isError: true, text: "403 forbidden" }), 3, 1);
  assert.equal((await call("x", {})).text, "403 forbidden");
  assert.equal(n, 1);
});
