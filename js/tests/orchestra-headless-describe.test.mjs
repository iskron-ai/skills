// The description of a headless harness (graph @nks/nks-dev, #12904): adapter bridge offers
// `pi` with models, an optional absolute `bin` and an optional absolute `extension`; any other
// key refuses the whole description `<harness>_invalid`. Under orca it stays a bare offer,
// refused harness_adapter_mismatch.
import assert from "node:assert/strict";
import { test } from "node:test";

import { harnessRefusal } from "../bridge/orchestra-harnesses.ts";
import { parseLauncher } from "../bridge/orchestra-launchers.ts";

const body = (harnesses, adapter = "bridge") =>
  JSON.stringify({ launcher: "l", adapter, limit: 1, harnesses });

test("headless describe: pi is an offer of adapter bridge, raised by it", () => {
  const l = parseLauncher(body({ pi: { models: ["p/m"], bin: "/x/pi", extension: "/x/ext.js" } }));
  assert.equal(l.code, undefined, JSON.stringify(l));
  assert.deepEqual(l.harnesses.pi.headless, {
    harness: "pi",
    bin: "/x/pi",
    extension: "/x/ext.js",
  });
  assert.equal(harnessRefusal("bridge", "pi"), null);
  assert.equal(harnessRefusal("orca", "pi"), "harness_adapter_mismatch");
  assert.equal(harnessRefusal("bridge", "codex"), "harness_unsupported", "codex is the next batch");
  const orca = parseLauncher(body({ pi: { models: ["p/m"], bin: "/x/pi" } }, "orca"));
  assert.equal(orca.harnesses.pi.headless, undefined, "pi under orca is no bridge process");
});

test("headless describe: an unknown key or a relative path refuse <harness>_invalid", () => {
  for (const [offer, code] of [
    [{ pi: { models: ["p/m"], patch: "/x/p.yml" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], bin: "pi" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], extension: "ext.js" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], permission_mode: "plan" } }, "pi_invalid"],
  ])
    assert.equal(parseLauncher(body(offer)).code, code, JSON.stringify(offer));
});
