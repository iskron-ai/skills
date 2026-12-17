// End-to-end narrow mediator corner-case matrix across capabilities and harnesses
// (graph @nks/nks-dev: #12886, #12986, #12987, #13267, #13293, #13387, #13393; @nks/feedback #364-#376).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_ONBOARD_HOOK, BUILT_RITUALS_HOOK } from "./built.mjs";
import { loaded, usage } from "./context-gate-kit.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, setup, stand, textOf } from "./ownseat-kit.mjs";

function runHookJson(script, payload, env = {}) {
  const res = spawnSync(NODE, [script], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: { ...process.env, ISKRON_BRIDGE_DAEMON: "0", ...env },
  });
  assert.equal(res.status, 0, `hook exited ${res.status}: ${res.stderr}`);
  const raw = res.stdout.trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

function spawnBuiltBridge(mcpUrl, authDir, cwd, args = [], env = {}) {
  const proc = spawn(NODE, [FILE, mcpUrl, "--no-browser", "--auth-dir", authDir, ...args], {
    cwd,
    env: {
      ...process.env,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let buf = "";
  let stderr = "";
  let seq = 0;
  proc.stdout.on("data", (c) => {
    buf += c;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (c) => {
    stderr += c;
  });
  return {
    get stderr() {
      return stderr;
    },
    call(method, params = {}) {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        waiters.set(id, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}: ${stderr}`)), 15_000).unref();
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    stop() {
      if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
      return new Promise((resolve) => {
        proc.once("exit", resolve);
        proc.stdin.end();
        setTimeout(() => proc.kill("SIGKILL"), 2500).unref();
      });
    },
  };
}

test("compaction recovery in oracle,collab / collab / graph,collab unlocks on collab skill, names held realm, and teaches iskron_collab", async (t) => {
  const { fake, dir, cwd } = await setup(t);
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  writeFileSync(join(dir, "dev-oracle.json"), JSON.stringify({ global: "graph,collab" }));

  // 1. SessionStart(compact) under graph,collab must instruct loading iskron + collab and using iskron_collab (never hidden iskron_case)
  const compactOut = runHookJson(
    BUILT_ONBOARD_HOOK,
    {
      hook_event_name: "SessionStart",
      source: "compact",
      cwd,
      session_id: "sess-graph-collab-1",
    },
    { ISKRON_BRIDGE_AUTH_DIR: dir },
  );
  const compactText = JSON.stringify(compactOut);
  assert.match(compactText, /collab/);
  assert.match(compactText, /iskron_collab/);
  assert.doesNotMatch(compactText, /перечитай[\s\S]*iskron_case(?!\s*и)/);

  // 2. Built bridge in oracle,collab mode: context collapse names actual held realm, unlocks on `collab` skill, and marks next MCP call restored
  fake.state.tools = [
    { name: "iskron_collab", description: "collab", inputSchema: { type: "object" } },
  ];
  const b = spawnBuiltBridge(fake.mcpUrl, dir, cwd, ["--capabilities", "oracle,collab"]);
  t.after(() => b.stop());
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "opencode-iskron", version: "2.4.3" },
  });
  await b.call("tools/list");
  const stood = await stand(b, { realm: "@nks/nks-dev", karta: "931", name: "narrow-compact" });
  assert.ok(!stood.result?.isError, textOf(stood));

  await usage(b, 160_000);
  await usage(b, 25_000);

  const refused = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: "@nks/nks-dev", what: "Запиши строку сдвига по ключу теста" },
  });
  assert.equal(refused.result?.isError, true);
  assert.match(textOf(refused), /oracle \/ work \/ collab/i);
  assert.match(textOf(refused), /realm="@nks\/nks-dev", context_restored=true/);

  await loaded(b, "load-collab-1", "collab", true);
  const before = fake.state.mcpRequests.length;
  const afterUnlock = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: "@nks/nks-dev", what: "Сводка после загрузки collab" },
  });
  assert.ok(!afterUnlock.result?.isError, textOf(afterUnlock));
  assert.ok(
    fake.state.mcpRequests.slice(before).some((r) => r.restored === "1"),
    "skill recovery in narrow mode must arm X-Iskron-Context-Restored on the next server request",
  );
});

test("PreToolUse skill fence blocks root and orchestra-root narrow sessions but allows child subagents to read ontology skills", (t) => {
  const root = mkdtempSync(join(tmpdir(), "narrow-subagent-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const authDir = join(root, "auth");
  const repoDir = join(root, "repo");
  const orchDir = join(repoDir, ".worktrees", "orchestra-abc123");
  const subDir = join(root, "transcripts", "subagents");
  mkdirSync(authDir, { recursive: true });
  mkdirSync(orchDir, { recursive: true });
  mkdirSync(subDir, { recursive: true });
  writeFileSync(
    join(repoDir, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  writeFileSync(join(authDir, "dev-oracle.json"), JSON.stringify({ global: "collab" }));
  const subTranscript = join(subDir, "agent-verifier.jsonl");
  writeFileSync(subTranscript, '{"role":"user","content":"verify artifact"}\n');

  // Root narrow session -> DENIED from loading `writing` or reading `reality-audit`
  const rootDeny = runHookJson(
    BUILT_RITUALS_HOOK,
    {
      hook_event_name: "PreToolUse",
      cwd: repoDir,
      session_id: "root-s1",
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    },
    { ISKRON_BRIDGE_AUTH_DIR: authDir },
  );
  assert.equal(JSON.stringify(rootDeny).includes("узкий режим"), true);

  // Orchestra-launched root narrow session (.worktrees/orchestra-*) -> STILL DENIED on root skill fence
  const orchDeny = runHookJson(
    BUILT_RITUALS_HOOK,
    {
      hook_event_name: "PreToolUse",
      cwd: orchDir,
      session_id: "orch-root-s1",
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    },
    { ISKRON_BRIDGE_AUTH_DIR: authDir },
  );
  assert.equal(JSON.stringify(orchDeny).includes("узкий режим"), true);

  // Child subagent (subagent transcript path) -> ALLOWED to read ontology skills
  const subAllow = runHookJson(
    BUILT_RITUALS_HOOK,
    {
      hook_event_name: "PreToolUse",
      cwd: repoDir,
      session_id: "sub-s1",
      transcript_path: subTranscript,
      tool_name: "Skill",
      tool_input: { skill: "reality-audit" },
    },
    { ISKRON_BRIDGE_AUTH_DIR: authDir },
  );
  assert.equal(JSON.stringify(subAllow).includes("узкий режим"), false);

  // Child subagent (ISKRON_SPAWNED_FOR env) -> ALLOWED to read ontology skill files
  const envSubAllow = runHookJson(
    BUILT_RITUALS_HOOK,
    {
      hook_event_name: "PreToolUse",
      cwd: repoDir,
      session_id: "sub-s2",
      tool_name: "Read",
      tool_input: { file_path: "/opt/skills/weaving/SKILL.md" },
    },
    { ISKRON_BRIDGE_AUTH_DIR: authDir, ISKRON_SPAWNED_FOR: "parent-seat" },
  );
  assert.equal(JSON.stringify(envSubAllow).includes("узкий режим"), false);
});

test("Oracle reads >7 KB node bodies without 3.6 KB cutoff, routes child-case open_room to record, exposes batch attrs, and enforces slice:reality steward gate", async (t) => {
  const longBody = `${"А".repeat(6500)}\nCRITICAL_TAIL_SPEC_CLAUSE_9500: всегда проверяй хвост длинного узла.`;
  const tmp = mkdtempSync(join(tmpdir(), "narrow-oracle-corner-"));
  const dir = join(tmp, "auth");
  const cwd = join(tmp, "repo");
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_look: (msg) => {
        const args = msg.params?.arguments ?? {};
        const id = String(args?.node_id ?? "").replace(/^#/, "");
        if (id === "9500") {
          return {
            content: [
              {
                type: "text",
                text: `📜 Длинная спека (#9500, phenomenon, v4)\n  Модусы: pratyakshita · vartamana · chanda\n  СТРЕЛКИ:\n  → context: 📦 Скиллы (#1506) [v1]\n  ОПИСАНИЕ:\n⟦\n${longBody}\n⟧`,
              },
            ],
          };
        }
        if (id === "931") {
          return {
            content: [
              {
                type: "text",
                text: `📜 Iskron Skills Dev (#931, karta 能, v1)\n  СТРЕЛКИ:\n  → steward: 📦 Скиллы (#1506) [v1], 📦 Мост (#4057) [v1]\n  МОТИВАЦИЯ:\n⟦Стюард скиллов и моста⟧`,
              },
            ],
          };
        }
        if (id === "9999") {
          return {
            content: [
              {
                type: "text",
                text: `📦 Чужой контур (#9999, holon, v1)\n  СТРЕЛКИ:\n  ← steward (входящие): ⚙️ Чужой стюард (#48) [v1]`,
              },
            ],
          };
        }
        return { content: [{ type: "text", text: `Узел #${id} (#${id}, phenomenon, v1)` }] };
      },
      iskron_batch: () => ({
        content: [{ type: "text", text: "Записано батчем: #9501 v1, открыто дочернее дело №6610" }],
      }),
    },
  });
  const surface = JSON.parse(
    readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8"),
  );
  fake.state.tools = Object.entries(surface.args ?? {}).map(([name, keys]) => ({
    name,
    description: name,
    inputSchema: {
      type: "object",
      properties: Object.fromEntries((keys ?? []).map((k) => [k, { type: "string" }])),
    },
  }));
  t.after(async () => {
    await fake.stop();
    rmSync(tmp, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );

  const llmRequests = [];
  let turn = 0;
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET") {
      res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    llmRequests.push(body);
    turn++;
    if (turn === 1) {
      // Attempt 1: try creating slice:reality on foreign holon #9999 -> must be blocked by reality-gate!
      res.end(
        JSON.stringify({
          model: "deepseek-v4.1-flash",
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-foreign-reality",
                    type: "function",
                    function: {
                      name: "iskron_batch",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        reasoning: "проверка ограды чужого slice:reality",
                        operations: [
                          {
                            action: "add_kriya",
                            params: {
                              name: "🧪 Чужая проверка реальности",
                              essence: "До: не проверено. После: проверено.",
                              epistemic_mode: "anumita",
                              ontic_mode: "anagata",
                              volitive_mode: "chanda",
                              attrs: { slice: "reality", ceiling: "fake" },
                              arrows: [
                                {
                                  arrow_type: "contains",
                                  target: "#9999",
                                  direction: "from",
                                  sense: "чужой контур",
                                },
                              ],
                            },
                          },
                        ],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
    if (turn === 2) {
      // Attempt 2: create slice:reality on own holon #4057 AND open child case via open_room + parent_room
      res.end(
        JSON.stringify({
          model: "deepseek-v4.1-flash",
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-own-reality",
                    type: "function",
                    function: {
                      name: "iskron_batch",
                      arguments: JSON.stringify({
                        realm: "@nks/nks-dev",
                        reasoning: "свой контур #4057 и дочернее дело",
                        open_room: "Трасса интеграции по #9500",
                        parent_room: "6580",
                        operations: [
                          {
                            action: "add_kriya",
                            params: {
                              temp_id: "own_rule",
                              actor: "#931",
                              name: "🧪 Проверка длинного тела в Оракуле",
                              essence: "До: хвост резался. После: хвост читается целиком.",
                              epistemic_mode: "anumita",
                              ontic_mode: "anagata",
                              volitive_mode: "chanda",
                              attrs: { slice: "reality", ceiling: "local-fake" },
                              arrows: [
                                {
                                  arrow_type: "contains",
                                  target: "#4057",
                                  direction: "from",
                                  sense: "правило контура моста",
                                },
                              ],
                            },
                          },
                        ],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({
        model: "deepseek-v4.1-flash",
        choices: [
          {
            message: {
              role: "assistant",
              content:
                "Прочитал полный текст #9500 (включая CRITICAL_TAIL_SPEC_CLAUSE_9500), записал правило #9501 и открыл дочернее дело №6610.",
            },
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    proxy.closeAllConnections?.();
    proxy.close();
  });

  const b = spawnBuiltBridge(fake.mcpUrl, dir, cwd, ["--capabilities", "oracle,collab"], {
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${proxy.address().port}/api`,
  });
  t.after(() => b.stop());
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1.0" },
  });
  const stood = await stand(b, { realm: "@nks/nks-dev", karta: "931", name: "oracle-corner" });
  assert.ok(!stood.result?.isError, textOf(stood));

  const reply = await b.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Open a child case for the integration trace on #9500 from parent case №6580 and record our slice:reality rule",
      why: "Проверить полный текст #9500, открыть дочернее дело и зафиксировать правило реальности",
      provenance: "чтение узла #9500",
    },
  });
  assert.ok(!reply.result?.isError, `${textOf(reply)}\n${b.stderr}`);
  assert.equal(reply.result?._meta?.["iskron/mediator"]?.branch, "record");

  // 1. Full >7 KB card body was delivered to LLM without 3.6 KB truncation
  const firstPrompt = JSON.stringify(llmRequests[0]?.messages ?? []);
  assert.match(firstPrompt, /CRITICAL_TAIL_SPEC_CLAUSE_9500/);

  // 2. Compact batch schema includes attrs, temp_id, actor, and continues_room
  const batchTool = (llmRequests[0]?.tools ?? []).find((x) => x.function?.name === "iskron_batch");
  assert.ok(batchTool, "iskron_batch must be exposed on child-case open_room turn");
  const batchTopProps = batchTool.function.parameters.properties;
  const batchItemProps = batchTopProps.operations.items.properties.params.properties;
  assert.ok(batchTopProps.continues_room, "continues_room must be in compact batch schema");
  assert.ok(batchItemProps.attrs, "attrs must be in compact batch operation params");
  assert.ok(batchItemProps.temp_id, "temp_id must be in compact batch operation params");
  assert.ok(batchItemProps.actor, "actor must be in compact batch operation params");

  // 3. Foreign slice:reality attempt was blocked by reality-gate before reaching upstream MCP
  const secondMessages = JSON.stringify(llmRequests[1]?.messages ?? []);
  assert.match(secondMessages, /slice:reality|#9999/);
  const batchCalls = fake.state.calls.filter((c) => c.name === "iskron_batch");
  assert.equal(batchCalls.length, 1, "only own-holon slice:reality batch may reach upstream");
  assert.equal(batchCalls[0].arguments.parent_room, "6580");
});

test("Secretary isolates transcript tail (#376), prefetches channel & slice:orchestra (#367), blocks unrequested close (#368) & cross-key withdraw (#13387), normalizes verdicts, and returns isError on 0-mutation 422 (#13293)", async (t) => {
  let failUpstreamLine = false;
  const tmp = mkdtempSync(join(tmpdir(), "narrow-sec-corner-"));
  const dir = join(tmp, "auth");
  const cwd = join(tmp, "repo");
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_search: (msg) => {
        const args = msg.params?.arguments ?? {};
        if (args?.realm === "mind" && args?.attrs_filter === "slice:orchestra") {
          return {
            content: [
              {
                type: "text",
                text: '🐋 dsh (#76) — {"launcher":"dsh","harnesses":{"pi":{"models":["zai/glm-5.4"]}}}',
              },
            ],
          };
        }
        return { content: [{ type: "text", text: "0 results" }] };
      },
      iskron_case: (msg) => {
        const args = msg.params?.arguments ?? {};
        if (args?.action === "read") {
          return {
            content: [
              {
                type: "text",
                text: [
                  "Дело №6608 · Тест секретаря — открыто · ведёт: @alari:16-m3.skills",
                  "  Другие строки:",
                  "    ask = частично · тема карточки 6 · Сделай задачу по спеке · form=assignment · to=#2816 · [6]",
                ].join("\n"),
              },
            ],
          };
        }
        if (args?.action === "line") {
          if (failUpstreamLine) {
            return {
              isError: true,
              content: [{ type: "text", text: "422 validation_error: key_locked on server" }],
            };
          }
          return {
            content: [{ type: "text", text: `Строка [19] под ключом «${args.key}» записана.` }],
          };
        }
        if (args?.action === "invite") {
          return {
            content: [{ type: "text", text: "Открыто приглашение [20] роли #2816." }],
          };
        }
        return { content: [{ type: "text", text: "ok [1]" }] };
      },
    },
  });
  const surface = JSON.parse(
    readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8"),
  );
  fake.state.tools = Object.entries(surface.args ?? {}).map(([name, keys]) => ({
    name,
    description: name,
    inputSchema: {
      type: "object",
      properties: Object.fromEntries((keys ?? []).map((k) => [k, { type: "string" }])),
    },
  }));
  t.after(async () => {
    await fake.stop();
    rmSync(tmp, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );
  const transcriptFile = join(cwd, "session.jsonl");
  writeFileSync(
    transcriptFile,
    JSON.stringify({
      role: "assistant",
      content: "SECRET_REVIEW_MONOLOGUE_376_MUST_NEVER_REACH_SECRETARY",
    }) + "\n",
  );

  const llmRequests = [];
  let mode = "guards";
  let turn = 0;
  const proxy = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET") {
      res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    llmRequests.push(body);
    turn++;

    if (mode === "guards") {
      if (turn === 1) {
        res.end(
          JSON.stringify({
            model: "deepseek-v4.1-flash",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-bad-close",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "propose_close",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          text: "ложное закрытие #368",
                        }),
                      },
                    },
                    {
                      id: "tc-bad-withdraw",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "line",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          key: "чужая рабочая тема",
                          done: "перенёс карточку на другой ключ",
                          verdict: "moved",
                          moved_to: "6609",
                          withdraws: 6,
                        }),
                      },
                    },
                    {
                      id: "tc-bad-answer",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "answer",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          in_reply_to: 6,
                          payload: { choice: "take" },
                          text: "Ы".repeat(210),
                        }),
                      },
                    },
                    {
                      id: "tc-bad-stub",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "line",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          key: "своя тема",
                          done: "partial",
                          verdict: "partial",
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      if (turn === 2) {
        res.end(
          JSON.stringify({
            model: "deepseek-v4.1-flash",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-good-line",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "line",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          key: "своя тема",
                          done: "Проверил схему и подготовил приглашение роли",
                          verdict: "частично",
                          due: "2030-01-01T00:00:00Z",
                        }),
                      },
                    },
                    {
                      id: "tc-good-invite",
                      type: "function",
                      function: {
                        name: "iskron_case",
                        arguments: JSON.stringify({
                          action: "invite",
                          realm: "@nks/nks-dev",
                          room: "6608",
                          karta: "#2816",
                          holon: "#2822",
                          attrs: { launcher: "dsh", harness: "pi", model: "zai/glm-5.4" },
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          model: "deepseek-v4.1-flash",
          choices: [
            {
              message: {
                role: "assistant",
                content: "Записал строку сдвига [19] и пригласил роль #2816 [20] в дело №6608.",
              },
            },
          ],
        }),
      );
      return;
    }

    // mode === "upstream422": upstream returns 422 on line, model tries twice then lies "Записал [99]!"
    if (turn === 1) {
      res.end(
        JSON.stringify({
          model: "deepseek-v4.1-flash",
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "tc-422-1",
                    type: "function",
                    function: {
                      name: "iskron_case",
                      arguments: JSON.stringify({
                        action: "line",
                        realm: "@nks/nks-dev",
                        room: "6608",
                        key: "запертая тема",
                        done: "Попытка записи в запертый ключ",
                        verdict: "partial",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({
        model: "deepseek-v4.1-flash",
        choices: [
          {
            message: {
              role: "assistant",
              content: "Готово! Строка [99] успешно записана в дело №6608.",
            },
          },
        ],
      }),
    );
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    proxy.closeAllConnections?.();
    proxy.close();
  });

  const b = spawnBuiltBridge(fake.mcpUrl, dir, cwd, ["--capabilities", "oracle,collab"], {
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${proxy.address().port}/api`,
  });
  t.after(() => b.stop());
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1.0" },
  });
  const stood = await stand(b, {
    realm: "@nks/nks-dev",
    karta: "931",
    name: "16-m3.skills",
  });
  assert.ok(!stood.result?.isError, textOf(stood));

  const okRes = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: "@nks/nks-dev",
      room: "6608",
      what: "Запиши сдвиг по своей теме и пригласи роль #2816 в дело №6608",
      client_context: { transcript_tail: "SECRET_REVIEW_MONOLOGUE_376_MUST_NEVER_REACH_SECRETARY" },
    },
  });
  assert.ok(!okRes.result?.isError, `${textOf(okRes)}\n${b.stderr}`);

  const promptDump = JSON.stringify(llmRequests[0]?.messages ?? []);
  assert.doesNotMatch(
    promptDump,
    /SECRET_REVIEW_MONOLOGUE_376_MUST_NEVER_REACH_SECRETARY/,
    "Secretary must never receive unrelated main-session monologue (#376)",
  );
  assert.match(
    promptDump,
    /Active channel seats & human receivers[\s\S]*16-m3\.skills/,
    "Secretary must prefetch channel list",
  );
  assert.match(
    promptDump,
    /slice:orchestra[\s\S]*zai\/glm-5\.4/,
    "Secretary must prefetch mind slice:orchestra on invite",
  );

  // All 4 bad calls in turn 1 were blocked by mechanical guards before hitting upstream
  const secondTurnMsgs = JSON.stringify(llmRequests[1]?.messages ?? []);
  assert.match(secondTurnMsgs, /#368/);
  assert.match(secondTurnMsgs, /#13387/);
  assert.match(secondTurnMsgs, /400/);
  assert.equal(
    fake.state.calls.filter(
      (c) => c.name === "iskron_case" && c.arguments.action === "propose_close",
    ).length,
    0,
  );
  const landedLines = fake.state.calls.filter(
    (c) => c.name === "iskron_case" && c.arguments.action === "line",
  );
  assert.equal(landedLines.length, 1);
  assert.equal(
    landedLines[0].arguments.verdict,
    "partial",
    "Russian verdict must normalize to partial",
  );
  assert.deepEqual(okRes.result?._meta?.["iskron/mediator"]?.verified_entries, ["19", "20"]);

  // Now flip upstream line to 422 and verify hallucinated "[99] успешно записана" becomes isError: true!
  mode = "upstream422";
  turn = 0;
  failUpstreamLine = true;
  const errRes = await b.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: "@nks/nks-dev",
      room: "6608",
      what: "Запиши строку по запертой теме в дело №6608",
    },
  });
  assert.equal(
    errRes.result?.isError,
    true,
    `0-mutation 422 must return isError:true instead of hallucinated receipt: ${textOf(errRes)}`,
  );
  assert.doesNotMatch(textOf(errRes), /\[99\]/);
  assert.match(textOf(errRes), /422|key_locked/);
  assert.equal(errRes.result?._meta?.["iskron/mediator"]?.mutations_succeeded, 0);
  assert.equal(errRes.result?._meta?.["iskron/mediator"]?.mutations_failed, 1);
});
