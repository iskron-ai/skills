import assert from "node:assert/strict";
import { test } from "node:test";

import { claimReceipt, noteClaimReceipt } from "../bridge/claimseat.ts";
import { learnRealm } from "../bridge/realms.ts";

test("claim receipts use the normalized role and known graph alias", () => {
  learnRealm("r5", "@nks/nks-dev");
  const receipt = { ok: true };
  noteClaimReceipt({ realm: "@nks/nks-dev", karta: "#931", name: "test" }, receipt);
  assert.deepEqual(claimReceipt({ realm: "r5", karta: "931", name: "test" }), receipt);
});
