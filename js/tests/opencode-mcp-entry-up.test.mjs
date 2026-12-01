// #11646 (граф @nks/nks-dev): запись MCP поставки снимается, лишь когда собственный мост плагина
// ответил списком тулов; моста нет, он не встал или не ответил — запись остаётся единственным путём
// к графу, и слово называет беду моста, а не велит убрать запись.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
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

test("a bridge that answered with its tool list: the delivery entries go", async () => {
  const rec = await raise({ ISKRON_BRIDGE_PATH: BRIDGE });
  try {
    await until(() => rec.mcp().size === 0, "the entries removed");
    assert.match(rec.said(), /the bridge is up/);
    assert.match(rec.said(), REMOVAL);
  } finally {
    await rec.stop();
  }
});
