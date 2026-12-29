// Behavioral probes for #14980:
//   1. Release build of iskron-bridge contains zero client ModelPort, zero slot/backup_model
//      resolution, and zero local oracle-engine dev-delegation code.
//   2. Running the release bundle ignores ISKRON_ORACLE_ENGINE_PATH and delegates upstream.
//   3. Dev build carries zero client ModelPort or slot/backup_model logic, while keeping thin
//      local dev-delegation via `runLocalOracle` or `createModelPort` + `createOracleEngine`,
//      and fails loudly when a dev module provides neither.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const FORBIDDEN_IN_RELEASE = [
  "ORACLE_ENGINE_PATH",
  "engineModelPort",
  "sendEngineCompletion",
  "parseEngineModelResult",
  "roleQueueFor",
  "classifierPairFor",
  "backup_model",
  "loadOracleBundle",
  "createOracleEngine",
  "person-marks.json",
  "oracle-engine-graph",
];

const FORBIDDEN_IN_DEV = [
  "engineModelPort",
  "sendEngineCompletion",
  "parseEngineModelResult",
  "roleQueueFor",
  "classifierPairFor",
  "backup_model",
];

function spawnBridge(t, bridgeFile, serverUrl, authDir, cwd, extraEnv = {}) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_CAPABILITIES: "oracle,case",
    ...extraEnv,
  };
  const proc = spawn(NODE, [bridgeFile, serverUrl, "--no-browser", "--auth-dir", authDir], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let buf = "";
  let seq = 0;
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((r) => proc.once("exit", r));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3_000);
    await exited;
    clearTimeout(timer);
  });
  return {
    call(method, params = {}) {
      const id = ++seq;
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      return p;
    },
  };
}

async function startUpstreamServer(t) {
  let upstreamOracleCalls = 0;
  let rawLookCalls = 0;
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.url !== "/mcp") {
      res.statusCode = 404;
      return res.end("{}");
    }
    if (req.method !== "POST") {
      res.statusCode = 204;
      return res.end();
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) {
      res.statusCode = 202;
      return res.end();
    }
    const msg = JSON.parse(raw);
    if (msg.method === "initialize") {
      res.setHeader("mcp-session-id", sessionId("sid-release-probe"));
      return res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: "fake-mcp", version: "1.0.0" },
          },
        }),
      );
    }
    if (msg.method === "tools/list") {
      return res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            tools: [
              { name: "iskron_oracle", description: "oracle", inputSchema: { type: "object" } },
              { name: "iskron_look", description: "look", inputSchema: { type: "object" } },
            ],
          },
        }),
      );
    }
    if (msg.method === "tools/call" && msg.params?.name === "iskron_oracle") {
      upstreamOracleCalls++;
      return res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: { content: [{ type: "text", text: "upstream-server-oracle-answer" }] },
        }),
      );
    }
    if (msg.method === "tools/call" && msg.params?.name === "iskron_look") {
      if (req.headers["x-iskron-raw-data"] === "v1") rawLookCalls++;
      return res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: "raw look text" }],
            structuredContent: { node: { seq: 42, title: "Test node" } },
          },
        }),
      );
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [] } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/mcp`,
    get upstreamOracleCalls() {
      return upstreamOracleCalls;
    },
    get rawLookCalls() {
      return rawLookCalls;
    },
  };
}

test("release build strips ModelPort, slot resolution, and all local oracle-engine dev delegation (#14980)", async (t) => {
  const outDir = mkdtempSync(join(tmpdir(), "iskron-rel-clean-"));
  const workDir = mkdtempSync(join(tmpdir(), "iskron-rel-work-"));
  t.after(() => {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
  });

  execFileSync(NODE, [join(ROOT, "js", "build.mjs")], {
    cwd: ROOT,
    env: {
      ...process.env,
      ISKRON_BUILD_CHANNEL: "release",
      ISKRON_BUILD_OUT_DIR: outDir,
    },
    stdio: "pipe",
  });

  const releaseBridge = join(outDir, "skills", "establish-mcp", "scripts", "iskron.mjs");
  const releaseCode = readFileSync(releaseBridge, "utf8");
  for (const forbidden of FORBIDDEN_IN_RELEASE) {
    assert.equal(
      releaseCode.includes(forbidden),
      false,
      `release bridge bundle must not contain ${forbidden}`,
    );
  }

  // Behavioral check: even with ISKRON_ORACLE_ENGINE_PATH set, release bundle never loads it and calls upstream.
  writeFileSync(join(workDir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const sentinel = join(workDir, "loaded.flag");
  const devModule = join(workDir, "dev-runner.mjs");
  writeFileSync(
    devModule,
    `import { writeFileSync } from "node:fs";
     writeFileSync(${JSON.stringify(sentinel)}, "loaded");
     export async function runLocalOracle() { throw new Error("must not run in release"); }`,
  );
  const srv = await startUpstreamServer(t);
  const bridge = spawnBridge(t, releaseBridge, srv.url, workDir, workDir, {
    ISKRON_ORACLE_ENGINE_PATH: devModule,
  });
  await bridge.call("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const reply = await bridge.call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      what: "check release purity",
      why: "verify release bundle delegates upstream",
      provenance: "test",
      realm: "r5",
    },
  });
  assert.equal(existsSync(sentinel), false, "release bundle must never import dev module");
  assert.equal(srv.upstreamOracleCalls, 1, "release bundle must delegate to upstream server");
  assert.match(textOf(reply), /upstream-server-oracle-answer/);
});

test("dev build has zero client ModelPort/slots and runs thin dev delegation via runLocalOracle, createModelPort, or refuses missing ModelPort (#14980)", async (t) => {
  if (process.env.ISKRON_BUILT_DIR)
    return t.skip("dev-only local oracle delegation is stripped in release build (#14980)");
  const devCode = readFileSync(FILE, "utf8");
  for (const forbidden of FORBIDDEN_IN_DEV) {
    assert.equal(
      devCode.includes(forbidden),
      false,
      `dev bridge bundle must not contain ${forbidden}`,
    );
  }

  const workDir = mkdtempSync(join(tmpdir(), "iskron-dev-deleg-"));
  t.after(() => rmSync(workDir, { recursive: true, force: true }));
  writeFileSync(join(workDir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const srv = await startUpstreamServer(t);

  // 1. Thin `runLocalOracle` dev runner receives graphTransport + auth and answers locally.
  const runnerPath = join(workDir, "thin-runner.mjs");
  writeFileSync(
    runnerPath,
    `export async function runLocalOracle(request, deps, control) {
      const look = await deps.graphTransport.read(
        { op: "look", args: { realm: request.realm, node_id: "42" } },
        control.signal,
      );
      const token = await deps.auth.resolveBearer();
      const bases = deps.auth.apiBases();
      const routing = { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null };
      return {
        runId: request.runId,
        route: "locator",
        routing,
        checked: [],
        ceiling: { kind: "record_only", limitations: [] },
        trace: [],
        kind: "answer",
        text: "thin-dev-ok:" + Boolean(token) + ":" + (bases.length > 0) + ":" + look.structuredContent?.node?.seq,
        supports: [{ node: { realm: "r5", seq: 42, version: "v1" }, readReceiptId: "r1", path: [] }],
      };
    }`,
  );
  const b1 = spawnBridge(t, FILE, srv.url, workDir, workDir, {
    ISKRON_ORACLE_ENGINE_PATH: runnerPath,
  });
  await b1.call("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const r1 = await b1.call("tools/call", {
    name: "iskron_oracle",
    arguments: { what: "test thin runner", why: "verify dev delegation", realm: "r5" },
  });
  assert.equal(r1.result?.isError, undefined, textOf(r1));
  assert.match(textOf(r1), /thin-dev-ok:true:true:42/);
  assert.equal(srv.upstreamOracleCalls, 0);
  assert.equal(srv.rawLookCalls, 1);

  // 2. Bundle exporting `createOracleEngine` WITHOUT `createModelPort` fails loudly.
  const noModelPath = join(workDir, "no-model-bundle.mjs");
  writeFileSync(
    noModelPath,
    `export const ORACLE_ENGINE_API_VERSION = 1;
     export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(["situation","L0","L2","L3","L4"].map(s => [s, {}]));
     export const TACT_PROMPT_CATALOG = { ru: {}, en: {} };
     export const createGraphPort = (raw) => raw;
     export const createOverlayGraphPort = (g) => g;
     export const createOracleEngine = () => ({ routes: [], async run() { throw new Error("unreachable"); } });`,
  );
  const b2 = spawnBridge(t, FILE, srv.url, workDir, workDir, {
    ISKRON_ORACLE_ENGINE_PATH: noModelPath,
  });
  await b2.call("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const r2 = await b2.call("tools/call", {
    name: "iskron_oracle",
    arguments: { what: "missing model port", why: "must fail loudly", realm: "r5" },
  });
  assert.equal(r2.result?.isError, true);
  assert.match(textOf(r2), /bridge carries no ModelPort/);
});
