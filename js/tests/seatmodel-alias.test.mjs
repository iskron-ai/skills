import assert from "node:assert/strict";
import { test } from "node:test";

import { withHarnessModel } from "../shared/seatmodel.ts";

test("satellite status without a role does not acquire a model on a graph alias", () => {
  const args = { realm: "r5", status: "working", satellite_of: "root" };
  assert.deepEqual(withHarnessModel(args, "model", ["@nks/nks-dev"]), args);
});
