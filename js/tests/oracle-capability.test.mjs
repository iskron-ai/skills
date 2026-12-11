// Поведенческие пробы режима capability oracle и локального оракула графа iskron_oracle
// (граф @nks/nks-dev: #12951–#12956, #12111, #12921, #671):
//   1. --capabilities oracle открывает апстрим как graph,case (ради стояния и автора записей),
//      а харнесу отдаёт только iskron_oracle и iskron_stand, громко отвергая сырые тулы графа.
//   2. --capabilities oracle,case добавляет iskron_case и iskron_channel, не открывая сырые тулы графа.
//   3. Бесмодельный ход inspect читает названный #N за 0 вызовов прокси моделей.
//   4. Оракул держит историю диалога сессии и видит транскрипт харнеса + .iskron.yaml + X-Session-Id.
//   5. Механические ограды оракула зажимают потолок эпистемики (inferred != pratyakshita),
//      запрещают git-ссылки в теле узла и подмену актов владельца, проводя чистую запись под местом агента.
//   6. Маршрутизатор разводит craft (Terra) и эскалацию к critique (Sol) / architect (Opus) и пишет trace.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { FILE, NODE, PAT, setup, stand, textOf } from "./ownseat-kit.mjs";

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
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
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

test("--capabilities oracle hides all 15 raw graph tools, exposes iskron_oracle + iskron_stand, and opens upstream with graph,case", async (t) => {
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
  assert.deepEqual(fake.state.capsHeaders, ["graph,case"]);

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

test("iskron_oracle inspect mode reads explicit #N anchor upstream with zero LLM calls", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const proxy = await startFakeLlmProxy(t, async () => {
    throw new Error("LLM proxy must not be called on deterministic inspect");
  });
  const repo = mkdtempSync(join(tmpdir(), "oracle-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");

  const b = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--capabilities", "oracle"],
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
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
  const ans = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: { mode: "inspect", anchors: ["#4057"], intent: "Покажи карточку #4057" },
  });
  assert.ok(!ans.result?.isError, `${textOf(ans)}\n${b.stderr}`);
  assert.equal(proxy.requests.length, 0, "zero LLM requests for inspect");
  assert.ok(
    fake.state.calls.some((c) => c.name === "iskron_look"),
    "upstream iskron_look was executed by bridge",
  );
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
                ? "Учтён контекст работы над js/bridge/narrow.ts (#4057 —context→ #5408). Потолок: запись графа."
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
    arguments: { mode: "orient", intent: "Сориентируй по контуру кода поставки" },
  });
  assert.ok(!turn1.result?.isError, `${textOf(turn1)}\n${b.stderr}`);
  assert.equal(proxy.requests[0]?.body.model, "deepseek-v4.1-flash");
  assert.ok(proxy.requests[0]?.headers["x-session-id"], "X-Session-Id sent to proxy");
  assert.match(textOf(turn1), /narrow\.ts/, textOf(turn1));

  // Turn 2: anaphoric question — proxy must receive Turn 1 dialogue ledger!
  const turn2 = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: { mode: "ask", intent: "А что из прошлого ответа касается снимка тулов?" },
  });
  assert.ok(!turn2.result?.isError, `${textOf(turn2)}\n${b.stderr}`);
  const turn2Prompt = proxy.requests
    .at(-1)
    .body.messages.map((m) => String(m.content ?? ""))
    .join("\n");
  assert.match(
    turn2Prompt,
    /Сориентируй по контуру кода поставки/,
    "Turn 1 intent preserved in dialogue history",
  );
});

test("iskron_oracle enforces epistemic ceiling, timelessness (no git SHA in body), and owner-act guard on direct writes", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-guard-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  let step = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    step++;
    if (step === 1) {
      // Attempt 1: violates epistemic ceiling (pratyakshita under basis=inferred) AND includes PR #999 in body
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
      // Attempt 2: verify the tool response told the model about the guard violation, then emit valid write
      const lastTool = req.body.messages.findLast((m) => m.role === "tool");
      assert.match(String(lastTool?.content ?? ""), /anumita|epistemic|git|PR/i);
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
                        reasoning: "Выведено чтением кода прокси моделей",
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
              content: "Записан феномен в контур #4057 (anumita · anagata · chanda).",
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
    {
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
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
  const s = await stand(b, { realm: "@nks/nks-dev", karta: 931, name: "oracle-writer" });
  assert.ok(!s.result?.isError, textOf(s));

  const res = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "record",
      basis: "inferred",
      evidence: "чтение js/bridge/oracle-router.ts",
      intent: "Запиши проектируемый снимок каталога моделей в памяти моста в контур #4057",
    },
  });
  assert.ok(!res.result?.isError, `${textOf(res)}\n${b.stderr}`);
  const addCalls = fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon");
  assert.equal(addCalls.length, 1, "first invalid write was blocked before reaching upstream MCP");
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
              content: `Ответ от ${req.body.model}: трасса проверена (#4057 —context→ #3952).`,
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
    arguments: { mode: "impact", intent: "Кого заденет изменение заголовка X-Capabilities?" },
  });
  assert.ok(!impact.result?.isError, `${textOf(impact)}\n${b.stderr}`);
  assert.equal(seenModels[0], "@justprosh/gpt-6.1-sol");

  seenModels.length = 0;
  const design = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      mode: "design",
      basis: "inferred",
      intent: "Спроектируй ротацию журнала диалога оракула",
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

test("LLM-simulated Decision Model (mode=auto) injects selected methodological slices into oracle and returns Plane-2 capsule to agent", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "oracle-decision-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  let callIndex = 0;
  let workerSystemPrompt = "";
  const proxy = await startFakeLlmProxy(t, async (req) => {
    callIndex++;
    if (callIndex === 1) {
      // Call 1: Decision Model pass defaults to cheapest deepseek-v4.1-flash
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
                  slices: ["reconcile", "inquiry"],
                  tier: "critique",
                  agent_capsule: "reality-audit",
                  search_phrase: "",
                  rationale: "Агент сверяет правку кода с узлами контура перед приёмкой",
                }),
              },
            },
          ],
          usage: { prompt_tokens: 180, completion_tokens: 60, total_tokens: 240 },
        },
      };
    }
    // Call 2: Worker pass also defaults to deepseek-v4.1-flash unless overridden
    assert.equal(req.body.model, "deepseek-v4.1-flash");
    workerSystemPrompt = String(req.body.messages[0]?.content ?? "");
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
                "Сверка завершена: ограничения в коде совпадают с #12953 —contains→ #12956. Потолок: чтение графа.",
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
      intent: "Я закончил правку оград записи, всё ли совпадает с замыслом и можно ли закрывать?",
    },
  });
  assert.ok(!autoRes.result?.isError, `${textOf(autoRes)}\n${b.stderr}`);
  assert.equal(callIndex, 2, "Decision Model pass + Critique worker pass");
  assert.match(workerSystemPrompt, /\[Срез метода: reconcile/);
  assert.match(workerSystemPrompt, /\[Срез метода: inquiry/);
  assert.match(workerSystemPrompt, /\[Срез метода: writing/);
  assert.doesNotMatch(workerSystemPrompt, /\[Срез метода: design/);
  assert.match(textOf(autoRes), /проверка реальностью/, "Plane-2 reality-audit capsule delivered");
  assert.match(textOf(autoRes), /attention=reflection · slices=reconcile\+inquiry\+writing/);

  const traces = readFileSync(join(dir, "oracle-traces.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(traces.length, 1);
  assert.equal(traces[0].decisionSource, "llm");
  assert.equal(traces[0].attention, "reflection");
  assert.deepEqual(traces[0].slices, ["reconcile", "inquiry", "writing"]);
  assert.equal(traces[0].agentCapsule, "reality-audit");
});
