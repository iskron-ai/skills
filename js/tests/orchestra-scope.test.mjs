// The tact's boundary resolution (bridge/orchestra-scope.ts — graph @nks/nks-dev, nodes #8200,
// #8202): a malformed item of the realm list is skipped, never thrown on — the healthy graphs
// stay in scope and a bare name still resolves to the own graph.
import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveBoundary } from "../bridge/orchestra-scope.ts";
import { realmsPageOf } from "../shared/api/graph.ts";

test("scope: a null item of the realm list does not defeat isolation", async () => {
  const listed = {
    items: [null, "junk", { short_id: 204, slug: "mind", owner_handle: "tester" }],
  };
  const got = await resolveBoundary(
    ["@nks/nks-dev", "mind", "r9"],
    async () => realmsPageOf(listed),
    async () => "tester",
  );
  assert.deepEqual(got.realms, ["@nks/nks-dev", "@tester/mind"]);
  assert.deepEqual(got.failed, [{ realm: "r9", code: "realm_unknown" }]);
});
