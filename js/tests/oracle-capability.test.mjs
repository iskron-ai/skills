// Поведенческие пробы узких режимов capability oracle и oracle,secretary
// (граф @nks/nks-dev: #672, #4322, #6075, #12886, #12951–#12957, #12972–#12976, #12978–#12982):
//   1. --capabilities oracle открывает сервер как graph,case, отдавая харнесу только iskron_oracle и iskron_stand;
//      схема iskron_oracle следует трипути в публичной форме (intention / text / provenance —
//      граф @nks/nks-dev #15557; провод остаётся what / why), без basis и mode, show_refs boolean.
//   2. --capabilities oracle,case добавляет iskron_case и iskron_channel, не открывая сырой граф.
//   3. --capabilities oracle,secretary (и синоним oracle,collab) выставляет iskron_oracle + iskron_collab + iskron_stand;
//      сам вызов Секретаря и кадры при нём — collab-stage2.test.mjs (#14805).
//   4. Герметичные хуки жизненного цикла (#12974) блокируют чтение скрытых соседних скиллов.
// Ответ самого Оракула серверный (#12978, #14859): мост — тонкий прокси, без модели и чтений графа на машине, —
// это держит oracle-server-only.test.mjs; здесь осталась только форма узкой поверхности.
// Форма моков внешних поверхностей снята с наблюдённых контрактов (#4313, #3600 п. 5):
//   - каталог тулов nks-mcp (21 серверный тул + X-Capabilities: graph,case / graph,case,oracle): снимок surface.json и PR nks-mcp #629 (#12112, #12990);
//   - WebSocket-кадры стояния nks-api (hello, case_entry, channel_message): ownseat-kit.mjs / fake-nks.mjs (#3919, #6169).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { oracleTool } from "../bridge/oracle-tool.ts";
import { secretaryTool } from "../bridge/secretary-tool.ts";
import { evaluateLifecycleHook as evaluateLifecycleCore } from "../shared/lifecycle-hook.ts";
import { FILE, NODE, PAT, setup, textOf } from "./ownseat-kit.mjs";

const FULL_TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_add_phenomenon",
  "iskron_add_vimarsha",
  "iskron_add_kriya",
  "iskron_add_karta",
  "iskron_add_holon",
  "iskron_add_bianhua",
  "iskron_arrow",
  "iskron_update",
  "iskron_delete_node",
  "iskron_batch",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_org",
  "iskron_admin",
  "iskron_me",
].map((name) => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: { realm: { type: "string" } } },
}));

const RAW_GRAPH = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_add_phenomenon",
  "iskron_add_vimarsha",
  "iskron_add_kriya",
  "iskron_add_karta",
  "iskron_add_holon",
  "iskron_add_bianhua",
  "iskron_arrow",
  "iskron_update",
  "iskron_delete_node",
  "iskron_batch",
];

function startCustomBridge(t, serverUrl, authDir, args = [], extraEnv = {}, cwd = undefined) {
  const dir = mkdtempSync(join(tmpdir(), "oracle-probe-"));
  const notifications = [];
  const proc = spawn(NODE, [FILE, serverUrl, "--no-browser", "--auth-dir", authDir, ...args], {
    cwd,
    env: {
      ...process.env,
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ...extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let out = "";
  let stderr = "";
  proc.stdout.on("data", (c) => {
    out += c;
    let nl;
    while ((nl = out.indexOf("\n")) >= 0) {
      const line = out.slice(0, nl).trim();
      out = out.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined && msg.method) notifications.push(msg);
      else if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (c) => (stderr += c));
  let id = 0;
  const stop = () =>
    proc.exitCode !== null || proc.signalCode !== null
      ? Promise.resolve()
      : new Promise((r) => {
          proc.once("exit", r);
          proc.stdin.end();
          const k = setTimeout(() => proc.kill("SIGKILL"), 3000);
          proc.once("exit", () => clearTimeout(k));
        });
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    notifications,
    get stderr() {
      return stderr;
    },
    call(method, params = {}) {
      const myId = ++id;
      const p = new Promise((res, rej) => {
        waiters.set(myId, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
      return p;
    },
    stop,
  };
}

test("--capabilities oracle hides all 15 raw graph tools, exposes iskron_oracle + iskron_stand, and opens server with graph,case", async (t) => {
  const { fake, up } = await setup(t);
  fake.state.tools = [...FULL_TOOLS, oracleTool(), secretaryTool()];
  const b = await up(undefined, undefined, ["--capabilities", "oracle"]);
  const r = await b.call("tools/list", {});
  const names = (r.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(
    names,
    ["iskron_oracle", "iskron_stand"],
    `unexpected tools: ${names.join(",")}`,
  );
  assert.deepEqual(fake.state.capsHeaders, ["graph,case,oracle"]);

  const oracleSchema = (r.result?.tools ?? []).find((x) => x.name === "iskron_oracle");
  // Public form of the oracle (graph @nks/nks-dev, #15557): intention, text, provenance; the
  // bridge keeps accepting the full what/why pair and sends what/why on the wire.
  assert.deepEqual(oracleSchema.inputSchema.required, ["intention", "text", "provenance"]);
  const fields = oracleSchema.inputSchema.properties;
  assert.deepEqual(Object.keys(fields).slice(0, 3), ["intention", "text", "provenance"]);
  assert.equal(fields.what, undefined);
  assert.equal(fields.why, undefined);
  assert.equal(oracleSchema.inputSchema.properties.basis, undefined, "basis removed");
  assert.equal(oracleSchema.inputSchema.properties.mode, undefined, "mode removed (#12984)");
  assert.equal(oracleSchema.inputSchema.properties.show_refs.type, "boolean", "show_refs exposed");

  for (const hidden of [...RAW_GRAPH.slice(0, 4), "iskron_case", "iskron_realm"]) {
    const refused = await b.call("tools/call", {
      name: hidden,
      arguments: { realm: "r5" },
    });
    assert.equal(refused.result?.isError, true, `${hidden} should be refused`);
    assert.match(textOf(refused), /iskron_oracle/, textOf(refused));
  }
});

test("--capabilities oracle,case adds case and channel while keeping raw graph tools hidden, and invalid capability fails loudly", async (t) => {
  const bad = spawnSync(NODE, [FILE, "https://mcp.iskron.ru/", "--capabilities", "oracle,bogus"], {
    encoding: "utf8",
  });
  assert.equal(bad.status, 2, bad.stderr);

  const { fake, up } = await setup(t);
  fake.state.tools = [...FULL_TOOLS, oracleTool(), secretaryTool()];
  const b = await up(undefined, undefined, ["--capabilities", "oracle,case"]);
  const r = await b.call("tools/list", {});
  const names = (r.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(
    names,
    ["iskron_case", "iskron_channel", "iskron_oracle", "iskron_stand"],
    names.join(","),
  );
  for (const raw of RAW_GRAPH) assert.ok(!names.includes(raw), `${raw} leaked`);
});

test("--capabilities oracle,secretary exposes iskron_oracle + iskron_collab + iskron_stand and hides raw cases (#12978)", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = [...FULL_TOOLS, oracleTool(), secretaryTool()];
  const repo = mkdtempSync(join(tmpdir(), "secretary-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle,secretary"],
    {},
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "secretary-probe", version: "1" },
  });

  const list = await b.call("tools/list", {});
  const names = (list.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  const collabSchema = (list.result?.tools ?? []).find((x) => x.name === "iskron_collab");
  assert.equal(collabSchema.inputSchema.properties.mode, undefined, "no mode on iskron_collab");
  assert.deepEqual(collabSchema.inputSchema.required, ["what"]);

  const rawCase = await b.call("tools/call", {
    name: "iskron_case",
    arguments: { realm: "@nks/nks-dev", action: "mine" },
  });
  assert.equal(rawCase.result?.isError, true);
  assert.match(textOf(rawCase), /iskron_collab/);
});

test("evaluateLifecycleCore isolates narrow oracle,secretary sessions from legacy start prompt and sibling skills (#12974)", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "narrow-hook-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const startRes = evaluateLifecycleCore({
    event: "SessionStart",
    harness: "pi",
    cwd: repo,
    source: "startup",
    capabilities: "oracle,secretary",
  });
  const startMsg = startRes?.messages?.[0] ?? "";
  assert.match(startMsg, /iskron_oracle/);
  assert.match(startMsg, /iskron_collab/);
  assert.doesNotMatch(startMsg, /мостом-спутником/, "no legacy subagent satellite prompt");

  for (const blockedRead of [
    "/Users/dmitry/code/iskron/skills/skills/writing/references/modes.md",
  ]) {
    const res = evaluateLifecycleCore({
      event: "PreToolUse",
      harness: "pi",
      cwd: repo,
      capabilities: "oracle,secretary",
      tool_name: "read",
      tool_input: { path: blockedRead },
    });
    assert.equal(res?.decision, "deny", `${blockedRead} must be denied`);
  }

  const bashBlocked = evaluateLifecycleCore({
    event: "PreToolUse",
    harness: "pi",
    cwd: repo,
    capabilities: "oracle,secretary",
    tool_name: "bash",
    tool_input: { command: "ls -la ~/.pi/agent/git/github.com/iskron-ai/skills/skills/" },
  });
  assert.equal(bashBlocked?.decision, "deny");

  for (const allowedRead of [
    "/Users/dmitry/.pi/agent/git/github.com/iskron-ai/skills/skills/iskron/SKILL.md",
    "/opt/plugin/skills/oracle/SKILL.md",
    "/opt/plugin/skills/collab/SKILL.md",
    join(repo, "skills/entry/SKILL.md"),
  ]) {
    const res = evaluateLifecycleCore({
      event: "PreToolUse",
      harness: "pi",
      cwd: repo,
      capabilities: "oracle,secretary",
      tool_name: "read",
      tool_input: { path: allowedRead },
    });
    assert.notEqual(res?.decision, "deny", `${allowedRead} must be allowed`);
  }
});
