// The rules of a stage in an OpenCode session (graph @nks/nks-dev, nodes #14597, #14600): the built
// plugin over the built bridge stops the first push, merge, branch and subagent with the stage's
// records and lets the repeat go; an edit is not stopped — its rules ride the first edit's answer.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

const rule = (seq, stage, body) => ({ seq, holon: "4057", slice: "agents", stage, body });

test("OpenCode: the first call of a stage waits for its rules, an edit is told after", async (t) => {
  const { fake, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  fake.state.richTools = true;
  fake.state.agentRecords = [
    rule(61, "push", "Прогони гейт."),
    rule(62, "subagent", "Дай референсы."),
    rule(63, "edit", "Файл не длиннее 150 строк."),
    rule(64, "merge", "Дождись CI."),
    rule(65, "edit", "д".repeat(12_000)),
  ];
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    { location: { directory: cwd }, sessions: [{ id: "s", location: { directory: cwd } }] },
  );
  try {
    await scene(rec);
  } finally {
    await rec.stop();
    await until(() => fake.state.sessions.size === 0, "isolated bridge closed its MCP session");
  }
});

async function scene(rec) {
  await until(() => rec.tools().has("iskron_stand"), "stand tool");
  await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "stages" }, "s");
  let n = 0;
  const base = (tool, input) => ({
    tool,
    input,
    sessionID: "s",
    agent: "build",
    messageID: "m",
    id: `c${++n}`,
  });
  const before = async (tool, input) => {
    for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(base(tool, input));
  };
  const after = async (tool, input) => {
    const call = { ...base(tool, input), status: "completed", result: { content: "ok" } };
    for (const cb of rec.hooks["tool.execute.after"] ?? []) await cb(call);
    return call.result.content;
  };

  const push = { command: "git push -u origin fix/x" };
  await assert.rejects(before("shell", push), (e) => {
    assert.match(
      e.message,
      /правила этапа: пуш и открытие PR \(1\)[\s\S]*\(#61\)\n+Прогони гейт\./,
    );
    assert.match(e.message, /Вызов не исполнен/);
    assert.doesNotMatch(e.message, /#6[234]/);
    return true;
  });
  await before("shell", push);
  await before("shell", { command: "git status" });
  await before("shell", { command: "git switch -c fix/y" }); // no records of a branch
  await assert.rejects(before("shell", { command: "gh pr merge 3 --squash" }), /Дождись CI\./);
  await assert.rejects(before("subagent", { prompt: "x" }), /Дай референсы\./);
  await before("subagent", { prompt: "x" });

  // Longer than any word of the bridge (#14597): read at its node before the edit, not after.
  await assert.rejects(before("edit", { path: "a.ts" }), (e) => {
    assert.match(e.message, /\(#65\)[\s\S]*прочти узел \S+ #65 целиком[\s\S]*Вызов не исполнен/);
    assert.doesNotMatch(e.message, /#63/);
    return true;
  });
  await before("edit", { path: "a.ts" });
  const edited = await after("edit", { path: "a.ts" });
  assert.match(edited, /^ok\n\n[\s\S]*150 строк[\s\S]*Правка уже сделана/);
  assert.doesNotMatch(edited, /#65/);
  assert.equal(await after("edit", { path: "b.ts" }), "ok");
}
