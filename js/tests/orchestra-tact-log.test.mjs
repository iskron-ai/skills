import assert from "node:assert/strict";
import { test } from "node:test";

import * as watch from "../bridge/orchestra-watch.ts";

test("successive tacts summarize standing caller refusals", () => {
  assert.equal(typeof watch.tactLog, "function");
  const log = watch.tactLog();
  const tact = "tact passed\ncase 1 invite 9: caller_not_allowed";
  assert.match(log(tact), /caller_not_allowed/);
  assert.doesNotMatch(log(tact), /case 1 invite 9: caller_not_allowed/);
  assert.match(log("tact passed\ncase 2 invite 10: caller_unknown"), /caller_unknown/);
});
