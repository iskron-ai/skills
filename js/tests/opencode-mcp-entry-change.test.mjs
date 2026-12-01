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
async function raise(label, first) {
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
    },
    { initialMcp: ENTRIES },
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

// A failed reload removed nothing: the entries count as removed only once a reload succeeded, the
// failure is said once per streak, and the next graph catalogue tries again.
test("failed MCP reloads: the next graph catalogue tries again and the entries go", async () => {
  const { rec, change } = await raise("reload-fails", []);
  const GRAPH2 = [...GRAPH, { name: "iskron_orient", inputSchema: { type: "object" } }];
  try {
    await until(() => /answered without graph tools/.test(rec.said()), "the toolless word");
    rec.failMcpReloads(2);
    for (const [list, n] of [
      [GRAPH, 1],
      [GRAPH2, 2],
    ]) {
      change(list);
      await until(() => rec.mcpReloads() >= n, `failed reload ${n}`);
      await delay(100);
      assert.deepEqual([...rec.mcp().keys()], ["local", "remote"], "still on after a failure");
    }
    assert.equal(rec.said().match(/reload of MCP entries failed/g)?.length, 1, "said once");
    change(GRAPH);
    await until(() => rec.mcp().size === 0, "the entries removed by the next reload");
    assert.equal(rec.mcpReloads(), 3);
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
