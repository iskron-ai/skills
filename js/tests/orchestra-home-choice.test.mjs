// A home of an unrelated role never blocks an implicit launch (bridge/orchestra-resolve.ts —
// graph @nks/nks-dev, node #10598): a description fits the role by a home for it or by reaching
// the call's repository as the launch would — Orca's own checkouts included. A real daemon
// against the fake NKS and a substitute `orca` (orchestra-raise-kit.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import { describe, invite, leading, REALM } from "./orchestra-raise-kit.mjs";

const IMPLICIT = { harness: "opencode", model: "anthropic/claude-opus-5-5" };

test("homes: one Orca with an unrelated role's home launches a call whose repository Orca knows", async (t) => {
  const o = await leading(t, {
    descriptions: (checkout) => [describe({ body: { homes: { [`${REALM}#999`]: checkout } } })],
  });
  await o.queue([invite(9, IMPLICIT)]);
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.out + r.err);
  assert.equal(o.launches().length, 1);
});
