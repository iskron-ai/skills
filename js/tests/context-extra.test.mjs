import assert from "node:assert/strict";
import { test } from "node:test";

import { seated, usage } from "./context-gate-kit.mjs";
import { stand, textOf, write } from "./ownseat-kit.mjs";

test("recovery refusal names every extra parameter", async (t) => {
  const { b } = await seated(t);
  await usage(b, 160000);
  await usage(b, 40000);
  const reply = await stand(b, {
    realm: "nks-dev",
    context_restored: true,
    status: "working",
    model: "test",
  });
  assert.equal(reply.result?.isError, true);
  assert.match(textOf(reply), /status/);
  assert.match(textOf(reply), /model/);
  assert.equal((await write(b)).result?.isError, true);
});
