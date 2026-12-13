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
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { startEngine } from "../bridge/engine.ts";
import { executeMemorySync } from "../bridge/memory-sync.ts";
import { buildClientContext, buildOracleContext } from "../bridge/oracle-context.ts";
import { letGo } from "../bridge/transport.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { evaluateLifecycleHook } from "../shared/lifecycle-hook.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { isSessionEnvKey } from "../shared/seam.ts";
import { BUILT_RITUALS_HOOK } from "./built.mjs";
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
  //    delegated mind writes ("Запомни правило...") are refused BEFORE upstream, while mind reads
  //    reach upstream with unforgeable client_context.actor_tier ("subagent" / "spawned_worker").
  const { fake: upFake, dir: upAuthDir } = await setup(t);
  upFake.state.tools = [
    ...FULL_TOOLS,
    { name: "iskron_oracle", description: "Upstream oracle", inputSchema: { type: "object" } },
  ];
  const upstreamOracleCalls = () => upFake.state.calls.filter((c) => c.name === "iskron_oracle");

  const upSat = startCustomBridge(
    t,
    upFake.mcpUrl,
    upAuthDir,
    ["--satellite", "--capabilities", "oracle"],
    {},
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
    { ISKRON_SPAWNED_FOR: SPAWN_ENV_VAL },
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
    const beforeWrites = upstreamOracleCalls().length;
    for (const target of ["mind", "@tester/mind", "r204"]) {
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
    assert.equal(
      upstreamOracleCalls().length,
      beforeWrites,
      `${tierExpected} mind write must not increment upstream iskron_oracle counter`,
    );

    const allowedRead = await b.call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "mind",
        what: "Какие способы записаны у пользователя",
        why: "Сверить шаги перед выполнением поручения",
        provenance: "чтение поданного среза",
        client_context: { actor_tier: "root" },
      },
    });
    assert.ok(
      !allowedRead.result?.isError,
      `${tierExpected} mind read failed: ${textOf(allowedRead)}`,
    );
    assert.equal(upstreamOracleCalls().length, beforeWrites + 1);
    assert.equal(upstreamOracleCalls().at(-1)?.arguments?.client_context?.actor_tier, tierExpected);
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
  let sneakMindStep = 0;
  const proxy = await startFakeLlmProxy(t, async (req) => {
    const toolNames = (req.body.tools ?? []).map((x) => x.function?.name);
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

  // 3b. Attempting to write/record to mind ("mind", "@tester/mind", "r204") via iskron_oracle gets clean fence refusal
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
