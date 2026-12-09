// The description of a headless harness (graph @nks/nks-dev, #12904): adapter bridge offers
// `pi` and `claude` with models, an optional absolute `bin`, pi an optional absolute `extension`,
// claude an optional `permission_mode`; any other key refuses the whole description
// `<harness>_invalid`. Under orca they stay bare offers, refused harness_adapter_mismatch.
import assert from "node:assert/strict";
import { test } from "node:test";

import { harnessRefusal } from "../bridge/orchestra-harnesses.ts";
import { parseLauncher } from "../bridge/orchestra-launchers.ts";

const body = (harnesses, adapter = "bridge") =>
  JSON.stringify({ launcher: "l", adapter, limit: 1, harnesses });

test("headless describe: pi and claude are offers of adapter bridge, raised by it", () => {
  const l = parseLauncher(
    body({
      pi: { models: ["p/m"], bin: "/x/pi", extension: "/x/ext.js" },
      claude: { models: ["opus"], permission_mode: "plan" },
    }),
  );
  assert.equal(l.code, undefined, JSON.stringify(l));
  assert.deepEqual(l.harnesses.pi.headless, {
    harness: "pi",
    bin: "/x/pi",
    extension: "/x/ext.js",
  });
  assert.deepEqual(l.harnesses.claude.headless, {
    harness: "claude",
    bin: null,
    permission_mode: "plan",
  });
  assert.equal(harnessRefusal("bridge", "pi"), null);
  assert.equal(harnessRefusal("bridge", "claude"), null);
  assert.equal(harnessRefusal("orca", "claude"), "harness_adapter_mismatch");
  assert.equal(harnessRefusal("bridge", "codex"), null);
  assert.equal(harnessRefusal("bridge", "aider"), "harness_unsupported", "no such kind");
  const orca = parseLauncher(body({ pi: { models: ["p/m"], bin: "/x/pi" } }, "orca"));
  assert.equal(orca.harnesses.pi.headless, undefined, "pi under orca is no bridge process");
});

test("headless describe: an unknown key, a relative path or an unknown permission mode refuse <harness>_invalid", () => {
  for (const [offer, code] of [
    [{ pi: { models: ["p/m"], patch: "/x/p.yml" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], bin: "pi" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], extension: "ext.js" } }, "pi_invalid"],
    [{ pi: { models: ["p/m"], permission_mode: "plan" } }, "pi_invalid"],
    [{ claude: { models: ["opus"], extension: "/x/e.js" } }, "claude_invalid"],
    [{ claude: { models: ["opus"], permission_mode: "yolo" } }, "claude_invalid"],
    [{ claude: { models: ["opus"], bin: "./claude" } }, "claude_invalid"],
  ])
    assert.equal(parseLauncher(body(offer)).code, code, JSON.stringify(offer));
});
