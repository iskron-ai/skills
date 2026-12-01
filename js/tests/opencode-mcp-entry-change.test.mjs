// #11646 (граф @nks/nks-dev), смена каталога на ходу (list_changed): снятие записей MCP
// одностороннее и судится заново на каждом свежем списке моста. Записи ещё на месте — первый
// список с тулами графа снимает их перечиткой, как на старте. Записи сняты — назад не встают:
// запись смотрит на тот же сервер и увидела бы тот же пустой каталог, добавив лишь второй
// транспорт; плагин прямо говорит, что каталог моста потерял тулы графа.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { delay, plugin, SANDBOX, until } from "./opencode-kit.mjs";

const BRIDGE = fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url));
const ENTRIES = {
  local: { type: "local", command: ["node", "~/.iskron-bridge/iskron-bridge.mjs"] },
  remote: { type: "remote", url: "https://mcp.iskron.ru/" },
};
const GRAPH = [{ name: "iskron_look", description: "look", inputSchema: { type: "object" } }];
const LOST = /lost the graph tools/;

after(() => rmSync(SANDBOX, { recursive: true, force: true }));

/** A plugin whose bridge lists `first`; `change(list)` makes the server's list `list` and says so. */
async function raise(label, first, env = {}, ctx = {}) {
  const file = join(SANDBOX, `${label}-tools.json`);
  const flag = join(SANDBOX, `${label}-changed`);
  writeFileSync(file, JSON.stringify(first));
  const rec = await plugin(
    {
      ISKRON_ROOT_SEAT: "0",
      ISKRON_BRIDGE_LANG: "en",
      ISKRON_BRIDGE_PATH: BRIDGE,
      FB_TOOLS_FILE: file,
      FB_CHANGED: flag,
      ...env,
    },
    { initialMcp: ENTRIES, ...ctx },
  );
  const change = (list) => {
    writeFileSync(file, JSON.stringify(list));
    writeFileSync(flag, "");
  };
  return { rec, change };
}

test("empty at start, graph tools by list_changed: the entries go on the reload", async () => {
  const { rec, change } = await raise("late-graph", []);
  try {
    await until(() => /answered without graph tools/.test(rec.said()), "the toolless word");
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "kept while toolless");
    const reloads = rec.mcpReloads();
    change(GRAPH);
    await until(() => rec.mcp().size === 0, "the entries removed after the graph tools came");
    assert.ok(rec.mcpReloads() > reloads, "by OpenCode's reload");
    assert.match(rec.said(), /switched off/);
  } finally {
    await rec.stop();
  }
});

// A failed reload removed nothing: the entries count as removed only once a reload succeeded; the
// guard retries on its own backoff (here from 100 ms), no list_changed needed, the failure said
// once per streak.
const FAILED = /reload of MCP entries failed/;
for (const fails of [1, 2])
  test(`${fails} failed MCP reload(s), no list_changed: the backoff retry removes the entries`, async () => {
    const { rec } = await raise(
      `retry-${fails}`,
      GRAPH,
      { ISKRON_MCP_RELOAD_RETRY_MS: "100" },
      { mcpReloadFails: fails },
    );
    try {
      await until(() => FAILED.test(rec.said()), "the failure said");
      assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "still on after a failure");
      await until(() => rec.mcp().size === 0, "the entries removed by the retry");
      assert.equal(rec.mcpReloads(), fails + 1);
      assert.equal(rec.said().match(new RegExp(FAILED, "g")).length, 1, "said once per streak");
    } finally {
      await rec.stop();
    }
  });

// The transform follows the target alone: a reload that failed leaves nothing armed, so once the
// catalogue lost its graph tools the harness's own next reload keeps the fallback entries.
test("graph, failed reload, catalogue emptied: the harness's reload keeps the entries", async () => {
  const { rec, change } = await raise(
    "reload-then-empty",
    GRAPH,
    { ISKRON_MCP_RELOAD_RETRY_MS: "60000" },
    { mcpReloadFails: 1 },
  );
  try {
    await until(() => FAILED.test(rec.said()), "the failure said");
    change([]);
    await until(() => /answered without graph tools/.test(rec.said()), "the toolless word");
    await rec.ctx.mcp.reload();
    assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "the fallback stays");
    assert.doesNotMatch(rec.said(), /switched off/, rec.said());
  } finally {
    await rec.stop();
  }
});

test("graph tools at start, empty by list_changed: the entries stay off and the loss is said", async () => {
  const { rec, change } = await raise("lost-graph", GRAPH);
  try {
    await until(() => rec.mcp().size === 0, "the entries removed");
    change([]);
    await until(() => LOST.test(rec.said()), "the lost-tools word");
    await delay(300);
    await rec.ctx.mcp.reload();
    assert.deepEqual([...rec.mcp().keys()], [], "no second transport");
    assert.equal(rec.said().match(new RegExp(LOST, "g")).length, 1, "said once");
  } finally {
    await rec.stop();
  }
});
