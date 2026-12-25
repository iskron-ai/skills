// #11646 (граф @nks/nks-dev): запись MCP поставки снимается, лишь когда собственный мост плагина
// ответил списком тулов; моста нет, он не встал или не ответил — запись остаётся единственным путём
// к графу, и слово называет беду моста, а не велит убрать запись.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { delay, plugin, SANDBOX, until } from "./opencode-kit.mjs";

const BRIDGE = fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url));
const ENTRIES = {
  local: { type: "local", command: ["node", "~/.iskron-bridge/iskron-bridge.mjs"] },
  remote: { type: "remote", url: "https://mcp.iskron.ru/" },
};
const REMOVAL = /switched off|remove them/;

after(() => rmSync(SANDBOX, { recursive: true, force: true }));

const raise = (env) =>
  plugin({ ISKRON_ROOT_SEAT: "0", ISKRON_BRIDGE_LANG: "en", ...env }, { initialMcp: ENTRIES });

test("no bridge file: the delivery entries stay and no removal is said", async () => {
  const rec = await raise({ ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") });
  try {
    await delay(500);
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "the working entries stay");
    assert.match(rec.said(), /the bridge was not found/);
    assert.doesNotMatch(rec.said(), REMOVAL, rec.said());
  } finally {
    await rec.stop();
  }
});

test("a readable bridge that exits at once: the entries stay, the bridge's failure is said", async () => {
  const rec = await raise({ ISKRON_BRIDGE_PATH: BRIDGE, FB_MODE: "die" });
  try {
    await until(() => /the bridge died/.test(rec.said()), "the bridge's death said");
    await delay(500);
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "the working entries stay");
    assert.doesNotMatch(rec.said(), REMOVAL, rec.said());
  } finally {
    await rec.stop();
  }
});

// The stand tool the bridge adds itself is no path to the graph.
const STAND_ONLY = [
  { name: "iskron_stand", description: "stand", inputSchema: { type: "object" } },
];
for (const [label, tools] of [
  ["an empty tool list", []],
  ["only the bridge's own stand tool", STAND_ONLY],
])
  test(`${label}: the entries stay and the bridge without graph tools is said`, async () => {
    const rec = await raise({ ISKRON_BRIDGE_PATH: BRIDGE, FB_TOOLS: JSON.stringify(tools) });
    try {
      await until(() => /the bridge is up/.test(rec.said()), "the bridge's list");
      await delay(300);
      assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "the working entries stay");
      assert.doesNotMatch(rec.said(), REMOVAL, rec.said());
      assert.match(rec.said(), /answered without graph tools/);
    } finally {
      await rec.stop();
    }
  });

// The list comes after setup, the entries are connected by then: only OpenCode's reload of the
// MCP entries takes the second transport down — a transform alone leaves it connected.
test("a bridge that answered with graph tools: the connected entries go on the reload", async () => {
  const cache = join(process.env.ISKRON_BRIDGE_AUTH_DIR, "opencode-tools.json");
  mkdirSync(dirname(cache), { recursive: true });
  writeFileSync(
    cache,
    JSON.stringify({
      catalogVersion: 2,
      tools: ["iskron_look", "iskron_case", "iskron_oracle", "iskron_collab"].map((name) => ({
        name,
        inputSchema: { type: "object" },
      })),
    }),
  );
  const rec = await raise({ ISKRON_BRIDGE_PATH: BRIDGE, FB_LIST_DELAY_MS: "400" });
  try {
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "connected before the list");
    await until(() => /the bridge is up/.test(rec.said()), "the bridge's list");
    await delay(300);
    assert.deepEqual([...rec.mcp().keys()], [], "the connected entries are gone");
    assert.ok(rec.mcpReloads() >= 1, "by OpenCode's reload");
    assert.match(rec.said(), /the bridge is up/);
    assert.match(rec.said(), REMOVAL);
  } finally {
    await rec.stop();
  }
});
