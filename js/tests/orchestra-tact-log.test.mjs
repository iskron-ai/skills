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

test("repeated caller refusal does not suppress other outcomes on the same line", () => {
  const log = watch.tactLog();
  log("leading: case 1 invite 9: caller_unknown; case 1 invite 10: stop_ordered");
  const next = log("leading: case 1 invite 9: caller_unknown; case 1 invite 10: stop_stopped");
  assert.doesNotMatch(next, /invite 9: caller_unknown/);
  assert.match(next, /invite 10: stop_stopped/);
});
