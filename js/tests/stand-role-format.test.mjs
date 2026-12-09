import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

test("a role name is refused with a numeric role hint before registration", async (t) => {
  const { up, fake } = await setup(t);
  const b = await up();
  const reply = await stand(b, { realm: "nks-dev", karta: "architect" });
  assert.equal(reply.result?.isError, true);
  assert.match(textOf(reply), /#N/);
  assert.equal(fake.state.placeArgs.length, 0);
});
