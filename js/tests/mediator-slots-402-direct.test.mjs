// Behavioral probes for #13161, #13164 v11, #13190 v7, #13192 v4, and #13393:
//   1. Local router fetches GET /models/v1/me/companion (slots.oracle and slots.secretary),
//      steps from platform 402 primary to the slot's personal @provider/... backup_model,
//      and NEVER scrapes unselected @provider/* models (nova-lite, haiku, opus) from /v1/models.
//   2. Upon terminal 402 (local or upstream) without working BYOK backup, the bridge returns
//      unified #13190 v7 guidance ("ведут граф памяти проекта", Спутник in web & Telegram bot),
//      automatically unlocks direct classic tools (orient, look, case, channel) in the session,
//      and emits notifications/tools/list_changed (#13192 v4).
//   3. Context fill collapse in narrow oracle mode never locks iskron_oracle or iskron_collab
//      behind the raw-door context-gate (#13393).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { downstreamCapabilityAllows, unlockDirectToolsOnQuota } from "../bridge/capabilities.ts";
import { readArgs, setConfig } from "../bridge/config.ts";
import { completeWithTier, QuotaExhaustedError, slotPairFor } from "../bridge/oracle-router.ts";
import { serverProtocol } from "../delivery/index.ts";
import { ORACLE_WORDS } from "../delivery/words/oracle.ts";
import { companionProfileOf } from "../shared/api/models.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf, until } from "./ownseat-kit.mjs";

const FULL_TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_update",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_me",
].map((name) => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: { realm: { type: "string" } } },
}));

function spawnBridge(t, serverUrl, authDir, cwd, extraArgs = [], extraEnv = {}) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_TOKEN: PAT,
    ...extraEnv,
  };
  const notifications = [];
  const waiters = new Map();
  let stdoutBuf = "";
  let stderrBuf = "";
  let seq = 0;
  const proc = spawn(NODE, [FILE, serverUrl, "--no-browser", "--auth-dir", authDir, ...extraArgs], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  proc.stdout.on("data", (chunk) => {
    stdoutBuf += chunk;
    let nl;
    while ((nl = stdoutBuf.indexOf("\n")) >= 0) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined && msg.method) notifications.push(msg);
      else if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (c) => {
    stderrBuf += c;
  });
  const stop = async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((r) => proc.once("exit", r));
    proc.stdin.end();
    const killTimer = setTimeout(() => proc.kill("SIGKILL"), 3_000);
    await exited;
    clearTimeout(killTimer);
  };
  t.after(stop);
  return {
    notifications,
    get stderr() {
      return stderrBuf;
    },
    notify(method, params = {}) {
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
    },
    call(method, params = {}) {
      const id = ++seq;
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 8_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      return p;
    },
  };
}

test("/models/v1/me/companion slots.{oracle,secretary} step across platform 402 to chosen BYOK backup and never scrape unselected @provider/* models (#13161, #13164 v11)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "slots-auth-"));
  const cwd = mkdtempSync(join(tmpdir(), "slots-cwd-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );

  let companionPayload = {
    model: null,
    slots: {
      companion: { model: null, backup_model: "@fluence/deepseek/deepseek-v4.1-flash-1214" },
      summary: { model: null, backup_model: "@fluence/z-ai/glm-5.3-flash" },
      oracle: {
        model: "deepseek-v4.1-flash",
        backup_model: "@fluence/deepseek/deepseek-v4.1-flash-1214",
      },
      secretary: {
        model: "glm-5.3-flash",
        backup_model: "@fluence/deepseek/deepseek-v4.1-flash",
      },
    },
    flow_mode: "classic",
  };

  const hitCalls = [];
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/me/companion")) {
      res.end(JSON.stringify(companionPayload));
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      res.end(
        JSON.stringify({
          data: [
            { id: "deepseek-v4.1-flash" },
            { id: "glm-5.3-flash" },
            { id: "qwen3.7-flash" },
            { id: "@fluence/amazon/nova-2-lite-v1" },
            { id: "@fluence/anthropic/claude-haiku-5.5" },
            { id: "@fluence/anthropic/claude-opus-5-5" },
            { id: "@fluence/deepseek/deepseek-v4.1-flash-1214" },
            { id: "@fluence/deepseek/deepseek-v4.1-flash" },
          ],
        }),
      );
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/money/v1/me/usage")) {
      res.end(JSON.stringify({ by_service: { items: [] } }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const source = String(req.headers["x-nks-usage-source"] ?? "");
      hitCalls.push({
        model: body.model,
        source,
        max_tokens: body.max_tokens,
        reasoning: body.reasoning,
        chat_template_kwargs: body.chat_template_kwargs,
      });
      if (!String(body.model).startsWith("@")) {
        res.statusCode = 402;
        res.end(
          JSON.stringify({
            errors: [{ rule: "usage_quota_exhausted", message: "0 RUB balance" }],
          }),
        );
        return;
      }
      // Simulate a strict provider on secretary backup that rejects reasoning/chat_template_kwargs with 400:
      if (
        body.model === "@fluence/deepseek/deepseek-v4.1-flash" &&
        (body.reasoning || body.chat_template_kwargs)
      ) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { message: "unknown field reasoning" } }));
        return;
      }
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                reasoning_content: "checking graph context",
                content:
                  source === "oracle.classify"
                    ? '{"branch":"read_focus","focus":"1506","reason":"orient"}'
                    : `OK via ${body.model}`,
              },
            },
          ],
          usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 },
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  t.after(() => {
    api.closeAllConnections?.();
    api.close();
  });
  const apiBase = `http://127.0.0.1:${api.address().port}/api`;

  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  fake.state.tools = FULL_TOOLS;

  const bridge = spawnBridge(t, fake.mcpUrl, authDir, cwd, ["--capabilities", "oracle,collab"], {
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_API_BASE: apiBase,
  });
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "slots-probe", version: "1" },
  });

  const oracleRes = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Стюард #1506", why: "проверка слота oracle" },
  });
  assert.ok(!oracleRes.result?.isError, textOf(oracleRes));
  assert.match(textOf(oracleRes), /OK via @fluence\/deepseek\/deepseek-v4\.1-flash-1214/);
  const classifyHit = hitCalls.find(
    (c) =>
      c.model === "@fluence/deepseek/deepseek-v4.1-flash-1214" && c.source === "oracle.classify",
  );
  assert.ok(classifyHit, `expected oracle.classify on -1214: ${JSON.stringify(hitCalls)}`);
  assert.ok(
    classifyHit.max_tokens >= 1024,
    `expected max_tokens >= 1024: ${classifyHit.max_tokens}`,
  );
  assert.deepEqual(classifyHit.reasoning, { enabled: false });
  assert.equal(classifyHit.chat_template_kwargs, undefined);

  const collabRes = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: { realm: "@nks/nks-dev", what: "Сводка открытых дел" },
  });
  assert.ok(!collabRes.result?.isError, textOf(collabRes));
  assert.match(textOf(collabRes), /OK via @fluence\/deepseek\/deepseek-v4\.1-flash/);

  // Forbidden unselected BYOK models must NEVER be called:
  for (const forbidden of [
    "@fluence/amazon/nova-2-lite-v1",
    "@fluence/anthropic/claude-haiku-5.5",
    "@fluence/anthropic/claude-opus-5-5",
  ]) {
    assert.ok(
      !hitCalls.some((c) => c.model === forbidden),
      `unselected BYOK model ${forbidden} must never be called: ${JSON.stringify(hitCalls)}`,
    );
  }

  // Now test with NO BYOK selected in /me/companion (slots empty): platform 402 must NOT scrape @fluence/* from /v1/models!
  const authDir2 = mkdtempSync(join(tmpdir(), "slots-no-byok-"));
  t.after(() => rmSync(authDir2, { recursive: true, force: true }));
  companionPayload = {
    model: null,
    slots: {
      oracle: { model: null, backup_model: null },
      secretary: { model: null, backup_model: null },
    },
    flow_mode: "classic",
  };
  hitCalls.length = 0;

  const bridge2 = spawnBridge(t, fake.mcpUrl, authDir2, cwd, ["--capabilities", "oracle,collab"], {
    ISKRON_ORACLE_LOCAL_ONLY: "1",
    ISKRON_ORACLE_API_BASE: apiBase,
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
  });
  await bridge2.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "no-byok-scrape-probe", version: "1" },
  });

  const q402 = await bridge2.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Обзор", why: "проверка 402 без выбранного BYOK" },
  });
  assert.equal(q402.result?.isError, true);
  assert.ok(
    !hitCalls.some((c) => String(c.model).startsWith("@")),
    `must never scrape unselected @fluence/* models when /me/companion has no BYOK selected: ${JSON.stringify(hitCalls)}`,
  );
});

test("402 without working BYOK unlocks direct classic tools, emits notifications/tools/list_changed, and includes #13190 v7 + #13192 v4 guidance; narrow compaction never locks mediators (#13192 v4, #13393)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "direct-402-auth-"));
  const cwd = mkdtempSync(join(tmpdir(), "direct-402-cwd-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );

  let oracleShould402 = false;
  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_oracle: () =>
        oracleShould402
          ? {
              isError: true,
              content: [{ type: "text", text: "HTTP 402: usage_quota_exhausted (balance_out)" }],
            }
          : {
              content: [{ type: "text", text: "Оракул записал решение после сжатия контекста." }],
            },
      iskron_orient: () => ({
        content: [{ type: "text", text: "Прямой iskron_orient ответил без траты токенов." }],
      }),
    },
  });
  t.after(() => fake.stop());
  fake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
    { name: "iskron_collab", description: "Upstream collab", inputSchema: { type: "object" } },
  ];

  const bridge = spawnBridge(t, fake.mcpUrl, authDir, cwd, ["--capabilities", "oracle,collab"]);
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "opencode-iskron", version: "2.4.3" },
  });

  // 1. Take seat and simulate >50% context compaction collapse (#13393):
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", karta: "#931" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));

  await bridge.call("iskron/usage", { context: 240_000, window: 1_000_000, model: "glm-5.4" });
  await bridge.call("iskron/usage", { context: 42_000, window: 1_000_000, model: "glm-5.4" });

  // Narrow compaction enters recovery and is unlocked via iskron_stand(context_restored=true) (#13393):
  const lockedCompact = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Запиши решение в #1506",
      why: "запись сразу после компакшна до подтверждения",
      provenance: "слово человека",
    },
  });
  assert.equal(lockedCompact.result?.isError, true);
  assert.match(textOf(lockedCompact), /context_restored=true/);

  const restored = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", context_restored: true },
  });
  assert.ok(!restored.result?.isError, textOf(restored));

  const afterCompact = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Запиши решение в #1506",
      why: "запись после context_restored=true в узком режиме",
      provenance: "слово человека",
    },
  });
  assert.ok(
    !afterCompact.result?.isError,
    `narrow compaction locked oracle after context_restored=true: ${textOf(afterCompact)}`,
  );
  assert.match(textOf(afterCompact), /Оракул записал решение после сжатия контекста/);

  // 2. Before 402, direct iskron_orient is hidden and refused:
  const listBefore = await bridge.call("tools/list", {});
  const namesBefore = listBefore.result.tools.map((x) => x.name);
  assert.ok(!namesBefore.includes("iskron_orient"), namesBefore.join(","));
  const refusedBefore = await bridge.call("tools/call", {
    name: "iskron_orient",
    arguments: { realm: "@nks/nks-dev" },
  });
  assert.equal(refusedBefore.result?.isError, true);

  // 3. Trigger 402 on iskron_oracle -> #13190 v7 text + auto-switch to direct classic tools + tools/list_changed!
  oracleShould402 = true;
  const on402 = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Обзор", why: "старт" },
  });
  assert.equal(on402.result?.isError, true);
  const errText = textOf(on402);
  assert.match(errText, /токены на модели закончились/);
  assert.match(errText, /на любой платной подписке/);
  assert.doesNotMatch(errText, /на любом тарифе/i);
  assert.doesNotMatch(errText, /подписка со своей подпиской/i);
  assert.match(errText, /iskron_orient/);

  await until(
    () => bridge.notifications.some((n) => n.method === "notifications/tools/list_changed"),
    "expected notifications/tools/list_changed after 402 direct-mode fallback",
  );

  const listAfter = await bridge.call("tools/list", {});
  const namesAfter = listAfter.result.tools.map((x) => x.name);
  assert.ok(namesAfter.includes("iskron_orient"), namesAfter.join(","));
  assert.ok(namesAfter.includes("iskron_case"), namesAfter.join(","));

  const directOrient = await bridge.call("tools/call", {
    name: "iskron_orient",
    arguments: { realm: "@nks/nks-dev" },
  });
  assert.ok(!directOrient.result?.isError, textOf(directOrient));
  assert.match(textOf(directOrient), /Прямой iskron_orient ответил без траты токенов/);
});

test("role-based slots (#13161 v6, #13164 v13): empty classifier never burns heavy slots.oracle/secretary, while oracle_read and classifier slots route independently", () => {
  const profile = companionProfileOf({
    model: "claude-opus-5-5",
    slots: {
      companion: { model: "claude-opus-5-5", backup_model: null },
      oracle_read: { model: "glm-5.3-flash", backup_model: null },
      oracle: {
        model: "claude-opus-5-5",
        backup_model: "@fluence/deepseek/deepseek-v4.1-flash-1214",
      },
      secretary: { model: "gpt-6.1-terra", backup_model: "@fluence/z-ai/glm-5.3-flash" },
      subagent: { model: "gpt-6.1-terra", backup_model: null },
    },
  });
  assert.ok(profile?.slots?.subagent);
  // Empty classifier slot must NOT pull heavy claude-opus-5-5 or gpt-6.1-terra as primary,
  // while still inheriting personal BYOK backup for 402 survival:
  assert.deepEqual(slotPairFor(profile, "decision", "oracle.classify"), {
    primary: null,
    backup: "@fluence/deepseek/deepseek-v4.1-flash-1214",
  });
  assert.deepEqual(slotPairFor(profile, "decision", "secretary.triage"), {
    primary: null,
    backup: "@fluence/z-ai/glm-5.3-flash",
  });
  // oracle.read prefers slots.oracle_read over heavy slots.oracle:
  assert.deepEqual(slotPairFor(profile, "flash", "oracle.read"), {
    primary: "glm-5.3-flash",
    backup: "@fluence/deepseek/deepseek-v4.1-flash-1214",
  });
  // oracle.write uses heavy slots.oracle:
  assert.deepEqual(slotPairFor(profile, "craft", "oracle.write"), {
    primary: "claude-opus-5-5",
    backup: "@fluence/deepseek/deepseek-v4.1-flash-1214",
  });
  // Explicit classifier slot overrides fast classification primary:
  const withClassifier = companionProfileOf({
    slots: {
      classifier: { model: "deepseek-v4.1-flash", backup_model: "@fluence/qwen/qwen3.7-flash" },
      oracle: { model: "claude-opus-5-5", backup_model: null },
    },
  });
  assert.deepEqual(slotPairFor(withClassifier, "decision", "oracle.classify"), {
    primary: "deepseek-v4.1-flash",
    backup: "@fluence/qwen/qwen3.7-flash",
  });
});

test("402 quotaExhausted wording (#13190 v8, #13192): short, BYOK requires a paid plan, in both RU and EN", () => {
  const of = (lang, kind) =>
    ORACLE_WORDS[lang].quotaExhausted({ kind, unlocked: false, repeated: false });
  const ru = of("ru", "oracle");
  assert.match(ru, /на любой платной подписке/);
  assert.doesNotMatch(ru, /на любом тарифе|подписка со своей подпиской|0\s*₽/i);
  const en = of("en", "secretary");
  assert.match(en, /available on any paid plan/i);
  assert.doesNotMatch(en, /available on any plan\b/i);
  for (const text of [ru, en]) {
    assert.ok(text.length < 500, String(text.length));
    for (const path of ["billing?tab=pay", "billing?tab=plans", "providers", "companion#byok"])
      assert.ok(text.includes(`/me/${path}`), path);
  }
});

test("ready server 402 with BYOK guidance (/me/providers) still unlocks direct tools and emits list_changed for both oracle and collab (#13190, #13192)", async (t) => {
  for (const mediator of ["iskron_oracle", "iskron_collab"]) {
    const authDir = mkdtempSync(join(tmpdir(), `ready-402-${mediator}-auth-`));
    const cwd = mkdtempSync(join(tmpdir(), `ready-402-${mediator}-cwd-`));
    t.after(() => {
      rmSync(authDir, { recursive: true, force: true });
      rmSync(cwd, { recursive: true, force: true });
    });
    writeFileSync(
      join(cwd, ".iskron.yaml"),
      "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
    );

    // Mock shape observed from nks-mcp/nks-agents 402 refusal envelope (#13190 v7, #13192 v5,
    // _meta[serverProtocol.refusal] = { rule: "balance_out", status: 402 }).
    const fake = await startFakeNks({
      pat: PAT,
      callResults: {
        [mediator]: () => ({
          isError: true,
          content: [
            {
              type: "text",
              text: "HTTP 402: usage_quota_exhausted (balance_out). Подключите свой ключ BYOK на /me/providers или пополните баланс на /me/billing?tab=pay.",
            },
          ],
          _meta: { [serverProtocol.refusal]: { rule: "balance_out", status: 402 } },
        }),
      },
    });
    t.after(() => fake.stop());
    fake.state.tools = [
      ...FULL_TOOLS,
      {
        name: "iskron_oracle",
        description: "Server oracle",
        inputSchema: { type: "object", properties: { what: { type: "string" } } },
      },
      {
        name: "iskron_collab",
        description: "Server collab",
        inputSchema: { type: "object", properties: { what: { type: "string" } } },
      },
    ];

    const bridge = spawnBridge(t, fake.mcpUrl, authDir, cwd, ["--capabilities", "oracle,collab"], {
      ISKRON_BRIDGE_LANG: "ru",
    });
    await bridge.call("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-ready-402", version: "1.0.0" },
    });
    bridge.notify("notifications/initialized");

    const beforeNames = (await bridge.call("tools/list", {})).result.tools.map((x) => x.name);
    assert.ok(!beforeNames.includes("iskron_orient"), beforeNames.join(","));

    const res = await bridge.call("tools/call", {
      name: mediator,
      arguments:
        mediator === "iskron_oracle"
          ? {
              what: "проверить #1506",
              why: "перед задачей",
              provenance: "user",
              realm: "@nks/nks-dev",
            }
          : { what: "покажи мои дела", why: "старт", provenance: "user", realm: "@nks/nks-dev" },
    });
    assert.equal(res.result?.isError, true, `${mediator}: expected error reply`);
    const body = textOf(res);
    assert.match(body, /\/me\/providers/, `${mediator}: preserve server BYOK guidance`);
    assert.match(
      body,
      /прямые инструменты|direct graph and case tools/i,
      `${mediator}: explain direct unlock`,
    );

    await until(
      () => bridge.notifications.some((n) => n.method === "notifications/tools/list_changed"),
      `${mediator}: expected notifications/tools/list_changed on ready server 402`,
    );

    const afterNames = (await bridge.call("tools/list", {})).result.tools.map((x) => x.name);
    assert.ok(afterNames.includes("iskron_orient"), `${mediator}: ${afterNames.join(",")}`);
    assert.ok(afterNames.includes("iskron_case"), `${mediator}: ${afterNames.join(",")}`);
  }
});

test("companion profile 404, 503, or timeout fails closed — never scrapes unselected BYOK models from catalog (#13164 v14)", async (t) => {
  for (const mode of ["404", "503", "abort"]) {
    const authDir = mkdtempSync(join(tmpdir(), `comp-fail-${mode}-`));
    t.after(() => rmSync(authDir, { recursive: true, force: true }));
    writeFileSync(join(authDir, "token"), `nks_pat_comp_fail_${mode}\n`, { mode: 0o600 });

    const chatCalls = [];
    // Mock shape observed from nks-api /api/models/v1/{me/companion,models,chat/completions} (#1772 v12, #13164 v14).
    const api = createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      if (req.method === "GET" && req.url?.startsWith("/api/models/v1/me/companion")) {
        if (mode === "abort") {
          req.socket.destroy();
          return;
        }
        res.statusCode = mode === "404" ? 404 : 503;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            error: mode === "404" ? "not_found" : "companion_temporarily_unavailable",
          }),
        );
        return;
      }
      res.setHeader("content-type", "application/json");
      if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
        res.end(
          JSON.stringify({
            data: [
              { id: "qwen3.7-flash", owned_by: "nks" },
              { id: "@unselected/qwen3.7-flash", owned_by: "nks" },
            ],
          }),
        );
        return;
      }
      if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        chatCalls.push(body.model);
        if (body.model === "qwen3.7-flash") {
          res.statusCode = 402;
          res.end(JSON.stringify({ error: { message: "balance_out" } }));
          return;
        }
        res.end(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "unexpected byok spend" } }],
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end("{}");
    });
    await new Promise((r) => api.listen(0, "127.0.0.1", r));
    t.after(() => api.close());
    const port = api.address().port;

    const scope = newScope(
      `comp-fail-${mode}`,
      { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
      () => true,
    );
    await runIn(scope, async () => {
      setConfig(readArgs([`http://127.0.0.1:${port}/mcp`, "--auth-dir", authDir, "--no-browser"]));
      await assert.rejects(
        () =>
          completeWithTier("flash", [{ role: "user", content: "ping" }], {
            sessionKey: `comp-fail-${mode}`,
            usageSource: "oracle.read",
            usageSurface: "mcp",
          }),
        QuotaExhaustedError,
        `${mode}: must raise QuotaExhaustedError instead of calling unselected BYOK`,
      );
    });
    assert.deepEqual(
      chatCalls,
      ["qwen3.7-flash"],
      `${mode}: unselected @unselected/qwen3.7-flash must never be called`,
    );
  }
});

test("unlockDirectToolsOnQuota preserves explicitly granted settings (org/admin) on root while keeping satellites fenced", () => {
  const cases = [
    {
      label: "root oracle",
      caps: "oracle",
      satellite: false,
      before: { orient: false, case: false, realm: false, me: false, org: false, admin: false },
      after: { orient: true, case: true, realm: true, me: true, org: false, admin: false },
    },
    {
      label: "root oracle,settings",
      caps: "oracle,settings",
      satellite: false,
      before: { orient: false, case: false, realm: true, me: true, org: true, admin: true },
      after: { orient: true, case: true, realm: true, me: true, org: true, admin: true },
    },
    {
      label: "root graph,collab",
      caps: "graph,collab",
      satellite: false,
      before: { orient: true, case: false, realm: true, me: true, org: false, admin: false },
      after: { orient: true, case: true, realm: true, me: true, org: false, admin: false },
    },
    {
      label: "satellite oracle",
      caps: "oracle",
      satellite: true,
      before: { orient: false, case: false, realm: false, me: false, org: false, admin: false },
      after: { orient: false, case: false, realm: false, me: false, org: false, admin: false },
    },
  ];
  const probe = () => ({
    orient: downstreamCapabilityAllows("iskron_orient"),
    case: downstreamCapabilityAllows("iskron_case"),
    realm: downstreamCapabilityAllows("iskron_realm"),
    me: downstreamCapabilityAllows("iskron_me"),
    org: downstreamCapabilityAllows("iskron_org"),
    admin: downstreamCapabilityAllows("iskron_admin"),
  });
  for (const c of cases) {
    const scope = newScope(
      `caps-${c.label}`,
      { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
      () => true,
    );
    runIn(scope, () => {
      setConfig(
        readArgs([
          "http://127.0.0.1:9/mcp",
          "--no-browser",
          ...(c.satellite ? ["--satellite"] : []),
          "--capabilities",
          c.caps,
        ]),
      );
      assert.deepEqual(probe(), c.before, `${c.label}: before 402`);
      unlockDirectToolsOnQuota();
      assert.deepEqual(probe(), c.after, `${c.label}: after 402`);
    });
  }
});
