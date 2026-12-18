// Поведенческие пробы Ступени 1 (#12983, #12984, #12990, #12992–#12994, #12997):
//   1. show_refs: в разговорном режиме памяти (realm="mind") по умолчанию скрывает #N и №N из текста,
//      сохраняя структурированные nodes/cases в _meta["iskron/mediator"], и включает их по запросу.
//   2. Прямое делегирование на серверный iskron_oracle в nks-mcp (#12990, #12993) с автоматической
//      упаковкой client_context (graph, holon, role, seat, git_status, transcript_tail, saw_exec, trigger).
//   3. Непубличный dev-флаг разработчика (experimental: oracle в .iskron.yaml, ISKRON_DEV_ORACLE=1,
//      команда dev-oracle) включает на Ступени 1 профиль oracle,case (только оракул вместо сырого графа).
//   4. Фоновые страховочные хуки памяти (#12994) на слово человека (UserPromptSubmit: чистая пара
//      «прошлый финальный ответ агента без thinking/tool логов + новое слово человека») и конец сессии
//      (Stop / SessionEnd): отсекают бытовые реплики одним проходом flash-модели и фиксируют решения.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { startEngine } from "../bridge/engine.ts";
import { executeMemorySync } from "../bridge/memory-sync.ts";
import { peekPendingTurn } from "../bridge/memory-turn-ledger.ts";
import { buildClientContext, buildOracleContext } from "../bridge/oracle-context.ts";
import { hasOwnerAuthority } from "../bridge/oracle-guards.ts";
import { letGo } from "../bridge/transport.ts";
import { setupLifecycle } from "../extension/lifecycle.ts";
import { applySessionDirToCall } from "../opencode/oracle-guard.ts";
import { createTurnEnds } from "../opencode/turnend.ts";
import { bridgeRuntime } from "../shared/bridge-runtime.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { evaluateLifecycleHook as evaluateLifecycleCore } from "../shared/lifecycle-hook.ts";
import { touchesHiddenSkill } from "../shared/mediator-lifecycle.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { BUILT_ONBOARD_HOOK, BUILT_RITUALS_HOOK, REPO } from "./built.mjs";
import { FILE, NODE, PAT, setup, textOf, until } from "./ownseat-kit.mjs";

// Форма ответов моков внешних поверхностей снята с наблюдённых контрактов (#4313, #3600 п. 5):
//   - nks-mcp tools/list и tools/call iskron_oracle / _meta["iskron/mediator"]: PR nks-mcp #629 (a0486214), узлы #12984 v2, #12990 v5, #12991 v5;
//   - nks-agents /api/chat/oracle и meta {kind, branch, nodes, cases, models, steps}: PR nks-agents #485 (afc8286), узел #13000 v2;
//   - OpenAI-совместимый прокси моделей nks-api (/api/models/v1/models и /api/models/v1/chat/completions): узел #12958, дело №6465;
//   - JSONL-транскрипт Claude Code (type:"user"|"assistant", content:[thinking, tool_use, text], hook_event_name:"UserPromptSubmit"|"SessionEnd"): наблюдённый формат ~/.claude/projects/*/*.jsonl.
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

async function startFakeLlmProxy(t, responder) {
  const requests = [];
  const models = [
    { id: "deepseek-v4.1-flash", owned_by: "deepseek" },
    { id: "@z.ai/glm-5.3-flash", owned_by: "z.ai" },
  ];
  const srv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    if (req.method === "GET" && req.url === "/api/models/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: models }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/models/v1/chat/completions") {
      const body = JSON.parse(raw);
      const entry = { headers: req.headers, body };
      requests.push(entry);
      const reply = await responder(entry, requests.length);
      res.writeHead(reply.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  return {
    apiBase: `http://127.0.0.1:${srv.address().port}/api`,
    requests,
  };
}

function startCustomBridge(t, serverUrl, authDir, args = [], extraEnv = {}, cwd = undefined) {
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
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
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
  t.after(stop);
  return {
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

test("show_refs hides #N and №N in mind memory mode by default while keeping structured _meta.nodes/cases, and honors show_refs=true (#12983, #12984)", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const proxy = await startFakeLlmProxy(t, async (req) => ({
    body: {
      id: "mind-1",
      model: req.body.model,
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              "Запускатель Orca (#76) настроен для работы с репозиториями (r5), обсуждение шло в деле №6466.",
          },
        },
      ],
    },
  }));

  const b = startCustomBridge(t, fake.mcpUrl, dir, ["--capabilities", "oracle"], {
    ISKRON_ORACLE_API_BASE: proxy.apiBase,
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
  });
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mind-probe", version: "1" },
  });

  // 1. Default on realm="mind": surface prose has zero #76 / №6466 / r5, while _meta preserves them!
  const hidden = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "Какой запускатель настроен на моей машине",
      why: "Вспомнить предпочтение для запуска агентов",
      provenance: "вопрос пользователя",
    },
  });
  assert.ok(!hidden.result?.isError, textOf(hidden));
  assert.doesNotMatch(textOf(hidden), /#76|№\s*6466|\br5\b/, `IDs leaked: ${textOf(hidden)}`);
  assert.match(textOf(hidden), /Запускатель Orca настроен/);
  const meta1 = hidden.result?._meta?.["iskron/mediator"];
  assert.equal(meta1?.show_refs, false);
  assert.ok(meta1?.nodes?.some((n) => n.seq === 76 && n.realm === "mind"));
  assert.ok(meta1?.cases?.some((c) => c.seq === 6466 && c.realm === "mind"));

  // 2. Explicit request with show_refs=true keeps #76 and №6466 for Companion links & widgets!
  const shown = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      show_refs: true,
      what: "Какой запускатель настроен на моей машине",
      why: "Спутнику нужны номера для ссылок",
      provenance: "запрос Спутника",
    },
  });
  assert.ok(!shown.result?.isError, textOf(shown));
  assert.match(textOf(shown), /#76/);
  assert.match(textOf(shown), /№6466/);
  assert.equal(shown.result?._meta?.["iskron/mediator"]?.show_refs, true);
});

// Mock shape of upstream nks-mcp with X-Capabilities: graph,case,oracle and _meta["iskron/mediator"]
// taken from the observed nks-mcp implementation (#12990 v3, #12991 v3, #12984 v1; PR nks-mcp#629 @ 9baf1f62).
test("iskron_oracle delegates directly to upstream nks-mcp when available and automatically packages client_context (#12990, #12993)", async (t) => {
  const receivedCalls = [];
  const initHeaders = [];
  const upstreamSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (body.method === "initialize") {
      initHeaders.push({
        client: body.params?.clientInfo?.name ?? null,
        caps: req.headers["x-capabilities"] ?? null,
      });
      res.writeHead(200, {
        "content-type": "application/json",
        "mcp-session-id": "up-sess-1",
      });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "nks-mcp", version: "0.172.0" },
          },
        }),
      );
      return;
    }
    if (body.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }
    if (body.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [
              ...FULL_TOOLS.filter((x) => !x.name.startsWith("iskron_org")),
              {
                name: "iskron_oracle",
                description: "Server-side oracle delegated to nks-agents",
                inputSchema: {
                  type: "object",
                  properties: {
                    what: { type: "string" },
                    why: { type: "string" },
                    provenance: { type: "string" },
                  },
                  required: ["what", "why", "provenance"],
                },
              },
            ],
          },
        }),
      );
      return;
    }
    if (body.method === "tools/call" && body.params?.name === "iskron_oracle") {
      receivedCalls.push(body.params.arguments);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: "Ответ серверного оракула из Mastra (#12986)." }],
            _meta: {
              "iskron/mediator": {
                kind: "oracle",
                branch: "orient",
                nodes: [{ seq: 12986, realm: "@nks/nks-dev" }],
                cases: [],
              },
            },
          },
        }),
      );
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
  });
  await new Promise((r) => upstreamSrv.listen(0, "127.0.0.1", r));
  t.after(() => upstreamSrv.close());
  const upstreamUrl = `http://127.0.0.1:${upstreamSrv.address().port}/mcp`;

  const authDir = mkdtempSync(join(tmpdir(), "up-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "up-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  execFileSync("git", ["init", "-q"], { cwd: repo });
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  writeFileSync(join(repo, "dirty.txt"), "changed\n");
  const transcript = join(repo, "session.jsonl");
  writeFileSync(
    transcript,
    [
      JSON.stringify({
        role: "user",
        content: "Запусти проверку сборки и посмотри контракт оракула",
      }),
      JSON.stringify({
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Секретное внутреннее рассуждение" },
          { type: "tool_use", id: "t1", name: "bash", input: { command: "npm test" } },
          { type: "text", text: "Прогон тестов зелёный, проверяю контракт в графе." },
        ],
      }),
    ].join("\n") + "\n",
  );

  const b = startCustomBridge(
    t,
    upstreamUrl,
    authDir,
    ["--capabilities", "oracle"],
    { ISKRON_HARNESS_SESSION: "sess-up-1", ISKRON_HARNESS_TRANSCRIPT: transcript },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "up-probe", version: "1" },
  });
  const ans = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Контракт серверного оракула",
      why: "Проверить прямое проксирование из моста в nks-mcp",
      provenance: "прогон npm test зелёный",
    },
  });
  assert.ok(!ans.result?.isError, `${textOf(ans)}\n${b.stderr}`);
  assert.equal(initHeaders[0]?.caps, "graph,case,oracle");
  assert.ok(
    initHeaders.slice(1).every((h) => h.client === "stand-slice" && h.caps === null),
    `unexpected extra initialize headers: ${JSON.stringify(initHeaders)}`,
  );
  assert.match(textOf(ans), /Ответ серверного оракула из Mastra/);
  assert.equal(receivedCalls.length, 1);
  const sent = receivedCalls[0];
  assert.equal(sent.realm, "@nks/nks-dev");
  assert.equal(sent.show_refs, true);
  assert.equal(sent.client_context.graph, "@nks/nks-dev");
  assert.equal(sent.client_context.holon, "4057");
  assert.equal(sent.client_context.role, "931");
  assert.equal(sent.client_context.saw_exec, true);
  assert.equal(sent.client_context.trigger, "tool");
  assert.match(sent.client_context.git_status, /dirty\.txt/);
  assert.match(sent.client_context.transcript_tail, /Прогон тестов зелёный/);
  assert.doesNotMatch(
    sent.client_context.transcript_tail,
    /Секретное внутреннее рассуждение/,
    "internal thinking blocks never sent in client_context",
  );
});

test("undocumented dev-oracle flag (experimental: oracle in .iskron.yaml and dev-oracle CLI) activates Wave 1 oracle,case without --capabilities (#12993, #12997)", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "dev-flag-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );

  // Bridge spawned WITHOUT --capabilities automatically activates Wave 1 `oracle,case`!
  const b = startCustomBridge(t, fake.mcpUrl, dir, [], {}, repo);
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "dev-flag-probe", version: "1" },
  });
  const list = await b.call("tools/list", {});
  const names = (list.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names, ["iskron_case", "iskron_channel", "iskron_oracle", "iskron_stand"]);

  // Lifecycle hooks in that folder automatically emit Wave 1 oracleStart & block raw graph skills,
  // while keeping case/standing skills accessible in Wave 1!
  const startHook = evaluateLifecycleCore(
    { event: "SessionStart", harness: "claude-code", cwd: repo, source: "startup" },
    { authDir: dir },
  );
  assert.match(startHook?.messages?.[0] ?? "", /iskron_oracle/);
  assert.doesNotMatch(startHook?.messages?.[0] ?? "", /iskron_collab/);

  const blockedOntologyRead = evaluateLifecycleCore(
    {
      event: "PreToolUse",
      harness: "claude-code",
      cwd: repo,
      tool_name: "Read",
      tool_input: { file_path: "/opt/plugin/skills/writing/SKILL.md" },
    },
    { authDir: dir },
  );
  assert.equal(blockedOntologyRead?.decision, "deny");

  const allowedStandingRead = evaluateLifecycleCore(
    {
      event: "PreToolUse",
      harness: "claude-code",
      cwd: repo,
      tool_name: "Read",
      tool_input: { file_path: "/opt/plugin/skills/standing/SKILL.md" },
    },
    { authDir: dir },
  );
  assert.notEqual(
    allowedStandingRead?.decision,
    "deny",
    "case/standing skill allowed in Wave 1 oracle,case",
  );

  // CLI dev-oracle toggle works for stealth folders without editing .iskron.yaml
  const stealthRepo = mkdtempSync(join(tmpdir(), "dev-cli-repo-"));
  t.after(() => rmSync(stealthRepo, { recursive: true, force: true }));
  writeFileSync(join(stealthRepo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\n");
  const env = { ...process.env, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_NO_UPDATE: "1" };
  const onOut = spawnSync(NODE, [FILE, "dev-oracle", "on"], {
    cwd: stealthRepo,
    env,
    encoding: "utf8",
  });
  assert.equal(onOut.stdout.trim(), "oracle,case");
  const offOut = spawnSync(NODE, [FILE, "dev-oracle", "off"], {
    cwd: stealthRepo,
    env,
    encoding: "utf8",
  });
  assert.equal(offOut.stdout.trim(), "off");
});

test("background safety memory hooks (#12994, #13135, #13137) defer UserPromptSubmit to Stop, strip thinking/tool logs, suppress duplicates after iskron_oracle, and recover unanswered turns", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "mem-hook-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);

  const filterPrompts = [];
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const sys = String(req.body.messages[0]?.content ?? "");
    const usr = String(req.body.messages[1]?.content ?? "");
    if (sys.includes("#12994")) {
      filterPrompts.push(usr);
      if (usr.includes("Да, оставляем")) {
        return {
          body: {
            id: "flt-yes",
            model: req.body.model,
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    should_record: true,
                    what: "Хранить флаг нового режима в собственных настройках Спутника, не в mind",
                    why: "",
                    provenance: `слово человека в этой сессии: ${usr.slice(-140)}`,
                  }),
                },
              },
            ],
          },
        };
      }
      return {
        body: {
          id: "flt-no",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: JSON.stringify({ should_record: false }) },
            },
          ],
        },
      };
    }
    // Inner oracle execution: emit write tool_call on first step, then finish once tool reply arrives.
    const hasToolReply = req.body.messages.some((m) => m.role === "tool");
    if (!hasToolReply) {
      return {
        body: {
          id: "orc-write",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-mem-1",
                    type: "function",
                    function: {
                      name: "iskron_add_phenomenon",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        name: "⚙️ Флаг режима в собственных настройках Спутника",
                        given_as: "sachverhalt",
                        epistemic_mode: "anumita",
                        ontic_mode: "anagata",
                        volitive_mode: "adhimoksha",
                        description:
                          "Переключатель узкого режима Спутника хранится в условиях его собственной нити без записи в личный граф mind.",
                        arrows: [
                          {
                            arrow_type: "context",
                            target: "4057",
                            volitive_mode: "adhimoksha",
                            sense: "настройка переключения режима",
                          },
                        ],
                        reasoning: "Слово владельца в сессии (страховочный хук памяти #12994)",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        },
      };
    }
    return {
      body: {
        id: "orc-done",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: "Решение сохранено в графе." },
          },
        ],
      },
    };
  });

  const transcript = join(repo, "cc-transcript.jsonl");
  writeFileSync(
    transcript,
    [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: "Где будем хранить флаг режима Спутника?" },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [
            { type: "thinking", thinking: "СЕКРЕТНАЯ МЫСЛЬ АГЕНТА — НЕ ДОЛЖНА УЙТИ В ХУК" },
            { type: "tool_use", id: "tu-1", name: "Read", input: { file_path: "companion.ts" } },
            {
              type: "text",
              text: "<thinking>Ещё скрытая мысль</thinking>Предлагаю два варианта: в mind или в собственных настройках Спутника.",
            },
          ],
        },
      }),
    ].join("\n") + "\n",
  );

  const hookEnv = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: dir,
    ISKRON_BRIDGE_SCRIPT: FILE,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORACLE_API_BASE: proxy.apiBase,
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
  };

  const pendingTurnsPath = join(dir, "oracle-sessions", "pending-turns.json");
  const readPendingWatermark = () => {
    try {
      const parsed = JSON.parse(readFileSync(pendingTurnsPath, "utf8"));
      const values = Object.values(parsed?.turns ?? {});
      return values[0] ?? null;
    } catch {
      return null;
    }
  };
  const phenomenonWrites = () => fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon");

  // 1a. Routine chatter at UserPromptSubmit (t=0): records pending watermark ONLY — 0 LLM filter calls, 0 graph writes!
  const routineHook = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "ок, покажи логи",
      transcript_path: transcript,
    }),
  });
  assert.equal(routineHook.status, 0);
  await until(
    () => Boolean(readPendingWatermark()) || filterPrompts.length > 0,
    "routine UserPromptSubmit recorded pending watermark",
  );
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(
    filterPrompts.length,
    0,
    "UserPromptSubmit on routine chatter must make 0 LLM filter calls at t=0",
  );
  assert.equal(phenomenonWrites().length, 0, "0 graph writes at t=0 on routine chatter");
  assert.equal(readPendingWatermark()?.calledOracle, false);

  // Stop flushes routine chatter through 1 filter pass (stripping thinking/tool logs), 0 graph writes.
  const routineStop = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: repo,
      transcript_path: transcript,
    }),
  });
  assert.equal(routineStop.status, 0);
  await until(() => filterPrompts.length === 1, "routine prompt checked on Stop");
  assert.match(filterPrompts[0], /Предлагаю два варианта/);
  assert.match(filterPrompts[0], /ок, покажи логи/);
  assert.doesNotMatch(filterPrompts[0], /СЕКРЕТНАЯ МЫСЛЬ|Ещё скрытая мысль|companion\.ts/);
  assert.equal(phenomenonWrites().length, 0, "zero graph writes on routine chatter");
  assert.equal(readPendingWatermark(), null, "pending watermark consumed on Stop");

  // 1b & 2. Confirmed owner decision: 0 LLM filter calls & 0 writes at UserPromptSubmit (t=0), then Stop flushes & commits!
  const decisionTranscript = join(repo, "cc-decision-turn.jsonl");
  copyFileSync(transcript, decisionTranscript);
  const decisionHook = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "Да, оставляем флаг в настройках Спутника, в mind не тащим",
      transcript_path: decisionTranscript,
    }),
  });
  assert.equal(decisionHook.status, 0);
  await until(
    () => Boolean(readPendingWatermark()) || filterPrompts.length > 1,
    "decision UserPromptSubmit recorded pending watermark",
  );
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(
    filterPrompts.length,
    1,
    "UserPromptSubmit on confirmed owner decision must make 0 LLM filter calls at t=0",
  );
  assert.equal(phenomenonWrites().length, 0, "0 graph writes at t=0 on confirmed owner decision");

  // Main turn finishes in transcript without calling iskron_oracle, then Stop fires.
  writeFileSync(
    decisionTranscript,
    readFileSync(decisionTranscript, "utf8") +
      [
        JSON.stringify({
          type: "user",
          message: {
            role: "user",
            content: "Да, оставляем флаг в настройках Спутника, в mind не тащим",
          },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            role: "assistant",
            stop_reason: "end_turn",
            content: [{ type: "text", text: "Принято, храню флаг в настройках Спутника." }],
          },
        }),
      ].join("\n") +
      "\n",
  );

  const decisionStop = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: repo,
      transcript_path: decisionTranscript,
    }),
  });
  assert.equal(decisionStop.status, 0);
  await until(
    () => phenomenonWrites().length === 1,
    "Stop flushed deferred owner decision through oracle",
  );
  assert.equal(filterPrompts.length, 2, "1 filter pass on Stop for deferred owner decision");
  assert.match(filterPrompts[1], /Предлагаю два варианта/);
  assert.match(filterPrompts[1], /Да, оставляем флаг/);
  assert.doesNotMatch(filterPrompts[1], /СЕКРЕТНАЯ МЫСЛЬ|Ещё скрытая мысль|companion\.ts/);
  const written = phenomenonWrites()[0];
  assert.equal(written.arguments.volitive_mode, "adhimoksha");
  assert.match(written.arguments.name, /настройках Спутника/);

  // 2b. Subsequent SessionEnd (/exit) on the exact same transcript_path with no new user turn -> 0 extra LLM filter calls & 0 duplicate writes!
  const exitAfterStop = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "SessionEnd",
      cwd: repo,
      transcript_path: decisionTranscript,
    }),
  });
  assert.equal(exitAfterStop.status, 0);
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(
    filterPrompts.length,
    2,
    "SessionEnd after Stop on same transcript must make 0 additional LLM filter calls",
  );
  assert.equal(
    phenomenonWrites().length,
    1,
    "SessionEnd after Stop on same transcript must make 0 duplicate phenomenon writes",
  );

  // 3a. Live main-turn iskron_oracle call attaches client_context.turn_fingerprint, marks turn answered, and suppresses Stop!
  const upstreamOracleCalls = [];
  const upstreamSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (body.method === "initialize") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "dedup-up-1" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "nks-mcp", version: "0.172.0" },
          },
        }),
      );
      return;
    }
    if (body.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }
    if (body.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [
              ...FULL_TOOLS,
              {
                name: "iskron_oracle",
                description: "Server-side oracle",
                inputSchema: { type: "object" },
              },
            ],
          },
        }),
      );
      return;
    }
    if (body.method === "tools/call" && body.params?.name === "iskron_oracle") {
      upstreamOracleCalls.push(body.params.arguments);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: { content: [{ type: "text", text: "Записано основным вызовом оракула." }] },
        }),
      );
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
  });
  await new Promise((r) => upstreamSrv.listen(0, "127.0.0.1", r));
  t.after(() => upstreamSrv.close());
  const upstreamUrl = `http://127.0.0.1:${upstreamSrv.address().port}/mcp`;

  const answeredTurnPrompt = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "Да, оставляем сокет Спутника локальным, в mind не тащим",
      transcript_path: transcript,
    }),
  });
  assert.equal(answeredTurnPrompt.status, 0);
  await until(
    () => Boolean(readPendingWatermark()),
    "pending watermark recorded before live oracle call",
  );
  const expectedTurnFp = readPendingWatermark().fingerprint;
  assert.ok(expectedTurnFp);

  const b = startCustomBridge(t, upstreamUrl, dir, ["--capabilities", "oracle"], {}, repo);
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "dedup-probe", version: "1" },
  });
  const liveAns = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Локальный сокет Спутника",
      why: "Зафиксировать решение владельца в основном ходе",
      provenance: "слово человека в сессии",
    },
  });
  assert.ok(!liveAns.result?.isError, `${textOf(liveAns)}\n${b.stderr}`);
  await b.stop();
  assert.equal(upstreamOracleCalls.length, 1);
  assert.equal(
    upstreamOracleCalls[0].client_context.turn_fingerprint,
    expectedTurnFp,
    "live iskron_oracle call attaches turn_fingerprint from pending turn watermark",
  );
  assert.equal(
    readPendingWatermark()?.calledOracle,
    true,
    "live iskron_oracle marks pending turn answered",
  );

  const beforeLiveStopFilters = filterPrompts.length;
  const beforeLiveStopWrites = phenomenonWrites().length;
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: repo,
      transcript_path: transcript,
    }),
  });
  await until(() => readPendingWatermark() === null, "answered pending watermark consumed on Stop");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(
    filterPrompts.length,
    beforeLiveStopFilters,
    "0 background filter calls on Stop when live iskron_oracle already ran",
  );
  assert.equal(
    phenomenonWrites().length,
    beforeLiveStopWrites,
    "0 duplicate writes on Stop when live iskron_oracle already ran",
  );

  // 3b. Pending decision + JSONL transcript showing calledOracle -> SessionEnd makes 0 filter calls and 0 duplicate writes!
  const beforeTranscriptFilters = filterPrompts.length;
  const beforeTranscriptWrites = phenomenonWrites().length;
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "Да, оставляем буфер канала в настройках Спутника",
      transcript_path: transcript,
    }),
  });
  await until(
    () => Boolean(readPendingWatermark()),
    "pending watermark recorded before transcript SessionEnd",
  );

  const transcriptWithOracle = join(repo, "cc-called-oracle.jsonl");
  writeFileSync(
    transcriptWithOracle,
    [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: "Да, оставляем буфер канала в настройках Спутника" },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "orc-1",
              // Observed Claude Code JSONL MCP tool prefix format (rituals-turn.test.mjs:31)
              name: "mcp__plugin_iskron_iskron__iskron_oracle",
              input: { what: "буфер" },
            },
            { type: "text", text: "Записал через оракула." },
          ],
        },
      }),
    ].join("\n") + "\n",
  );
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "SessionEnd",
      cwd: repo,
      transcript_path: transcriptWithOracle,
    }),
  });
  await until(() => readPendingWatermark() === null, "pending watermark consumed on SessionEnd");
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(
    filterPrompts.length,
    beforeTranscriptFilters,
    "SessionEnd skipped when JSONL transcript already shows iskron_oracle call",
  );
  assert.equal(
    phenomenonWrites().length,
    beforeTranscriptWrites,
    "0 duplicate writes on SessionEnd",
  );

  // 4. Crash / missing-Stop recovery: UserPromptSubmit #1 records unanswered decision, Stop never runs;
  // UserPromptSubmit #2 flushes turn #1 while deferring turn #2!
  const beforeCrashFilters = filterPrompts.length;
  const beforeCrashWrites = phenomenonWrites().length;
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "Да, оставляем лимит повторов в настройках Спутника, в mind не тащим",
      transcript_path: transcript,
    }),
  });
  await until(() => Boolean(readPendingWatermark()), "turn #1 pending watermark recorded");
  const turn1Fp = readPendingWatermark().fingerprint;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(filterPrompts.length, beforeCrashFilters, "0 filter calls at t=0 of turn #1");
  assert.equal(phenomenonWrites().length, beforeCrashWrites, "0 writes at t=0 of turn #1");

  // Turn #1 crashes without Stop; UserPromptSubmit #2 arrives with routine prompt.
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      cwd: repo,
      prompt: "теперь покажи статус демона",
      transcript_path: transcript,
    }),
  });
  await until(
    () => phenomenonWrites().length === beforeCrashWrites + 1,
    "UserPromptSubmit #2 flushed unanswered turn #1 decision",
  );
  assert.equal(
    filterPrompts.length,
    beforeCrashFilters + 1,
    "UserPromptSubmit #2 filtered only crashed turn #1 while deferring turn #2",
  );
  assert.match(filterPrompts.at(-1), /Да, оставляем лимит повторов/);
  assert.doesNotMatch(filterPrompts.at(-1), /теперь покажи статус демона/);
  assert.notEqual(
    readPendingWatermark()?.fingerprint,
    turn1Fp,
    "turn #2 watermark replaced turn #1",
  );
  assert.match(readPendingWatermark()?.snippet ?? "", /теперь покажи статус демона/);
});

test("mechanical circuit breaker (#12984 v2, #13007, #13008) allows one cross-mediator hop and blocks oracle <-> collab cycles without calling LLM or upstream", async (t) => {
  const { dir } = await setup(t);
  let upstreamCalls = 0;
  const upstreamSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (body.method === "initialize") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "cb-sess-1" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "nks-mcp", version: "0.172.0" },
          },
        }),
      );
      return;
    }
    if (body.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }
    if (body.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            tools: [
              ...FULL_TOOLS,
              {
                name: "iskron_oracle",
                description: "Upstream oracle",
                inputSchema: { type: "object", properties: { what: { type: "string" } } },
              },
              {
                name: "iskron_collab",
                description: "Upstream collab",
                inputSchema: { type: "object", properties: { what: { type: "string" } } },
              },
            ],
          },
        }),
      );
      return;
    }
    // Wire observation: LAB 2026-12-11, nks-mcp 0.173.0 -> nks-agents v0.61.1,
    // граф @nks/nks-dev, #13041, дело №6485: both re-entry and empty why
    // return HTTP 200 with a JSON-RPC result.isError and the text below.
    // A narrow session's first oracle answer reads the human's slice once (#13150): plain graph
    // reads are no mediator hop and answer an empty page.
    if (body.method === "tools/call" && !/^iskron_(oracle|collab)$/.test(body.params?.name)) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: { content: [{ type: "text", text: "" }] },
        }),
      );
      return;
    }
    if (body.method === "tools/call") {
      upstreamCalls++;
      const chain = body.params?.arguments?.client_context?.mediator_chain ?? [];
      const mediator = body.params.name === "iskron_collab" ? "collab" : "oracle";
      if (chain.includes(mediator)) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Ошибка: Служба посредников ответила HTTP 409: ${mediator} is already in the chain.`,
                },
              ],
            },
          }),
        );
        return;
      }
      if (mediator === "oracle" && !body.params.arguments.why) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              isError: true,
              content: [{ type: "text", text: "Ошибка: why обязателен и не может быть пустым." }],
            },
          }),
        );
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [{ type: "text", text: `chain=${JSON.stringify(chain)}` }],
          },
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => upstreamSrv.listen(0, "127.0.0.1", r));
  t.after(() => upstreamSrv.close());
  const upstreamUrl = `http://127.0.0.1:${upstreamSrv.address().port}/mcp`;

  const b = startCustomBridge(t, upstreamUrl, dir, ["--capabilities", "oracle,collab"]);
  await b.call("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "circuit-breaker-probe", version: "1.0.0" },
  });

  for (const name of ["iskron_collab", "iskron_oracle"]) {
    const direct = await b.call("tools/call", {
      name,
      arguments: {
        realm: "@nks/nks-dev",
        what: "Проверка прямого вызова",
        why: "Проверить цепочку",
      },
    });
    assert.ok(!direct.result?.isError, textOf(direct));
    assert.equal(textOf(direct), "chain=[]");
  }

  // One cross-mediator hop passes the incoming chain without appending collab.
  const oneHop = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Отрази решение в деле",
      client_context: { mediator_chain: ["oracle"] },
    },
  });
  assert.ok(!oneHop.result?.isError, textOf(oneHop));
  assert.equal(textOf(oneHop), 'chain=["oracle"]');
  const reverseHop = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Проверка обратного перехода",
      why: "Проверить переход между посредниками",
      client_context: { mediator_chain: ["collab"] },
    },
  });
  assert.ok(!reverseHop.result?.isError, textOf(reverseHop));
  assert.equal(textOf(reverseHop), 'chain=["collab"]');
  assert.equal(upstreamCalls, 4);

  for (const chain of [["oracle", "collab"], ["collab"]]) {
    const blocked = await b.call("tools/call", {
      name: "iskron_collab",
      arguments: {
        realm: "@nks/nks-dev",
        what: "Повторный вход",
        client_context: { mediator_chain: chain },
      },
    });
    assert.equal(blocked.result?.isError, true);
    assert.match(textOf(blocked), /ПРЕДОХРАНИТЕЛЬ ПЕТЕЛЬ|MEDIATOR CIRCUIT BREAKER/);
    assert.equal(upstreamCalls, 4, "blocked collab never calls upstream");
  }

  // 2. Re-entry cycle (oracle -> collab -> oracle) is mechanically blocked before upstream/LLM!
  const cycle = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Снова спроси граф",
      why: "проверка предохранителя",
      provenance: "тест",
      client_context: { mediator_chain: ["oracle", "collab"] },
    },
  });
  assert.equal(cycle.result?.isError, true);
  assert.match(textOf(cycle), /ПРЕДОХРАНИТЕЛЬ ПЕТЕЛЬ|MEDIATOR CIRCUIT BREAKER/);
  assert.match(textOf(cycle), /oracle -> collab -> oracle/);
  assert.equal(upstreamCalls, 4, "zero upstream calls when circuit breaker trips");
});

test("cold-review guards: hooks.json skips frozen pre-release rituals.mjs and non-dev dirs, hasOwnerAuthority verifies user turn witness, and dev-oracle off overrides global", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "oracle-guards-"));
  const authDir = join(tmp, "auth");
  const folder = join(tmp, "repo");
  const fakePlugin = join(tmp, "plugin");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  execFileSync("mkdir", ["-p", authDir, folder, join(fakePlugin, "hooks")]);

  // М3: folder-level off overrides global on
  setDevOracleMode("on", { global: true, authDir });
  assert.equal(devOracleCapabilities(folder, authDir), "oracle,case");
  setDevOracleMode("off", { dir: folder, authDir });
  assert.equal(devOracleCapabilities(folder, authDir), undefined);

  // С3: self-asserted live human word without a user turn in transcript is rejected unless recorded ref or hook trigger
  assert.equal(
    hasOwnerAuthority(
      "слово человека в сессии",
      { present: true, sawExec: false, hasUserTurn: false },
      "tool",
    ),
    false,
  );
  assert.equal(
    hasOwnerAuthority(
      "слово владельца в №6466 [22]",
      { present: true, sawExec: false, hasUserTurn: false },
      "tool",
    ),
    true,
  );
  assert.equal(
    hasOwnerAuthority(
      "слово человека в сессии",
      { present: true, sawExec: false, hasUserTurn: true },
      "tool",
    ),
    true,
  );
  assert.equal(
    hasOwnerAuthority("", { present: true, sawExec: false, hasUserTurn: false }, "user_word"),
    true,
  );

  // Б1: hooks/hooks.json UserPromptSubmit does not misfire on old frozen rituals.mjs lacking UserPromptSubmit
  const hooksJson = JSON.parse(
    readFileSync(new URL("../../hooks/hooks.json", import.meta.url), "utf8"),
  );
  const cmd = hooksJson.hooks.UserPromptSubmit[0].hooks[0].command;
  writeFileSync(
    join(fakePlugin, "hooks", "rituals.mjs"),
    'process.stdout.write("MISFIRED_OLD_SESSION_START\\n");\n',
  );
  writeFileSync(join(folder, ".iskron.yaml"), "graph: @nks/nks-dev\nexperimental: oracle\n");
  const oldBundleRun = spawnSync("/bin/sh", ["-c", cmd], {
    cwd: folder,
    input: JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: "привет", cwd: folder }),
    encoding: "utf8",
    env: {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: fakePlugin,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
    },
  });
  assert.equal(oldBundleRun.status, 0);
  assert.equal(oldBundleRun.stdout.trim(), "", "frozen pre-release rituals.mjs must not misfire");

  // Н1: bridgeRuntime honors ISKRON_NODE override and never returns a bare non-node binary without BUN_BE_BUN=1
  const prevNode = process.env.ISKRON_NODE;
  try {
    process.env.ISKRON_NODE = "/custom/bin/node";
    assert.equal(bridgeRuntime().bin, "/custom/bin/node");
  } finally {
    if (prevNode === undefined) delete process.env.ISKRON_NODE;
    else process.env.ISKRON_NODE = prevNode;
  }

  // Н2: caller-supplied client_context.trigger / turn_fingerprint cannot spoof bridge-owned fields
  const fakeCtx = buildOracleContext("@nks/nks-dev", folder);
  const builtClientCtx = buildClientContext(fakeCtx, "tool", {
    trigger: "user_word",
    turn_fingerprint: "spoofed-fp",
  });
  assert.equal(builtClientCtx.trigger, "tool", "caller cannot spoof user_word trigger");
  assert.equal(builtClientCtx.turn_fingerprint, undefined, "caller cannot spoof turn_fingerprint");

  // С5 + Н4: OpenCode filePath is caught, and bash commands combining workspace path with hidden global skill are still denied
  assert.equal(
    touchesHiddenSkill("read", { filePath: "/opt/plugin/skills/writing/SKILL.md" }, true, folder),
    true,
  );
  assert.equal(
    touchesHiddenSkill("read", { filePath: join(folder, "skills/writing/SKILL.md") }, true, folder),
    false,
  );
  assert.equal(
    touchesHiddenSkill(
      "bash",
      { command: `cd ${folder} && cat /opt/plugin/skills/writing/SKILL.md` },
      true,
      folder,
    ),
    true,
    "mentioning workspaceDir must not whitelist reading hidden skill outside workspace",
  );
});

test("narrow main-agent skill contour (#13003 v8, #13125): built Claude Code hooks, single-door layout, grep/glob & OpenCode skill({id}) fence, and silent unbound compaction", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "narrow-main-skills-"));
  const authDir = join(tmp, "auth");
  const repo = join(tmp, "repo");
  const unattached = join(tmp, "unattached");
  const pluginRoot = join(tmp, "plugin");
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  mkdirSync(join(authDir, "standings"), { recursive: true });
  mkdirSync(join(repo, ".git"), { recursive: true });
  mkdirSync(join(unattached, ".git"), { recursive: true });
  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  copyFileSync(BUILT_RITUALS_HOOK, join(pluginRoot, "hooks", "rituals.mjs"));
  copyFileSync(BUILT_ONBOARD_HOOK, join(pluginRoot, "hooks", "onboard.mjs"));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  setDevOracleMode("collab", { dir: repo, authDir });

  // 1. Multi-skill layout: the door stays available, ontology/case skills remain guarded.
  for (const allowedPath of [
    "/opt/plugin/skills/oracle/SKILL.md",
    "/opt/plugin/skills/collab/SKILL.md",
    "/opt/plugin/skills/work/SKILL.md",
    "/opt/plugin/skills/reality-audit/SKILL.md",
    "/opt/plugin/skills/establish-mcp/SKILL.md",
    "/opt/plugin/skills/onboarding/SKILL.md",
    "/opt/plugin/skills/help/SKILL.md",
    "/Users/dev/.agents/skills/context7-mcp/SKILL.md",
    "/Users/dev/.bb/runtime/global-skills/abc/skills/git/SKILL.md",
  ]) {
    assert.equal(
      touchesHiddenSkill("read", { file_path: allowedPath }, false, repo),
      false,
      `expected allowed in oracle,collab: ${allowedPath}`,
    );
  }
  for (const allowedSkill of ["oracle", "collab", "work", "reality-audit", "impeccable"]) {
    assert.equal(touchesHiddenSkill("Skill", { skill: allowedSkill }, false, repo), false);
    assert.equal(touchesHiddenSkill("skill", { id: allowedSkill }, false, repo), false);
  }
  for (const blockedSkill of ["writing", "weaving", "standing", "vahta", "minding", "feedback"]) {
    assert.equal(
      touchesHiddenSkill("Skill", { skill: blockedSkill }, false, repo),
      true,
      `expected Claude Skill(${blockedSkill}) blocked`,
    );
    assert.equal(
      touchesHiddenSkill("skill", { id: blockedSkill }, false, repo),
      true,
      `expected OpenCode skill({id: "${blockedSkill}"}) blocked`,
    );
  }
  assert.equal(touchesHiddenSkill("Skill", { skill: "iskron" }, false, repo), false);
  assert.equal(
    touchesHiddenSkill("Read", { file_path: "/opt/plugin/skills/iskron/SKILL.md" }, false, repo),
    false,
  );
  assert.equal(
    touchesHiddenSkill(
      "Read",
      { file_path: "/opt/plugin/skills/iskron/references/cases.md" },
      false,
      repo,
    ),
    false,
  );
  assert.equal(
    touchesHiddenSkill(
      "grep",
      { path: "/opt/plugin/skills/writing", pattern: "given_as" },
      false,
      repo,
    ),
    true,
    "grep outside workspace on hidden skill dir must be blocked",
  );
  assert.equal(
    touchesHiddenSkill("glob", { path: "/opt/plugin/skills/vahta", pattern: "*.md" }, false, repo),
    true,
    "glob outside workspace on hidden skill dir must be blocked",
  );

  // 2. Single-door layout: door files and narrow methods are allowed; raw methods remain blocked.
  assert.equal(
    touchesHiddenSkill("skill", { id: "iskron" }, false, repo, true),
    false,
    "single-door delivery must allow loading its single door skill",
  );
  for (const allowedSingleDoorPath of [
    "/opt/plugin/skills/iskron/SKILL.md",
    "/opt/plugin/skills/iskron/methods/oracle.md",
    "/opt/plugin/skills/iskron/methods/collab.md",
    "/opt/plugin/skills/iskron/methods/work.md",
    "/opt/plugin/skills/iskron/methods/reality-audit.md",
  ]) {
    assert.equal(
      touchesHiddenSkill("read", { filePath: allowedSingleDoorPath }, false, repo, true),
      false,
      `single-door path must be allowed: ${allowedSingleDoorPath}`,
    );
  }
  for (const blockedSingleDoorPath of [
    "/opt/plugin/skills/iskron/methods/writing.md",
    "/opt/plugin/skills/iskron/methods/collaborate.md",
    "/opt/plugin/skills/iskron/methods/autonomous.md",
  ]) {
    assert.equal(
      touchesHiddenSkill("read", { filePath: blockedSingleDoorPath }, false, repo, true),
      true,
      `single-door raw method/ref must be blocked: ${blockedSingleDoorPath}`,
    );
  }

  // 3. Built Claude Code hooks/hooks.json PreToolUse command enforces Skill/Read/Grep/Bash fence on narrow repo:
  const hooksJson = JSON.parse(readFileSync(join(REPO, "hooks", "hooks.json"), "utf8"));
  const narrowPreEntry = hooksJson.hooks.PreToolUse.find((e) => /\bSkill\b/.test(e.matcher ?? ""));
  assert.ok(
    narrowPreEntry,
    "hooks/hooks.json must wire PreToolUse matcher covering Skill/Read/Bash/Grep/Glob",
  );
  const runPreHook = (payload) =>
    spawnSync(narrowPreEntry.hooks[0].command, {
      shell: true,
      cwd: repo,
      input: JSON.stringify({ hook_event_name: "PreToolUse", cwd: repo, ...payload }),
      env: {
        ...process.env,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_LANG: "ru",
      },
      encoding: "utf8",
      timeout: 5000,
    });

  for (const command of [
    "cat /opt/plugin/skills/iskron/SKILL.md",
    "cat /opt/plugin/skills/iskron/references/cases.md",
  ]) {
    const result = runPreHook({ tool_name: "Bash", tool_input: { command } });
    assert.equal(result.stdout.trim(), "", command);
  }
  const mixed = runPreHook({
    tool_name: "Bash",
    tool_input: {
      command: "cat /opt/plugin/skills/iskron/SKILL.md /opt/plugin/skills/writing/SKILL.md",
    },
  });
  assert.equal(JSON.parse(mixed.stdout).hookSpecificOutput?.permissionDecision, "deny");
  const traversal = runPreHook({
    tool_name: "Bash",
    tool_input: { command: "cat /opt/plugin/skills/iskron/references/../methods/writing.md" },
  });
  assert.equal(JSON.parse(traversal.stdout).hookSpecificOutput?.permissionDecision, "deny");
  const grepDoor = runPreHook({
    tool_name: "Grep",
    tool_input: { path: "/opt/plugin/skills/iskron/references/cases.md", pattern: "card" },
  });
  assert.equal(grepDoor.stdout.trim(), "");

  const deniedSkill = runPreHook({ tool_name: "Skill", tool_input: { skill: "writing" } });
  assert.equal(deniedSkill.status, 0, deniedSkill.stderr);
  assert.equal(
    JSON.parse(deniedSkill.stdout).hookSpecificOutput?.permissionDecision,
    "deny",
    `built rituals.mjs must deny Skill(writing), got: ${deniedSkill.stdout}`,
  );
  const allowedDoor = runPreHook({ tool_name: "Skill", tool_input: { skill: "iskron" } });
  assert.equal(allowedDoor.status, 0, allowedDoor.stderr);
  assert.equal(allowedDoor.stdout.trim(), "");

  const allowedWork = runPreHook({ tool_name: "Skill", tool_input: { skill: "work" } });
  assert.equal(allowedWork.status, 0, allowedWork.stderr);
  assert.equal(allowedWork.stdout.trim(), "", "built rituals.mjs must allow Skill(work)");

  // 4. Built Claude Code hooks/hooks.json SessionStart(compact) stays silent in unattached repo and names two-step stand (context_restored + rules refresh) in bound repo with held seat:
  const compactCmd = hooksJson.hooks.SessionStart.find((e) => e.matcher === "compact").hooks[0]
    .command;
  const runCompact = (cwdDir) =>
    spawnSync(compactCmd, {
      shell: true,
      cwd: tmpdir(),
      input: JSON.stringify({
        session_id: "s-narrow",
        transcript_path: "/dev/null",
        cwd: cwdDir,
        hook_event_name: "SessionStart",
        source: "compact",
      }),
      env: {
        ...process.env,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_LANG: "ru",
        ISKRON_DEV_ORACLE: "collab",
        CLAUDE_PROJECT_DIR: "",
      },
      encoding: "utf8",
      timeout: 5000,
    });

  const unboundOut = runCompact(unattached);
  assert.equal(unboundOut.status, 0, unboundOut.stderr);
  assert.equal(
    unboundOut.stdout,
    "",
    "compact hook must stay silent in an unattached repo even with ISKRON_DEV_ORACLE set",
  );

  writeFileSync(
    join(authDir, "standings", "s1.hold"),
    JSON.stringify({
      realm: "@nks/nks-dev",
      karta: 931,
      name: "m3.skills",
      cwd: repo,
      client: "claude-code",
      url: "u",
      at: Date.now(),
    }),
  );
  const boundOut = runCompact(repo);
  assert.equal(boundOut.status, 0, boundOut.stderr);
  assert.match(boundOut.stdout, /iskron_oracle/);
  assert.match(boundOut.stdout, /\bwork\b/);
  assert.match(boundOut.stdout, /context_restored=true/);
  assert.match(boundOut.stdout, /karta="#931", name="m3\.skills"/);
  assert.doesNotMatch(boundOut.stdout, /iskron_look|iskron_history|\brecall\b/);
});

test("cold-review round 1 (#13135, #13137): Stop/SessionEnd in-flight race, short/slash prompt stale flush, and per-session isolation", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "mem-r1-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);

  const filterPrompts = [];
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const sys = String(req.body.messages[0]?.content ?? "");
    const usr = String(req.body.messages[1]?.content ?? "");
    if (sys.includes("#12994")) {
      filterPrompts.push(usr);
      // 80ms network latency to expose Stop + SessionEnd in-flight race window
      await new Promise((r) => setTimeout(r, 80));
      if (usr.includes("Да, оставляем")) {
        return {
          body: {
            id: "flt-r1-yes",
            model: req.body.model,
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    should_record: true,
                    what: "Решение владельца в контуре Спутника",
                    why: "",
                    provenance: `слово человека в сессии: ${usr.slice(-120)}`,
                  }),
                },
              },
            ],
          },
        };
      }
      return {
        body: {
          id: "flt-r1-no",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: JSON.stringify({ should_record: false }) },
            },
          ],
        },
      };
    }
    const hasToolReply = req.body.messages.some((m) => m.role === "tool");
    if (!hasToolReply) {
      return {
        body: {
          id: "orc-r1-write",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-r1-1",
                    type: "function",
                    function: {
                      name: "iskron_add_phenomenon",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        name: "⚙️ Решение владельца по Спутнику",
                        given_as: "sachverhalt",
                        epistemic_mode: "anumita",
                        ontic_mode: "anagata",
                        volitive_mode: "adhimoksha",
                        description: "Зафиксировано страховочным хуком.",
                        arrows: [
                          {
                            arrow_type: "context",
                            target: "4057",
                            volitive_mode: "adhimoksha",
                            sense: "настройка Спутника",
                          },
                        ],
                        reasoning: "Слово владельца (#13137)",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        },
      };
    }
    return {
      body: {
        id: "orc-r1-done",
        model: req.body.model,
        choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Сохранено." } }],
      },
    };
  });

  const scopeEnv = {
    ISKRON_BRIDGE_AUTH_DIR: dir,
    ISKRON_BRIDGE_SCRIPT: FILE,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORACLE_API_BASE: proxy.apiBase,
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
  };
  const phenomenonWrites = () => fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon");

  const raceTranscript = join(repo, "race.jsonl");
  writeFileSync(
    raceTranscript,
    [
      JSON.stringify({
        type: "user",
        message: { role: "user", content: "Да, оставляем сокет Спутника локальным" },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Принято, оставляю локальным." }],
        },
      }),
    ].join("\n") + "\n",
  );

  // Finding 2 + 3a inside an isolated bridge engine scope
  const scope = newScope(
    "r1-scope",
    { env: scopeEnv, cwd: repo, pid: process.pid, path: FILE },
    () => true,
  );
  await runIn(scope, async () => {
    const cfg = readArgs(["--auth-dir", dir, fake.mcpUrl]);
    setConfig(cfg);
    startEngine(cfg);
    try {
      // Finding 2: Stop and SessionEnd firing 15ms apart while Stop awaits 80ms HTTP filter -> 1 filter call, 1 write!
      await executeMemorySync({
        cwd: repo,
        authDir: dir,
        trigger: "user_word",
        userPrompt: "Да, оставляем сокет Спутника локальным",
        transcriptPath: raceTranscript,
      });
      assert.equal(filterPrompts.length, 0);
      await Promise.all([
        executeMemorySync({
          cwd: repo,
          authDir: dir,
          trigger: "session_end",
          transcriptPath: raceTranscript,
        }),
        new Promise((r) => setTimeout(r, 15)).then(() =>
          executeMemorySync({
            cwd: repo,
            authDir: dir,
            trigger: "session_end",
            transcriptPath: raceTranscript,
          }),
        ),
      ]);
      assert.equal(
        filterPrompts.length,
        1,
        "in-flight Stop + SessionEnd race must run exactly 1 filter pass, not 2",
      );
      assert.equal(
        phenomenonWrites().length,
        1,
        "in-flight Stop + SessionEnd race must commit 1 write, not 2",
      );

      // Finding 3a: Short/slash prompt ("/status" or "ок") on turn N+1 flushes & clears stale turn N decision
      // so a subsequent read iskron_oracle call in turn N+1 cannot mark turn N answered and destroy it!
      await executeMemorySync({
        cwd: repo,
        authDir: dir,
        trigger: "user_word",
        userPrompt: "Да, оставляем таймаут повтора 5 секунд",
        transcriptPath: raceTranscript,
      });
      assert.ok(peekPendingTurn(dir, repo), "turn N watermark recorded");
      await executeMemorySync({
        cwd: repo,
        authDir: dir,
        trigger: "user_word",
        userPrompt: "/status",
        transcriptPath: raceTranscript,
      });
      assert.equal(
        peekPendingTurn(dir, repo),
        null,
        "slash prompt must clear stale turn N watermark so turn N+1 oracle calls cannot poison it",
      );
      assert.equal(
        phenomenonWrites().length,
        2,
        "slash prompt on turn N+1 must flush unanswered turn N decision",
      );
    } finally {
      await letGo("r1-scope").catch(() => {});
    }
  });

  // Finding 3b: Two concurrent sessions A and B in the same repo folder do not overwrite or consume each other's watermarks!
  const hookEnv = { ...process.env, ...scopeEnv };
  const beforeIsoWrites = phenomenonWrites().length;
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      session_id: "sess-A",
      cwd: repo,
      prompt: "Да, оставляем изоляцию сессий по ключу в Спутнике",
      transcript_path: raceTranscript,
    }),
  });
  await until(
    () => Boolean(peekPendingTurn(dir, repo, "sess-A")),
    "Session A watermark recorded under sess-A",
  );

  // Session B in the same repo submits routine chatter and stops — must NOT clobber Session A!
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      session_id: "sess-B",
      cwd: repo,
      prompt: "покажи ветки",
      transcript_path: raceTranscript,
    }),
  });
  await until(
    () => Boolean(peekPendingTurn(dir, repo, "sess-B")),
    "Session B watermark recorded under sess-B",
  );
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      session_id: "sess-B",
      cwd: repo,
      transcript_path: raceTranscript,
    }),
  });
  await until(
    () => peekPendingTurn(dir, repo, "sess-B") === null,
    "Session B Stop consumed sess-B",
  );
  assert.ok(
    peekPendingTurn(dir, repo, "sess-A"),
    "Session B Stop must not consume Session A's pending turn watermark",
  );

  // Now Session A finishes without calling iskron_oracle -> Stop for sess-A flushes Session A's decision!
  spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: hookEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      session_id: "sess-A",
      cwd: repo,
      transcript_path: raceTranscript,
    }),
  });
  await until(
    () => phenomenonWrites().length === beforeIsoWrites + 1,
    "Session A Stop flushed Session A's preserved decision",
  );
});

test("cold-review round 1 (#13135, #13137): OpenCode turn-end flush & cwd alignment, and pi first-turn UserPromptSubmit + agent_end Stop", async (t) => {
  // Finding 4a (1): OpenCode createTurnEnds flushes onSessionEnd at turn end (session.execution.succeeded) without re-firing on idle/flushEnd
  const prompts = [];
  const ends = [];
  const turnEnds = createTurnEnds(
    {},
    {
      skip: () => false,
      on: async () => false,
      say: () => {},
      onHumanPrompt: (s, text, prev) => prompts.push({ s, text, prev }),
      onSessionEnd: (s, user, asst) => ends.push({ s, user, asst }),
    },
  );
  turnEnds.prompt("ses-oc-1", "Да, оставляем конфиг локальным");
  assert.equal(prompts.length, 1);
  assert.equal(ends.length, 0);
  turnEnds.onEvent({
    type: "session.text.ended",
    data: { sessionID: "ses-oc-1", text: "Принято, оставляю локальным." },
  });
  turnEnds.onEvent({ type: "session.execution.succeeded", data: { sessionID: "ses-oc-1" } });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(
    ends.length,
    1,
    "OpenCode turn end (session.execution.succeeded) must flush deferred memory sync immediately",
  );
  assert.deepEqual(ends[0], {
    s: "ses-oc-1",
    user: "Да, оставляем конфиг локальным",
    asst: "Принято, оставляю локальным.",
  });
  turnEnds.onEvent({ type: "session.idle", data: { sessionID: "ses-oc-1" } });
  turnEnds.flushEnd("ses-oc-1");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ends.length, 1, "subsequent session.idle / flushEnd must not re-fire onSessionEnd");

  // Finding 4a (2) + 4b: OpenCode client_context.cwd/session_id alignment & pi first-turn UserPromptSubmit + agent_end Stop
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "mem-pi-oc-repo-"));
  const otherCwd = mkdtempSync(join(tmpdir(), "mem-other-cwd-"));
  t.after(() => {
    rmSync(repo, { recursive: true, force: true });
    rmSync(otherCwd, { recursive: true, force: true });
  });
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);

  const proxy = await startFakeLlmProxy(t, async (req) => {
    const sys = String(req.body.messages[0]?.content ?? "");
    if (sys.includes("#12994")) {
      return {
        body: {
          id: "flt-pi-yes",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify({
                  should_record: true,
                  what: "Первый ход pi записан на agent_end",
                  why: "",
                  provenance: "слово человека на первом ходу pi",
                }),
              },
            },
          ],
        },
      };
    }
    const hasToolReply = req.body.messages.some((m) => m.role === "tool");
    if (!hasToolReply) {
      return {
        body: {
          id: "orc-pi-write",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-pi-1",
                    type: "function",
                    function: {
                      name: "iskron_add_phenomenon",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        name: "⚙️ Решение первого хода pi",
                        given_as: "sachverhalt",
                        epistemic_mode: "anumita",
                        ontic_mode: "anagata",
                        volitive_mode: "adhimoksha",
                        description: "Зафиксировано на agent_end.",
                        arrows: [
                          {
                            arrow_type: "context",
                            target: "4057",
                            volitive_mode: "adhimoksha",
                            sense: "проверка pi",
                          },
                        ],
                        reasoning: "Слово владельца (#13137)",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        },
      };
    }
    return {
      body: {
        id: "orc-pi-done",
        model: req.body.model,
        choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Готово." } }],
      },
    };
  });

  // OpenCode client_context { session_id, cwd } aligns runOracleCall with rites.memorySync even when bridge cwd differs
  const ocArgs = {
    what: "Проверка выравнивания cwd OpenCode",
    why: "Отметить pending turn отвеченным даже при другом process.cwd()",
    provenance: "слово человека в сессии",
  };
  const fakeSlot = { session: "ses-oc-cwd" };
  await applySessionDirToCall("iskron_oracle", ocArgs, "ses-oc-cwd", fakeSlot, async () => repo);
  assert.deepEqual(ocArgs.client_context, { session_id: "ses-oc-cwd", cwd: repo });

  await executeMemorySync({
    cwd: repo,
    authDir: dir,
    sessionId: "ses-oc-cwd",
    trigger: "user_word",
    userPrompt: "Да, фиксируем выбор через оракула в OpenCode",
  });
  assert.equal(peekPendingTurn(dir, repo, "ses-oc-cwd")?.calledOracle, false);
  const ocBridge = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
      ISKRON_ORACLE_DECISION_MODE: "heuristic",
    },
    otherCwd,
  );
  await ocBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oc-cwd-probe", version: "1" },
  });
  const ans = await ocBridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: ocArgs,
  });
  assert.ok(!ans.result?.isError, `${textOf(ans)}\n${ocBridge.stderr}`);
  await ocBridge.stop();
  assert.equal(
    peekPendingTurn(dir, repo, "ses-oc-cwd")?.calledOracle,
    true,
    "runOracleCall must use client_context.cwd + session_id to mark OpenCode session turn answered",
  );

  // Finding 4b: pi setupLifecycle records pending watermark on the VERY FIRST before_agent_start and flushes on agent_end!
  const piTranscript = join(repo, "pi-session.jsonl");
  writeFileSync(
    piTranscript,
    JSON.stringify({
      message: {
        role: "user",
        content: [{ type: "text", text: "Да, на первом ходу pi оставляем флаг локальным" }],
      },
    }) + "\n",
  );
  const piHandlers = new Map();
  const fakePiApi = {
    on(ev, fn) {
      const list = piHandlers.get(ev) ?? [];
      list.push(fn);
      piHandlers.set(ev, list);
    },
    sendMessage() {},
  };
  const prevEnv = {
    auth: process.env.ISKRON_BRIDGE_AUTH_DIR,
    script: process.env.ISKRON_BRIDGE_SCRIPT,
    token: process.env.ISKRON_BRIDGE_TOKEN,
    api: process.env.ISKRON_ORACLE_API_BASE,
    mode: process.env.ISKRON_ORACLE_DECISION_MODE,
  };
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  process.env.ISKRON_BRIDGE_SCRIPT = FILE;
  process.env.ISKRON_BRIDGE_TOKEN = PAT;
  process.env.ISKRON_ORACLE_API_BASE = proxy.apiBase;
  process.env.ISKRON_ORACLE_DECISION_MODE = "heuristic";
  try {
    setupLifecycle(fakePiApi);
    const piCtx = {
      cwd: repo,
      sessionManager: {
        getSessionId: () => "pi-sess-1",
        getSessionFile: () => piTranscript,
      },
    };
    const beforeWrites = fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon").length;
    for (const fn of piHandlers.get("before_agent_start") ?? []) {
      await fn(
        { prompt: "Да, на первом ходу pi оставляем флаг локальным", systemPrompt: "base" },
        piCtx,
      );
    }
    await until(
      () => Boolean(peekPendingTurn(dir, repo, "pi-sess-1")),
      "first before_agent_start in pi must record pending turn watermark",
    );
    writeFileSync(
      piTranscript,
      readFileSync(piTranscript, "utf8") +
        JSON.stringify({
          message: {
            role: "assistant",
            content: [{ type: "text", text: "Принято." }],
          },
        }) +
        "\n",
    );
    for (const fn of piHandlers.get("agent_end") ?? []) {
      await fn({ messages: [{ role: "assistant", stopReason: "stop" }] }, piCtx);
    }
    await until(
      () =>
        fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon").length > beforeWrites,
      "pi agent_end must flush deferred decision via Stop hook",
    );
  } finally {
    const restore = (k, v) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    };
    restore("ISKRON_BRIDGE_AUTH_DIR", prevEnv.auth);
    restore("ISKRON_BRIDGE_SCRIPT", prevEnv.script);
    restore("ISKRON_BRIDGE_TOKEN", prevEnv.token);
    restore("ISKRON_ORACLE_API_BASE", prevEnv.api);
    restore("ISKRON_ORACLE_DECISION_MODE", prevEnv.mode);
  }
});
