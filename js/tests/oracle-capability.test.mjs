// Поведенческие пробы узких режимов capability oracle и oracle,secretary
// (граф @nks/nks-dev: #672, #4322, #6075, #12886, #12951–#12957, #12972–#12976, #12978–#12982):
//   1. --capabilities oracle открывает сервер как graph,case, отдавая харнесу только iskron_oracle и iskron_stand.
//   2. --capabilities oracle,case добавляет iskron_case и iskron_channel, не открывая сырой граф.
//   3. Схема iskron_oracle следует трипути (what / why / provenance, без inspect и basis), синтезирует несколько #N,
//      вычищает сырые тройки модусов и НЕ засоряет текст ответа технической квитанцией (телеметрия в _meta).
//   4. Оракул держит историю диалога сессии, транскрипт харнеса, .iskron.yaml и X-Session-Id.
//   5. Механические ограды выводят потолок достоверности и полномочие владельца из provenance и запрещают git-мусор.
//   6. Маршрутизатор разводит craft / critique / architect и пишет oracle-traces.jsonl.
//   7. Decision Model (mode=auto) и избирательная предвыборка slice:reality (reality-check, #12976).
//   8. --capabilities oracle,secretary (и синоним oracle,collab) выставляет iskron_oracle + iskron_collab + iskron_stand
//      с механическими оградами места, длины ask ≤580, рекомендаций и запрета правки тела узла через update.
//   9. Входящий фильтр агента-секретаря на живом WebSocket-канале (#12982): гасит фоновый шум (silent) в память секретаря
//      и проактивно шлёт steer при живом слове человека или срочном столкновении.
//  10. Герметичные хуки жизненного цикла (#12974) блокируют чтение скрытых соседних скиллов.
// Форма моков внешних поверхностей снята с наблюдённых контрактов (#4313, #3600 п. 5):
//   - каталог тулов nks-mcp (21 серверный тул + X-Capabilities: graph,case / graph,case,oracle): снимок surface.json и PR nks-mcp #629 (#12112, #12990);
//   - OpenAI-совместимый прокси моделей nks-api (/api/models/v1/models и /api/models/v1/chat/completions): узел #12958, дело №6465;
//   - WebSocket-кадры стояния nks-api (hello, case_entry, channel_message): ownseat-kit.mjs / fake-nks.mjs (#3919, #6169).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { evaluateLifecycleHook as evaluateLifecycleCore } from "../shared/lifecycle-hook.ts";
import { FILE, NODE, PAT, setup, stand, textOf, until } from "./ownseat-kit.mjs";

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

async function startFakeLlmProxy(t, responder) {
  const requests = [];
  const models = [
    { id: "deepseek-v4.1-flash", owned_by: "deepseek" },
    { id: "@z.ai/glm-5.3-flash", owned_by: "z.ai" },
    { id: "@justprosh/gpt-6.1-terra", owned_by: "justprosh" },
    { id: "@justprosh/gpt-6.1-sol", owned_by: "justprosh" },
    { id: "@justprosh/claude-opus-5-5", owned_by: "justprosh" },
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
      const entry = {
        headers: req.headers,
        body,
      };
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
  const port = srv.address().port;
  return {
    apiBase: `http://127.0.0.1:${port}/api`,
    requests,
  };
}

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
  fake.state.tools = FULL_TOOLS;
  const b = await up(undefined, undefined, ["--capabilities", "oracle"]);
  const r = await b.call("tools/list", {});
  const names = (r.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(
    names,
    ["iskron_oracle", "iskron_stand"],
    `unexpected tools: ${names.join(",")}`,
  );
  assert.deepEqual(fake.state.capsHeaders, ["graph,case,oracle", "graph,case"]);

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
  fake.state.tools = FULL_TOOLS;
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

test("iskron_oracle uses Triputi schema (what/why/provenance, no inspect/basis), synthesizes multi-anchor queries, scrubs mode triples, and keeps telemetry in _meta instead of text", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const proxy = await startFakeLlmProxy(t, async (req) => ({
    body: {
      id: "synth-1",
      model: req.body.model,
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              "Сюжетная ветка #4057 связывает переход #5408 с узлом #12951 (anumita · vartamana · chanda) и [pratyakshita · anagata · ichha].",
          },
        },
      ],
      usage: { prompt_tokens: 140, completion_tokens: 45, total_tokens: 185 },
    },
  }));
  const repo = mkdtempSync(join(tmpdir(), "oracle-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_ORACLE_DECISION_MODE: "heuristic" },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oracle-probe", version: "1" },
  });
  const list = await b.call("tools/list", {});
  const oracleSchema = (list.result?.tools ?? []).find((x) => x.name === "iskron_oracle");
  assert.deepEqual(oracleSchema.inputSchema.required, ["what", "why", "provenance"]);
  assert.equal(oracleSchema.inputSchema.properties.basis, undefined, "basis removed");
  assert.equal(oracleSchema.inputSchema.properties.mode, undefined, "mode removed (#12984)");
  assert.equal(oracleSchema.inputSchema.properties.show_refs.type, "boolean", "show_refs exposed");

  const ans = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Связь трёх сюжетных узлов #4057, #5408 и #12951",
      why: "Проверить непротиворечивость сцены перед правкой диалога",
      provenance: "ещё не проверял — читаю замысел в графе",
    },
  });
  assert.ok(!ans.result?.isError, `${textOf(ans)}\n${b.stderr}`);
  assert.ok(proxy.requests.length >= 1, "multi-anchor query went through LLM synthesis");
  const lookNodes = fake.state.calls
    .filter((c) => c.name === "iskron_look")
    .map((c) => String(c.arguments.node_id));
  assert.ok(
    lookNodes.includes("4057") && lookNodes.includes("5408") && lookNodes.includes("12951"),
  );
  const out = textOf(ans);
  assert.doesNotMatch(out, /anumita\s*·\s*vartamana/i, "mode triple scrubbed");
  assert.doesNotMatch(out, /pratyakshita\s*·\s*anagata/i, "bracketed mode triple scrubbed");
  assert.doesNotMatch(out, /\[oracle:/i, "no technical receipt footer in text");
  assert.equal(ans.result?._meta?.["iskron/mediator"]?.kind, "oracle");
  assert.deepEqual(ans.result?._meta?.["iskron/mediator"]?.read, ["4057", "5408", "12951"]);
});

test("iskron_oracle carries multi-turn dialogue history, harness session transcript, and X-Session-Id to craft model", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-ctx-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");
  const transcript = join(repo, "pi-session.jsonl");
  writeFileSync(
    transcript,
    [
      JSON.stringify({
        type: "message",
        message: {
          role: "user",
          content: [{ type: "text", text: "Проверь фильтрацию narrow.ts в мосте" }],
        },
      }),
      JSON.stringify({
        type: "message",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Читаю js/bridge/narrow.ts перед правкой capabilities" }],
        },
      }),
    ].join("\n") + "\n",
  );

  const proxy = await startFakeLlmProxy(t, async (req) => {
    const msgs = req.body.messages;
    const joined = msgs.map((m) => String(m.content ?? "")).join("\n");
    return {
      body: {
        id: "cmpl-1",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: joined.includes("narrow.ts")
                ? "Учтён контекст работы над js/bridge/narrow.ts (#4057 —опирается на→ #5408). Записано в графе."
                : "Контекст не найден.",
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 },
      },
    };
  });

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
      ISKRON_HARNESS_SESSION: "sess-ctx-42",
      ISKRON_HARNESS_TRANSCRIPT: transcript,
    },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oracle-probe", version: "1" },
  });

  const turn1 = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "orient",
      what: "Область кода поставки и фильтрации инструментов",
      why: "Сориентироваться перед правкой узкого режима",
      provenance: "начало сессии",
    },
  });
  assert.ok(!turn1.result?.isError, `${textOf(turn1)}\n${b.stderr}`);
  assert.equal(proxy.requests[0]?.body.model, "deepseek-v4.1-flash");
  assert.ok(proxy.requests[0]?.headers["x-session-id"], "X-Session-Id sent to proxy");
  assert.match(textOf(turn1), /narrow\.ts/, textOf(turn1));

  const turn2 = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "ask",
      what: "Снимок инструментов из прошлого ответа",
      why: "Понять, как проверять новые посредники",
      provenance: "продолжение диалога сессии",
    },
  });
  assert.ok(!turn2.result?.isError, `${textOf(turn2)}\n${b.stderr}`);
  const turn2Prompt = proxy.requests
    .at(-1)
    .body.messages.map((m) => String(m.content ?? ""))
    .join("\n");
  assert.match(
    turn2Prompt,
    /Область кода поставки и фильтрации инструментов/,
    "Turn 1 inquiry preserved in dialogue history",
  );
});

test("iskron_oracle derives epistemic ceiling and owner authority from provenance and blocks git/loanwords in body", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-guard-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  let step = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    step++;
    if (step === 1) {
      // Attempt 1: violates epistemic ceiling (pratyakshita when provenance is code reading) AND includes PR #999
      return {
        body: {
          id: "g-1",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-1",
                    type: "function",
                    function: {
                      name: "iskron_add_phenomenon",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        name: "⚙️ Кэш каталога моделей в мосте",
                        given_as: "ding",
                        epistemic_mode: "pratyakshita",
                        ontic_mode: "anagata",
                        volitive_mode: "chanda",
                        description: "Сделано в PR #999 и ветке feat/cache.",
                        reasoning: "Запись вывода по чтению кода",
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
    if (step === 2) {
      const lastTool = req.body.messages.findLast((m) => m.role === "tool");
      assert.match(String(lastTool?.content ?? ""), /anumita|provenance|PR/i);
      return {
        body: {
          id: "g-2",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-2",
                    type: "function",
                    function: {
                      name: "iskron_add_phenomenon",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        name: "⚙️ Снимок каталога моделей в памяти моста",
                        given_as: "ding",
                        epistemic_mode: "anumita",
                        ontic_mode: "anagata",
                        volitive_mode: "chanda",
                        description:
                          "Кэшируемый в процессе моста перечень доступных моделей прокси.",
                        arrows: [
                          {
                            arrow_type: "context",
                            target: "4057",
                            volitive_mode: "chanda",
                            sense: "живёт в процессе моста поставки",
                          },
                        ],
                        reasoning: "Выведено чтением js/bridge/oracle-router.ts",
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
        id: "g-3",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: "Зафиксирован узел снимка каталога моделей в области #4057.",
            },
          },
        ],
      },
    };
  });

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_ORACLE_DECISION_MODE: "heuristic" },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oracle-probe", version: "1" },
  });
  const s = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "oracle-writer" });
  assert.ok(!s.result?.isError, textOf(s));

  const res = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "record",
      what: "Проектируемый снимок каталога моделей в памяти моста в области #4057",
      why: "Сохранить архитектурное решение по кэшированию списка моделей",
      provenance: "выведено чтением js/bridge/oracle-router.ts",
    },
  });
  assert.ok(!res.result?.isError, `${textOf(res)}\n${b.stderr}`);
  const addCalls = fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon");
  assert.equal(addCalls.length, 1, "first invalid write was blocked before reaching MCP");
  assert.equal(addCalls[0].arguments.epistemic_mode, "anumita");
  assert.doesNotMatch(addCalls[0].arguments.description, /PR #999/);
});

test("iskron_oracle routes impact to critique (Sol), design to architect (Opus) -> craft (Terra), and writes trace log", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-route-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const seenModels = [];
  const proxy = await startFakeLlmProxy(t, async (req) => {
    seenModels.push(req.body.model);
    return {
      body: {
        id: `r-${seenModels.length}`,
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: `Ответ от ${req.body.model}: трасса проверена (#4057 —связано с→ #3952).`,
            },
          },
        ],
        usage: { prompt_tokens: 90, completion_tokens: 30, total_tokens: 120 },
      },
    };
  });

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
      ISKRON_ORACLE_DECISION_MODE: "heuristic",
      ISKRON_ORACLE_MODEL_CRAFT: "@justprosh/gpt-6.1-terra",
      ISKRON_ORACLE_MODEL_CRITIQUE: "@justprosh/gpt-6.1-sol",
      ISKRON_ORACLE_MODEL_ARCHITECT: "@justprosh/claude-opus-5-5",
    },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oracle-probe", version: "1" },
  });

  const impact = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Кого заденет изменение заголовка X-Capabilities",
      why: "Оценить радиус и потребителей соседних сервисов",
      provenance: "чтение capabilities.ts",
    },
  });
  assert.ok(!impact.result?.isError, `${textOf(impact)}\n${b.stderr}`);
  assert.equal(seenModels[0], "@justprosh/gpt-6.1-sol");

  seenModels.length = 0;
  const design = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Спроектировать ротацию журнала диалога оракула",
      why: "Разложить переходы и безопасное ограничение размера сессионного файла",
      provenance: "чтение oracle-context.ts",
    },
  });
  assert.ok(!design.result?.isError, `${textOf(design)}\n${b.stderr}`);
  assert.equal(seenModels[0], "@justprosh/claude-opus-5-5");
  assert.equal(seenModels[1], "@justprosh/gpt-6.1-terra");

  const traceFile = join(dir, "oracle-traces.jsonl");
  assert.ok(existsSync(traceFile), "oracle-traces.jsonl written");
  const traces = readFileSync(traceFile, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(traces.length, 2);
  assert.equal(traces[0].branch, "impact");
  assert.equal(traces[1].branch, "design");
});

test("Decision Model (mode=auto) prefetches area slice:reality catalog (#12976), injects reality-check micro-skill, and returns Plane-2 note", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-decision-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  let callIndex = 0;
  let workerSystemPrompt = "";
  let workerUserPrompt = "";
  const proxy = await startFakeLlmProxy(t, async (req) => {
    callIndex++;
    if (callIndex === 1) {
      assert.equal(req.body.model, "deepseek-v4.1-flash");
      return {
        body: {
          id: "dm-1",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify({
                  branch: "reconcile",
                  attention: "reflection",
                  slices: ["reconcile", "reality-check", "inquiry"],
                  tier: "critique",
                  agent_capsule: "reality-audit",
                  search_phrase: "",
                  rationale: "Подбор точного правила проверки реальности носителя перед закрытием",
                }),
              },
            },
          ],
          usage: { prompt_tokens: 180, completion_tokens: 60, total_tokens: 240 },
        },
      };
    }
    workerSystemPrompt = String(req.body.messages[0]?.content ?? "");
    workerUserPrompt = String(req.body.messages[1]?.content ?? "");
    return {
      body: {
        id: "dm-2",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content:
                "Из правил области выбран #12919 (проверка .iskron.yaml и хуков демона); остальные проверки области запускать не требуется.",
            },
          },
        ],
        usage: { prompt_tokens: 320, completion_tokens: 70, total_tokens: 390 },
      },
    };
  });

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    { ISKRON_ORACLE_API_BASE: proxy.apiBase },
    repo,
  );
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "oracle-probe", version: "1" },
  });

  const autoRes = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "auto",
      what: "Правка привязки .iskron.yaml и хуков узкого режима",
      why: "Узнать, какой проверкой реальности удостоверить этот носитель перед завершением",
      provenance: "прошли локальные unit-пробы",
    },
  });
  assert.ok(!autoRes.result?.isError, `${textOf(autoRes)}\n${b.stderr}`);
  assert.equal(callIndex, 2);
  assert.match(workerSystemPrompt, /\[Микро-скилл: reality-check/);
  assert.match(workerSystemPrompt, /\[Микро-скилл: reconcile/);
  assert.match(workerUserPrompt, /slice:reality index/);
  assert.ok(
    fake.state.calls.some(
      (c) => c.name === "iskron_search" && c.arguments.attrs_filter === "slice:reality",
    ),
    "prefetched holon slice:reality index selectively",
  );
  assert.match(textOf(autoRes), /сверка с реальностью/, "Plane-2 reality note delivered");
  assert.deepEqual(autoRes.result?._meta?.["iskron/mediator"]?.micro_skills, [
    "reconcile",
    "reality-check",
    "inquiry",
    "writing",
  ]);
});

test("--capabilities oracle,secretary exposes iskron_oracle + iskron_secretary + iskron_stand, enforces card guards, and filters live WebSocket noise vs proactive human steer (#12979, #12982)", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "secretary-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  let secretaryStep = 0;
  let lastDigestEnvelope = "";
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const sys = String(req.body.messages[0]?.content ?? "");
    const usr = String(req.body.messages[1]?.content ?? "");

    // Inbound channel triage calls
    if (sys.includes("#12982")) {
      if (usr.includes("from_person=true")) {
        return {
          body: {
            id: "triage-steer",
            model: req.body.model,
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    posture: "steer",
                    summary:
                      "В деле №6459 владелец просит сохранить старый сценарий диалога и не менять публичный маршрут.",
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 110, completion_tokens: 35, total_tokens: 145 },
          },
        };
      }
      return {
        body: {
          id: "triage-silent",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify({ posture: "silent", summary: "" }),
              },
            },
          ],
          usage: { prompt_tokens: 90, completion_tokens: 15, total_tokens: 105 },
        },
      };
    }

    // Outbound iskron_secretary calls
    secretaryStep++;
    if (secretaryStep === 1) {
      return {
        body: {
          id: "sec-1",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: "Открыто дело №6459, новых карточек к вашей роли нет.",
              },
            },
          ],
        },
      };
    }
    if (secretaryStep === 2) {
      // Attempt 1 in ask_owner: illegal update + >580 char ask
      return {
        body: {
          id: "sec-2",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "bad-upd",
                    type: "function",
                    function: {
                      name: "iskron_update",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        node_id: "12978",
                        basis_version: 1,
                        description: "Правка тела узла через секретаря запрещена",
                        open_room: "Проверка",
                      }),
                    },
                  },
                  {
                    id: "long-ask",
                    type: "function",
                    function: {
                      name: "iskron_case",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        action: "ask",
                        room: "6459",
                        key: "перенос в Mastra",
                        karta: "789",
                        text: "А".repeat(610),
                        payload: { form: "yes_no" },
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
    if (secretaryStep === 3) {
      const toolMsgs = req.body.messages
        .filter((m) => m.role === "tool")
        .map((m) => String(m.content));
      assert.ok(
        toolMsgs.some((m) => /open_room/i.test(m)),
        "illegal update blocked",
      );
      assert.ok(
        toolMsgs.some((m) => /600/.test(m)),
        ">580 char ask blocked",
      );
      return {
        body: {
          id: "sec-3",
          model: req.body.model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "good-ask",
                    type: "function",
                    function: {
                      name: "iskron_case",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        action: "ask",
                        room: "6459",
                        key: "перенос в Mastra",
                        karta: "789",
                        text: "Включаем ли секретаря и оракула флагом рядом со старыми скиллами?",
                        payload: {
                          form: "yes_no",
                          recommendation: {
                            option: "yes",
                            why: "Позволяет безопасно обкатать режим в проде без отключения прежних маршрутов.",
                          },
                        },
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
    if (secretaryStep === 4) {
      return {
        body: {
          id: "sec-4",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: "Карточка решения поставлена владельцу в деле №6459.",
              },
            },
          ],
        },
      };
    }
    // Step 5: second digest after live WebSocket events — must contain absorbed silent noise!
    lastDigestEnvelope = usr;
    return {
      body: {
        id: "sec-5",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content:
                "В фоне сосед обновил вёрстку иконки; срочное указание владельца уже доставлено.",
            },
          },
        ],
      },
    };
  });

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle,secretary"],
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
      ISKRON_SECRETARY_WINDOW_MS: "50",
    },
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

  // Digest before seat works and has no technical receipt footer
  const digest1 = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: { what: "Что сейчас по делам роли?" },
  });
  assert.ok(!digest1.result?.isError, `${textOf(digest1)}\n${b.stderr}`);
  assert.doesNotMatch(textOf(digest1), /\[secretary:/i);
  assert.equal(digest1.result?._meta?.["iskron/mediator"]?.kind, "collab");

  // Hold seat so live WebSocket channel opens
  const s = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "sec-seat" });
  assert.ok(!s.result?.isError, textOf(s));
  await until(() => fake.state.ws.size > 0, "live standing websocket connected");

  // Outbound ask_owner passes through inner guards cleanly
  const askRes = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      room: "6459",
      what: "Спроси владельца по #12978 о поэтапном включении флагом в проде",
    },
  });
  assert.ok(!askRes.result?.isError, textOf(askRes));
  assert.equal(
    fake.state.calls.filter((c) => c.name === "iskron_case" && c.arguments.action === "ask").length,
    1,
  );

  // Inbound WebSocket Event 1: noisy sibling progress line -> Secretary absorbs as "silent" (0 notifications!)
  const beforeCount = b.notifications.filter(
    (n) => n.params?.data?.secretaryDelivery !== undefined,
  ).length;
  await fake.control({
    ws_send: JSON.stringify({
      type: "message",
      id: "noise-1",
      event_kind: "room.progress",
      room: { seq: 6418, zachin: "Соседняя вёрстка" },
      line: {
        author: { standing: "@alari:ui-peer" },
        key: "иконки",
        done: "поправил отступ иконки в подвале",
        verdict: "partial",
      },
    }),
  });
  await new Promise((r) => setTimeout(r, 220));
  const afterSilentCount = b.notifications.filter(
    (n) => n.params?.data?.secretaryDelivery !== undefined,
  ).length;
  assert.equal(afterSilentCount, beforeCount, "background sibling noise was silently absorbed");

  // Inbound WebSocket Event 2: direct human word -> Secretary proactively delivers "steer"!
  await fake.control({
    ws_send: JSON.stringify({
      type: "message",
      id: "human-steer-1",
      event_kind: "room.said",
      room: { seq: 6459, zachin: "Сценарий диалога" },
      provenance: { from_person: true, from_standing: "@alari" },
      body: "Подожди, сохрани старый сценарий диалога и не меняй публичный маршрут!",
    }),
  });
  await until(
    () => b.notifications.some((n) => n.params?.data?.secretaryDelivery === "steer"),
    "proactive secretary steer notification delivered",
  );
  const steerNote = b.notifications.find((n) => n.params?.data?.secretaryDelivery === "steer");
  assert.equal(steerNote.params.data.kind, "frame");
  assert.equal(steerNote.params.data.frame, null);
  assert.match(steerNote.params.data.raw, /\[Секретарь · срочно\]/);
  assert.match(steerNote.params.data.raw, /старый сценарий диалога/);

  // Subsequent digest sees the silently absorbed event in prefetch!
  const digest2 = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: { what: "Что накопилось в фоне?" },
  });
  assert.ok(!digest2.result?.isError, textOf(digest2));
  assert.match(lastDigestEnvelope, /поправил отступ иконки в подвале/);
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
    "/Users/dmitry/.pi/agent/git/github.com/iskron-ai/skills/skills/iskron/SKILL.md",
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
    "/Users/dmitry/code/iskron/skills/.worktrees/feat-oracle-exp/skills/oracle/SKILL.md",
    "/Users/dmitry/code/iskron/skills/.worktrees/feat-oracle-exp/skills/collab/SKILL.md",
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
