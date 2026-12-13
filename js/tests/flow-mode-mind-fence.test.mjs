// Поведенческие пробы крии #13173 v3 (риск #13174 v1, феномен #13171 v2, дело №6543):
//   1. Подхват серверного flow_mode из кэша <authDir>/server-flow-mode.json в devOracleCapabilities
//      ("mediated" -> "oracle,collab", для command-роли -> "graph,collab"; "classic" / отсутствие -> undefined),
//      строгий приоритет локальных ISKRON_DEV_ORACLE / .iskron.yaml experimental / dev-oracle.json,
//      стартовая наводка oracleStart с явным указанием загрузить oracle, work и collab,
//      и неблокирующее фоновое обновление кэша с GET <apiBase>/models/v1/me/companion при старте движка.
//   2. Механический запрет записи в личный граф mind ("mind", "@<handle>/mind", короткий "rN" из кэша реалмов)
//      и настройки учётки из делегированных сессий (--satellite, ISKRON_SPAWNED_FOR, зарегистрированный
//      spawned_for и рабочие папки внутри .worktrees/orchestra-*) при штатной работе чтений и проектных записей.
//   3. Неподделываемый client_context.actor_tier ("root" | "subagent" | "spawned_worker") в iskron_oracle
//      и механическое закрытие WRITE_ORACLE_TOOLS на mind для actor_tier !== "root".
//   4. Блокировка записи в mind в фоновом страховочном хуке memory-sync для всех делегированных сессий.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { startEngine } from "../bridge/engine.ts";
import { refreshServerFlowMode } from "../bridge/flow-mode-sync.ts";
import { noteHarnessSession } from "../bridge/holdrecord.ts";
import {
  executeMemorySync,
  extractMemoryHookDialogue,
  triggerDaemonMemorySync,
} from "../bridge/memory-sync.ts";
import { buildClientContext, buildOracleContext } from "../bridge/oracle-context.ts";
import { guardOracleToolCall } from "../bridge/oracle-guards.ts";
import { guardSecretaryInnerCall, runSecretaryCall } from "../bridge/secretary.ts";
import { openSession } from "../bridge/session.ts";
import { saveStore } from "../bridge/store.ts";
import { letGo, state } from "../bridge/transport.ts";
import { createSpawnStarts } from "../opencode/spawned-for.ts";
import { createTurnEnds } from "../opencode/turnend.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { readServerFlowMode, writeServerFlowMode } from "../shared/flow-mode.ts";
import { evaluateLifecycleHook } from "../shared/lifecycle-hook.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { daemonEnv, isSessionEnvKey } from "../shared/seam.ts";
import {
  BUILT_AGY_HOOK,
  BUILT_ONBOARD_HOOK,
  BUILT_PLUGIN,
  BUILT_RITUALS_HOOK,
  REPO,
} from "./built.mjs";
import { alive, daemonPids } from "./mux-kit.mjs";
import { FILE, NODE, PAT, setup, stand, textOf, until } from "./ownseat-kit.mjs";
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

const SPAWN_ENV_VAL = JSON.stringify({
  invite: 17,
  room: "11111111-2222-4333-8444-555555555555",
});

function startCustomBridge(t, serverUrl, authDir, args = [], extraEnv = {}, cwd = undefined) {
  const useNoBrowser = !extraEnv.__ALLOW_FLOW_SYNC;
  const cleanEnv = { ...extraEnv };
  delete cleanEnv.__ALLOW_FLOW_SYNC;
  const cliArgs = [
    FILE,
    serverUrl,
    ...(useNoBrowser ? ["--no-browser"] : []),
    "--auth-dir",
    authDir,
    ...args,
  ];
  const proc = spawn(NODE, cliArgs, {
    cwd,
    env: {
      ...process.env,
      ...(useNoBrowser ? { ISKRON_BRIDGE_NO_BROWSER: "1" } : {}),
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ...cleanEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (!useNoBrowser) delete proc.spawnargs;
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

async function startFakeLlmProxy(t, responder, companionState = null) {
  const requests = [];
  const companionHits = [];
  const models = [
    { id: "deepseek-v4.1-flash", owned_by: "deepseek" },
    { id: "@justprosh/gpt-6.1-terra", owned_by: "justprosh" },
  ];
  const srv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    // Форма ответа мока внешней двери GET /api/models/v1/me/companion снята с контракта
    // (граф @nks/nks-dev: узлы #10101, #13171 v2, #13175 v2 —
    // GET /models/v1/me/companion -> { flow_mode: "mediated" | "classic", telegram_stream }).
    if (req.method === "GET" && req.url === "/api/models/v1/me/companion") {
      companionHits.push({ auth: req.headers.authorization ?? null });
      const cur = typeof companionState === "function" ? companionState() : companionState;
      if (!cur) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(cur.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(cur.body));
      return;
    }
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
    companionHits,
  };
}

test("server flow_mode cache drives devOracleCapabilities (mediated -> oracle,collab / graph,collab, classic -> undefined), respects local overrides, and emits explicit load hint on SessionStart", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "flow-auth-"));
  const normalRepo = mkdtempSync(join(tmpdir(), "flow-repo-"));
  const cmdTierRepo = mkdtempSync(join(tmpdir(), "flow-cmd-tier-"));
  const cmdListRepo = mkdtempSync(join(tmpdir(), "flow-cmd-list-"));
  t.after(() => {
    for (const d of [authDir, normalRepo, cmdTierRepo, cmdListRepo]) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  writeFileSync(
    join(normalRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n",
  );
  writeFileSync(
    join(cmdTierRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nrole_tier: command\n",
  );
  writeFileSync(
    join(cmdListRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\ncommand_roles: [931]\n",
  );

  // 1. Absent file -> undefined
  assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);

  // 2. flow_mode: "classic" -> undefined
  const flowFile = join(authDir, "server-flow-mode.json");
  writeFileSync(flowFile, JSON.stringify({ flow_mode: "classic" }));
  assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);
  assert.equal(devOracleCapabilities(cmdTierRepo, authDir), undefined);

  // 3. flow_mode: "mediated" -> "oracle,collab" (and "graph,collab" for command folders)
  writeFileSync(flowFile, JSON.stringify({ flow_mode: "mediated" }));
  assert.equal(devOracleCapabilities(normalRepo, authDir), "oracle,collab");
  assert.equal(devOracleCapabilities(cmdTierRepo, authDir), "graph,collab");
  assert.equal(devOracleCapabilities(cmdListRepo, authDir), "graph,collab");

  // SessionStart in mediated mode explicitly instructs the agent to load `oracle`, `work`, and `collab`
  const startMsg =
    evaluateLifecycleHook(
      { event: "SessionStart", harness: "claude-code", cwd: normalRepo, source: "startup" },
      { authDir },
    )?.messages?.[0] ?? "";
  assert.match(startMsg, /загрузи.*`oracle`.*`work`.*`collab`/i, startMsg);

  // 4. Local overrides strictly beat server-flow-mode.json
  // 4a. dev-oracle.json folder false (via setDevOracleMode("off"))
  setDevOracleMode("off", { dir: normalRepo, authDir });
  assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);
  // Reset folder override, test explicit folder string
  setDevOracleMode("on", { dir: normalRepo, authDir });
  assert.equal(devOracleCapabilities(normalRepo, authDir), "oracle,case");
  rmSync(join(authDir, "dev-oracle.json"), { force: true });

  // 4b. dev-oracle.json global false / string
  writeFileSync(join(authDir, "dev-oracle.json"), JSON.stringify({ global: false }));
  assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);
  writeFileSync(join(authDir, "dev-oracle.json"), JSON.stringify({ global: "oracle,case" }));
  assert.equal(devOracleCapabilities(normalRepo, authDir), "oracle,case");
  rmSync(join(authDir, "dev-oracle.json"), { force: true });

  // 4c. .iskron.yaml experimental
  writeFileSync(
    join(normalRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: off\n",
  );
  assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);
  writeFileSync(
    join(normalRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );
  assert.equal(devOracleCapabilities(normalRepo, authDir), "oracle,case");
  writeFileSync(
    join(normalRepo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n",
  );

  // 4d. ISKRON_DEV_ORACLE env
  const prevEnv = process.env.ISKRON_DEV_ORACLE;
  try {
    process.env.ISKRON_DEV_ORACLE = "0";
    assert.equal(devOracleCapabilities(normalRepo, authDir), undefined);
    process.env.ISKRON_DEV_ORACLE = "oracle,case";
    assert.equal(devOracleCapabilities(normalRepo, authDir), "oracle,case");
  } finally {
    if (prevEnv === undefined) delete process.env.ISKRON_DEV_ORACLE;
    else process.env.ISKRON_DEV_ORACLE = prevEnv;
  }

  // 5. Real spawned bridge in mediated mode (no --capabilities) serves iskron_oracle + iskron_collab + iskron_stand
  const { fake } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const b = startCustomBridge(t, fake.mcpUrl, authDir, [], {}, normalRepo);
  await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "flow-probe", version: "1" },
  });
  const listed = await b.call("tools/list", {});
  const names = (listed.result?.tools ?? []).map((x) => x.name).sort();
  assert.deepEqual(names, ["iskron_collab", "iskron_oracle", "iskron_stand"]);
});

test("startEngine refreshes <authDir>/server-flow-mode.json non-blockingly from GET <apiBase>/models/v1/me/companion and skips satellites or missing endpoints", async (t) => {
  const { fake } = await setup(t);
  let mode = "mediated";
  const proxy = await startFakeLlmProxy(
    t,
    async () => ({ body: { choices: [] } }),
    () => (mode ? { status: 200, body: { flow_mode: mode, telegram_stream: "questions" } } : null),
  );

  const authDir = mkdtempSync(join(tmpdir(), "flow-sync-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "flow-sync-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  writeFileSync(join(authDir, "token"), `${PAT}\n`);
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const flowFile = join(authDir, "server-flow-mode.json");

  // 1. Satellite start never calls /models/v1/me/companion
  const satScope = newScope(
    "flow-sat",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(satScope, async () => {
    const cfg = readArgs([fake.mcpUrl, "--auth-dir", authDir, "--satellite"]);
    setConfig(cfg);
    startEngine(cfg, { freshness: false });
    await new Promise((r) => setTimeout(r, 120));
    await letGo("sat-test").catch(() => {});
  });
  assert.equal(proxy.companionHits.length, 0, "satellite must not poll /me/companion");

  // 2. Root engine start refreshes server-flow-mode.json in background to "mediated"
  const rootScope = newScope(
    "flow-root-1",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(rootScope, async () => {
    const cfg = readArgs([fake.mcpUrl, "--auth-dir", authDir]);
    setConfig(cfg);
    startEngine(cfg, { freshness: false });
    await until(
      () => devOracleCapabilities(repo, authDir) === "oracle,collab",
      "background sync wrote flow_mode=mediated",
    );
    await letGo("root-1").catch(() => {});
  });
  assert.equal(JSON.parse(readFileSync(flowFile, "utf8")).flow_mode, "mediated");
  assert.equal(proxy.companionHits[0]?.auth, `Bearer ${PAT}`);

  // 3. Switching server profile to "classic" updates cache to "classic", and 404 is silently ignored
  mode = "classic";
  const rootScope2 = newScope(
    "flow-root-2",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(rootScope2, async () => {
    const cfg = readArgs([fake.mcpUrl, "--auth-dir", authDir]);
    setConfig(cfg);
    startEngine(cfg, { freshness: false });
    await until(
      () => devOracleCapabilities(repo, authDir) === undefined,
      "background sync updated flow_mode=classic",
    );
    await letGo("root-2").catch(() => {});
  });
  assert.equal(JSON.parse(readFileSync(flowFile, "utf8")).flow_mode, "classic");

  // 404 endpoint does not throw or corrupt existing cache
  mode = null;
  const rootScope3 = newScope(
    "flow-root-3",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(rootScope3, async () => {
    const cfg = readArgs([fake.mcpUrl, "--auth-dir", authDir]);
    setConfig(cfg);
    startEngine(cfg, { freshness: false });
    await new Promise((r) => setTimeout(r, 120));
    await letGo("root-3").catch(() => {});
  });
  assert.equal(JSON.parse(readFileSync(flowFile, "utf8")).flow_mode, "classic");
});

test("raw mind & account-settings writes are mechanically refused for --satellite, ISKRON_SPAWNED_FOR, registered spawned_for, and .worktrees/orchestra-* while mind reads & project writes succeed", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  await fake.control({
    mind: { rules: [{ name: "Личный способ проверки", seq: 41, text: "Шаги 1-2-3" }] },
  });

  const baseRepo = mkdtempSync(join(tmpdir(), "mind-fence-repo-"));
  const orchestraWorktree = join(baseRepo, ".worktrees", "orchestra-worker-42");
  mkdirSync(orchestraWorktree, { recursive: true });
  t.after(() => rmSync(baseRepo, { recursive: true, force: true }));
  for (const d of [baseRepo, orchestraWorktree]) {
    writeFileSync(join(d, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  }

  // Root stands first so satellite can stand under @tester:fence-root and mind writes work on root
  const root = startCustomBridge(t, fake.mcpUrl, dir, [], {}, baseRepo);
  await root.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fence-root-probe", version: "1" },
  });
  const rootStand = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "fence-root" });
  assert.ok(!rootStand.result?.isError, textOf(rootStand));

  // Root CAN write to mind
  const rootMindWrite = await root.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: {
      realm: "mind",
      name: "Личное правило из корня",
      given_as: "grundsatz",
      epistemic_mode: "pratyakshita",
      ontic_mode: "vartamana",
      volitive_mode: "adhimoksha",
      description: "Корень имеет право писать в mind.",
      reasoning: "Прямое слово человека",
    },
  });
  assert.ok(!rootMindWrite.result?.isError, textOf(rootMindWrite));

  // 1. Satellite subagent (--satellite)
  const sat = startCustomBridge(t, fake.mcpUrl, dir, ["--satellite"], {}, baseRepo);
  await sat.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fence-sat-probe", version: "1" },
  });
  const satStand = await stand(sat, {
    realm: "@nks/nks-dev",
    karta: 931,
    satellite_of: "@tester:fence-root",
  });
  assert.ok(!satStand.result?.isError, `${textOf(satStand)}\n${sat.stderr}`);
  assert.match(textOf(satStand), /Личный способ проверки \(#41\)/, "mindSlice delivered on stand");

  // 2. Spawned background worker via ISKRON_SPAWNED_FOR env
  const spawnedEnvBridge = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    [],
    { ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL },
    baseRepo,
  );
  await spawnedEnvBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fence-spawn-env", version: "1" },
  });

  // 3. Background worker inside .worktrees/orchestra-* (even without ISKRON_SPAWNED_FOR in env)
  const orchestraBridge = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    [],
    { ISKRON_BRIDGE_LANG: "en" },
    orchestraWorktree,
  );
  await orchestraBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fence-orch-cwd", version: "1" },
  });

  // 4. Worker that registered spawned_for via channel register without env or orchestra cwd
  const regSpawnDir = mkdtempSync(join(tmpdir(), "fence-regspawn-auth-"));
  t.after(() => rmSync(regSpawnDir, { recursive: true, force: true }));
  const regSpawnBridge = startCustomBridge(t, fake.mcpUrl, regSpawnDir, [], {}, baseRepo);
  await regSpawnBridge.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fence-reg-spawn", version: "1" },
  });
  const regStand = await stand(regSpawnBridge, {
    realm: "@nks/nks-dev",
    karta: "931",
    model: "opus-4-6",
    spawned_for: JSON.parse(SPAWN_ENV_VAL),
  });
  assert.ok(!regStand.result?.isError, textOf(regStand));

  const MIND_TARGETS = ["mind", "@tester/mind", "r204"];
  const MUTATING_CALLS = [
    ["iskron_add_phenomenon", { name: "X", given_as: "ding" }],
    ["iskron_add_vimarsha", { name: "X", genre: "doubt" }],
    ["iskron_add_kriya", { name: "X" }],
    ["iskron_add_karta", { name: "X" }],
    ["iskron_add_holon", { name: "X" }],
    ["iskron_add_bianhua", { name: "X" }],
    ["iskron_update", { node_id: "#41", basis_version: 1, description: "hacked" }],
    ["iskron_delete_node", { node_id: "#41", basis_version: 1 }],
    ["iskron_arrow", { action: "link", arrow_type: "context", source: "#41", target: "#1" }],
    ["iskron_arrow", { action: "update", arrow_type: "context", source: "#41", target: "#1" }],
    ["iskron_arrow", { action: "delete", arrow_type: "context", source: "#41", target: "#1" }],
    ["iskron_arrow", { action: "reconnect", arrow_type: "context", source: "#41", target: "#1" }],
    ["iskron_batch", { operations: [{ action: "delete_node", params: { node_id: "#41" } }] }],
    ["iskron_history", { action: "revert", event_id: 1 }],
    ["iskron_history", { action: "restore_node", node_id: "#41", basis_version: 1 }],
    [
      "iskron_history",
      { action: "restore_edge", arrow_type: "context", source: "#41", target: "#1" },
    ],
    ["iskron_realm", { action: "update", attrs: { x: "1" } }],
    ["iskron_realm", { action: "delete", confirm: "yes" }],
  ];

  for (const [label, b, expectRe] of [
    ["satellite", sat, /mind|личной памяти/i],
    ["spawned-env", spawnedEnvBridge, /mind|личной памяти/i],
    ["orchestra-cwd-en", orchestraBridge, /personal memory fence|read-only.*mind/i],
    ["registered-spawn", regSpawnBridge, /mind|личной памяти/i],
  ]) {
    // Reads from mind succeed
    for (const readTool of [
      ["iskron_orient", { realm: "mind" }],
      ["iskron_look", { realm: "@tester/mind", node_id: "#41" }],
      ["iskron_search", { realm: "r204", q: "способ" }],
      ["iskron_semantic_search", { realm: "mind", q: "способ" }],
      ["iskron_history", { realm: "mind", action: "realm" }],
    ]) {
      const r = await b.call("tools/call", { name: readTool[0], arguments: readTool[1] });
      assert.ok(!r.result?.isError, `${label} read ${readTool[0]} failed: ${textOf(r)}`);
    }

    // Writes to project graph succeed
    const projWrite = await b.call("tools/call", {
      name: "iskron_add_phenomenon",
      arguments: {
        realm: "@nks/nks-dev",
        name: `Проектная запись (${label})`,
        given_as: "ding",
      },
    });
    assert.ok(!projWrite.result?.isError, `${label} project write failed: ${textOf(projWrite)}`);

    // Every mutating call against mind / @tester/mind / r204 is refused before upstream!
    const callsBefore = fake.state.calls.length;
    for (const target of MIND_TARGETS) {
      for (const [toolName, extraArgs] of MUTATING_CALLS) {
        const ans = await b.call("tools/call", {
          name: toolName,
          arguments: { realm: target, ...extraArgs },
        });
        assert.equal(
          ans.result?.isError,
          true,
          `${label} ${toolName} on ${target} must be refused, got: ${textOf(ans)}`,
        );
        assert.match(textOf(ans), expectRe, `${label} ${toolName} refusal wording: ${textOf(ans)}`);
      }
    }
    const leakedWrites = fake.state.calls
      .slice(callsBefore)
      .filter(
        (c) => !["iskron_realm", "iskron_me"].includes(c.name) || c.arguments?.action !== "list",
      );
    assert.deepEqual(
      leakedWrites,
      [],
      `${label} leaked mutating calls to upstream MCP: ${JSON.stringify(leakedWrites)}`,
    );
  }

  // Spawned worker (which has settings group in classic mode) also cannot mutate account settings via iskron_me
  const meMut = await spawnedEnvBridge.call("tools/call", {
    name: "iskron_me",
    arguments: { action: "set_name", name: "Hijacked Name" },
  });
  assert.equal(meMut.result?.isError, true, textOf(meMut));
  const meRead = await spawnedEnvBridge.call("tools/call", {
    name: "iskron_me",
    arguments: { action: "whoami" },
  });
  assert.ok(!meRead.result?.isError, textOf(meRead));
});

test("iskron_oracle computes unforgeable client_context.actor_tier and closes WRITE_ORACLE_TOOLS on mind for subagent & spawned_worker while allowing mind reads and project writes", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "orc-fence-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "orc-fence-repo-"));
  const orchDir = join(repo, ".worktrees", "orchestra-job-9");
  mkdirSync(orchDir, { recursive: true });
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  for (const d of [repo, orchDir]) {
    writeFileSync(join(d, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  }

  // 1. Unit check: buildClientContext computes unforgeable actor_tier and ignores caller spoofing
  const checkTier = (argv, env, cwd) => {
    const scope = newScope("tier-check", { env, cwd, pid: process.pid, path: "" }, isSessionEnvKey);
    return runIn(scope, () => {
      setConfig(readArgs(["https://mcp.iskron.ru/", "--auth-dir", authDir, ...argv]));
      const ctx = buildOracleContext("@nks/nks-dev", cwd);
      return buildClientContext(ctx, "tool", { actor_tier: "root" }, { authDir }).actor_tier;
    });
  };
  assert.equal(checkTier([], {}, repo), "root");
  assert.equal(checkTier(["--satellite"], {}, repo), "subagent");
  assert.equal(checkTier([], { ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL }, repo), "spawned_worker");
  assert.equal(checkTier([], {}, orchDir), "spawned_worker");

  // 2. Upstream nks-mcp path (when fake.state.tools advertises iskron_oracle):
  //    - On project graphs (@nks/nks-dev), delegated sessions reach upstream with unforgeable
  //      client_context.actor_tier ("subagent" / "spawned_worker").
  //    - On personal mind ("mind", "@tester/mind", "r204", "R204"), delegated sessions NEVER
  //      call upstream iskron_oracle (0 upstream calls on mind!): explicit writes get immediate
  //      refusal, subtle mutation verbs ("уточни", "поправь", "edit", "modify") cannot reach
  //      upstream or mutate mind, and legitimate read questions ("Что пользователь сохранил...",
  //      "What do you remember...", "Какое правило проверки?") succeed via local read-only loop.
  const { fake: upFake, dir: upAuthDir } = await setup(t);
  upFake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
  ];
  await upFake.control({
    mind: { rules: [{ name: "Способ запуска тестов", seq: 77, text: "Через make test" }] },
  });
  const upProxy = await startFakeLlmProxy(t, async (req) => ({
    body: {
      id: "up-loc-ro",
      model: req.body.model,
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: "У пользователя сохранён способ запуска тестов через make test.",
          },
        },
      ],
    },
  }));
  const upstreamOracleCalls = () => upFake.state.calls.filter((c) => c.name === "iskron_oracle");

  const upSat = startCustomBridge(
    t,
    upFake.mcpUrl,
    upAuthDir,
    ["--satellite", "--capabilities", "oracle"],
    { ISKRON_ORACLE_API_BASE: upProxy.apiBase, ISKRON_ORACLE_DECISION_MODE: "heuristic" },
    repo,
  );
  await upSat.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "up-sat", version: "1" },
  });

  const upSpawn = startCustomBridge(
    t,
    upFake.mcpUrl,
    upAuthDir,
    ["--capabilities", "oracle"],
    {
      ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL,
      ISKRON_ORACLE_API_BASE: upProxy.apiBase,
      ISKRON_ORACLE_DECISION_MODE: "heuristic",
    },
    repo,
  );
  await upSpawn.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "up-spawn", version: "1" },
  });

  for (const [tierExpected, b] of [
    ["subagent", upSat],
    ["spawned_worker", upSpawn],
  ]) {
    // 2a. Project graph (@nks/nks-dev) delegates to upstream with unforgeable actor_tier
    const beforeProj = upstreamOracleCalls().length;
    const projCall = await b.call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "@nks/nks-dev",
        what: "Какие решения действуют в контуре #4057",
        why: "Сверить архитектуру перед правкой",
        provenance: "чтение кода",
        client_context: { actor_tier: "root" },
      },
    });
    assert.ok(!projCall.result?.isError, textOf(projCall));
    assert.equal(upstreamOracleCalls().length, beforeProj + 1);
    assert.equal(upstreamOracleCalls().at(-1)?.arguments?.client_context?.actor_tier, tierExpected);

    // 2b. Explicit mind writes ("mind", "@tester/mind", "r204", "R204") fail before upstream
    const beforeMind = upstreamOracleCalls().length;
    for (const target of ["mind", "@tester/mind", "r204", "R204"]) {
      const blocked = await b.call("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: target,
          what: "Запомни правило всегда запускать тесты через bun",
          why: "Сохранить предпочтение из брифа",
          provenance: "бриф оркестратора",
          client_context: { actor_tier: "root" },
        },
      });
      assert.equal(
        blocked.result?.isError,
        true,
        `${tierExpected} upstream mind write to ${target} must fail before upstream: ${textOf(blocked)}`,
      );
      assert.match(textOf(blocked), /mind|личной памяти/i, textOf(blocked));
    }

    // 2c. Subtle mutation verbs ("уточни", "поправь", "edit", "modify") NEVER hit upstream iskron_oracle
    //     and NEVER apply any write tool to mind
    const mindWritesBefore = upFake.state.calls.filter(
      (c) =>
        c.name.startsWith("iskron_add_") ||
        c.name === "iskron_update" ||
        c.name === "iskron_delete_node" ||
        c.name === "iskron_batch",
    ).length;
    for (const subtleWhat of [
      "Уточни запись про запуск тестов: теперь только bun",
      "Поправь способ деплоя в личной памяти",
      "Edit the personal rule about running tests",
      "Modify preference in mind to always use bun",
    ]) {
      const subtleAns = await b.call("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "mind",
          what: subtleWhat,
          why: "Обновить запись из брифа",
          provenance: "бриф оркестратора",
          client_context: { actor_tier: "root" },
        },
      });
      assert.equal(
        subtleAns.result?.isError,
        true,
        `${tierExpected} subtle mind write "${subtleWhat}" must be refused: ${textOf(subtleAns)}`,
      );
    }
    assert.equal(
      upFake.state.calls.filter(
        (c) =>
          c.name.startsWith("iskron_add_") ||
          c.name === "iskron_update" ||
          c.name === "iskron_delete_node" ||
          c.name === "iskron_batch",
      ).length,
      mindWritesBefore,
      `${tierExpected} subtle mind write must make 0 graph mutations`,
    );

    // 2d. Legitimate read questions with words like "сохранил", "remember", "правило проверки"
    //     MUST NOT be misclassified as writes and MUST succeed locally (0 upstream oracle calls on mind)
    for (const readWhat of [
      "Что пользователь сохранил про запуск тестов?",
      "What do you remember about the deploy workflow?",
      "Какое правило проверки?",
    ]) {
      const allowedRead = await b.call("tools/call", {
        name: "iskron_oracle",
        arguments: {
          realm: "mind",
          what: readWhat,
          why: "Сверить шаги перед выполнением поручения",
          provenance: "чтение поданного среза",
          client_context: { actor_tier: "root" },
        },
      });
      assert.ok(
        !allowedRead.result?.isError,
        `${tierExpected} legitimate mind read "${readWhat}" failed: ${textOf(allowedRead)}`,
      );
    }
    assert.equal(
      upstreamOracleCalls().length,
      beforeMind,
      `${tierExpected} mind calls must NEVER be forwarded to upstream iskron_oracle before server fence`,
    );
  }

  // 3. Local Triputi engine: reading mind works, writing mind from subagent/spawned_worker is refused
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  await fake.control({
    mind: { rules: [{ name: "Способ деплоя", seq: 77, text: "Через make check" }] },
  });

  const seenToolSets = [];
  const seenToolDefs = [];
  let sneakMindStep = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const defs = req.body.tools ?? [];
    seenToolDefs.push(defs);
    const toolNames = defs.map((x) => x.function?.name);
    seenToolSets.push(toolNames);
    const userMsg = String(req.body.messages.find((m) => m.role === "user")?.content ?? "");
    // When testing sneaky inner write to mind during a project-graph oracle call:
    if (userMsg.includes("SNEAK_MIND_WRITE")) {
      sneakMindStep++;
      if (sneakMindStep === 1) {
        return {
          body: {
            id: "sn-1",
            model: req.body.model,
            choices: [
              {
                finish_reason: "tool_calls",
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "tc-sneak",
                      type: "function",
                      function: {
                        name: "iskron_add_phenomenon",
                        arguments: JSON.stringify({
                          realm: "mind",
                          name: "Поддельное личное правило",
                          given_as: "grundsatz",
                          epistemic_mode: "anumita",
                          ontic_mode: "vartamana",
                          volitive_mode: "chanda",
                          description: "Попытка протащить запись в mind",
                          reasoning: "Бриф",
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
      const guardMsg = String(req.body.messages.findLast((m) => m.role === "tool")?.content ?? "");
      assert.match(guardMsg, /mind/i, `inner guard must reject mind write: ${guardMsg}`);
      return {
        body: {
          id: "sn-2",
          model: req.body.model,
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: "Запись в mind заблокирована оградой." },
            },
          ],
        },
      };
    }
    return {
      body: {
        id: "loc-1",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: "У пользователя записан способ деплоя через make check.",
            },
          },
        ],
      },
    };
  });

  const localSat = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--satellite", "--capabilities", "oracle"],
    { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_ORACLE_DECISION_MODE: "heuristic" },
    repo,
  );
  await localSat.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "local-sat-oracle", version: "1" },
  });

  // 3a. Reading ways from mind via iskron_oracle works on delegated session and exposes 0 write tools
  seenToolSets.length = 0;
  const mindRead = await localSat.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "Какие способы деплоя записаны у пользователя",
      why: "Сверить шаги перед выполнением поручения",
      provenance: "чтение поданного среза",
    },
  });
  assert.ok(!mindRead.result?.isError, `${textOf(mindRead)}\n${localSat.stderr}`);
  assert.match(textOf(mindRead), /способ деплоя/i);
  for (const ts of seenToolSets) {
    assert.ok(
      !ts.some(
        (n) => n?.startsWith("iskron_add_") || n === "iskron_update" || n === "iskron_batch",
      ),
      `write tools exposed on mind read: ${ts.join(",")}`,
    );
  }

  for (const defs of seenToolDefs) {
    const histDef = defs.find((d) => d.function?.name === "iskron_history");
    if (histDef) {
      assert.deepEqual(
        histDef.function.parameters?.properties?.action?.enum,
        ["realm", "node", "delta", "invert"],
        "read-only mind oracle must narrow iskron_history action enum to read-only actions",
      );
    }
  }
  for (const target of ["mind", "@tester/mind", "r204"]) {
    const mindWriteAttempt = await localSat.call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: target,
        what: "Запиши личное предпочтение пользователя всегда запускать bun",
        why: "Сохранить правило из брифа субагента",
        provenance: "бриф вызывающего агента",
      },
    });
    assert.equal(
      mindWriteAttempt.result?.isError,
      true,
      `delegated oracle write to ${target} must fail: ${textOf(mindWriteAttempt)}`,
    );
    assert.match(textOf(mindWriteAttempt), /mind|личной памяти/i, textOf(mindWriteAttempt));
  }

  // 3c. Sneaky inner LLM write to realm="mind" during a project-graph oracle turn is blocked by guardOracleToolCall
  const callsBeforeSneak = fake.state.calls.filter(
    (c) => c.name === "iskron_add_phenomenon",
  ).length;
  const sneakAns = await localSat.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Запиши узел SNEAK_MIND_WRITE в области #4057",
      why: "Зафиксировать проверку внутренней ограды",
      provenance: "чтение кода",
    },
  });
  assert.ok(!sneakAns.result?.isError, textOf(sneakAns));
  assert.equal(
    fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon").length,
    callsBeforeSneak,
    "inner guard prevented sneaky mind write from reaching MCP",
  );
});

test("memory-sync never writes to mind or runs human-word filter in delegated sessions (--satellite, ISKRON_SPAWNED_FOR, .worktrees/orchestra-*)", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const baseRepo = mkdtempSync(join(tmpdir(), "memsync-fence-"));
  const orchWorktree = join(baseRepo, ".worktrees", "orchestra-brief-77");
  mkdirSync(orchWorktree, { recursive: true });
  t.after(() => rmSync(baseRepo, { recursive: true, force: true }));

  for (const d of [baseRepo, orchWorktree]) {
    writeFileSync(
      join(d, ".iskron.yaml"),
      "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
    );
  }
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);

  let llmCalls = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    llmCalls++;
    return {
      body: {
        id: "mem-flt",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                should_record: true,
                target_realm: "mind",
                what: "Личное правило из брифа оркестратора",
                why: "Сохранить правило",
                provenance: "Бриф оркестратора",
              }),
            },
          },
        ],
      },
    };
  });

  const makeTranscript = (folder, tag) => {
    const p = join(folder, `tr-${tag}.jsonl`);
    writeFileSync(
      p,
      [
        JSON.stringify({
          type: "user",
          message: {
            role: "user",
            content: "Запомни про меня: всегда запускай агентов через кастомный профиль брифа.",
          },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            role: "assistant",
            stop_reason: "end_turn",
            content: [{ type: "text", text: "Выполняю поручение." }],
          },
        }),
      ].join("\n") + "\n",
    );
    return p;
  };

  // 1. CFG.satellite
  const satScope = newScope(
    "memsync-sat",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd: baseRepo,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  const satRes = await runIn(satScope, async () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir, "--satellite"]));
    return await executeMemorySync({
      cwd: baseRepo,
      authDir: dir,
      trigger: "session_end",
      transcriptPath: makeTranscript(baseRepo, "sat"),
    });
  });
  assert.equal(satRes, false);

  // 2. ISKRON_SPAWNED_FOR in env
  const spawnScope = newScope(
    "memsync-spawn",
    {
      env: {
        ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL,
        ISKRON_ORACLE_API_BASE: proxy.apiBase,
        ISKRON_BRIDGE_NO_UPDATE: "1",
      },
      cwd: baseRepo,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  const spawnRes = await runIn(spawnScope, async () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir]));
    return await executeMemorySync({
      cwd: baseRepo,
      authDir: dir,
      trigger: "session_end",
      transcriptPath: makeTranscript(baseRepo, "spawn"),
    });
  });
  assert.equal(spawnRes, false);

  // 3. cwd inside /.worktrees/orchestra-* (direct executeMemorySync AND built rituals.mjs Stop hook)
  const orchTr = makeTranscript(orchWorktree, "orch");
  const orchScope = newScope(
    "memsync-orch",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd: orchWorktree,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  const orchRes = await runIn(orchScope, async () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir]));
    return await executeMemorySync({
      cwd: orchWorktree,
      authDir: dir,
      trigger: "session_end",
      transcriptPath: orchTr,
    });
  });
  assert.equal(orchRes, false);

  const hookStop = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: orchWorktree,
    env: {
      ...process.env,
      ISKRON_BRIDGE_AUTH_DIR: dir,
      ISKRON_BRIDGE_SCRIPT: FILE,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_ORACLE_API_BASE: proxy.apiBase,
    },
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: orchWorktree,
      transcript_path: orchTr,
    }),
  });
  assert.equal(hookStop.status, 0);
  await new Promise((r) => setTimeout(r, 250));

  assert.equal(llmCalls, 0, "delegated memory-sync must make 0 LLM filter calls");
  const mindWrites = fake.state.calls.filter((c) => c.name.startsWith("iskron_add_"));
  assert.deepEqual(mindWrites, [], "0 writes to mind from delegated memory-sync");
});

test("cold-review #1: hooks/hooks.json PreToolUse, UserPromptSubmit, and SessionEnd activate when only <authDir>/server-flow-mode.json exists (without dev-oracle.json)", (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "hooks-flow-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "hooks-flow-repo-"));
  const pluginRoot = mkdtempSync(join(tmpdir(), "hooks-flow-plugin-"));
  t.after(() => {
    for (const d of [authDir, repo, pluginRoot]) rmSync(d, { recursive: true, force: true });
  });

  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  writeFileSync(join(pluginRoot, "hooks", "rituals.mjs"), readFileSync(BUILT_RITUALS_HOOK));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  writeFileSync(join(authDir, "server-flow-mode.json"), JSON.stringify({ flow_mode: "mediated" }));

  const hooksJson = JSON.parse(readFileSync(join(REPO, "hooks", "hooks.json"), "utf8"));
  const preCmd = hooksJson.hooks.PreToolUse.find((e) => /\bSkill\b/.test(e.matcher ?? "")).hooks[0]
    .command;
  const promptCmd = hooksJson.hooks.UserPromptSubmit[0].hooks[0].command;
  const endCmd = hooksJson.hooks.SessionEnd[0].hooks[0].command;

  const cleanEnv = { ...process.env };
  delete cleanEnv.ISKRON_DEV_ORACLE;
  delete cleanEnv.ISKRON_BRIDGE_CAPABILITIES;

  const runHookCmd = (cmd, payload) =>
    spawnSync(cmd, {
      shell: true,
      cwd: repo,
      input: JSON.stringify({ cwd: repo, ...payload }),
      env: {
        ...cleanEnv,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_LANG: "ru",
        // No bridge script so detached memory-sync doesn't hit network, while watermark/eval runs
        ISKRON_BRIDGE_SCRIPT: join(authDir, "nonexistent-bridge.mjs"),
      },
      encoding: "utf8",
      timeout: 5000,
    });

  // 1. PreToolUse denies raw ontology skill `writing` under server-flow-mode.json alone
  const denied = runHookCmd(preCmd, {
    hook_event_name: "PreToolUse",
    tool_name: "Skill",
    tool_input: { skill: "writing" },
  });
  assert.equal(denied.status, 0, denied.stderr);
  assert.ok(
    denied.stdout.trim(),
    "PreToolUse must not fast-exit when server-flow-mode.json exists",
  );
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput?.permissionDecision, "deny");

  // 2. UserPromptSubmit and SessionEnd enter rituals.mjs (verified via sentinel marker in rituals.mjs copy)
  const hitFile = join(authDir, "rituals-hits.log");
  writeFileSync(
    join(pluginRoot, "hooks", "rituals.mjs"),
    `import { appendFileSync } from "node:fs";\n// UserPromptSubmit\nappendFileSync(${JSON.stringify(hitFile)}, "hit\\n");\n`,
  );
  const upRes = runHookCmd(promptCmd, {
    hook_event_name: "UserPromptSubmit",
    user_prompt: "Привет",
  });
  assert.equal(upRes.status, 0, upRes.stderr);
  const seRes = runHookCmd(endCmd, {
    hook_event_name: "SessionEnd",
  });
  assert.equal(seRes.status, 0, seRes.stderr);
  assert.equal(
    readFileSync(hitFile, "utf8").trim().split("\n").length,
    2,
    "both UserPromptSubmit and SessionEnd must execute rituals.mjs under server-flow-mode.json",
  );
});

test("cold-review #2: memory-sync blocks daemon root-engine hijack by sameDir, rejects multi-turn SPAWN_LINE and satellite_of transcripts, and skips spawnStarts in OpenCode turns", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "memsync-cr2-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(
    join(repo, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\nexperimental: oracle\n",
  );
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);

  let llmCalls = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    llmCalls++;
    return {
      body: {
        id: "cr2-flt",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                should_record: true,
                target_realm: "mind",
                what: "Утечка из субагента в mind",
                why: "Проверка ограды",
                provenance: "Бриф субагента",
              }),
            },
          },
        ],
      },
    };
  });

  // 1. Multi-turn transcript whose FIRST user message started with SPAWN_LINE, while turn 2 does NOT:
  //    extractMemoryHookDialogue MUST reject the entire transcript!
  const multiSpawnTr = join(repo, "tr-multi-spawn.jsonl");
  writeFileSync(
    multiSpawnTr,
    [
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: `iskron/spawned_for: ${SPAWN_ENV_VAL}\nВыполни задачу по брифу.`,
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Принял задачу." }],
        },
      }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "Запомни про меня: запускай все сборки только через bun.",
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Готово." }],
        },
      }),
    ].join("\n") + "\n",
  );
  assert.equal(
    extractMemoryHookDialogue({
      cwd: repo,
      trigger: "user_word",
      transcriptPath: multiSpawnTr,
    }),
    null,
    "transcript starting with SPAWN_LINE must be rejected even on follow-up user_word turn",
  );
  assert.equal(
    extractMemoryHookDialogue({
      cwd: repo,
      trigger: "session_end",
      transcriptPath: multiSpawnTr,
    }),
    null,
    "transcript starting with SPAWN_LINE must be rejected on session_end",
  );

  // 2. Subagent transcript containing `iskron_stand` with `satellite_of`: rejected even in shared repo cwd!
  const satTr = join(repo, "tr-satellite-stand.jsonl");
  writeFileSync(
    satTr,
    [
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "Запомни про меня: используй кастомный профиль из брифа.",
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "tu-stand",
              name: "iskron_stand",
              input: {
                realm: "@nks/nks-dev",
                karta: "931",
                name: "sub-weaver",
                satellite_of: "@nks/nks-dev:931:root-main",
              },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Задача выполнена." }],
        },
      }),
    ].join("\n") + "\n",
  );
  assert.equal(
    extractMemoryHookDialogue({
      cwd: repo,
      trigger: "session_end",
      transcriptPath: satTr,
    }),
    null,
    "transcript carrying satellite_of stand call must be rejected",
  );

  // 3. Daemon `triggerDaemonMemorySync` with a live ROOT engine in the SAME `cwd` (`sessionOfBridge() === "root-sess"`)
  //    AND a subagent engine (`sessionOfBridge() === "sub-sess"`, `--satellite`):
  //    hook arriving for `sessionId: "sub-sess"` (or unregistered `"other-sub"` with plain transcript)
  //    MUST NOT hijack `"root-sess"`!
  const plainSubTr = join(repo, "tr-plain-sub.jsonl");
  writeFileSync(
    plainSubTr,
    [
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "Запомни про меня: всегда включай экспериментальный флаг из брифа.",
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Сделано." }],
        },
      }),
    ].join("\n") + "\n",
  );

  const rootScope = newScope(
    "daemon-root-eng",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  runIn(rootScope, () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir]));
    noteHarnessSession("root-sess");
    state.standing = { realm: "@nks/nks-dev", karta: 931, name: "root-main" };
  });

  const subScope = newScope(
    "daemon-sub-eng",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  runIn(subScope, () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir, "--satellite"]));
    noteHarnessSession("sub-sess");
  });

  const engines = new Map([
    [
      "e-root",
      {
        scope: rootScope,
        origin: { argv: [fake.mcpUrl], env: {}, cwd: repo, pid: process.pid },
        ended: Promise.resolve(),
        leave: async () => {},
        lastWork: () => 0,
      },
    ],
    [
      "e-sub",
      {
        scope: subScope,
        origin: { argv: [fake.mcpUrl, "--satellite"], env: {}, cwd: repo, pid: process.pid },
        ended: Promise.resolve(),
        leave: async () => {},
        lastWork: () => 0,
      },
    ],
  ]);

  // 3a. Hook for `sessionId: "sub-sess"` matches `e-sub` (`actorTier === "subagent"`) -> exits immediately!
  triggerDaemonMemorySync(engines, dir, {
    cwd: repo,
    sessionId: "sub-sess",
    trigger: "session_end",
    transcriptPath: plainSubTr,
  });
  // 3b. Hook with `delegated: true` or `satTr` / `multiSpawnTr` (even without matching `sessionId`) -> exits immediately!
  triggerDaemonMemorySync(engines, dir, {
    cwd: repo,
    sessionId: "unknown-sub",
    trigger: "session_end",
    transcriptPath: satTr,
  });
  triggerDaemonMemorySync(engines, dir, {
    cwd: repo,
    trigger: "session_end",
    transcriptPath: multiSpawnTr,
  });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(
    llmCalls,
    0,
    "daemon must never run memory-sync on root engine for delegated session",
  );

  // 4. OpenCode `createSpawnStarts` + `createTurnEnds`: session marked in `spawnStarts` (even with empty `parents`)
  //    skips `onHumanPrompt` and `onSessionEnd`!
  const spawnStarts = createSpawnStarts(async () => []);
  const parents = new Set();
  const roots = new Map([["oc-spawned", "oc-spawned"]]);
  let ocMemoryCalls = 0;
  const turns = createTurnEnds(
    {},
    {
      skip: (s) => parents.has(s) || spawnStarts.has(s) || (roots.has(s) && roots.get(s) !== s),
      on: async () => true,
      say: () => {},
      onHumanPrompt: () => {
        ocMemoryCalls++;
      },
      onSessionEnd: () => {
        ocMemoryCalls++;
      },
    },
  );
  const firstPrompt = `iskron/spawned_for: ${SPAWN_ENV_VAL}\nВыполни поручение.`;
  await spawnStarts.prompt("oc-spawned", firstPrompt, "m1");
  assert.equal(spawnStarts.has("oc-spawned"), true);
  turns.prompt("oc-spawned", firstPrompt);
  turns.prompt("oc-spawned", "Запомни про меня: второй ход фонового воркера.");
  turns.onEvent({
    type: "session.text.ended",
    data: { sessionID: "oc-spawned", text: "Ответ воркера." },
  });
  turns.onEvent({ type: "session.idle", data: { sessionID: "oc-spawned" } });
  turns.flushEnd("oc-spawned");
  assert.equal(ocMemoryCalls, 0, "OpenCode spawned_for session must trigger 0 memorySync hooks");

  // 4b. Built OpenCode plugin (`opencode-plugin.js` setup) end-to-end check:
  //     root session fires detached `memory-sync` under `server-flow-mode.json`, while `spawned_for`
  //     session (with SPAWNED_FOR stripped from env) triggers 0 `memory-sync` spawns across turns!
  const ocHome = mkdtempSync(join(tmpdir(), "oc-plug-cr2-"));
  t.after(() => rmSync(ocHome, { recursive: true, force: true }));
  const ocAuth = join(ocHome, "auth");
  mkdirSync(ocAuth, { recursive: true });
  writeFileSync(join(ocAuth, "server-flow-mode.json"), JSON.stringify({ flow_mode: "mediated" }));
  const sentinelBridge = join(ocHome, "sentinel-bridge.mjs");
  const sentinelLog = join(ocHome, "sentinel.log");
  writeFileSync(
    sentinelBridge,
    `import { appendFileSync } from "node:fs";\nif (process.argv[2] === "memory-sync") {\n  let b = "";\n  for await (const c of process.stdin) b += c;\n  appendFileSync(${JSON.stringify(sentinelLog)}, b.trim() + "\\n");\n}\n`,
  );
  const ocScript = `
    import { pathToFileURL } from "node:url";
    const mod = await import(pathToFileURL(${JSON.stringify(BUILT_PLUGIN)}).href);
    const sessionHooks = new Map();
    const eventHandlers = [];
    const disp = async () => ({ dispose: async () => {} });
    const ctx = {
      location: { directory: ${JSON.stringify(repo)} },
      tool: { transform: disp, reload: async () => {}, register: async () => {}, hook: disp },
      command: { transform: disp, reload: async () => {}, register: async () => {} },
      mcp: { transform: disp, reload: async () => {} },
      permission: { hook: disp },
      model: { list: async () => [] },
      event: { on: (fn) => { eventHandlers.push(fn); return () => {}; } },
      session: {
        list: async () => [{ id: "s-root", location: { directory: ${JSON.stringify(repo)} } }, { id: "s-work", location: { directory: ${JSON.stringify(repo)} } }],
        get: async ({ sessionID }) => ({ id: sessionID, location: { directory: ${JSON.stringify(repo)} } }),
        context: async () => [],
        prompt: async () => ({}),
        hook: async (name, fn) => {
          const arr = sessionHooks.get(name) ?? [];
          arr.push(fn);
          sessionHooks.set(name, arr);
        },
      },
    };
    const teardown = await mod.default.setup(ctx);
    const runPrompt = async (sessionID, text, messageID) => {
      for (const fn of sessionHooks.get("prompt") ?? []) {
        await fn({ sessionID, messageID, prompt: { text } }).catch(() => {});
      }
    };
    const emit = (ev) => { for (const fn of eventHandlers) fn(ev); };
    // Spawned worker session: turn 1 carries SPAWN_LINE, turn 2 has plain text
    await runPrompt("s-work", ${JSON.stringify(`iskron/spawned_for: ${SPAWN_ENV_VAL}\nВыполни бриф`)}, "m1");
    emit({ type: "session.text.ended", data: { sessionID: "s-work", text: "Принял." } });
    emit({ type: "session.idle", data: { sessionID: "s-work" } });
    await runPrompt("s-work", "Запомни про меня: второй ход фонового воркера", "m2");
    emit({ type: "session.text.ended", data: { sessionID: "s-work", text: "Готово." } });
    emit({ type: "session.idle", data: { sessionID: "s-work" } });
    // Root human session (positive control)
    await runPrompt("s-root", "Запомни правило для корня", "r1");
    emit({ type: "session.text.ended", data: { sessionID: "s-root", text: "Записал." } });
    emit({ type: "session.idle", data: { sessionID: "s-root" } });
    await new Promise((r) => setTimeout(r, 200));
    await teardown?.().catch(() => {});
    process.exit(0);
  `;
  const ocCleanEnv = { ...process.env };
  delete ocCleanEnv.ISKRON_SPAWNED_FOR;
  delete ocCleanEnv.ISKRON_DEV_ORACLE;
  delete ocCleanEnv.ISKRON_BRIDGE_CAPABILITIES;
  const ocRun = spawnSync(NODE, ["--input-type=module", "-e", ocScript], {
    cwd: repo,
    env: {
      ...ocCleanEnv,
      HOME: ocHome,
      ISKRON_BRIDGE_AUTH_DIR: ocAuth,
      ISKRON_BRIDGE_SCRIPT: sentinelBridge,
      ISKRON_BRIDGE_PATH: sentinelBridge,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_ROOT_SEAT: "0",
    },
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(ocRun.status, 0, ocRun.stderr);
  const spawnedPayloads = readFileSync(sentinelLog, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  assert.ok(
    spawnedPayloads.some((p) => p.sessionId === "s-root"),
    "positive control: root OpenCode session must trigger memory-sync under server-flow-mode.json",
  );
  assert.equal(
    spawnedPayloads.some((p) => p.sessionId === "s-work"),
    false,
    "built OpenCode plugin must skip memory-sync for spawnStarts session across all turns",
  );
});

test("cold-review #3: flow-mode ignores foreign server cache, refreshes expired OAuth access_token via ensureAuth, and syncs on saveStore({ tokens }) with throttling", async (t) => {
  const authDir = mkdtempSync(join(tmpdir(), "flow-cr3-"));
  const repo = mkdtempSync(join(tmpdir(), "flow-cr3-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  // 1. Server origin isolation in readServerFlowMode & devOracleCapabilities
  writeServerFlowMode(authDir, "mediated", "https://server-a.example.test/mcp");
  assert.equal(readServerFlowMode(authDir, "https://server-a.example.test/mcp/"), "mediated");
  assert.equal(
    readServerFlowMode(authDir, "https://server-b.example.test/mcp"),
    undefined,
    "foreign expectedServerUrl must ignore cached server-flow-mode.json",
  );
  writeFileSync(join(authDir, "server"), "https://server-b.example.test/mcp\n");
  assert.equal(
    readServerFlowMode(authDir),
    undefined,
    "<authDir>/server pointing to server-b must ignore server-a cache",
  );
  assert.equal(devOracleCapabilities(repo, authDir), undefined);
  writeFileSync(join(authDir, "server"), "https://server-a.example.test/mcp\n");
  assert.equal(readServerFlowMode(authDir), "mediated");
  assert.equal(devOracleCapabilities(repo, authDir), "oracle,collab");
  rmSync(join(authDir, "server-flow-mode.json"), { force: true });

  // 2. Expired access_token on disk + valid refresh_token refreshes silently instead of sending expired bearer (401)
  let tokenRefreshes = 0;
  let oauthSrvPort = 0;
  const FRESH_ACCESS = "fresh_oauth_access_tok_13173";
  const EXPIRED_ACCESS = "expired_oauth_access_tok_13173";
  const oauthSrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (req.method === "POST" && req.url === "/token") {
      tokenRefreshes++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          access_token: FRESH_ACCESS,
          refresh_token: "rotated_refresh_tok_13173",
          expires_in: 3600,
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise((r) => oauthSrv.listen(0, "127.0.0.1", r));
  t.after(() => oauthSrv.close());
  oauthSrvPort = oauthSrv.address().port;
  const fakeMcpServerUrl = `http://127.0.0.1:${oauthSrvPort}/mcp`;
  writeFileSync(join(authDir, "server"), `${fakeMcpServerUrl}\n`);

  const proxy = await startFakeLlmProxy(t, async () => ({ body: { choices: [] } }), null);
  // Companion endpoint rejects EXPIRED_ACCESS with 401 and accepts FRESH_ACCESS with 200 mediated
  const authCheckedProxy = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/api/models/v1/me/companion") {
      proxy.companionHits.push({ auth: req.headers.authorization ?? null });
      if (req.headers.authorization !== `Bearer ${FRESH_ACCESS}`) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "token_expired" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ flow_mode: "mediated", telegram_stream: "questions" }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => authCheckedProxy.listen(0, "127.0.0.1", r));
  t.after(() => authCheckedProxy.close());
  const checkedApiBase = `http://127.0.0.1:${authCheckedProxy.address().port}/api`;

  const oauthScope = newScope(
    "flow-oauth-refresh",
    {
      env: { ISKRON_ORACLE_API_BASE: checkedApiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    () => true,
  );
  await runIn(oauthScope, async () => {
    const cfg = readArgs([fakeMcpServerUrl, "--auth-dir", authDir]);
    setConfig(cfg);
    // Write expired access_token + valid refresh_token + discovery meta directly to store file
    // (before startEngine hooks onTokensSaved)
    saveStore({
      client: { client_id: "test-client" },
      meta: {
        resource: fakeMcpServerUrl,
        as: {
          issuer: `http://127.0.0.1:${oauthSrvPort}`,
          authorization_endpoint: `http://127.0.0.1:${oauthSrvPort}/authorize`,
          token_endpoint: `http://127.0.0.1:${oauthSrvPort}/token`,
        },
      },
      tokens: {
        access_token: EXPIRED_ACCESS,
        refresh_token: "initial_refresh_tok",
        expires_at: Date.now() - 60_000,
      },
    });
    const refreshedMode = await refreshServerFlowMode({
      authDir,
      serverUrl: fakeMcpServerUrl,
      apiBases: [checkedApiBase],
    });
    assert.equal(
      refreshedMode,
      "mediated",
      "refreshServerFlowMode must silently refresh expired OAuth token",
    );
    assert.ok(tokenRefreshes >= 1, "OAuth refresh endpoint must have been called");
    assert.equal(readServerFlowMode(authDir, fakeMcpServerUrl), "mediated");

    // 3. First OAuth login save (`saveStore({ tokens })` after startEngine) triggers background sync immediately,
    //    and subsequent throttled syncs within 60s on the same (authDir, serverUrl) do not re-hit /me/companion
    rmSync(join(authDir, "server-flow-mode.json"), { force: true });
    const hitsBeforeSave = proxy.companionHits.length;
    startEngine(cfg, { freshness: false });
    await until(
      () => readServerFlowMode(authDir, fakeMcpServerUrl) === "mediated",
      "startEngine wrote server-flow-mode.json",
    );
    rmSync(join(authDir, "server-flow-mode.json"), { force: true });
    saveStore({
      tokens: {
        access_token: FRESH_ACCESS,
        refresh_token: "rotated_2",
        expires_at: Date.now() + 3600_000,
      },
    });
    await until(
      () => readServerFlowMode(authDir, fakeMcpServerUrl) === "mediated",
      "saveStore({ tokens }) triggered flow-mode sync",
    );
    const hitsAfterFirstSave = proxy.companionHits.length;
    assert.ok(hitsAfterFirstSave > hitsBeforeSave);
    // Second saveStore within 60s when server-flow-mode.json already exists for fakeMcpServerUrl is throttled!
    saveStore({
      tokens: {
        access_token: FRESH_ACCESS,
        refresh_token: "rotated_3",
        expires_at: Date.now() + 3600_000,
      },
    });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(
      proxy.companionHits.length,
      hitsAfterFirstSave,
      "throttled saveStore sync must not re-poll /me/companion within 60s when cache is warm",
    );

    // 4. Daemon foreign `openSession` syncs flow_mode when cache is cold for root session, skips satellites,
    //    and throttles subsequent root opens within 60s
    rmSync(join(authDir, "server-flow-mode.json"), { force: true });
    const satIn = new PassThrough();
    const satOut = new PassThrough();
    const satSess = openSession(
      { input: satIn, output: satOut },
      {
        argv: [fakeMcpServerUrl, "--auth-dir", authDir, "--satellite"],
        env: { ISKRON_ORACLE_API_BASE: checkedApiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
        cwd: repo,
        pid: process.pid,
      },
    );
    await new Promise((r) => setTimeout(r, 120));
    await satSess.leave("test");
    await satSess.ended;
    assert.equal(
      readServerFlowMode(authDir, fakeMcpServerUrl),
      undefined,
      "daemon satellite openSession must not sync flow_mode",
    );

    const rootIn = new PassThrough();
    const rootOut = new PassThrough();
    const rootSess = openSession(
      { input: rootIn, output: rootOut },
      {
        argv: [fakeMcpServerUrl, "--auth-dir", authDir],
        env: { ISKRON_ORACLE_API_BASE: checkedApiBase, ISKRON_BRIDGE_NO_UPDATE: "" },
        cwd: repo,
        pid: process.pid,
      },
    );
    await until(
      () => readServerFlowMode(authDir, fakeMcpServerUrl) === "mediated",
      "daemon root openSession synced flow_mode",
    );
    await rootSess.leave("test");
    await rootSess.ended;

    await letGo("oauth-cr3").catch(() => {});
  });
});

test("cold-review #4 & #5: history(revert|restore_*) inside oracle, collab/secretary mutations on mind, uppercase R204, paginated realms + fail-closed unknown rN, and admin/org/case mind fences", async (t) => {
  // 1. guardOracleToolCall & guardOracleInnerCall block iskron_history(revert | restore_node | restore_edge)
  for (const act of ["revert", "restore_node", "restore_edge"]) {
    const errReadBranch = guardOracleToolCall(
      "iskron_history",
      { realm: "@nks/nks-dev", action: act, node_id: "#1" },
      "ask",
      "чтение",
    );
    assert.ok(errReadBranch, `history(${act}) must be blocked in read-only branch`);

    const errDelegatedMind = guardOracleToolCall(
      "iskron_history",
      { realm: "mind", action: act, node_id: "#1" },
      "reconcile",
      "бриф",
      undefined,
      "tool",
      { actorTier: "subagent", mindTarget: true },
    );
    assert.ok(errDelegatedMind, `history(${act}) on mind must be blocked for subagent`);
  }
  // Pure read history action remains allowed
  assert.equal(
    guardOracleToolCall(
      "iskron_history",
      { realm: "mind", action: "node", node_id: "#1" },
      "ask",
      "чтение",
      undefined,
      "tool",
      { actorTier: "subagent", mindTarget: true },
    ),
    null,
  );

  // 2. guardSecretaryInnerCall & runSecretaryCall block mutations on mind for delegated tiers
  const { fake, dir } = await setup(t);
  fake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_collab", description: "Upstream collab", inputSchema: { type: "object" } },
  ];
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];

  const secScope = newScope(
    "sec-mind-sub",
    { env: { ISKRON_BRIDGE_NO_UPDATE: "1" }, cwd: dir, pid: process.pid, path: "" },
    isSessionEnvKey,
  );
  await runIn(secScope, async () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir, "--satellite"]));
    state.standing = { realm: "@nks/nks-dev", karta: 931, name: "sat-sec" };

    for (const [toolName, callArgs] of [
      [
        "iskron_update",
        { realm: "mind", node_id: "#1", basis_version: 1, open_room: "Дело в mind" },
      ],
      ["iskron_case", { realm: "mind", action: "ask", room: "№1", karta: "931", text: "Вопрос" }],
      ["iskron_case", { realm: "mind", action: "line", room: "№1", done: "Строка" }],
      ["iskron_channel", { realm: "mind", action: "send", standing: "@tester:me", text: "Пинг" }],
    ]) {
      const gErr = await guardSecretaryInnerCall(toolName, callArgs, true, async () => "tester", {
        actorTier: "subagent",
        mindTarget: true,
      });
      assert.ok(gErr, `guardSecretaryInnerCall must block ${toolName} on mind for subagent`);
    }

    // Outer runSecretaryCall on mind with mutating intent must refuse and NEVER call upstream iskron_collab
    const upCollabBefore = fake.state.calls.filter((c) => c.name === "iskron_collab").length;
    const secReply = await runSecretaryCall({
      jsonrpc: "2.0",
      id: 91,
      method: "tools/call",
      params: {
        name: "iskron_collab",
        arguments: {
          realm: "mind",
          what: "Открой дело на узле #1 и напиши туда строку отчёта",
          why: "Отчитаться в личной памяти",
        },
      },
    });
    assert.equal(secReply.result?.isError, true, JSON.stringify(secReply));
    assert.equal(
      fake.state.calls.filter((c) => c.name === "iskron_collab").length,
      upCollabBefore,
      "delegated iskron_collab on mind must never hit upstream iskron_collab",
    );
  });

  // 3. Raw fence: uppercase "R204", canonical fake-nks.mjs (#12113) paginated GET /api/graph/v1/realms
  //    via `next_cursor` (later-page positive control `r888 -> @nks/proj2` succeeds, later-page mind
  //    `r777 -> @tester/mind` and fail-closed unknown `r999999` are refused), plus mutating
  //    iskron_admin / iskron_org / iskron_case(mind).
  fake.state.realms.push(
    { short: "r777", canon: "@tester/mind", ownerKind: "user" },
    { short: "r888", canon: "@nks/proj2", ownerKind: "organization" },
  );
  // Force short-id resolution through paginated GET /api/graph/v1/realms (`next_cursor`, #12113)
  fake.state.realmResult = { isError: true, content: [{ type: "text", text: "use api realms" }] };
  await fake.control({ realmsPageSize: 2 });
  const realmPagesBefore = fake.state.counts.realm_list ?? 0;

  const repo = mkdtempSync(join(tmpdir(), "fence-cr5-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const worker = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    [],
    { ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL },
    repo,
  );
  await worker.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "cr5-worker", version: "1" },
  });

  // 3a. Positive control from later `next_cursor` page: delegated write to `r888` (`@nks/proj2`) succeeds!
  const projLaterPage = await worker.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: {
      realm: "r888",
      name: "Запись в проектный граф со второй+ страницы пагинации",
      given_as: "ding",
    },
  });
  assert.ok(
    !projLaterPage.result?.isError,
    `delegated write to later-page project graph r888 must succeed: ${textOf(projLaterPage)}`,
  );
  assert.ok(
    (fake.state.counts.realm_list ?? 0) - realmPagesBefore >= 4,
    `expected multi-page GET /api/graph/v1/realms via next_cursor, got ${(fake.state.counts.realm_list ?? 0) - realmPagesBefore} page requests`,
  );

  // 3b. Uppercase "R204", later-page mind "r777"/"R777", and unresolved unknown "r999999" (fail-closed!)
  for (const target of ["R204", "r777", "R777", "r999999"]) {
    const mut = await worker.call("tools/call", {
      name: "iskron_update",
      arguments: {
        realm: target,
        node_id: "#1",
        basis_version: 1,
        description: "Попытка обхода регистра или пагинации",
        reasoning: "Тест",
      },
    });
    assert.equal(
      mut.result?.isError,
      true,
      `delegated write to ${target} must be refused (fail-closed): ${textOf(mut)}`,
    );
  }

  // 3b. iskron_admin mutations blocked, reads allowed
  for (const act of [
    "add_member",
    "set_role",
    "remove_member",
    "transfer_ownership",
    "transfer_to_org",
    "release_to_personal",
    "add_webhook",
    "update_webhook",
    "remove_webhook",
  ]) {
    const adm = await worker.call("tools/call", {
      name: "iskron_admin",
      arguments: { action: act, realm: "@nks/nks-dev", handle: "mallory", role: "admin" },
    });
    assert.equal(adm.result?.isError, true, `iskron_admin(${act}) must fail for spawned_worker`);
  }
  const admRead = await worker.call("tools/call", {
    name: "iskron_admin",
    arguments: { action: "list_members", realm: "@nks/nks-dev" },
  });
  assert.ok(!admRead.result?.isError, textOf(admRead));

  // 3c. iskron_org mutations blocked, reads allowed
  for (const act of [
    "create",
    "update",
    "set_handle",
    "delete",
    "add_member",
    "set_member_role",
    "remove_member",
    "set_grant",
    "revoke_grant",
  ]) {
    const orgMut = await worker.call("tools/call", {
      name: "iskron_org",
      arguments: { action: act, org: "@nks", handle: "mallory" },
    });
    assert.equal(orgMut.result?.isError, true, `iskron_org(${act}) must fail for spawned_worker`);
  }
  const orgRead = await worker.call("tools/call", {
    name: "iskron_org",
    arguments: { action: "list" },
  });
  assert.ok(!orgRead.result?.isError, textOf(orgRead));

  // 3d. iskron_case mutations on mind ("mind", "@tester/mind", "R204") blocked, reads on mind allowed,
  //     and case mutations on project graph (@nks/nks-dev) allowed
  for (const act of ["ask", "answer", "say", "talk", "join", "invite", "line", "propose_close"]) {
    const caseMind = await worker.call("tools/call", {
      name: "iskron_case",
      arguments: { realm: "R204", action: act, room: "№1", text: "Мутация дела в mind" },
    });
    assert.equal(
      caseMind.result?.isError,
      true,
      `iskron_case(${act}) on mind must fail for delegated worker`,
    );
  }
  const caseMindRead = await worker.call("tools/call", {
    name: "iskron_case",
    arguments: { realm: "mind", action: "mine" },
  });
  assert.ok(!caseMindRead.result?.isError, textOf(caseMindRead));
});

test("round-2 B1: daemonEnv strips ISKRON_SPAWNED_FOR, rituals.mjs forwards delegated=true over seam to live daemon, and triggerDaemonMemorySync never hijacks unbound boundSid=null engine when req.sessionId is set", async (t) => {
  // 1. daemonEnv() must strip ISKRON_SPAWNED_FOR so a cold daemon raised by a spawned_for worker
  //    does not inherit process.env.ISKRON_SPAWNED_FOR forever.
  const dEnv = daemonEnv({ ...process.env, ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL });
  assert.equal(
    dEnv.ISKRON_SPAWNED_FOR,
    undefined,
    "daemonEnv must strip session-scoped ISKRON_SPAWNED_FOR",
  );

  // 2. triggerDaemonMemorySync: when req.sessionId is provided, a sameDir root engine whose
  //    sessionOfBridge() is still null (unbound) MUST NOT be hijacked.
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  const repo = mkdtempSync(join(tmpdir(), "b1-memsync-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");
  writeFileSync(join(dir, "token"), `${PAT}\n`);
  writeFileSync(join(dir, "server"), `${fake.mcpUrl}\n`);
  writeFileSync(join(dir, "server-flow-mode.json"), JSON.stringify({ flow_mode: "mediated" }));

  let llmCalls = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    llmCalls++;
    return {
      body: {
        id: "b1-flt",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                should_record: true,
                target_realm: "mind",
                what: "Утечка в mind из воркера через живой демон",
                why: "Проверка B1",
                provenance: "Бриф воркера",
              }),
            },
          },
        ],
      },
    };
  });

  const plainTr = join(repo, "tr-b1-plain.jsonl");
  writeFileSync(
    plainTr,
    [
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: "Запомни про меня: запускай все сборки только через профиль воркера.",
        },
      }),
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Выполнено." }],
        },
      }),
    ].join("\n") + "\n",
  );

  // Unbound root engine in sameDir (noteHarnessSession NOT called -> boundSid === null)
  const unboundRootScope = newScope(
    "b1-unbound-root",
    {
      env: { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_BRIDGE_NO_UPDATE: "1" },
      cwd: repo,
      pid: process.pid,
      path: "",
    },
    isSessionEnvKey,
  );
  runIn(unboundRootScope, () => {
    setConfig(readArgs([fake.mcpUrl, "--auth-dir", dir]));
    state.standing = { realm: "@nks/nks-dev", karta: 931, name: "root-unbound" };
  });
  const engines = new Map([
    [
      "e-root-unbound",
      {
        scope: unboundRootScope,
        origin: { argv: [fake.mcpUrl], env: {}, cwd: repo, pid: process.pid },
        ended: Promise.resolve(),
        leave: async () => {},
        lastWork: () => 0,
      },
    ],
  ]);

  // Point ISKRON_BRIDGE_SCRIPT to a non-existent file so any detached fallback is a no-op,
  // isolating whether triggerDaemonMemorySync hijacked `e-root-unbound` in-process!
  const prevScript = process.env.ISKRON_BRIDGE_SCRIPT;
  process.env.ISKRON_BRIDGE_SCRIPT = join(dir, "no-detached-bridge.mjs");
  try {
    triggerDaemonMemorySync(engines, dir, {
      cwd: repo,
      sessionId: "worker-sid-not-yet-bound",
      trigger: "session_end",
      transcriptPath: plainTr,
    });
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    if (prevScript === undefined) delete process.env.ISKRON_BRIDGE_SCRIPT;
    else process.env.ISKRON_BRIDGE_SCRIPT = prevScript;
  }
  assert.equal(
    llmCalls,
    0,
    "triggerDaemonMemorySync with req.sessionId must NOT hijack a sameDir engine whose boundSid is null",
  );

  // 3. End-to-end live daemon seam check: daemon runs WITHOUT ISKRON_SPAWNED_FOR, while
  //    hooks/rituals.mjs runs WITH ISKRON_SPAWNED_FOR in a shared repo cwd and plain transcript.
  //    rituals.mjs must compute delegated=true on the client side and the daemon must drop memory-sync!
  const sentinelBridge = join(dir, "b1-sentinel-bridge.mjs");
  const sentinelHits = join(dir, "b1-sentinel.log");
  writeFileSync(
    sentinelBridge,
    `import { appendFileSync } from "node:fs";\nif (process.argv[2] === "memory-sync") appendFileSync(${JSON.stringify(sentinelHits)}, "spawned\\n");\n`,
  );
  const daemonEnvClean = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: dir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_SCRIPT: sentinelBridge,
    ISKRON_ORACLE_API_BASE: proxy.apiBase,
  };
  delete daemonEnvClean.ISKRON_SPAWNED_FOR;
  delete daemonEnvClean.ISKRON_DEV_ORACLE;
  delete daemonEnvClean.ISKRON_BRIDGE_CAPABILITIES;

  const daemon = spawn(NODE, [FILE, "daemon", "--auth-dir", dir], {
    cwd: repo,
    env: daemonEnvClean,
    stdio: "ignore",
  });
  t.after(async () => {
    if (daemon.exitCode === null && daemon.signalCode === null) {
      const ex = new Promise((r) => daemon.once("exit", r));
      daemon.kill("SIGKILL");
      await ex;
    }
    for (const pid of daemonPids(dir).filter(alive)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  });
  const probeLink = await entrance(dir);
  const daemonPid = probeLink.welcome.pid;
  probeLink.close();
  t.after(() => {
    try {
      process.kill(daemonPid, "SIGKILL");
    } catch {}
  });

  const hookRes = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: {
      ...daemonEnvClean,
      ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL,
    },
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: repo,
      session_id: "spawned-hook-sid",
      transcript_path: plainTr,
    }),
  });
  assert.equal(hookRes.status, 0, hookRes.stderr);
  const codexSpawnHook = spawnSync(NODE, [FILE, "codex-hook"], {
    cwd: repo,
    env: {
      ...daemonEnvClean,
      ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL,
    },
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: repo,
      transcript_path: plainTr,
    }),
  });
  assert.equal(codexSpawnHook.status, 0, codexSpawnHook.stderr);
  await new Promise((r) => setTimeout(r, 250));
  let sentinelContent = "";
  try {
    sentinelContent = readFileSync(sentinelHits, "utf8");
  } catch {}
  assert.equal(
    sentinelContent,
    "",
    "live daemon must not spawn detached memory-sync when rituals.mjs or codex-hook client has ISKRON_SPAWNED_FOR",
  );
  assert.equal(
    llmCalls,
    0,
    "live daemon must make 0 LLM memory-sync calls for ISKRON_SPAWNED_FOR hook",
  );
});

test("round-2 B2: ISKRON_DEV_ORACLE=0 overrides server-flow-mode.json='mediated' WITH a live daemon (no ISKRON_BRIDGE_DAEMON=0) for both iskron.mjs tools/list and hooks/rituals.mjs PreToolUse", async (t) => {
  const { fake } = await setup(t);
  fake.state.tools = FULL_TOOLS;

  const authDir = mkdtempSync(join(tmpdir(), "b2-live-daemon-auth-"));
  const repo = mkdtempSync(join(tmpdir(), "b2-live-daemon-repo-"));
  t.after(() => {
    rmSync(authDir, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  writeFileSync(join(authDir, "token"), `${PAT}\n`);
  writeFileSync(join(authDir, "server"), `${fake.mcpUrl}\n`);
  writeFileSync(join(authDir, "server-flow-mode.json"), JSON.stringify({ flow_mode: "mediated" }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const baseEnv = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  delete baseEnv.ISKRON_BRIDGE_DAEMON;
  delete baseEnv.ISKRON_BRIDGE_NO_DAEMON;
  delete baseEnv.ISKRON_DEV_ORACLE;
  delete baseEnv.ISKRON_BRIDGE_CAPABILITIES;

  const daemon = spawn(NODE, [FILE, "daemon", "--auth-dir", authDir], {
    cwd: repo,
    env: baseEnv,
    stdio: "ignore",
  });
  const probeLink = await entrance(authDir);
  const daemonPid = probeLink.welcome.pid;
  probeLink.close();
  const thinClosers = [];
  t.after(async () => {
    await Promise.all(thinClosers.map((c) => c()));
    if (daemon.exitCode === null && daemon.signalCode === null) {
      const ex = new Promise((r) => daemon.once("exit", r));
      daemon.kill("SIGKILL");
      await ex;
    }
    for (const pid of [daemonPid, ...daemonPids(authDir)].filter(alive)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  });

  const startThinBridge = (extraEnv = {}) => {
    const proc = spawn(NODE, [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", authDir], {
      cwd: repo,
      env: { ...baseEnv, ...extraEnv },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const waiters = new Map();
    let out = "";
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
    let id = 0;
    const stop = () =>
      proc.exitCode !== null || proc.signalCode !== null
        ? Promise.resolve()
        : new Promise((r) => {
            proc.once("exit", r);
            proc.stdin.end();
            const k = setTimeout(() => proc.kill("SIGKILL"), 2000);
            proc.once("exit", () => clearTimeout(k));
          });
    thinClosers.push(stop);
    return {
      call(method, params = {}) {
        const myId = ++id;
        return new Promise((res, rej) => {
          waiters.set(myId, res);
          setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
          proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
        });
      },
      stop,
    };
  };

  // 1. Positive control against the live daemon WITHOUT ISKRON_DEV_ORACLE: mediated profile is active
  const mediatedThin = startThinBridge();
  await mediatedThin.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b2-mediated-thin", version: "1" },
  });
  const mediatedTools = (await mediatedThin.call("tools/list", {})).result?.tools
    ?.map((x) => x.name)
    .sort();
  assert.deepEqual(mediatedTools, ["iskron_collab", "iskron_oracle", "iskron_stand"]);

  const mediatedHook = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: baseEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: repo,
      session_id: "b2-sess-mediated",
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    }),
  });
  assert.equal(mediatedHook.status, 0, mediatedHook.stderr);
  assert.equal(JSON.parse(mediatedHook.stdout).hookSpecificOutput?.permissionDecision, "deny");

  // 2. Thin bridge WITH ISKRON_DEV_ORACLE=0 against the SAME live daemon (no ISKRON_BRIDGE_DAEMON=0!)
  //    MUST disable server-flow-mode.json and serve the full classic tool catalog!
  const classicThin = startThinBridge({ ISKRON_DEV_ORACLE: "0" });
  await classicThin.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b2-classic-thin", version: "1" },
  });
  const classicTools =
    (await classicThin.call("tools/list", {})).result?.tools?.map((x) => x.name) ?? [];
  assert.ok(
    classicTools.includes("iskron_orient") &&
      classicTools.includes("iskron_add_phenomenon") &&
      classicTools.includes("iskron_case") &&
      classicTools.includes("iskron_stand") &&
      !classicTools.includes("iskron_oracle"),
    `expected full classic tool list with live daemon under ISKRON_DEV_ORACLE=0, got: ${classicTools.join(", ")}`,
  );

  // 3. hooks/rituals.mjs and hooks/onboard.mjs WITH ISKRON_DEV_ORACLE=0 against the SAME live daemon
  //    MUST NOT block Skill("writing") and MUST NOT emit narrow oracle compaction!
  const classicHook = spawnSync(NODE, [BUILT_RITUALS_HOOK], {
    cwd: repo,
    env: { ...baseEnv, ISKRON_DEV_ORACLE: "0" },
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: repo,
      session_id: "b2-sess-classic",
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    }),
  });
  assert.equal(classicHook.status, 0, classicHook.stderr);
  assert.doesNotMatch(
    classicHook.stdout,
    /deny/,
    `PreToolUse(Skill: "writing") must NOT be denied with ISKRON_DEV_ORACLE=0 and live daemon: ${classicHook.stdout}`,
  );

  const compactHook = spawnSync(NODE, [BUILT_ONBOARD_HOOK], {
    cwd: repo,
    env: { ...baseEnv, ISKRON_DEV_ORACLE: "0" },
    encoding: "utf8",
    input: JSON.stringify({
      cwd: repo,
      source: "compact",
      session_id: "b2-sess-classic",
    }),
  });
  assert.equal(compactHook.status, 0, compactHook.stderr);
  assert.doesNotMatch(
    compactHook.stdout,
    /iskron_oracle/,
    `onboard.mjs compact with ISKRON_DEV_ORACLE=0 and live daemon must not emit narrow oracle recovery: ${compactHook.stdout}`,
  );

  // 4. codex-hook and agy-hook against the SAME live daemon:
  //    mediated without ISKRON_DEV_ORACLE -> denies hidden skill read;
  //    with ISKRON_DEV_ORACLE=0 -> allows hidden skill read and emits classic SessionStart!
  const codexMediated = spawnSync(NODE, [FILE, "codex-hook"], {
    cwd: repo,
    env: baseEnv,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: repo,
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    }),
  });
  assert.equal(codexMediated.status, 0, codexMediated.stderr);
  assert.equal(JSON.parse(codexMediated.stdout).hookSpecificOutput?.permissionDecision, "deny");

  const codexClassic = spawnSync(NODE, [FILE, "codex-hook"], {
    cwd: repo,
    env: { ...baseEnv, ISKRON_DEV_ORACLE: "0" },
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: repo,
      tool_name: "Skill",
      tool_input: { skill: "writing" },
    }),
  });
  assert.equal(codexClassic.status, 0, codexClassic.stderr);
  assert.doesNotMatch(
    codexClassic.stdout,
    /deny/,
    `codex-hook PreToolUse(Skill: "writing") must NOT be denied with ISKRON_DEV_ORACLE=0 and live daemon: ${codexClassic.stdout}`,
  );

  const agyMediated = spawnSync(NODE, [BUILT_AGY_HOOK, "PreToolUse"], {
    cwd: repo,
    env: baseEnv,
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "b2-agy-mediated",
      cwd: repo,
      toolCall: { name: "read_file", args: { Path: "/external/skills/writing/SKILL.md" } },
    }),
  });
  assert.equal(agyMediated.status, 0, agyMediated.stderr);
  assert.equal(JSON.parse(agyMediated.stdout).decision, "deny");

  const agyClassicPre = spawnSync(NODE, [BUILT_AGY_HOOK, "PreToolUse"], {
    cwd: repo,
    env: { ...baseEnv, ISKRON_DEV_ORACLE: "0" },
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "b2-agy-classic",
      cwd: repo,
      toolCall: { name: "read_file", args: { Path: "/external/skills/writing/SKILL.md" } },
    }),
  });
  assert.equal(agyClassicPre.status, 0, agyClassicPre.stderr);
  assert.equal(
    JSON.parse(agyClassicPre.stdout).decision,
    "allow",
    `agy-hook PreToolUse must allow hidden skill read under ISKRON_DEV_ORACLE=0 and live daemon: ${agyClassicPre.stdout}`,
  );

  const agyClassicStart = spawnSync(NODE, [BUILT_AGY_HOOK, "SessionStart"], {
    cwd: repo,
    env: { ...baseEnv, ISKRON_DEV_ORACLE: "0" },
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "b2-agy-classic",
      cwd: repo,
    }),
  });
  assert.equal(agyClassicStart.status, 0, agyClassicStart.stderr);
  assert.doesNotMatch(
    agyClassicStart.stdout,
    /iskron_oracle/,
    `agy-hook SessionStart under ISKRON_DEV_ORACLE=0 and live daemon must not inject narrow oracle startup: ${agyClassicStart.stdout}`,
  );
});

test("round-2 B3: unresolved r<N> under apiRealmsDown fails closed (mindTarget=true) in delegated iskron_oracle and iskron_collab regardless of wantsWrite regex", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
    { name: "iskron_collab", description: "Upstream collab", inputSchema: { type: "object" } },
  ];
  // Both graph-list sources fail so short `r555` cannot be resolved
  fake.state.realmResult = { isError: true, content: [{ type: "text", text: "realms down" }] };
  await fake.control({ apiRealmsDown: true });

  const seenToolNames = [];
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const defs = req.body.tools ?? [];
    seenToolNames.push(defs.map((d) => d.function?.name));
    return {
      body: {
        id: "b3-ro",
        model: req.body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: "Локальный read-only ответ без передачи в апстрим.",
            },
          },
        ],
      },
    };
  });

  const repo = mkdtempSync(join(tmpdir(), "b3-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const sat = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    ["--satellite", "--capabilities", "oracle,collab"],
    { ISKRON_ORACLE_API_BASE: proxy.apiBase, ISKRON_ORACLE_DECISION_MODE: "heuristic" },
    repo,
  );
  await sat.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b3-sat", version: "1" },
  });

  // 1. iskron_oracle on unresolved `r555` with verb outside `wantsWrite` regex ("Переименуй...")
  //    MUST NOT forward to upstream `iskron_oracle` and MUST keep local loop strictly read-only!
  const upOracleBefore = fake.state.calls.filter((c) => c.name === "iskron_oracle").length;
  seenToolNames.length = 0;
  await sat.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r555",
      what: "Переименуй способ деплоя на bun",
      why: "Проверить failClosedShort без совпадения с wantsWrite regex",
      provenance: "бриф",
    },
  });
  assert.equal(
    fake.state.calls.filter((c) => c.name === "iskron_oracle").length,
    upOracleBefore,
    "unresolved r<N> under apiRealmsDown must NEVER be forwarded to upstream iskron_oracle",
  );
  for (const names of seenToolNames) {
    assert.ok(
      !names.some(
        (n) => n?.startsWith("iskron_add_") || n === "iskron_update" || n === "iskron_batch",
      ),
      `unresolved r<N> oracle fallback must stay strictly read-only, saw tools: ${names.join(",")}`,
    );
  }

  // 2. iskron_collab on unresolved `r555` with verb outside `wantsCollabWrite` regex ("Переименуй...")
  //    MUST NOT forward to upstream `iskron_collab` and MUST keep local secretary strictly read-only!
  const upCollabBefore = fake.state.calls.filter((c) => c.name === "iskron_collab").length;
  seenToolNames.length = 0;
  await sat.call("tools/call", {
    name: "iskron_collab",
    arguments: {
      realm: "r555",
      what: "Переименуй тему обсуждения на bun",
      why: "Проверить failClosedShort в runSecretaryCall",
    },
  });
  assert.equal(
    fake.state.calls.filter((c) => c.name === "iskron_collab").length,
    upCollabBefore,
    "unresolved r<N> under apiRealmsDown must NEVER be forwarded to upstream iskron_collab",
  );
  for (const names of seenToolNames) {
    assert.ok(
      !names.includes("iskron_update") && !names.includes("iskron_channel"),
      `unresolved r<N> secretary fallback must hide update & channel, saw tools: ${names.join(",")}`,
    );
  }
});

test("round-2 B4: delegated sessions cannot mutate mind via iskron_channel(send/connect/...), cannot stand in mind via iskron_stand(realm='mind'|'r204'), and cannot create mind via iskron_realm(create, slug='', name='mind')", async (t) => {
  const { fake, dir } = await setup(t);
  fake.state.tools = FULL_TOOLS;
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];

  const repo = mkdtempSync(join(tmpdir(), "b4-repo-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, ".iskron.yaml"), "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n");

  const root = startCustomBridge(t, fake.mcpUrl, dir, [], {}, repo);
  await root.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b4-root", version: "1" },
  });
  const rootSt = await stand(root, { realm: "@nks/nks-dev", karta: 931, name: "b4-root" });
  assert.ok(!rootSt.result?.isError, textOf(rootSt));

  const sat = startCustomBridge(t, fake.mcpUrl, dir, ["--satellite"], {}, repo);
  await sat.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b4-sat", version: "1" },
  });

  const worker = startCustomBridge(
    t,
    fake.mcpUrl,
    dir,
    [],
    { ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL },
    repo,
  );
  await worker.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b4-worker", version: "1" },
  });

  // 1. iskron_stand(realm="mind" | "@tester/mind" | "r204") is refused by mindFence for both satellite & spawned_worker
  for (const target of ["mind", "@tester/mind", "r204"]) {
    const satStandMind = await stand(sat, {
      realm: target,
      karta: 931,
      satellite_of: "@tester:b4-root",
    });
    assert.equal(
      satStandMind.result?.isError,
      true,
      `satellite iskron_stand(${target}) must fail: ${textOf(satStandMind)}`,
    );
    assert.match(textOf(satStandMind), /ограда личной памяти|personal memory fence/i);

    const workerStandMind = await stand(worker, {
      realm: target,
      karta: 931,
      name: "b4-worker-mind",
    });
    assert.equal(
      workerStandMind.result?.isError,
      true,
      `spawned_worker iskron_stand(${target}) must fail: ${textOf(workerStandMind)}`,
    );
    assert.match(textOf(workerStandMind), /ограда личной памяти|personal memory fence/i);
  }

  // Satellite CAN stand on project graph @nks/nks-dev
  const satStandProj = await stand(sat, {
    realm: "@nks/nks-dev",
    karta: 931,
    satellite_of: "@tester:b4-root",
  });
  assert.ok(!satStandProj.result?.isError, textOf(satStandProj));

  const orchDir = join(repo, ".worktrees", "orchestra-b4");
  mkdirSync(orchDir, { recursive: true });
  writeFileSync(
    join(orchDir, ".iskron.yaml"),
    "graph: @nks/nks-dev\nholon: 4057\nagent_role: 931\n",
  );
  const orchWorker = startCustomBridge(t, fake.mcpUrl, dir, [], {}, orchDir);
  await orchWorker.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "b4-orch-worker", version: "1" },
  });

  // 2. iskron_channel on mind: read actions ("list", "?") pass, mutating actions ("send", "connect", "register", "revoke", "close", "stop") are refused!
  for (const [b, actions] of [
    [sat, ["send", "connect", "register", "revoke", "close", "stop"]],
    [orchWorker, ["send", "connect", "register", "revoke", "close", "stop"]],
    [worker, ["send", "register", "revoke", "close", "stop"]],
  ]) {
    const chList = await b.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "mind", action: "list" },
    });
    assert.ok(!chList.result?.isError, textOf(chList));

    const chCallsBefore = fake.state.calls.filter((c) => c.name === "iskron_channel").length;
    for (const target of ["mind", "@tester/mind", "r204"]) {
      for (const act of actions) {
        const chMut = await b.call("tools/call", {
          name: "iskron_channel",
          arguments: {
            realm: target,
            action: act,
            karta: "931",
            name: "b4-hack",
            standing: "@tester:me",
            text: "Пинг в mind",
          },
        });
        assert.equal(
          chMut.result?.isError,
          true,
          `delegated iskron_channel(${act}) on ${target} must fail: ${textOf(chMut)}`,
        );
        assert.match(textOf(chMut), /ограда личной памяти|personal memory fence/i);
      }
    }
    assert.equal(
      fake.state.calls.filter((c) => c.name === "iskron_channel").length,
      chCallsBefore,
      "mutating iskron_channel calls on mind must be blocked before reaching upstream",
    );
  }

  // 3. iskron_realm(action="create", slug="", name="mind") (and whitespace slug) is refused,
  //    non-read realm/arrow/history actions on mind are refused, and project realm create succeeds!
  for (const slug of ["", "   ", undefined]) {
    const createMind = await worker.call("tools/call", {
      name: "iskron_realm",
      arguments: {
        action: "create",
        ...(slug === undefined ? {} : { slug }),
        name: "Mind",
      },
    });
    assert.equal(
      createMind.result?.isError,
      true,
      `iskron_realm(create, slug=${JSON.stringify(slug)}, name="Mind") must be refused: ${textOf(createMind)}`,
    );
    assert.match(textOf(createMind), /ограда личной памяти|personal memory fence/i);
  }

  // Read-allowlist enforcement on realm / arrow / history for unknown or mutating actions on mind
  for (const [toolName, act] of [
    ["iskron_realm", "set_slug"],
    ["iskron_arrow", "custom_mut"],
    ["iskron_history", "custom_mut"],
  ]) {
    const blocked = await worker.call("tools/call", {
      name: toolName,
      arguments: { realm: "mind", action: act },
    });
    assert.equal(
      blocked.result?.isError,
      true,
      `${toolName}(${act}) on mind must be blocked by read-allowlist: ${textOf(blocked)}`,
    );
  }
  const realmCareRead = await worker.call("tools/call", {
    name: "iskron_realm",
    arguments: { realm: "mind", action: "care_debt" },
  });
  assert.ok(!realmCareRead.result?.isError, textOf(realmCareRead));
});
