import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { roleQueueFor } from "../bridge/oracle-slots.ts";
import { companionProfileOf } from "../shared/api/models.ts";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

// graph @nks/nks-dev #13357 v5 (nks-agents PR #521, 87b98bc) — producer declaration artifact.
test("producer declaration bytes stay pinned", () => {
  const bytes = readFileSync(new URL("../bridge/oracle-engine-api.d.mts", import.meta.url));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "dcc113b2fae5065988f68a946237174f29813e64cce562e40ad4bc469177444a",
  );
});

test("roleQueueFor resolves /me/companion slots + admin defaults with zero hardcoded models (#13164, #13449)", () => {
  const profile = companionProfileOf({
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: "user-read-plat", backup_model: null },
      oracle: { model: null, backup_model: "@prov/user-ora-byok" },
    },
    defaults: {
      classifier: { model: "adm-cls-1", backup_model: "adm-cls-2" },
      oracle_read: { model: "adm-read-1", backup_model: "adm-read-2" },
      oracle: { model: "adm-ora-1", backup_model: "adm-ora-2" },
    },
  });
  assert.deepEqual(roleQueueFor(profile, "classifier"), ["adm-cls-1", "adm-cls-2"]);
  assert.deepEqual(roleQueueFor(profile, "oracle_read"), [
    "user-read-plat",
    "@prov/user-ora-byok",
    "adm-read-1",
    "adm-read-2",
  ]);
  assert.deepEqual(roleQueueFor(profile, "oracle"), [
    "adm-ora-1",
    "@prov/user-ora-byok",
    "adm-ora-2",
  ]);
  // Empty oracle_read falls back to slots.oracle, then defaults.oracle_read:
  const readFallback = companionProfileOf({
    slots: { oracle: { model: "@prov/ora-primary", backup_model: null } },
    defaults: { oracle_read: { model: "adm-read-1", backup_model: null } },
  });
  assert.deepEqual(roleQueueFor(readFallback, "oracle_read"), ["@prov/ora-primary", "adm-read-1"]);
  // Unconfigured role yields empty queue — never substitutes hardcoded model names:
  const empty = companionProfileOf({ slots: {}, defaults: {} });
  assert.deepEqual(roleQueueFor(empty, "classifier"), []);
  assert.deepEqual(roleQueueFor(empty, "oracle_read"), []);
  assert.deepEqual(roleQueueFor(empty, "oracle"), []);
});

test("local engine uses 6 exports, 5 skills, role-based ModelPort, callerStanding/showRefs, RoutingReceipt, and never delegates", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const bundle = join(dir, "engine.mjs");
  const received = join(dir, "received.json");
  writeFileSync(
    bundle,
    `
    import { writeFileSync } from "node:fs";
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "r5", seq: 42, version: "v1" }, body: stage }])
    );
    export const TACT_PROMPT_CATALOG = { ru: { locale: "ru" }, en: { locale: "en" } };
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export function createOracleEngine({ graph, model, skills, prompts }) {
      return { routes: ["locator"], async run(input, control) {
        const reply = await graph.read({ op: "look", args: { realm: input.realm, node_id: "42" } }, control.signal);
        const cls = await model.generate({ role: "classifier", system: "classify", input: {}, outputSchema: {}, maxOutputTokens: 120 }, control.signal);
        const rd = await model.generate({ role: "oracle_read", system: "read", input: {}, outputSchema: {}, maxOutputTokens: 200 }, control.signal);
        writeFileSync(${JSON.stringify(received)}, JSON.stringify({ input, reply, cls, rd, skills: Object.keys(skills), prompts: Object.keys(prompts) }));
        const routing = { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null };
        const trace = [{ runId: input.runId, sequence: 1, stage: "L0", tactId: "weigh-standing", maturity: "pramanita", phase: "finish", methodology: [{ realm: "r5", seq: 42, version: "v1" }], consumed: [], produced: [], queryReceiptIds: [], role: "classifier", model: cls.model, usage: cls.usage, summary: "classified" }];
        control.onTrace?.(trace[0]);
        const common = { runId: input.runId, route: "locator", routing, checked: [], ceiling: { kind: "record_only", limitations: [] }, trace };
        const node = { realm: "r5", seq: 42, version: "v1" };
        return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };
      } };
    }
  `,
  );
  let companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: null, backup_model: "@prov/read-byok" },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-read-plat", backup_model: "adm-read-plat-2" },
      oracle: { model: null, backup_model: null },
    },
  };
  let companionGets = 0;
  let forcePlatform402OnRead = true;
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/models/v1/me/companion") {
      companionGets++;
      return res.end(JSON.stringify(companionPayload));
    }
    if (req.url === "/api/models/v1/models")
      return res.end(JSON.stringify({ data: [{ id: "adm-cls-flash" }] }));
    if (req.url === "/api/models/v1/chat/completions") {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const source = req.headers["x-nks-usage-source"];
      calls.push({ model: body.model, source, reasoning: body.reasoning });
      if (forcePlatform402OnRead && body.model === "adm-read-plat") {
        res.statusCode = 402;
        return res.end(JSON.stringify({ errors: [{ rule: "balance_out", message: "0 balance" }] }));
      }
      if (body.model === "@prov/dead-byok") {
        res.statusCode = 402;
        return res.end(JSON.stringify({ error: { message: "insufficient_quota" } }));
      }
      return res.end(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { role: "assistant", content: `ok:${body.model}` } }],
          usage: { prompt_tokens: 11, completion_tokens: 7 },
        }),
      );
    }
    const msg = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", "probe");
    if (msg.method === "tools/call")
      calls.push({ name: msg.params.name, raw: req.headers["x-iskron-raw-data"] });
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          }
        : msg.method === "tools/list"
          ? {
              tools: [
                { name: "iskron_oracle", inputSchema: { type: "object" } },
                { name: "iskron_look", inputSchema: { type: "object" } },
              ],
            }
          : {
              content: [
                {
                  type: "text",
                  text: msg.params?.name === "iskron_oracle" ? "upstream answer" : "graph answer",
                },
              ],
              structuredContent: { node: 42 },
            };
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const start = (enginePath) => {
    const cleanEnv = { ...process.env };
    delete cleanEnv.ISKRON_SPAWNED_FOR;
    delete cleanEnv.ISKRON_BRIDGE_AUTH_DIR;
    delete cleanEnv.ISKRON_ORACLE_ENGINE_PATH;
    const proc = spawn(
      NODE,
      [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle"],
      {
        cwd: dir,
        env: {
          ...cleanEnv,
          ISKRON_BRIDGE_TOKEN: PAT,
          ISKRON_BRIDGE_DAEMON: "0",
          ISKRON_BRIDGE_NO_UPDATE: "1",
          ...(enginePath !== undefined ? { ISKRON_ORACLE_ENGINE_PATH: enginePath } : {}),
          ISKRON_ORACLE_API_BASE: `${url}/api`,
        },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    t.after(() => proc.kill());
    let buffer = "";
    let id = 0;
    const pending = new Map();
    proc.stdout.on("data", (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const msg = JSON.parse(line);
        pending.get(msg.id)?.(msg);
      }
    });
    const call = (method, params) =>
      new Promise((resolve, reject) => {
        const n = ++id;
        pending.set(n, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}`)), 15000).unref();
        proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
      });
    call.notify = (method, params) =>
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    return call;
  };

  const call = start(bundle);
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { "iskron/structured": true } },
    clientInfo: { name: "probe", version: "1" },
  });
  const answer = await call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "r5",
      what: "subject",
      why: "reason",
      provenance: "source",
      show_refs: false,
    },
  });
  assert.match(textOf(answer), /local answer/, JSON.stringify(answer));
  assert.equal(answer.result.structuredContent.kind, "answer");
  assert.deepEqual(answer.result.structuredContent.routing, {
    route_id: "locator",
    maturity: "pramanita",
    fell_back: false,
    fallback_reason: null,
    intent_cluster: null,
  });
  assert.deepEqual(
    answer.result._meta["iskron/mediator"].routing,
    answer.result.structuredContent.routing,
  );
  const data = JSON.parse(readFileSync(received, "utf8"));
  assert.equal(data.input.realm, "r5");
  assert.equal(data.input.what, "subject");
  assert.equal(data.input.route, undefined);
  assert.equal(data.input.showRefs, false);
  assert.deepEqual(data.input.callerStanding.role, { realm: "r5", seq: 931 });
  assert.deepEqual(data.input.callerStanding.holon, { realm: "r5", seq: 1506 });
  assert.equal(data.input.callerStanding.tier, "steward");
  assert.deepEqual(data.skills, ["situation", "L0", "L2", "L3", "L4"]);
  assert.deepEqual(data.prompts, ["ru", "en"]);
  assert.deepEqual(data.reply.structuredContent, { node: 42 });
  assert.equal(data.cls.model, "adm-cls-flash");
  assert.equal(data.rd.model, "@prov/read-byok");
  assert.equal(companionGets, 1, "one GET /models/v1/me/companion per engine run");
  assert.equal(calls.find((c) => c.name === "iskron_look").raw, "v1");
  const clsCall = calls.find((c) => c.source === "oracle.classify");
  assert.equal(clsCall.model, "adm-cls-flash");
  assert.deepEqual(clsCall.reasoning, { enabled: false });
  // Platform 402 on adm-read-plat skipped adm-read-plat-2 and stepped straight to @prov/read-byok:
  assert.ok(!calls.some((c) => c.model === "adm-read-plat-2"));
  assert.ok(calls.some((c) => c.model === "@prov/read-byok" && c.source === "oracle.read"));
  assert.ok(!calls.some((c) => c.name === "iskron_oracle"));
  const ledger = join(dir, "oracle-sessions", readdirSync(join(dir, "oracle-sessions"))[0]);
  assert.equal(JSON.parse(readFileSync(ledger, "utf8")).turns[0].answer, "local answer");

  const invoke = async (enginePath, extraArgs = {}) => {
    const request = start(enginePath);
    await request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { experimental: { "iskron/structured": true } },
      clientInfo: { name: "probe", version: "1" },
    });
    return request("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: "r5",
        what: "subject",
        why: "reason",
        provenance: "source",
        ...extraArgs,
      },
    });
  };

  // BYOK 402 -> platform default fallback (#13443):
  forcePlatform402OnRead = false;
  companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: "@prov/dead-byok", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-read-plat", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
  };
  const byokFallback = await invoke(bundle);
  assert.equal(Boolean(byokFallback.result.isError), false, textOf(byokFallback));
  assert.equal(JSON.parse(readFileSync(received, "utf8")).rd.model, "adm-read-plat");

  // Upstream delegation stays intact when ISKRON_ORACLE_ENGINE_PATH is unset:
  const before = calls.length;
  const upstream = await invoke(undefined);
  assert.deepEqual(upstream.result, {
    content: [{ type: "text", text: "upstream answer" }],
    structuredContent: { node: 42 },
    _meta: { "iskron/mediator": { pendulum: "settled" } },
  });
  assert.equal(calls.slice(before).filter((c) => c.name === "iskron_oracle").length, 1);

  const missing = join(dir, "missing.mjs");
  const noExport = join(dir, "no-export.mjs");
  writeFileSync(noExport, "export const other = 1;\n");
  for (const [path, message] of [
    [missing, /Cannot find module/],
    [noExport, /ORACLE_ENGINE_API_VERSION/],
  ]) {
    const count = calls.length;
    const failure = await invoke(path);
    assert.equal(failure.result.isError, true);
    assert.ok(textOf(failure).includes("ISKRON_ORACLE_ENGINE_PATH"));
    assert.ok(textOf(failure).includes(path));
    assert.match(textOf(failure), message);
    assert.ok(!calls.slice(count).some((c) => c.name === "iskron_oracle"));
  }

  const original = readFileSync(bundle, "utf8");
  const variants = [
    [
      "absence",
      original.replace(
        'kind: "answer", text: "local answer"',
        'kind: "absence", text: "nothing found", criterion: "missing", expected: { holon: { realm: "r5", seq: 1 }, steward: { realm: "r5", seq: 2 } }, basisQueryIds: ["read"]',
      ),
      /nothing found/,
      false,
    ],
    [
      "fallback",
      original
        .replace(
          'route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null',
          'route_id: "fallback", maturity: "anumita", fell_back: true, fallback_reason: "unclassified", intent_cluster: "other"',
        )
        .replace(
          'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
          'return { ...common, route: "fallback", kind: "fallback", text: "fallback answer", supports: [], fallbackReason: "unclassified", intentCluster: "other" };',
        ),
      /fallback answer/,
      false,
    ],
    [
      "unsupported",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, kind: "unsupported", code: "route_not_implemented", message: "not built" };',
      ),
      /route_not_implemented: not built/,
      true,
    ],
    [
      "failed",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, kind: "failed", code: "prepare", message: "missing skills" };',
      ),
      /prepare: missing skills/,
      true,
    ],
    [
      "version",
      original.replace("ORACLE_ENGINE_API_VERSION = 1", "ORACLE_ENGINE_API_VERSION = 2"),
      /ORACLE_ENGINE_API_VERSION/,
      true,
    ],
    [
      "export-overlay",
      original.replace("export const createOverlayGraphPort", "const createOverlayGraphPort"),
      /missing export createOverlayGraphPort/,
      true,
    ],
    [
      "export-prompts",
      original.replace("export const TACT_PROMPT_CATALOG", "const TACT_PROMPT_CATALOG"),
      /missing export TACT_PROMPT_CATALOG/,
      true,
    ],
    [
      "legacy-l1",
      original.replace(
        '["situation", "L0", "L2", "L3", "L4"]',
        '["situation", "L0", "L1", "L2", "L3", "L4"]',
      ),
      /unexpected legacy L1/,
      true,
    ],
    [
      "missing-routing",
      original.replace("routing, checked:", "checked:"),
      /missing RoutingReceipt/,
      true,
    ],
    [
      "batch",
      original.replace('op: "look"', 'op: "batch"'),
      /unsupported graph operation: batch/,
      true,
    ],
    [
      "bad-role",
      original.replace('role: "classifier"', 'role: "unknown-role"'),
      /unsupported model role: unknown-role/,
      true,
    ],
    [
      "unconfigured-role",
      original.replace('role: "oracle_read"', 'role: "oracle"'),
      /unconfigured model role oracle/,
      true,
    ],
  ];
  for (const [name, source, expected, isError] of variants) {
    const path = join(dir, `${name}.mjs`);
    writeFileSync(path, source);
    const count = calls.length;
    const result = await invoke(path);
    assert.match(textOf(result), expected, name);
    assert.equal(Boolean(result.result.isError), isError, name);
    assert.ok(!calls.slice(count).some((c) => c.name === "iskron_oracle"));
    if (name === "batch") assert.ok(!calls.slice(count).some((c) => c.name === "iskron_batch"));
  }

  const ready = join(dir, "cancel-ready");
  const cancelBundle = join(dir, "cancel.mjs");
  writeFileSync(
    cancelBundle,
    original.replace(
      "const reply = await graph.read",
      `writeFileSync(${JSON.stringify(ready)}, "ready");
       await new Promise((resolve) => control.signal.addEventListener("abort", resolve, { once: true }));
       return { kind: "cancelled", code: "aborted", message: "aborted", runId: input.runId, route: "locator", routing: { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null }, checked: [], ceiling: { kind: "record_only", limitations: [] }, trace: [] };
       const reply = await graph.read`,
    ),
  );
  const cancellable = start(cancelBundle);
  await cancellable("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const pending = cancellable("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r5", what: "subject", why: "reason", provenance: "source" },
  });
  for (let i = 0; i < 100 && !existsSync(ready); i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(existsSync(ready), "engine entered before cancellation");
  cancellable.notify("notifications/cancelled", { requestId: 2 });
  const cancelled = await pending;
  assert.equal(cancelled.result.isError, true);
  assert.match(textOf(cancelled), /aborted: aborted/);
});

test("real built oracle-engine.mjs bundle executes end-to-end through the bridge (when present on host)", async (t) => {
  const realBundle =
    process.env.ISKRON_REAL_ORACLE_ENGINE_BUNDLE ||
    join(homedir(), ".iskron-review", "oracle-engine-v1", "oracle-engine.mjs");
  if (!existsSync(realBundle)) {
    t.skip(`real bundle not present at ${realBundle}`);
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "oracle-engine-real-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: '@nks/nks-dev'\nholon: 1506\nagent_role: 931\n");

  const modelCalls = [];
  const mcpCalls = [];
  let mode = "fallback";
  let locatorStep = 0;
  const rawNode = {
    id: "00000000-0000-0000-0000-000000013312",
    seq: 13312,
    version: 3,
    node_type: "kriya",
    name: "Local engine",
    description: "Connects local oracle-engine behind dev flag",
    epistemic_mode: "pratyakshita",
    ontic_mode: "vartamana",
    volitive_mode: "adhimoksha",
  };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/models/v1/me/companion") {
      return res.end(
        JSON.stringify({
          slots: {
            classifier: { model: null, backup_model: null },
            oracle_read: { model: null, backup_model: null },
            oracle: { model: null, backup_model: null },
          },
          defaults: {
            classifier: { model: "synth-cls", backup_model: null },
            oracle_read: { model: "synth-read", backup_model: null },
            oracle: { model: "synth-oracle", backup_model: null },
          },
        }),
      );
    }
    if (req.url === "/api/models/v1/chat/completions") {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const source = String(req.headers["x-nks-usage-source"] ?? "");
      modelCalls.push({ model: body.model, source, reasoning: body.reasoning });
      let content;
      if (mode === "fallback") {
        content =
          source === "oracle.classify"
            ? JSON.stringify({
                speechPerson: "first",
                route: "fallback",
                fallbackReason: "unclassified_probe",
                intentCluster: "probe",
              })
            : JSON.stringify({
                fallback_reason: "unclassified_probe",
                intent_cluster: "probe",
                summary: "Real bundle fallback resolved via ModelPort.",
                ceiling_note: "record_only",
              });
      } else {
        locatorStep++;
        if (locatorStep === 1) {
          content = JSON.stringify({
            speechPerson: "first",
            route: "locator",
            fallbackReason: null,
            intentCluster: null,
          });
        } else if (locatorStep === 2) {
          content = JSON.stringify({
            kind: "search",
            subjects: [
              {
                subject: "oracle-engine",
                criterion: "what is recorded about #13312",
                lexical: ["oracle-engine", "13312"],
                semantic: ["local oracle-engine bridge", "dev path bundle"],
                anchorIndexes: [],
              },
            ],
          });
        } else if (locatorStep === 3) {
          content = JSON.stringify({ subjects: [{ candidateIndexes: [0] }] });
        } else {
          content = JSON.stringify({ edges: [], reformulation: null });
        }
      }
      return res.end(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { role: "assistant", content } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
      );
    }
    const msg = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", "real-probe");
    if (msg.method === "tools/call")
      mcpCalls.push({ name: msg.params?.name, raw: req.headers["x-iskron-raw-data"] });
    const toolName = msg.params?.name;
    const rawStructured =
      toolName === "iskron_search"
        ? {
            raw_data: "v1",
            tool: "iskron_search",
            complete: true,
            responses: [
              {
                method: "GET",
                path: "/graph/v1/realms/{realm}/nodes",
                status: 200,
                body: { items: [rawNode], total: 1, accepted: 1 },
              },
            ],
          }
        : toolName === "iskron_semantic_search"
          ? {
              raw_data: "v1",
              tool: "iskron_semantic_search",
              complete: true,
              responses: [
                {
                  method: "GET",
                  path: "/graph/v1/realms/{realm}/search/semantic",
                  status: 200,
                  body: { mode: "hybrid", results: [{ ...rawNode, score: 0.9 }] },
                },
              ],
            }
          : {
              raw_data: "v1",
              tool: "iskron_look",
              complete: true,
              responses: [
                {
                  method: "GET",
                  path: "/graph/v1/realms/{realm}/nodes/{id}",
                  status: 200,
                  body: { ...rawNode, edges: [] },
                },
              ],
            };
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          }
        : { content: [{ type: "text", text: "ok" }], structuredContent: rawStructured };
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const cleanEnv = { ...process.env };
  delete cleanEnv.ISKRON_SPAWNED_FOR;
  delete cleanEnv.ISKRON_BRIDGE_AUTH_DIR;
  const proc = spawn(
    NODE,
    [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle"],
    {
      cwd: dir,
      env: {
        ...cleanEnv,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_ORACLE_ENGINE_PATH: realBundle,
        ISKRON_ORACLE_API_BASE: `${url}/api`,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  t.after(() => proc.kill());
  let buf = "";
  let seq = 0;
  const pending = new Map();
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      pending.get(msg.id)?.(msg);
    }
  });
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, resolve);
      setTimeout(() => reject(new Error(`timeout ${method}`)), 15000).unref();
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { "iskron/structured": true } },
    clientInfo: { name: "real-bundle-probe", version: "1" },
  });

  // 1. Real bundle fallback route (classifier -> oracle -> kind: "fallback" with RoutingReceipt):
  const fbReply = await call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Свободный вопрос про стратегию",
      why: "проверка fallback-маршрута реального бандла",
      provenance: "проба",
    },
  });
  assert.equal(Boolean(fbReply.result?.isError), false, JSON.stringify(fbReply));
  assert.equal(fbReply.result.structuredContent.kind, "fallback");
  assert.equal(fbReply.result.structuredContent.routing.route_id, "fallback");
  assert.equal(fbReply.result.structuredContent.routing.fell_back, true);
  assert.match(textOf(fbReply), /Real bundle fallback resolved via ModelPort/);
  assert.deepEqual(
    fbReply.result._meta["iskron/mediator"].routing,
    fbReply.result.structuredContent.routing,
  );
  assert.ok(modelCalls.some((c) => c.model === "synth-cls" && c.source === "oracle.classify"));
  assert.ok(modelCalls.some((c) => c.model === "synth-oracle" && c.source === "oracle.write"));

  // 2. Real bundle locator route (classifier -> GraphPort raw v1 search/semantic_search/look -> oracle_read):
  mode = "locator";
  const locReply = await call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Что записано о #13312?",
      why: "проверка GraphPort raw v1 и oracle_read",
      provenance: "проба",
    },
  });
  assert.ok(locReply.result?.structuredContent?.routing, JSON.stringify(locReply));
  assert.ok(modelCalls.some((c) => c.model === "synth-read" && c.source === "oracle.read"));
  assert.ok(mcpCalls.some((c) => c.name === "iskron_search" && c.raw === "v1"));
  assert.ok(mcpCalls.some((c) => c.name === "iskron_semantic_search" && c.raw === "v1"));
  assert.ok(mcpCalls.some((c) => c.name === "iskron_look" && c.raw === "v1"));
  assert.ok(!mcpCalls.some((c) => c.name === "iskron_oracle"));
});
