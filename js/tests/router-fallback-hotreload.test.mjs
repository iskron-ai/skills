// Behavioral probes for #13250 items (2)–(4) and cold-review findings 1–5:
//   1. candidatesForTier() keeps ordered platform + BYOK fallbacks behind pinned ISKRON_ORACLE_MODEL_<TIER>
//      and prioritizes economical platform models (qwen3.7-flash, qwen4-35b-a3b-noreason, deepseek-v4.1-flash).
//   2. completeWithTier() falls back past BYOK 400/402/403 ("Weekly/Monthly Limit Exhausted...") to healthy
//      platform models, caches dead/exhausted models with their failure reason in deadChatModels across turns,
//      keys catalogCache by base + token fingerprint, and emits clean localized diagnostics without bogus
//      iskron_stand auth advice when all candidates fail.
//   3. Upstream iskron_oracle / iskron_collab zero-write model failures (including BYOK HTTP 402,
//      quota_exhausted, and "исчерпан лимит внешней подписки @...") fall back to local execution instead of
//      triggering false platform 402 tariff pauses, while explicit platform _meta refusal rules trigger
//      quotaExhaustedReply and partial-write errors ("Interrupted ... after N write(s)") never retry locally.
//   4. Safe deliverOne-boundary hot-reload of dev-oracle.json, server-flow-mode.json, and standalone
//      <authDir>/token (both in-process and across real thin ↔ daemon seam + pi extension): properly closes
//      replaced upstream MCP sessions via letGo (HTTP DELETE + seatsession cleanup) and never mutates
//      CFG.capabilities or state.sessionId mid-flight during active mediator calls.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { refreshServerFlowMode } from "../bridge/flow-mode-sync.ts";
import { isUpstreamQuotaReply, isZeroWriteUpstreamModelFailure } from "../bridge/mediator-quota.ts";
import {
  candidatesForTier,
  completeWithTier,
  ModelFallbackExhaustedError,
  QuotaExhaustedError,
  resetOracleRouterCaches,
} from "../bridge/oracle-router.ts";
import { seatBoundIn, seatSessionOf } from "../bridge/seatsession.ts";
import { openSession } from "../bridge/session.ts";
import { serverProtocol } from "../delivery/index.ts";
import { setupBridge } from "../extension/tools.ts";
import { setDevOracleMode } from "../shared/dev-oracle.ts";
import { writeServerFlowMode } from "../shared/flow-mode.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { alive, daemonPids } from "./mux-kit.mjs";
import { FILE, NODE, PAT, textOf, until } from "./ownseat-kit.mjs";
import { entrance } from "./status-kit.mjs";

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

function spawnLiveBridge(
  t,
  serverUrl,
  authDir,
  cwd,
  extraArgs = [],
  extraEnv = {},
  { useDaemon = false } = {},
) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ...(useDaemon ? {} : { ISKRON_BRIDGE_DAEMON: "0" }),
    ...extraEnv,
  };
  if (useDaemon) {
    delete env.ISKRON_BRIDGE_DAEMON;
    delete env.ISKRON_BRIDGE_NO_DAEMON;
  }
  if (extraEnv.ISKRON_BRIDGE_TOKEN === undefined) {
    delete env.ISKRON_BRIDGE_TOKEN;
  }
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
    pid: proc.pid,
    notifications,
    get stderr() {
      return stderrBuf;
    },
    call(method, params = {}) {
      const id = ++seq;
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      return p;
    },
    stop,
  };
}

test("candidatesForTier places pinned ISKRON_ORACLE_MODEL_<TIER> first while keeping platform fallbacks and never scraping unselected BYOK (#13250, #13164 v14)", () => {
  const catalog = new Set([
    "deepseek-v4.1-flash",
    "qwen3.7-flash",
    "qwen4-35b-a3b-noreason",
    "glm-5.3-flash",
    "@justprosh/claude-sonnet-5-5",
    "@z.ai/glm-5.3-flash",
  ]);

  const unpinnedScope = newScope(
    "router-unpinned",
    { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
    () => true,
  );
  const unpinned = runIn(unpinnedScope, () => candidatesForTier("craft", catalog));
  assert.deepEqual(unpinned, [
    "deepseek-v4.1-flash",
    "glm-5.3-flash",
    "qwen4-35b-a3b-noreason",
    "qwen3.7-flash",
  ]);
  assert.ok(!unpinned.includes("@z.ai/glm-5.3-flash"));
  assert.ok(!unpinned.includes("@justprosh/claude-sonnet-5-5"));

  const withExplicitSlot = runIn(unpinnedScope, () =>
    candidatesForTier("craft", catalog, {
      slot: { primary: null, backup: "@justprosh/claude-sonnet-5-5" },
    }),
  );
  assert.deepEqual(withExplicitSlot.slice(0, 2), [
    "deepseek-v4.1-flash",
    "@justprosh/claude-sonnet-5-5",
  ]);
  assert.ok(!withExplicitSlot.includes("@z.ai/glm-5.3-flash"));

  const pinnedScope = newScope(
    "router-pinned",
    {
      env: { ISKRON_ORACLE_MODEL_CRAFT: "@justprosh/claude-sonnet-5-5" },
      cwd: process.cwd(),
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  const pinned = runIn(pinnedScope, () => candidatesForTier("craft", catalog));
  assert.equal(pinned[0], "@justprosh/claude-sonnet-5-5");
  assert.ok(
    pinned.length > 1,
    `expected fallbacks after pinned model, got ${JSON.stringify(pinned)}`,
  );
  assert.deepEqual(pinned.slice(1, 5), [
    "deepseek-v4.1-flash",
    "glm-5.3-flash",
    "qwen4-35b-a3b-noreason",
    "qwen3.7-flash",
  ]);
  assert.equal(
    pinned.filter((m) => m === "@justprosh/claude-sonnet-5-5").length,
    1,
    "pinned model must not be duplicated in tail",
  );
});

test("completeWithTier preserves cooled-down BYOK failure reason across turns, isolates catalogCache by token, and localizes diagnostics in ru/en (#13250)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "router-tier-auth-"));
  t.after(() => rmSync(authDir, { recursive: true, force: true }));
  const PAT_A = "nks_pat_router_a";
  const PAT_B = "nks_pat_router_b";
  writeFileSync(join(authDir, "token"), `${PAT_A}\n`, { mode: 0o600 });

  let mode = "fallback-ok";
  let byokStatus = 400;
  const hitModels = [];
  let catalogHits = 0;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      // Observed /models/v1/models contract (nks-api 0.233.0, #4097 v4, #1772 v12):
      // owned_by is always "nks"; platform models carry no `@`, while `@<provider>/<model>` is personal BYOK.
      catalogHits++;
      const isTokenB = req.headers.authorization === `Bearer ${PAT_B}`;
      res.end(
        JSON.stringify({
          data: isTokenB
            ? [{ id: "glm-5.3-flash", owned_by: "nks" }]
            : [
                { id: "qwen3.7-flash", owned_by: "nks" },
                { id: "@justprosh/claude-sonnet-5-5", owned_by: "nks" },
              ],
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      // Observed /models/v1/chat/completions contract (nks-api 0.233.0, #1772 v12) and external BYOK
      // provider limit refusal observed in #13247 v2 / #13250 v2 (request_id=f011afbc-80d9-4aa0-9da1-e7ff3dfe5bf6).
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      hitModels.push(body.model);
      if (body.model === "@justprosh/claude-sonnet-5-5") {
        res.statusCode = byokStatus;
        res.end(
          JSON.stringify({
            error: {
              message:
                "Weekly/Monthly Limit Exhausted. Your limit will reset at 2026-12-19 03:48:59",
              code: "limit_exhausted",
            },
          }),
        );
        return;
      }
      if (mode === "all-fail") {
        res.statusCode = 503;
        res.end(JSON.stringify({ error: { message: "upstream capacity unavailable" } }));
        return;
      }
      if (mode === "platform-402" && !String(body.model).startsWith("@")) {
        res.statusCode = 402;
        res.end(
          JSON.stringify({
            errors: [{ rule: "usage_quota_exhausted", message: "402 balance_out" }],
          }),
        );
        return;
      }
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          id: "ok-1",
          model: body.model,
          choices: [{ message: { role: "assistant", content: `answered by ${body.model}` } }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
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
  const mcpUrl = `http://127.0.0.1:${api.address().port}/mcp`;

  const ruScope = newScope(
    "router-complete-probe-ru",
    {
      env: {
        ISKRON_ORACLE_API_BASE: apiBase,
        ISKRON_ORACLE_MODEL_CRAFT: "@justprosh/claude-sonnet-5-5",
      },
      cwd: process.cwd(),
      pid: process.pid,
      path: "",
    },
    () => true,
  );

  await runIn(ruScope, async () => {
    resetOracleRouterCaches();
    setConfig(readArgs([mcpUrl, "--auth-dir", authDir]));

    // 1. Turn 1: pinned BYOK returns HTTP 400 limit exhausted -> falls back to qwen3.7-flash and caches failure reason.
    byokStatus = 400;
    const step1 = await completeWithTier("craft", [{ role: "user", content: "step 1" }], {
      sessionKey: "s-fallback-1",
    });
    assert.equal(step1.model, "qwen3.7-flash");
    assert.deepEqual(hitModels, ["@justprosh/claude-sonnet-5-5", "qwen3.7-flash"]);

    // 2. Turn 2 (within cooldown, WITHOUT resetOracleRouterCaches): skips @justprosh/claude-sonnet-5-5 over HTTP,
    //    yet when qwen3.7-flash fails with 503, final Russian error STILL names cooled-down @justprosh/... and limit reason!
    hitModels.length = 0;
    mode = "all-fail";
    await assert.rejects(
      () =>
        completeWithTier("craft", [{ role: "user", content: "step 2 fail" }], {
          sessionKey: "s-fallback-1",
        }),
      (err) => {
        assert.ok(err instanceof ModelFallbackExhaustedError);
        assert.deepEqual(
          hitModels,
          ["qwen3.7-flash"],
          "cooled-down BYOK model must not be re-hit over HTTP on turn 2",
        );
        const msg = String(err.message);
        assert.match(msg, /^Отказано \(iskron_oracle\): все модели уровня отказали —/);
        assert.match(msg, /@justprosh\/claude-sonnet-5-5/);
        assert.match(msg, /личный провайдер BYOK @justprosh, сработал лимит/);
        assert.match(msg, /Weekly\/Monthly Limit Exhausted/);
        assert.match(msg, /qwen3\.7-flash \(платформа, HTTP 503/);
        assert.doesNotMatch(msg, /BYOK provider|limit tripped|iskron_stand/);
        assert.match(msg, /ISKRON_ORACLE_MODEL_CRAFT/);
        assert.match(msg, /\/me\/companion#byok/);
        assert.match(msg, /\/me\/providers/);
        return true;
      },
    );

    // 3. Turn 3 (still within cooldown!): when platform returns 402, QuotaExhaustedError.byokErrors STILL preserves
    //    the cooled-down BYOK failure reason so human 402 guidance names the broken personal key!
    hitModels.length = 0;
    mode = "platform-402";
    await assert.rejects(
      () =>
        completeWithTier("craft", [{ role: "user", content: "step 3 quota" }], {
          sessionKey: "s-fallback-1",
        }),
      (err) => {
        assert.ok(err instanceof QuotaExhaustedError);
        assert.deepEqual(hitModels, ["qwen3.7-flash"]);
        assert.equal(err.byokErrors.length, 1);
        assert.match(err.byokErrors[0], /@justprosh\/claude-sonnet-5-5/);
        assert.match(err.byokErrors[0], /Weekly\/Monthly Limit Exhausted/);
        return true;
      },
    );

    // 4. Personal BYOK HTTP 402 falls back to platform without setting basePlatform402.
    resetOracleRouterCaches();
    mode = "fallback-ok";
    hitModels.length = 0;
    byokStatus = 402;
    const step402 = await completeWithTier("craft", [{ role: "user", content: "step 402" }], {
      sessionKey: "s-fallback-402",
    });
    assert.equal(step402.model, "qwen3.7-flash");
    assert.deepEqual(hitModels, ["@justprosh/claude-sonnet-5-5", "qwen3.7-flash"]);

    // 5. Rotating token without resetOracleRouterCaches uses distinct catalogCache key per token fingerprint.
    const hitsBeforeTokenB = catalogHits;
    writeFileSync(join(authDir, "token"), `${PAT_B}\n`, { mode: 0o600 });
    setConfig(readArgs([mcpUrl, "--auth-dir", authDir]));
    hitModels.length = 0;
    const stepTokenB = await completeWithTier("flash", [{ role: "user", content: "token B" }], {
      sessionKey: "s-token-b",
    });
    assert.ok(catalogHits > hitsBeforeTokenB, "catalogCache must re-fetch for a different token");
    assert.equal(stepTokenB.model, "glm-5.3-flash");
  });

  // 6. English localization (ISKRON_BRIDGE_LANG=en) uses pure English labels.
  writeFileSync(join(authDir, "token"), `${PAT_A}\n`, { mode: 0o600 });
  const enScope = newScope(
    "router-complete-probe-en",
    {
      env: {
        ISKRON_BRIDGE_LANG: "en",
        ISKRON_ORACLE_API_BASE: apiBase,
        ISKRON_ORACLE_MODEL_CRAFT: "@justprosh/claude-sonnet-5-5",
      },
      cwd: process.cwd(),
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(enScope, async () => {
    resetOracleRouterCaches();
    setConfig(readArgs([mcpUrl, "--auth-dir", authDir]));
    mode = "all-fail";
    byokStatus = 403;
    await assert.rejects(
      () =>
        completeWithTier("craft", [{ role: "user", content: "en fail" }], {
          sessionKey: "s-en-fail",
        }),
      (err) => {
        const msg = String(err?.message ?? "");
        assert.match(msg, /^Refused \(iskron_oracle\): all candidate models failed —/);
        assert.match(msg, /BYOK provider @justprosh, limit tripped, HTTP 403/);
        assert.match(msg, /qwen3\.7-flash \(platform, HTTP 503/);
        assert.doesNotMatch(msg, /\p{Script=Cyrillic}/u);
        return true;
      },
    );
  });
});

test("upstream zero-write BYOK 402 / quota_exhausted / исчерпан лимит fall back locally without false platform 402, and local exhaustion omits bogus iskron_stand advice (#13250)", async (t) => {
  // Unit classification checks for Finding 1 edge cases:
  // Observed mcp.iskron.ru (nks-agents 0.64.0) zero-write & partial-write mediator error envelopes
  // (#13250 v2, #13247 v2, request_id=f011afbc-80d9-4aa0-9da1-e7ff3dfe5bf6).
  const byok402ZeroWrite = {
    jsonrpc: "2.0",
    id: 1,
    result: {
      isError: true,
      content: [
        {
          type: "text",
          text: "Not done: the model failed (@justprosh/claude-sonnet-5-5 HTTP 402: Weekly/Monthly Limit Exhausted); nothing was written.",
        },
      ],
    },
  };
  const quotaCodeZeroWrite = {
    jsonrpc: "2.0",
    id: 2,
    result: {
      isError: true,
      content: [
        {
          type: "text",
          text: "Not done: the model failed (quota_exhausted: external subscription window); nothing was written.",
        },
      ],
    },
  };
  const ruExternalLimitZeroWrite = {
    jsonrpc: "2.0",
    id: 3,
    result: {
      isError: true,
      content: [
        {
          type: "text",
          text: "Not done: the model failed (исчерпан лимит внешней подписки @justprosh); nothing was written.",
        },
      ],
    },
  };
  const explicitPlatformMeta402 = {
    jsonrpc: "2.0",
    id: 4,
    result: {
      isError: true,
      content: [
        {
          type: "text",
          text: "Not done: the model failed (HTTP 402: balance_out); nothing was written.",
        },
      ],
      _meta: { [serverProtocol.refusal]: { rule: "balance_out", status: 402 } },
    },
  };

  for (const sample of [byok402ZeroWrite, quotaCodeZeroWrite, ruExternalLimitZeroWrite]) {
    assert.equal(isUpstreamQuotaReply(sample), false, JSON.stringify(sample));
    assert.equal(isZeroWriteUpstreamModelFailure(sample), true, JSON.stringify(sample));
  }
  assert.equal(isUpstreamQuotaReply(explicitPlatformMeta402), true);
  assert.equal(isZeroWriteUpstreamModelFailure(explicitPlatformMeta402), false);

  // End-to-end live bridge fallback verification:
  const authDir = mkdtempSync(join(tmpdir(), "zero-write-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "zero-write-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  writeFileSync(join(authDir, "token"), `${PAT}\n`, { mode: 0o600 });
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '4057'\nagent_role: '931'\n",
  );

  // Observed mcp.iskron.ru (nks-agents 0.64.0) zero-write & partial-write mediator error envelopes
  // (#13250 v2, #13247 v2, request_id=f011afbc-80d9-4aa0-9da1-e7ff3dfe5bf6).
  let oracleUpstreamText =
    "Not done: the model failed (@justprosh/claude-sonnet-5-5 HTTP 402: Weekly/Monthly Limit Exhausted); nothing was written.";
  let collabUpstreamText =
    "Not done: the model failed (исчерпан лимит внешней подписки @justprosh); nothing was written.";

  const fake = await startFakeNks({
    pat: PAT,
    callResults: {
      iskron_oracle: () => ({
        isError: true,
        content: [{ type: "text", text: oracleUpstreamText }],
      }),
      iskron_collab: () => ({
        isError: true,
        content: [{ type: "text", text: collabUpstreamText }],
      }),
    },
  });
  t.after(() => fake.stop());
  fake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
    { name: "iskron_collab", description: "Upstream collab", inputSchema: { type: "object" } },
  ];

  let localLlmHits = 0;
  let localAllFail = false;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      // Observed /models/v1/models contract (nks-api 0.233.0, #4097 v4, #1772 v12).
      res.end(JSON.stringify({ data: [{ id: "qwen3.7-flash", owned_by: "nks" }] }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      // Observed /models/v1/chat/completions contract (nks-api 0.233.0, #1772 v12).
      localLlmHits++;
      if (localAllFail) {
        res.statusCode = 503;
        res.end(JSON.stringify({ error: { message: "provider overloaded" } }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [
            {
              message: {
                role: "assistant",
                content: `Локальный фолбэк сработал на ${body.model} без потери запроса.`,
              },
            },
          ],
          usage: { prompt_tokens: 80, completion_tokens: 25, total_tokens: 105 },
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

  const bridge = spawnLiveBridge(
    t,
    fake.mcpUrl,
    authDir,
    repo,
    ["--capabilities", "oracle,collab"],
    {
      ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${api.address().port}/api`,
      ISKRON_ORACLE_DECISION_MODE: "heuristic",
    },
  );
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "zero-write-probe", version: "1" },
  });

  // 1. BYOK HTTP 402 zero-write failure on iskron_oracle -> local fallback succeeds (NOT platform 402!).
  const oracleOk = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Состояние контура #4057",
      why: "проверить откат BYOK 402 с апстрима на локальный маршрутизатор",
      provenance: "проба",
    },
  });
  assert.ok(!oracleOk.result?.isError, `${textOf(oracleOk)}\n${bridge.stderr}`);
  assert.match(textOf(oracleOk), /Локальный фолбэк сработал на qwen3\.7-flash/);

  // 2. "quota_exhausted" zero-write failure on iskron_oracle -> local fallback succeeds.
  oracleUpstreamText =
    "Not done: the model failed (quota_exhausted: external key limit); nothing was written.";
  const oracleQuotaCodeOk = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Проверка quota_exhausted в обёртке zero-write",
      why: "убедиться что quota_exhausted без записей уходит в локальный фолбэк",
      provenance: "проба",
    },
  });
  assert.ok(!oracleQuotaCodeOk.result?.isError, textOf(oracleQuotaCodeOk));
  assert.match(textOf(oracleQuotaCodeOk), /Локальный фолбэк сработал на qwen3\.7-flash/);

  // 3. "исчерпан лимит внешней подписки @justprosh" zero-write failure on iskron_collab -> local fallback succeeds.
  const collabOk = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      what: "Покажи сводку открытых дел",
      why: "проверить откат секретаря при исчерпании лимита внешней подписки",
    },
  });
  assert.ok(!collabOk.result?.isError, `${textOf(collabOk)}\n${bridge.stderr}`);
  assert.match(textOf(collabOk), /Локальный фолбэк сработал на qwen3\.7-flash/);

  // 4. Partial-write upstream failure (even with BYOK HTTP 402!) MUST NEVER retry locally AND must NOT mask partial write as 402 tariff pause.
  const hitsBeforePartial = localLlmHits;
  oracleUpstreamText =
    "Interrupted: the model failed (@justprosh/claude-sonnet-5-5 HTTP 402: Weekly/Monthly Limit Exhausted) after 1 write(s).";
  collabUpstreamText =
    "Interrupted: the model failed (Weekly/Monthly Limit Exhausted) after 2 write(s).";

  const oraclePartial = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Запись решения в #4057",
      why: "проверить отсутствие повторной записи при частичном сбое",
      provenance: "слово владельца",
    },
  });
  assert.equal(oraclePartial.result?.isError, true);
  assert.match(textOf(oraclePartial), /after 1 write\(s\)/);
  assert.doesNotMatch(textOf(oraclePartial), /Встроенные токены тарифа закончились/);

  const collabPartial = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      what: "Поставить карточку владельцу",
      why: "проверить отсутствие повторной записи в дело при частичном сбое",
    },
  });
  assert.equal(collabPartial.result?.isError, true);
  assert.match(textOf(collabPartial), /after 2 write\(s\)/);
  assert.equal(
    localLlmHits,
    hitsBeforePartial,
    "partial-write upstream failures must never trigger local LLM retry",
  );

  // 5. When local fallback exhausts all models, oracle & collab return clean modelFallbackExhausted without bogus iskron_stand auth advice!
  localAllFail = true;
  oracleUpstreamText =
    "Not done: the model failed (Weekly/Monthly Limit Exhausted); nothing was written.";
  collabUpstreamText =
    "Not done: the model failed (Weekly/Monthly Limit Exhausted); nothing was written.";

  const oracleExhausted = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Состояние #4057",
      why: "проверить чистый текст отказа моделей без ложного совета про iskron_stand",
      provenance: "проба",
    },
  });
  assert.equal(oracleExhausted.result?.isError, true);
  assert.match(
    textOf(oracleExhausted),
    /^Отказано \(iskron_oracle\): все модели уровня отказали —/,
  );
  assert.doesNotMatch(textOf(oracleExhausted), /Проверь авторизацию моста|iskron_stand/);

  const collabExhausted = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      what: "Покажи сводку открытых дел",
      why: "проверить чистый текст отказа моделей секретаря",
    },
  });
  assert.equal(collabExhausted.result?.isError, true);
  assert.match(
    textOf(collabExhausted),
    /^Отказано \(iskron_collab\): все модели уровня отказали —/,
  );
  assert.doesNotMatch(textOf(collabExhausted), /Проверь авторизацию моста|iskron_stand/);
});

test("hot-reload closes replaced MCP session via letGo (DELETE + seatsession cleanup), handles standalone PAT rotation, and never drops sessionId mid-call (#13250)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "hotreload-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "hotreload-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  mkdirSync(authDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");

  const PAT_1 = "nks_pat_initial_13250";
  const PAT_2 = "nks_pat_standalone_13250";
  const PAT_3 = "nks_pat_with_caps_13250";
  writeFileSync(join(authDir, "token"), `${PAT_1}\n`, { mode: 0o600 });
  setDevOracleMode("collab", { dir: repo, authDir });

  let acceptedPats = new Set([PAT_1]);
  const deletedSessions = [];
  const seenCapsHeaders = [];
  const innerCallSessions = [];
  let sessionCounter = 0;
  let onInnerOrient = null;

  const mcpSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const auth = req.headers.authorization ?? "";
    if (req.method === "DELETE") {
      deletedSessions.push({
        sid: String(req.headers["mcp-session-id"] ?? ""),
        auth,
      });
      res.writeHead(204);
      res.end();
      return;
    }
    const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
    if (!acceptedPats.has(token)) {
      res.writeHead(401, {
        "content-type": "application/json",
        "www-authenticate": 'Bearer error="invalid_token"',
      });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (msg.method === "initialize") {
      const caps = req.headers["x-capabilities"] ? String(req.headers["x-capabilities"]) : null;
      seenCapsHeaders.push(caps);
      const sid = `hot-sid-${++sessionCounter}`;
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: { listChanged: true } },
            serverInfo: { name: "hotreload-fake", version: "1.0.0" },
          },
        }),
      );
      return;
    }
    if (msg.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }
    const sid = String(req.headers["mcp-session-id"] ?? "");
    if (msg.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: FULL_TOOLS } }));
      return;
    }
    if (msg.method === "tools/call") {
      innerCallSessions.push({ name: msg.params?.name, sid, auth });
      if (msg.params?.name === "iskron_orient" && onInnerOrient) {
        await onInnerOrient();
      }
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [
              {
                type: "text",
                text: `OK ${msg.params?.name} under ${sid || "MISSING_SID"} (${auth})`,
              },
            ],
          },
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => mcpSrv.listen(0, "127.0.0.1", r));
  t.after(() => {
    mcpSrv.closeAllConnections?.();
    mcpSrv.close();
  });
  const mcpUrl = `http://127.0.0.1:${mcpSrv.address().port}/mcp`;

  // Local /models/v1 fake for mid-call refreshServerFlowMode test:
  let companionFlowMode = "mediated";
  let llmStep = 0;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/api/models/v1/me/companion") {
      // Observed /models/v1/me/companion contract (nks-api 0.233.0, #13171 v3).
      res.end(JSON.stringify({ flow_mode: companionFlowMode }));
      return;
    }
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      // Observed /models/v1/models contract (nks-api 0.233.0, #4097 v4, #1772 v12).
      res.end(JSON.stringify({ data: [{ id: "qwen3.7-flash", owned_by: "nks" }] }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      // Observed /models/v1/chat/completions contract (nks-api 0.233.0, #1772 v12).
      llmStep++;
      if (llmStep === 1) {
        res.end(
          JSON.stringify({
            model: "qwen3.7-flash",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "",
                  tool_calls: [
                    {
                      id: "tc-look-1",
                      type: "function",
                      function: {
                        name: "iskron_look",
                        arguments: JSON.stringify({ realm: "r5", node_id: "4057" }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 },
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          model: "qwen3.7-flash",
          choices: [{ message: { role: "assistant", content: "Ответ без разрыва сессии." } }],
          usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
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

  // 1. Standalone <authDir>/token rotation (WITHOUT touching dev-oracle.json!) closes old session via DELETE and re-opens with PAT_2.
  const bridge = spawnLiveBridge(t, mcpUrl, authDir, repo, [], {
    ISKRON_ORACLE_API_BASE: apiBase,
    ISKRON_ORACLE_DECISION_MODE: "heuristic",
  });
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "hotreload-probe", version: "1" },
  });
  const list1 = await bridge.call("tools/list", {});
  assert.deepEqual((list1.result?.tools ?? []).map((x) => x.name).sort(), [
    "iskron_collab",
    "iskron_oracle",
    "iskron_stand",
  ]);
  assert.equal(seenCapsHeaders[0], "graph,case,oracle,collab");

  // Rotate ONLY <authDir>/token to PAT_2; keep dev-oracle.json untouched ("collab").
  writeFileSync(join(authDir, "token"), `${PAT_2}\n`, { mode: 0o600 });
  acceptedPats = new Set([PAT_2]);

  const oracleUnderPat2 = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Проверка ротации токена",
      why: "standalone token rotation",
      provenance: "проба",
    },
  });
  assert.ok(!oracleUnderPat2.result?.isError, `${textOf(oracleUnderPat2)}\n${bridge.stderr}`);
  await until(
    () => deletedSessions.some((d) => d.sid === "hot-sid-1"),
    `expected HTTP DELETE for hot-sid-1 on standalone PAT rotation, got ${JSON.stringify(deletedSessions)}`,
  );
  assert.ok(
    innerCallSessions.some((c) => c.sid === "hot-sid-2" && c.auth === `Bearer ${PAT_2}`),
    `expected inner calls under hot-sid-2 with PAT_2, got ${JSON.stringify(innerCallSessions)}`,
  );

  // 2. Flip dev-oracle.json to off AND rotate token to PAT_3 -> DELETE hot-sid-2, emit list_changed, re-open hot-sid-3 without X-Capabilities.
  setDevOracleMode("off", { dir: repo, authDir });
  writeFileSync(join(authDir, "token"), `${PAT_3}\n`, { mode: 0o600 });
  acceptedPats = new Set([PAT_3]);

  const okLook = await bridge.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "r5", node_id: "4057" },
  });
  assert.ok(!okLook.result?.isError, `${textOf(okLook)}\n${bridge.stderr}`);
  assert.match(
    textOf(okLook),
    new RegExp(`OK iskron_look under hot-sid-(?:[3-9]|\\d{2,}) \\(Bearer ${PAT_3}\\)`),
  );
  await until(
    () => deletedSessions.some((d) => d.sid === "hot-sid-2"),
    `expected HTTP DELETE for hot-sid-2 on capability hot-reload, got ${JSON.stringify(deletedSessions)}`,
  );
  await until(
    () => bridge.notifications.some((n) => n.method === "notifications/tools/list_changed"),
    "expected notifications/tools/list_changed after hot-reload to classic",
  );
  assert.equal(seenCapsHeaders.at(-1), null);
  await bridge.stop();

  // 3. In-process openSession verification of Finding 2:
  //    a) Mid-call refreshServerFlowMode NEVER clears state.sessionId or mutates CFG.capabilities mid-flight!
  //    b) Next deliverOne boundary applies the flow_mode change, calls letGo (HTTP DELETE + seatsession cleanup), and emits list_changed!
  //    c) Idle openSession applies refreshServerFlowMode immediately, while ended session emits nothing.
  rmSync(join(repo, ".iskron"), { recursive: true, force: true });
  rmSync(join(authDir, "dev-oracle.json"), { force: true });
  writeServerFlowMode(authDir, "mediated", mcpUrl);

  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const emitted = [];
  let outBuf = "";
  outStream.on("data", (chunk) => {
    outBuf += chunk;
    let nl;
    while ((nl = outBuf.indexOf("\n")) >= 0) {
      const line = outBuf.slice(0, nl).trim();
      outBuf = outBuf.slice(nl + 1);
      if (line) emitted.push(JSON.parse(line));
    }
  });
  const sess = openSession(
    { input: inStream, output: outStream },
    {
      argv: [mcpUrl, "--auth-dir", authDir, "--no-browser"],
      env: {
        ISKRON_ORACLE_API_BASE: apiBase,
        ISKRON_ORACLE_DECISION_MODE: "heuristic",
      },
      cwd: repo,
      pid: process.pid,
    },
  );
  t.after(async () => {
    await sess.leave("test");
    await sess.ended;
  });

  inStream.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "midcall-safety-probe", version: "1" },
      },
    })}\n`,
  );
  await until(() => emitted.some((m) => m.id === 1), "session initialized");
  const activeSid = `hot-sid-${sessionCounter}`;
  seatBoundIn(activeSid, "seat-midcall-13250");
  assert.equal(seatSessionOf("seat-midcall-13250"), activeSid);

  // Trigger refreshServerFlowMode("classic") MID-FLIGHT while iskron_oracle's inner orient -> LLM -> look loop is running!
  llmStep = 0;
  innerCallSessions.length = 0;
  onInnerOrient = async () => {
    companionFlowMode = "classic";
    await refreshServerFlowMode({
      authDir,
      serverUrl: mcpUrl,
      token: PAT_3,
      apiBases: [apiBase],
    });
  };
  inStream.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "iskron_oracle",
        arguments: {
          what: "Проверка узла #4057 во время фонового переключения flow_mode",
          why: "убедиться что Mcp-Session-Id не теряется посреди вызова",
          provenance: "проба",
        },
      },
    })}\n`,
  );
  await until(() => emitted.some((m) => m.id === 2), "mid-call oracle finished");
  onInnerOrient = null;

  const midOracleReply = emitted.find((m) => m.id === 2);
  assert.ok(!midOracleReply.result?.isError, JSON.stringify(midOracleReply));
  // Both inner calls (iskron_orient AND the subsequent LLM tool_call iskron_look AFTER refreshServerFlowMode ran!)
  // MUST have carried the exact same Mcp-Session-Id without mid-call drop or mid-call DELETE!
  const lookAfterMidSync = innerCallSessions.find((c) => c.name === "iskron_look");
  assert.ok(
    lookAfterMidSync,
    `expected inner iskron_look call, got ${JSON.stringify(innerCallSessions)}`,
  );
  assert.equal(
    lookAfterMidSync.sid,
    activeSid,
    "inner callTool after mid-call refreshServerFlowMode must retain active Mcp-Session-Id",
  );
  assert.ok(
    !deletedSessions.some((d) => d.sid === activeSid),
    `must not DELETE active upstream session ${activeSid} while a request is in flight (deleted: ${JSON.stringify(deletedSessions)})`,
  );
  assert.equal(seatSessionOf("seat-midcall-13250"), activeSid);

  // Now the very next deliverOne call safely applies classic flow_mode, sends DELETE for activeSid, clears seatSessionOf, and emits list_changed!
  inStream.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "iskron_look", arguments: { realm: "r5", node_id: "4057" } },
    })}\n`,
  );
  await until(() => emitted.some((m) => m.id === 3), "post-switch look finished");
  const lookReply = emitted.find((m) => m.id === 3);
  assert.ok(!lookReply.result?.isError, JSON.stringify(lookReply));
  await until(
    () => deletedSessions.some((d) => d.sid === activeSid),
    `expected DELETE of ${activeSid} at next deliverOne boundary`,
  );
  assert.equal(
    seatSessionOf("seat-midcall-13250"),
    null,
    "closeSession via letGo must clear seatsession binding (#12941)",
  );
  assert.ok(emitted.some((m) => m.method === "notifications/tools/list_changed"));

  // While idle, refreshServerFlowMode("mediated") immediately notifies openSession; after leave(), it emits nothing.
  const listChangedBeforeIdle = emitted.filter(
    (m) => m.method === "notifications/tools/list_changed",
  ).length;
  companionFlowMode = "mediated";
  await refreshServerFlowMode({
    authDir,
    serverUrl: mcpUrl,
    token: PAT_3,
    apiBases: [apiBase],
  });
  await until(
    () =>
      emitted.filter((m) => m.method === "notifications/tools/list_changed").length >
      listChangedBeforeIdle,
    "idle openSession immediately receives list_changed",
  );

  await sess.leave("done");
  await sess.ended;
  const countAfterLeave = emitted.length;
  companionFlowMode = "classic";
  await refreshServerFlowMode({
    authDir,
    serverUrl: mcpUrl,
    token: PAT_3,
    apiBases: [apiBase],
  });
  assert.equal(emitted.length, countAfterLeave, "ended session must not emit after leave");
});

test("real thin ↔ daemon seam hot-reloads dev-oracle.json and rotated <authDir>/token across live calls and daemon restart, and pi extension omits --capabilities unless pinned (#13250)", async (t) => {
  const box = mkdtempSync(join(tmpdir(), "hr-dmn-"));
  const authDir = join(box, "auth");
  const repo = join(box, "repo");
  mkdirSync(authDir, { recursive: true, mode: 0o700 });
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");

  const PAT_INIT = "nks_pat_seam_init_1";
  const PAT_ROT = "nks_pat_seam_rot_2";
  writeFileSync(join(authDir, "token"), `${PAT_INIT}\n`, { mode: 0o600 });
  setDevOracleMode("collab", { dir: repo, authDir });

  let acceptedPat = PAT_INIT;
  const deleted = [];
  let sidSeq = 0;
  const mcpSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const auth = req.headers.authorization ?? "";
    if (req.method === "DELETE") {
      deleted.push(String(req.headers["mcp-session-id"] ?? ""));
      res.writeHead(204);
      res.end();
      return;
    }
    if (auth !== `Bearer ${acceptedPat}`) {
      res.writeHead(401, {
        "content-type": "application/json",
        "www-authenticate": 'Bearer error="invalid_token"',
      });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (msg.method === "initialize") {
      const sid = `seam-sid-${++sidSeq}`;
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: { listChanged: true } },
            serverInfo: { name: "seam-hot-fake", version: "1.0.0" },
          },
        }),
      );
      return;
    }
    if (msg.method === "notifications/initialized") {
      res.writeHead(202);
      res.end();
      return;
    }
    const sid = String(req.headers["mcp-session-id"] ?? `seam-sid-${sidSeq}`);
    if (msg.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: FULL_TOOLS } }));
      return;
    }
    if (msg.method === "tools/call") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": sid });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: `SEAM_OK ${msg.params?.name} ${sid} ${auth}` }],
          },
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => mcpSrv.listen(0, "127.0.0.1", r));
  const mcpUrl = `http://127.0.0.1:${mcpSrv.address().port}/mcp`;
  writeFileSync(join(authDir, "server"), `${mcpUrl}\n`, { mode: 0o600 });

  let daemonPid1 = 0;
  let daemonPid2 = 0;
  let thinRef = null;
  t.after(async () => {
    await thinRef?.stop();
    for (const pid of [daemonPid1, daemonPid2, ...daemonPids(authDir)].filter(
      (p) => p > 0 && alive(p),
    )) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
    mcpSrv.closeAllConnections?.();
    mcpSrv.close();
    rmSync(box, { recursive: true, force: true });
  });

  // 1. Spawn thin bridge in real daemon mode (NO ISKRON_BRIDGE_DAEMON=0, NO ISKRON_BRIDGE_TOKEN env!).
  const thin = spawnLiveBridge(t, mcpUrl, authDir, repo, [], {}, { useDaemon: true });
  thinRef = thin;
  await thin.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "thin-daemon-hotreload", version: "1" },
  });
  const d1 = await entrance(authDir);
  daemonPid1 = d1.welcome.pid;
  d1.close();
  assert.ok(daemonPid1 > 0);
  const fbDir = join(authDir, "fallback");
  assert.deepEqual(
    existsSync(fbDir) ? readdirSync(fbDir).filter((f) => f.endsWith(".json")) : [],
    [],
    `thin bridge must attach to daemon without local fallback:\n${thin.stderr}`,
  );

  const narrowList = await thin.call("tools/list", {});
  assert.deepEqual((narrowList.result?.tools ?? []).map((x) => x.name).sort(), [
    "iskron_collab",
    "iskron_oracle",
    "iskron_stand",
  ]);

  // 2. Flip dev-oracle.json to "off" AND rotate <authDir>/token -> live thin↔daemon session hot-reloads both!
  setDevOracleMode("off", { dir: repo, authDir });
  writeFileSync(join(authDir, "token"), `${PAT_ROT}\n`, { mode: 0o600 });
  acceptedPat = PAT_ROT;

  const seamLook1 = await thin.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "r5", node_id: "4057" },
  });
  assert.ok(!seamLook1.result?.isError, `${textOf(seamLook1)}\n${thin.stderr}`);
  assert.match(textOf(seamLook1), new RegExp(`SEAM_OK iskron_look seam-sid-2 Bearer ${PAT_ROT}`));
  await until(
    () => thin.notifications.some((n) => n.method === "notifications/tools/list_changed"),
    "thin bridge received tools/list_changed over daemon seam",
  );
  await until(() => deleted.includes("seam-sid-1"), "daemon closed replaced seam-sid-1 via DELETE");

  // 3. Kill daemonPid1 so the ALREADY-RUNNING thin bridge must raise/reattach to a new daemon using rotated <authDir>/token!
  //    Previously thin froze startup patSha (PAT_INIT), causing the new daemon (reading PAT_ROT) to refuse thin!
  process.kill(daemonPid1, "SIGKILL");
  await until(() => !alive(daemonPid1), "first daemon exited");

  const seamLook2 = await thin.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "r5", node_id: "4057" },
  });
  assert.ok(!seamLook2.result?.isError, `${textOf(seamLook2)}\n${thin.stderr}`);
  assert.match(textOf(seamLook2), new RegExp(`Bearer ${PAT_ROT}`));
  const d2 = await entrance(authDir);
  daemonPid2 = d2.welcome.pid;
  d2.close();
  assert.deepEqual(
    existsSync(fbDir) ? readdirSync(fbDir).filter((f) => f.endsWith(".json")) : [],
    [],
    `reconnecting thin bridge after token rotation must not be refused into local fallback:\n${thin.stderr}`,
  );

  // 4. pi extension setupBridge omits --capabilities when dev-oracle.json is active (so pi hot-reloads live),
  //    and passes --capabilities ONLY when --iskron-capabilities (or ISKRON_BRIDGE_CAPABILITIES) is explicitly set.
  let flagValue = "";
  const registeredFlags = new Map();
  const piStub = {
    registerFlag: (name, opts) => registeredFlags.set(name, opts),
    getFlag: (name) => (name === "iskron-capabilities" ? flagValue : undefined),
    on: () => {},
    registerTool: () => {},
    getActiveTools: () => [],
    setActiveTools: () => {},
  };
  setupBridge(piStub, () => {});
  assert.ok(registeredFlags.has("iskron-capabilities"));

  // Verify real pi extension lifecycle against fake-bridge argv capture:
  const argvCapture = join(box, "pi-bridge-argv.json");
  const fakeBridgeScript = join(box, "capture-bridge.mjs");
  writeFileSync(
    fakeBridgeScript,
    [
      'import { writeFileSync } from "node:fs";',
      'import { createInterface } from "node:readline";',
      `writeFileSync(${JSON.stringify(argvCapture)}, JSON.stringify(process.argv.slice(2)));`,
      "const rl = createInterface({ input: process.stdin });",
      'rl.on("line", (line) => {',
      "  const m = JSON.parse(line);",
      '  if (m.method === "initialize") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", serverInfo: { name: "cap-probe", version: "1" } } }) + "\\n");',
      '  else if (m.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [] } }) + "\\n");',
      "});",
    ].join("\n"),
    { mode: 0o755 },
  );
  setDevOracleMode("collab", { dir: repo, authDir });
  const prevBridgePath = process.env.ISKRON_BRIDGE_PATH;
  const prevCapsEnv = process.env.ISKRON_BRIDGE_CAPABILITIES;
  const prevCwd = process.cwd();
  process.env.ISKRON_BRIDGE_PATH = fakeBridgeScript;
  delete process.env.ISKRON_BRIDGE_CAPABILITIES;
  process.chdir(repo);
  t.after(() => {
    process.chdir(prevCwd);
    if (prevBridgePath === undefined) delete process.env.ISKRON_BRIDGE_PATH;
    else process.env.ISKRON_BRIDGE_PATH = prevBridgePath;
    if (prevCapsEnv === undefined) delete process.env.ISKRON_BRIDGE_CAPABILITIES;
    else process.env.ISKRON_BRIDGE_CAPABILITIES = prevCapsEnv;
  });

  const handlers = new Map();
  const livePi = {
    registerFlag: () => {},
    getFlag: () => flagValue,
    on: (ev, fn) => handlers.set(ev, fn),
    registerTool: () => {},
    getActiveTools: () => [],
    setActiveTools: () => {},
  };
  setupBridge(livePi, () => {});

  // Without explicit flag/env, spawnArgs MUST NOT contain --capabilities even though dev-oracle.json is "collab"!
  flagValue = "";
  await handlers.get("session_start")({}, { hasUI: false });
  const unpinnedArgv = JSON.parse((await import("node:fs")).readFileSync(argvCapture, "utf8"));
  assert.ok(
    !unpinnedArgv.includes("--capabilities"),
    `expected no --capabilities when unpinned, got ${JSON.stringify(unpinnedArgv)}`,
  );
  await handlers.get("session_shutdown")();

  // With explicit --iskron-capabilities flag, spawnArgs MUST pass --capabilities!
  flagValue = "oracle";
  await handlers.get("session_start")({}, { hasUI: false });
  const pinnedArgv = JSON.parse((await import("node:fs")).readFileSync(argvCapture, "utf8"));
  assert.deepEqual(pinnedArgv.slice(-2), ["--capabilities", "oracle"]);
  await handlers.get("session_shutdown")();
});
