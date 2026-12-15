// Behavioral probes for #13250 items (2)–(4):
//   1. candidatesForTier() keeps ordered platform + BYOK fallbacks behind pinned ISKRON_ORACLE_MODEL_<TIER>
//      and prioritizes economical platform models (qwen3.7-flash, qwen4-35b-a3b-noreason, deepseek-v4.1-flash).
//   2. completeWithTier() falls back past BYOK 400/402/403 ("Weekly/Monthly Limit Exhausted...") to healthy
//      platform models, caches dead/exhausted models in deadChatModels, and emits explicit provider/model/action
//      diagnostics when all candidates fail.
//   3. Upstream iskron_oracle / iskron_collab zero-write model failure ("Not done: the model failed ...; nothing was written.")
//      falls back to local execution, while partial-write errors ("Interrupted ... after 1 write(s)") never retry locally.
//   4. Live bridge process hot-reload of dev-oracle.json, server-flow-mode.json, and file-based <authDir>/token
//      without restarting the bridge session, emitting notifications/tools/list_changed and re-opening X-Capabilities.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { refreshServerFlowMode } from "../bridge/flow-mode-sync.ts";
import {
  candidatesForTier,
  completeWithTier,
  resetOracleRouterCaches,
} from "../bridge/oracle-router.ts";
import { openSession } from "../bridge/session.ts";
import { setDevOracleMode } from "../shared/dev-oracle.ts";
import { writeServerFlowMode } from "../shared/flow-mode.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf, until } from "./ownseat-kit.mjs";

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

function spawnLiveBridge(t, serverUrl, authDir, cwd, extraArgs = [], extraEnv = {}) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ...extraEnv,
  };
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

test("candidatesForTier places pinned ISKRON_ORACLE_MODEL_<TIER> first while retaining economical platform + BYOK fallbacks (#13250)", () => {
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
  assert.deepEqual(unpinned.slice(0, 4), [
    "qwen3.7-flash",
    "qwen4-35b-a3b-noreason",
    "deepseek-v4.1-flash",
    "glm-5.3-flash",
  ]);
  assert.ok(unpinned.includes("@z.ai/glm-5.3-flash"));
  assert.ok(unpinned.includes("@justprosh/claude-sonnet-5-5"));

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
    "qwen3.7-flash",
    "qwen4-35b-a3b-noreason",
    "deepseek-v4.1-flash",
    "glm-5.3-flash",
  ]);
  assert.equal(
    pinned.filter((m) => m === "@justprosh/claude-sonnet-5-5").length,
    1,
    "pinned model must not be duplicated in tail",
  );
});

test("completeWithTier falls back from BYOK 400/403/402 Weekly/Monthly Limit Exhausted to platform model, skips dead BYOK on step 2, and reports explicit diagnostics when all fail (#13250)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "router-tier-auth-"));
  t.after(() => rmSync(authDir, { recursive: true, force: true }));
  writeFileSync(join(authDir, "token"), `${PAT}\n`, { mode: 0o600 });

  let mode = "fallback-ok";
  let byokStatus = 400;
  const hitModels = [];
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      res.end(
        JSON.stringify({
          data: [
            { id: "qwen3.7-flash", owned_by: "nks" },
            { id: "@justprosh/claude-sonnet-5-5", owned_by: "nks" },
          ],
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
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

  const scope = newScope(
    "router-complete-probe",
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

  await runIn(scope, async () => {
    resetOracleRouterCaches();
    setConfig(readArgs([`http://127.0.0.1:${api.address().port}/mcp`, "--auth-dir", authDir]));

    // 1. Pinned BYOK returns HTTP 400 limit exhausted -> seamlessly falls back to qwen3.7-flash.
    byokStatus = 400;
    const step1 = await completeWithTier("craft", [{ role: "user", content: "step 1" }], {
      sessionKey: "s-fallback-1",
    });
    assert.equal(step1.model, "qwen3.7-flash");
    assert.deepEqual(hitModels, ["@justprosh/claude-sonnet-5-5", "qwen3.7-flash"]);

    // 2. Step 2 in the same multi-step loop skips deadChatModels entry @justprosh/claude-sonnet-5-5.
    hitModels.length = 0;
    const step2 = await completeWithTier("craft", [{ role: "user", content: "step 2" }], {
      sessionKey: "s-fallback-1",
    });
    assert.equal(step2.model, "qwen3.7-flash");
    assert.deepEqual(
      hitModels,
      ["qwen3.7-flash"],
      "dead BYOK model must be cached in deadChatModels across multi-step turns",
    );

    // 3. Personal BYOK HTTP 402 or 403 also falls back to platform without setting basePlatform402.
    resetOracleRouterCaches();
    hitModels.length = 0;
    byokStatus = 402;
    const step402 = await completeWithTier("craft", [{ role: "user", content: "step 402" }], {
      sessionKey: "s-fallback-402",
    });
    assert.equal(step402.model, "qwen3.7-flash");
    assert.deepEqual(hitModels, ["@justprosh/claude-sonnet-5-5", "qwen3.7-flash"]);

    // 4. When ALL models fail, error explicitly names BYOK model/provider, HTTP status, limit message, and next action.
    resetOracleRouterCaches();
    hitModels.length = 0;
    byokStatus = 403;
    mode = "all-fail";
    await assert.rejects(
      () =>
        completeWithTier("craft", [{ role: "user", content: "all fail" }], {
          sessionKey: "s-fallback-fail",
        }),
      (err) => {
        const msg = String(err?.message ?? "");
        assert.match(msg, /@justprosh\/claude-sonnet-5-5/);
        assert.match(msg, /BYOK provider @justprosh/);
        assert.match(msg, /HTTP 403/);
        assert.match(msg, /Weekly\/Monthly Limit Exhausted/);
        assert.match(msg, /qwen3\.7-flash \(platform, HTTP 503/);
        assert.match(msg, /ISKRON_ORACLE_MODEL_CRAFT/);
        assert.match(msg, /\/me\/companion#byok/);
        assert.match(msg, /\/me\/providers/);
        return true;
      },
    );
  });
});

test("upstream iskron_oracle and iskron_collab fall back locally on zero-write model failure, and never retry partial writes (#13250)", async (t) => {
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

  let oracleUpstreamText =
    "Not done: the model failed (Weekly/Monthly Limit Exhausted. Your limit will reset at 2026-12-19 03:48:59); nothing was written.";
  let collabUpstreamText =
    "Not done: the model failed (HTTP 403: Weekly/Monthly Limit Exhausted); nothing was written.";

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
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url?.startsWith("/api/models/v1/models")) {
      res.end(JSON.stringify({ data: [{ id: "qwen3.7-flash", owned_by: "nks" }] }));
      return;
    }
    if (req.method === "POST" && req.url?.startsWith("/api/models/v1/chat/completions")) {
      localLlmHits++;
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

  // 1. Zero-write upstream failure on iskron_oracle -> local fallback succeeds.
  const oracleOk = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "Состояние контура #4057",
      why: "проверить откат с апстрима на локальный маршрутизатор",
      provenance: "проба",
    },
  });
  assert.ok(!oracleOk.result?.isError, `${textOf(oracleOk)}\n${bridge.stderr}`);
  assert.match(textOf(oracleOk), /Локальный фолбэк сработал на qwen3\.7-flash/);

  // 2. Zero-write upstream failure on iskron_collab -> local fallback succeeds.
  const collabOk = await bridge.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      what: "Покажи сводку открытых дел",
      why: "проверить откат секретаря с апстрима на локальный маршрутизатор",
    },
  });
  assert.ok(!collabOk.result?.isError, `${textOf(collabOk)}\n${bridge.stderr}`);
  assert.match(textOf(collabOk), /Локальный фолбэк сработал на qwen3\.7-flash/);

  // 3. Partial-write upstream failure ("Interrupted ... after 1 write(s)") MUST NEVER retry locally.
  const hitsBeforePartial = localLlmHits;
  oracleUpstreamText = "Interrupted: the model failed (HTTP 502) after 1 write(s).";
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
});

test("live bridge process hot-reloads dev-oracle.json, server-flow-mode.json, and file-based PAT without session restart (#13250)", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "hotreload-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "hotreload-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  mkdirSync(authDir, { recursive: true });
  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");

  const INITIAL_PAT = "nks_pat_initial_13250";
  const ROTATED_PAT = "nks_pat_rotated_13250";
  writeFileSync(join(authDir, "token"), `${INITIAL_PAT}\n`, { mode: 0o600 });

  // Start in narrow mediated mode via dev-oracle.json ("collab" => oracle,collab)
  setDevOracleMode("collab", { dir: repo, authDir });

  // Fake MCP server tracks dynamic active PAT so we can verify live token rotation too.
  let acceptedPat = INITIAL_PAT;
  const seenAuthHeaders = [];
  const seenCapsHeaders = [];
  let sessionCounter = 0;
  const mcpSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const auth = req.headers.authorization ?? "";
    seenAuthHeaders.push(auth);
    if (auth !== `Bearer ${acceptedPat}`) {
      res.writeHead(401, {
        "content-type": "application/json",
        "www-authenticate": 'Bearer error="invalid_token"',
      });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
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
    const sid = req.headers["mcp-session-id"] ?? `hot-sid-${sessionCounter}`;
    if (msg.method === "tools/list") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": String(sid) });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: FULL_TOOLS } }));
      return;
    }
    if (msg.method === "tools/call") {
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": String(sid) });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [
              {
                type: "text",
                text: `OK ${msg.params?.name} under ${sid} (${auth})`,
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

  // Launch bridge WITHOUT --capabilities and WITHOUT ISKRON_BRIDGE_TOKEN env var.
  const bridge = spawnLiveBridge(t, mcpUrl, authDir, repo);
  await bridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "hotreload-probe", version: "1" },
  });

  // 1. Initially narrow (oracle,collab): tools/list shows only mediators + stand, and iskron_look is blocked.
  const list1 = await bridge.call("tools/list", {});
  const names1 = (list1.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names1, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  assert.equal(seenCapsHeaders[0], "graph,case,oracle,collab");

  const blockedLook = await bridge.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "r5", node_id: "4057" },
  });
  assert.equal(blockedLook.result?.isError, true);
  assert.match(textOf(blockedLook), /iskron_oracle/);

  // 2. Flip dev-oracle.json to off AND rotate <authDir>/token on disk without restarting the bridge!
  setDevOracleMode("off", { dir: repo, authDir });
  await new Promise((r) => setTimeout(r, 15));
  writeFileSync(join(authDir, "token"), `${ROTATED_PAT}\n`, { mode: 0o600 });
  acceptedPat = ROTATED_PAT;

  // Calling iskron_look immediately succeeds, emits notifications/tools/list_changed, and re-opens upstream without X-Capabilities!
  const okLook = await bridge.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "r5", node_id: "4057" },
  });
  assert.ok(!okLook.result?.isError, `${textOf(okLook)}\n${bridge.stderr}`);
  assert.match(
    textOf(okLook),
    new RegExp(`OK iskron_look under hot-sid-2 \\(Bearer ${ROTATED_PAT}\\)`),
  );
  await until(
    () => bridge.notifications.some((n) => n.method === "notifications/tools/list_changed"),
    "expected notifications/tools/list_changed after hot-reload to classic",
  );
  assert.equal(
    seenCapsHeaders.at(-1),
    null,
    "re-initialized upstream session must send no X-Capabilities in classic mode",
  );

  const list2 = await bridge.call("tools/list", {});
  const names2 = (list2.result?.tools ?? []).map((x) => x.name);
  assert.ok(names2.includes("iskron_look"), `expected iskron_look in ${names2.join(",")}`);
  assert.ok(names2.includes("iskron_realm"), `expected iskron_realm in ${names2.join(",")}`);
  assert.ok(!names2.includes("iskron_oracle"), "iskron_oracle must be hidden in classic mode");

  // 3. Flip server-flow-mode.json to mediated -> bridge hot-reloads back to narrow mode, emits list_changed, and blocks raw tools again;
  //    then flip server-flow-mode.json back to classic -> full raw tools return immediately!
  const noticesBeforeMediated = bridge.notifications.filter(
    (n) => n.method === "notifications/tools/list_changed",
  ).length;
  writeServerFlowMode(authDir, "mediated", mcpUrl);

  const list3 = await bridge.call("tools/list", {});
  const names3 = (list3.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names3, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
  assert.ok(
    bridge.notifications.filter((n) => n.method === "notifications/tools/list_changed").length >
      noticesBeforeMediated,
    "expected notifications/tools/list_changed when server-flow-mode.json switched to mediated",
  );

  const noticesBeforeClassic = bridge.notifications.filter(
    (n) => n.method === "notifications/tools/list_changed",
  ).length;
  writeServerFlowMode(authDir, "classic", mcpUrl);

  const list4 = await bridge.call("tools/list", {});
  const names4 = (list4.result?.tools ?? []).map((x) => x.name);
  assert.ok(names4.includes("iskron_look") && !names4.includes("iskron_oracle"));
  assert.ok(
    bridge.notifications.filter((n) => n.method === "notifications/tools/list_changed").length >
      noticesBeforeClassic,
    "expected notifications/tools/list_changed when server-flow-mode.json switched back to classic",
  );

  // 4. Explicit --capabilities stays pinned and ignores dev-oracle / server-flow-mode changes.
  const pinnedBridge = spawnLiveBridge(t, mcpUrl, authDir, repo, ["--capabilities", "oracle"]);
  await pinnedBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pinned-probe", version: "1" },
  });
  setDevOracleMode("off", { dir: repo, authDir });
  writeServerFlowMode(authDir, "classic", mcpUrl);
  const pinnedList = await pinnedBridge.call("tools/list", {});
  assert.deepEqual(
    (pinnedList.result?.tools ?? []).map((x) => x.name).sort(),
    ["iskron_oracle", "iskron_stand"],
    "explicit --capabilities must remain pinned across hot-reload ticks",
  );

  // 5. refreshServerFlowMode immediately pushes notifications/tools/list_changed to an active openSession while idle.
  let companionFlowMode = "mediated";
  const companionSrv = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/api/models/v1/me/companion") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ flow_mode: companionFlowMode }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => companionSrv.listen(0, "127.0.0.1", r));
  t.after(() => companionSrv.close());
  const companionBase = `http://127.0.0.1:${companionSrv.address().port}/api`;

  rmSync(join(authDir, "dev-oracle.json"), { force: true });
  writeServerFlowMode(authDir, "classic", mcpUrl);
  const inStream = new PassThrough();
  const outStream = new PassThrough();
  const daemonEmitted = [];
  let outBuf = "";
  outStream.on("data", (chunk) => {
    outBuf += chunk;
    let nl;
    while ((nl = outBuf.indexOf("\n")) >= 0) {
      const line = outBuf.slice(0, nl).trim();
      outBuf = outBuf.slice(nl + 1);
      if (line) daemonEmitted.push(JSON.parse(line));
    }
  });
  const sess = openSession(
    { input: inStream, output: outStream },
    {
      argv: [mcpUrl, "--auth-dir", authDir, "--no-browser"],
      env: {},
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
        clientInfo: { name: "daemon-hot", version: "1" },
      },
    })}\n`,
  );
  await until(() => daemonEmitted.some((m) => m.id === 1), "daemon session initialized");

  companionFlowMode = "mediated";
  await refreshServerFlowMode({
    authDir,
    serverUrl: mcpUrl,
    token: ROTATED_PAT,
    apiBases: [companionBase],
  });
  await until(
    () => daemonEmitted.some((m) => m.method === "notifications/tools/list_changed"),
    "refreshServerFlowMode immediately notified active openSession",
  );
});
