import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

test("unknown stand actions are refused without registering", async (t) => {
  const { up, fake } = await setup(t);
  const b = await up();
  for (const [action, context_restored] of [
    ["?", false],
    ["bogus", true],
  ]) {
    const before = fake.state.placeArgs.length;
    const reply = await stand(b, { realm: "nks-dev", karta: "931", action, context_restored });
    assert.equal(reply.result?.isError, true, textOf(reply));
    assert.match(textOf(reply), /action/i);
    assert.equal(fake.state.placeArgs.length, before);
  }
});
