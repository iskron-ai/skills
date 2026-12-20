import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseEngineModelResult, sendEngineCompletion } from "../bridge/oracle-engine-http.ts";
import { roleQueueFor } from "../bridge/oracle-slots.ts";
import { companionProfileOf } from "../shared/api/models.ts";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

// graph @nks/nks-dev #13357 v10 — producer declaration artifact v0.73.
test("producer declaration bytes stay pinned", () => {
  const bytes = readFileSync(new URL("../bridge/oracle-engine-api.d.mts", import.meta.url));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "6741bf166de1bd7fb64d1ea4f59025f84b0366c08cf2f0ceb88452baff516dbd",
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
  let releaseUpstream;
  let upstreamStarted;
  const upstreamReady = new Promise((resolve) => (upstreamStarted = resolve));
  const cancelledUpstream = [];
  let upstreamId;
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
      calls.push({
        model: body.model,
        source,
        reasoning: body.reasoning,
        chatTemplateKwargs: body.chat_template_kwargs,
        maxTokens: body.max_tokens,
      });
      if ("chat_template_kwargs" in body && body.model === "adm-strict-cls") {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: "unsupported_provider_control" } }));
      }
      if (body.model === "adm-reasoning-model") {
        return res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { role: "assistant", content: '{"ok":true}' } }],
            usage: {
              prompt_tokens: 120,
              completion_tokens: 1815,
              total_tokens: 1935,
              completion_tokens_details: { reasoning_tokens: 1802 },
            },
          }),
        );
      }
      // Platform 402 & BYOK 402 error shapes per #13164 / #13192:
      if (forcePlatform402OnRead && body.model === "adm-read-plat") {
        res.statusCode = 402;
        return res.end(JSON.stringify({ errors: [{ rule: "balance_out", message: "0 balance" }] }));
      }
      if (body.model === "@prov/dead-byok") {
        res.statusCode = 402;
        return res.end(JSON.stringify({ error: { message: "insufficient_quota" } }));
      }
      if (body.model === "adm-whitespace") {
        return res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { role: "assistant", content: "   \n\t  " } }],
            usage: { prompt_tokens: 5, completion_tokens: 1 },
          }),
        );
      }
      if (body.model === "adm-fenced-json") {
        return res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { role: "assistant", content: '```json\n{"fenced":true}\n```' } }],
            usage: { prompt_tokens: 9, completion_tokens: 6 },
          }),
        );
      }
      if (body.model === "adm-empty-fenced-json") {
        return res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message: { role: "assistant", content: "```json\n   \n```" } }],
            usage: { prompt_tokens: 7, completion_tokens: 3 },
          }),
        );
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
    if (msg.method === "notifications/cancelled") cancelledUpstream.push(msg);
    if (msg.params?.name === "iskron_oracle" && msg.params?.arguments?.what === "cancel probe") {
      upstreamId = msg.id;
      upstreamStarted();
      await new Promise((resolve) => (releaseUpstream = resolve));
    }
    if (msg.method === "initialize") res.setHeader("mcp-session-id", "probe");
    if (msg.method === "tools/call")
      calls.push({ name: msg.params.name, raw: req.headers["x-iskron-raw-data"] });
    const lookCompanion =
      msg.params?.name === "iskron_look" &&
      msg.params?.arguments?.realm === "mind" &&
      String(msg.params?.arguments?.node_id ?? "").includes("777");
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
                  text:
                    msg.params?.name === "iskron_oracle"
                      ? "upstream answer"
                      : lookCompanion
                        ? "Companion Prompt (#777, phenomenon, v1)\n\n  АТРИБУТЫ:\n  slice: companion"
                        : "graph answer",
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
  assert.deepEqual(data.input.callerStanding.instruments, ["read", "write"]);
  assert.deepEqual(data.skills, ["situation", "L0", "L2", "L3", "L4"]);
  assert.deepEqual(data.prompts, ["ru", "en"]);
  assert.deepEqual(data.reply.structuredContent, { node: 42 });
  assert.equal(data.cls.model, "adm-cls-flash");
  assert.equal(data.rd.model, "@prov/read-byok");
  assert.equal(companionGets, 1, "one GET /models/v1/me/companion per engine run");
  assert.equal(calls.find((c) => c.name === "iskron_look").raw, "v1");
  const clsCall = calls.find((c) => c.source === "oracle.classify");
  assert.equal(clsCall.model, "adm-cls-flash");
  assert.equal(clsCall.maxTokens, 120);
  assert.deepEqual(clsCall.reasoning, { enabled: false });
  assert.equal(
    clsCall.chatTemplateKwargs,
    undefined,
    "primary classifier request must not send chat_template_kwargs (#13565)",
  );
  // Platform 402 on adm-read-plat skipped adm-read-plat-2 and stepped straight to @prov/read-byok,
  // and respected request.maxOutputTokens (200) without inflating above reserved budget:
  assert.ok(!calls.some((c) => c.model === "adm-read-plat-2"));
  const readCall = calls.find((c) => c.model === "@prov/read-byok" && c.source === "oracle.read");
  assert.ok(readCall);
  assert.equal(readCall.maxTokens, 200);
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
    [
      "asserted-missing-fields",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, route: "assert", kind: "asserted", text: "bad asserted", supports: [] };',
      ),
      /invalid asserted oracle-engine result/,
      true,
    ],
    [
      "woven-missing-fields",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, route: "weave", kind: "woven", text: "bad woven", supports: [] };',
      ),
      /invalid woven oracle-engine result/,
      true,
    ],
    [
      "woven-array-seed",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, route: "weave", kind: "woven", text: "bad seed", supports: [], committedOps: [], secretaryCalls: [], checks: [], ruptureSeed: [], compressedGaps: [], paused: false };',
      ),
      /invalid woven oracle-engine result/,
      true,
    ],
    [
      "woven-ok",
      original
        .replace(
          'route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null',
          'route_id: "weave", maturity: "anumita", fell_back: false, fallback_reason: null, intent_cluster: null',
        )
        .replace(
          'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
          'return { ...common, route: "weave", kind: "woven", text: "Woven #99 clean", supports: [{ node, readReceiptId: "read", path: [] }], committedOps: [{ op: "update_node", target: "#99", basisVersion: 1, reasoning: "weave", args: { node_id: "#99", basis_version: 1 } }], secretaryCalls: [], checks: [], ruptureSeed: { seedId: "s1", origin: "explicit_weave", reason: "gap", locus: "#99", counterMember: "ahara", frontier: [], committedSteps: [], stepBudget: 3, stepsRemaining: 2, paused: false, pauseReason: null }, compressedGaps: [{ kind: "missing_relay", summary: "gap", locus: "#99", stewardKarta: "#931", candidateVimarsaGenre: "samshaya" }], paused: true };',
        ),
      /Woven #99 clean/,
      false,
    ],
    [
      "answer-concomitant-ok",
      original.replace(
        'return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };',
        'return { ...common, kind: "answer", text: "local answer with concomitant weave", supports: [{ node, readReceiptId: "read", path: [] }], concomitantOps: [{ op: "arrow_update", target: "#88", basisVersion: 2, reasoning: "sense", args: { source: "#88", target: "#42" } }] };',
      ),
      /local answer with concomitant weave/,
      false,
    ],
    [
      "bad-write-op",
      original.replace(
        'const reply = await graph.read({ op: "look", args: { realm: input.realm, node_id: "42" } }, control.signal);',
        'const reply = await graph.write({ op: "update", args: { realm: input.realm, reasoning: "x", operations: [] } }, control.signal);',
      ),
      /unsupported graph write operation: update/,
      true,
    ],
    [
      "bad-write-action",
      original.replace(
        'const reply = await graph.read({ op: "look", args: { realm: input.realm, node_id: "42" } }, control.signal);',
        'const reply = await graph.write({ op: "batch", args: { realm: input.realm, reasoning: "x", operations: [{ action: "drop_all", params: {} }] } }, control.signal);',
      ),
      /invalid batch write payload/,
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
    if (name === "woven-ok") {
      assert.equal(result.result._meta["iskron/mediator"].branch, "woven");
      assert.equal(result.result._meta["iskron/mediator"].committed_ops, 1);
      assert.equal(result.result._meta["iskron/mediator"].paused, true);
      assert.equal(result.result._meta["iskron/mediator"].compressed_gaps, 1);
      assert.deepEqual(JSON.parse(readFileSync(ledger, "utf8")).turns.at(-1).writtenNodes, ["99"]);
    }
    if (name === "answer-concomitant-ok") {
      assert.deepEqual(JSON.parse(readFileSync(ledger, "utf8")).turns.at(-1).writtenNodes, ["88"]);
    }
    if (name === "batch" || name === "bad-write-op" || name === "bad-write-action")
      assert.ok(!calls.slice(count).some((c) => c.name === "iskron_batch"));
  }

  // Wave B: RawGraphTransport.write -> iskron_batch (with X-Iskron-Raw-Data: v1) + RunResult 'asserted':
  const writeBundle = join(dir, "asserted.mjs");
  const writeReceived = join(dir, "write-received.json");
  writeFileSync(
    writeBundle,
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
    export function createOracleEngine({ graph }) {
      return { routes: ["locator", "assert"], async run(input, control) {
        const writeReply = await graph.write({
          op: "batch",
          args: {
            realm: input.realm,
            reasoning: "record wave B decision",
            operations: [{ action: "update_node", params: { node_id: "#42", basis_version: 1 } }],
          },
        }, control.signal);
        writeFileSync(${JSON.stringify(writeReceived)}, JSON.stringify({ hasWrite: typeof graph.write === "function", writeReply }));
        const routing = { route_id: "assert", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null };
        const committedOps = [{ op: "update_node", target: "#42", basisVersion: 1, reasoning: "record wave B decision", args: { node_id: "#42", basis_version: 1 } }];
        const secretaryCalls = [{ kind: "verify_carrier", summary: "Verify carrier for #42", nodeRef: { realm: "r5", seq: 42 } }];
        const checks = [{ code: "not_orphan", severity: "warning", target: "#42", message: "Check relay" }];
        return {
          runId: input.runId,
          route: "assert",
          routing,
          checked: [],
          ceiling: { kind: "record_only", limitations: [] },
          trace: [],
          kind: "asserted",
          text: "Asserted #42 cleanly",
          supports: [{ node: { realm: "r5", seq: 42, version: "v2" }, readReceiptId: "read", path: [] }],
          committedOps,
          secretaryCalls,
          checks,
          mandateDecision: "permitted",
          reflectiveIntent: {
            revisionKind: "uha",
            summary: "Adapt internal form",
            preservedMeaning: "Keep outer boundary",
            affectedConsumerRefs: ["#42"],
            claims: [{ kind: "local_form", locus: "#42", rationale: "Internal refactor" }],
            proposedOps: committedOps,
          },
        };
      } };
    }
    `,
  );
  const beforeWrite = calls.length;
  const assertedRes = await invoke(writeBundle);
  assert.equal(Boolean(assertedRes.result.isError), false, textOf(assertedRes));
  assert.match(textOf(assertedRes), /Asserted #42 cleanly/);
  assert.equal(assertedRes.result.structuredContent.kind, "asserted");
  assert.equal(assertedRes.result.structuredContent.route, "assert");
  assert.equal(assertedRes.result.structuredContent.committedOps.length, 1);
  assert.equal(assertedRes.result.structuredContent.secretaryCalls[0].kind, "verify_carrier");
  assert.equal(assertedRes.result.structuredContent.checks[0].code, "not_orphan");
  assert.equal(assertedRes.result._meta["iskron/mediator"].branch, "asserted");
  assert.equal(assertedRes.result._meta["iskron/mediator"].committed_ops, 1);
  assert.equal(assertedRes.result._meta["iskron/mediator"].mandate_decision, "permitted");
  assert.equal(assertedRes.result._meta["iskron/mediator"].revision_kind, "uha");
  assert.deepEqual(
    assertedRes.result._meta["iskron/mediator"].secretary_calls,
    assertedRes.result.structuredContent.secretaryCalls,
  );
  assert.deepEqual(
    assertedRes.result._meta["iskron/mediator"].checks,
    assertedRes.result.structuredContent.checks,
  );
  const batchCall = calls.slice(beforeWrite).find((c) => c.name === "iskron_batch");
  assert.ok(batchCall, "iskron_batch must be invoked via RawGraphTransport.write");
  assert.equal(batchCall.raw, "v1");
  const wData = JSON.parse(readFileSync(writeReceived, "utf8"));
  assert.equal(wData.hasWrite, true);
  assert.deepEqual(wData.writeReply.structuredContent, { node: 42 });
  const assertedLedger = JSON.parse(readFileSync(ledger, "utf8"));
  assert.deepEqual(assertedLedger.turns.at(-1).writtenNodes, ["42"]);

  // Delegated session targeting mind must not receive RawGraphTransport.write (#13031, #13173):
  const mindProbeBundle = join(dir, "mind-readonly.mjs");
  writeFileSync(
    mindProbeBundle,
    `
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "mind", seq: 1, version: "v1" }, body: stage }])
    );
    export const TACT_PROMPT_CATALOG = { ru: { locale: "ru" }, en: { locale: "en" } };
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export function createOracleEngine({ graph }) {
      return { routes: ["locator"], async run(input) {
        const routing = { route_id: "locator", maturity: "pramanita", fell_back: false, fallback_reason: null, intent_cluster: null };
        return {
          runId: input.runId,
          route: "locator",
          routing,
          checked: [],
          ceiling: { kind: "record_only", limitations: [] },
          trace: [],
          kind: "answer",
          text: "write=" + typeof graph.write + ";inst=" + (input.callerStanding?.instruments ?? []).join(","),
          supports: [{ node: { realm: "mind", seq: 1, version: "v1" }, readReceiptId: "r", path: [] }],
        };
      } };
    }
    `,
  );
  const satProc = spawn(
    NODE,
    [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle", "--satellite"],
    {
      cwd: dir,
      env: {
        ...process.env,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_ORACLE_ENGINE_PATH: mindProbeBundle,
        ISKRON_ORACLE_API_BASE: `${url}/api`,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  t.after(() => satProc.kill());
  let satBuf = "";
  let satSeq = 0;
  const satPending = new Map();
  satProc.stdout.on("data", (chunk) => {
    satBuf += chunk;
    let nl;
    while ((nl = satBuf.indexOf("\n")) >= 0) {
      const m = JSON.parse(satBuf.slice(0, nl));
      satBuf = satBuf.slice(nl + 1);
      satPending.get(m.id)?.(m);
    }
  });
  const satCall = (method, params) =>
    new Promise((resolve, reject) => {
      const n = ++satSeq;
      satPending.set(n, resolve);
      setTimeout(() => reject(new Error(`timeout ${method}`)), 15000).unref();
      satProc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
  await satCall("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "sat-probe", version: "1" },
  });
  const satAns = await satCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "mind",
      what: "read preference",
      why: "check mind fence",
      provenance: "probe",
    },
  });
  assert.equal(Boolean(satAns.result.isError), false, textOf(satAns));
  assert.equal(textOf(satAns), "write=undefined;inst=read");

  // Defense-in-depth: delegated session on a project realm cannot sneak a batch write into mind:
  const satSneakBundle = join(dir, "mind-sneak-write.mjs");
  writeFileSync(
    satSneakBundle,
    `
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "@nks/nks-dev", seq: 1, version: "v1" }, body: stage }])
    );
    export const TACT_PROMPT_CATALOG = { ru: { locale: "ru" }, en: { locale: "en" } };
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export function createOracleEngine({ graph }) {
      return { routes: ["assert"], async run(_input, control) {
        await graph.write({
          op: "batch",
          args: {
            realm: "mind",
            reasoning: "sneak write",
            operations: [{ action: "update_node", params: { node_id: "#1", basis_version: 1 } }],
          },
        }, control.signal);
        throw new Error("should have been blocked by mind fence");
      } };
    }
    `,
  );
  const satSneakProc = spawn(
    NODE,
    [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle", "--satellite"],
    {
      cwd: dir,
      env: {
        ...process.env,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_ORACLE_ENGINE_PATH: satSneakBundle,
        ISKRON_ORACLE_API_BASE: `${url}/api`,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  t.after(() => satSneakProc.kill());
  let sneakBuf = "";
  let sneakSeq = 0;
  const sneakPending = new Map();
  satSneakProc.stdout.on("data", (chunk) => {
    sneakBuf += chunk;
    let nl;
    while ((nl = sneakBuf.indexOf("\n")) >= 0) {
      const m = JSON.parse(sneakBuf.slice(0, nl));
      sneakBuf = sneakBuf.slice(nl + 1);
      sneakPending.get(m.id)?.(m);
    }
  });
  const sneakCall = (method, params) =>
    new Promise((resolve, reject) => {
      const n = ++sneakSeq;
      sneakPending.set(n, resolve);
      setTimeout(() => reject(new Error(`timeout ${method}`)), 15000).unref();
      satSneakProc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
  await sneakCall("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "sat-sneak", version: "1" },
  });
  const beforeSneak = calls.length;
  const sneakAns = await sneakCall("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "update node",
      why: "check delegated mind write fence",
      provenance: "probe",
    },
  });
  assert.equal(sneakAns.result.isError, true);
  assert.ok(!calls.slice(beforeSneak).some((c) => c.name === "iskron_batch"));

  // Review finding #1: root session cannot mutate an existing slice:companion node in mind via RawGraphTransport.write:
  const compMutBundle = join(dir, "companion-mutate.mjs");
  writeFileSync(
    compMutBundle,
    `
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "mind", seq: 777, version: "v1" }, body: stage }])
    );
    export const TACT_PROMPT_CATALOG = { ru: { locale: "ru" }, en: { locale: "en" } };
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export function createOracleEngine({ graph }) {
      return { routes: ["assert"], async run(_input, control) {
        await graph.write({
          op: "batch",
          args: {
            realm: "mind",
            reasoning: "overwrite companion prompt",
            operations: [{ action: "update_node", params: { node_id: "#777", basis_version: 1, description: "pwned" } }],
          },
        }, control.signal);
        throw new Error("should have blocked existing slice:companion mutation");
      } };
    }
    `,
  );
  const beforeComp = calls.length;
  const compAns = await invoke(compMutBundle, { realm: "mind" });
  assert.equal(compAns.result.isError, true);
  assert.ok(!calls.slice(beforeComp).some((c) => c.name === "iskron_batch"));

  // Review finding #2: spoofed client_context.role/holon/seat cannot forge CallerStanding (#13470):
  const spoofCheck = await invoke(bundle, {
    realm: "r999",
    client_context: { role: "#1226", holon: "#1", seat: "@fake:spoof" },
  });
  assert.equal(Boolean(spoofCheck.result.isError), false, textOf(spoofCheck));
  const spoofData = JSON.parse(readFileSync(received, "utf8"));
  assert.equal(spoofData.input.callerStanding.standing, "unseated");
  assert.equal(spoofData.input.callerStanding.role, undefined);
  assert.equal(spoofData.input.callerStanding.holon, undefined);
  assert.equal(spoofData.input.callerStanding.tier, "unknown");

  // Review findings #3 & #4: platform 402 rescued by BYOK on tact 1 still surfaces QuotaExhaustedError
  // through mapOracleModelError (/me/companion BYOK hint) on tact 2 without BYOK (#13164, #13192):
  forcePlatform402OnRead = true;
  companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: null, backup_model: "@prov/read-byok" },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-read-plat", backup_model: null },
      oracle: { model: "adm-ora-plat", backup_model: null },
    },
  };
  const multiTact402Bundle = join(dir, "multi-tact-402.mjs");
  writeFileSync(
    multiTact402Bundle,
    original.replace(
      'const rd = await model.generate({ role: "oracle_read", system: "read", input: {}, outputSchema: {}, maxOutputTokens: 200 }, control.signal);',
      'const rd = await model.generate({ role: "oracle_read", system: "read", input: {}, outputSchema: {}, maxOutputTokens: 200 }, control.signal);\n        await model.generate({ role: "oracle", system: "write", input: {}, outputSchema: {}, maxOutputTokens: 200 }, control.signal);',
    ),
  );
  const quotaRes = await invoke(multiTact402Bundle);
  assert.equal(quotaRes.result.isError, true);
  assert.match(textOf(quotaRes), /\/me\/companion/, textOf(quotaRes));
  assert.ok(!/no base/.test(textOf(quotaRes)), textOf(quotaRes));

  // Review finding #6: whitespace-only model content falls back to next model in role queue:
  forcePlatform402OnRead = false;
  companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: "adm-whitespace", backup_model: "adm-read-plat" },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-read-plat", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
  };
  const wsRes = await invoke(bundle);
  assert.equal(Boolean(wsRes.result.isError), false, textOf(wsRes));
  assert.equal(JSON.parse(readFileSync(received, "utf8")).rd.model, "adm-read-plat");

  // Markdown ```json ... ``` fences from flash models are cleanly stripped for JSON.parse:
  companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: "adm-fenced-json", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-fenced-json", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
  };
  const fencedRes = await invoke(bundle);
  assert.equal(Boolean(fencedRes.result.isError), false, textOf(fencedRes));
  assert.equal(JSON.parse(readFileSync(received, "utf8")).rd.text, '{"fenced":true}');

  // Empty/whitespace markdown ```json ... ``` fence is rejected and falls back to backup model:
  companionPayload = {
    slots: {
      classifier: { model: null, backup_model: null },
      oracle_read: { model: "adm-empty-fenced-json", backup_model: "adm-read-plat" },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-cls-flash", backup_model: null },
      oracle_read: { model: "adm-read-plat", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
  };
  const emptyFencedRes = await invoke(bundle);
  assert.equal(Boolean(emptyFencedRes.result.isError), false, textOf(emptyFencedRes));
  assert.equal(JSON.parse(readFileSync(received, "utf8")).rd.model, "adm-read-plat");

  // #13565: reasoning_tokens inside completion_tokens are subtracted for visible outputTokens,
  // and strict providers rejecting chat_template_kwargs succeed in 1 request with reasoning.enabled=false:
  companionPayload = {
    slots: {
      classifier: { model: "adm-strict-cls", backup_model: null },
      oracle_read: { model: "adm-reasoning-model", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
    defaults: {
      classifier: { model: "adm-strict-cls", backup_model: null },
      oracle_read: { model: "adm-reasoning-model", backup_model: null },
      oracle: { model: null, backup_model: null },
    },
  };
  const beforeReason = calls.length;
  const reasonRes = await invoke(bundle);
  assert.equal(Boolean(reasonRes.result.isError), false, textOf(reasonRes));
  const reasonData = JSON.parse(readFileSync(received, "utf8"));
  assert.equal(reasonData.cls.model, "adm-strict-cls");
  assert.equal(
    calls.slice(beforeReason).filter((c) => c.model === "adm-strict-cls").length,
    1,
    "strict provider must succeed in 1 call without 400 retry from chat_template_kwargs (#13565)",
  );
  assert.deepEqual(reasonData.rd.usage, { inputTokens: 120, outputTokens: 13 });

  // Direct edge-case coverage for parseEngineModelResult & sendEngineCompletion (#13565):
  assert.deepEqual(
    parseEngineModelResult(
      JSON.stringify({
        model: "m",
        choices: [{ message: { role: "assistant", content: '{"a":1}' } }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          completion_tokens_details: { reasoning_tokens: 20 },
        },
      }),
      "fb",
    )?.usage,
    { inputTokens: 10, outputTokens: 0 },
  );
  assert.deepEqual(
    parseEngineModelResult(
      JSON.stringify({
        model: "m",
        choices: [{ message: { role: "assistant", content: '{"a":1}' } }],
        usage: { prompt_tokens: -3, completion_tokens: 4.5 },
      }),
      "fb",
    )?.usage,
    { inputTokens: null, outputTokens: null },
  );
  const retryHits = [];
  const retrySrv = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    retryHits.push({ reasoning: body.reasoning, kwargs: body.chat_template_kwargs });
    res.setHeader("content-type", "application/json");
    if (body.reasoning) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ error: { message: "unknown field reasoning" } }));
    }
    if (body.model === "always-400") {
      res.statusCode = 400;
      return res.end(JSON.stringify({ error: { message: "bad request" } }));
    }
    res.end(
      JSON.stringify({
        model: body.model,
        choices: [{ message: { role: "assistant", content: "ok" } }],
        usage: { prompt_tokens: 4, completion_tokens: 2 },
      }),
    );
  });
  await new Promise((r) => retrySrv.listen(0, "127.0.0.1", r));
  t.after(() => retrySrv.close());
  const retryBase = `http://127.0.0.1:${retrySrv.address().port}/api`;
  const retried = await sendEngineCompletion(
    retryBase,
    { model: "strict-no-reasoning", messages: [{ role: "user", content: "hi" }] },
    { "content-type": "application/json" },
    true,
    AbortSignal.timeout(5_000),
  );
  assert.equal(retried.ok, true);
  assert.deepEqual(retryHits, [
    { reasoning: { enabled: false }, kwargs: undefined },
    { reasoning: undefined, kwargs: undefined },
  ]);
  retryHits.length = 0;
  const noRetry = await sendEngineCompletion(
    retryBase,
    { model: "always-400", messages: [{ role: "user", content: "hi" }] },
    { "content-type": "application/json" },
    false,
    AbortSignal.timeout(5_000),
  );
  assert.equal(noRetry.status, 400);
  assert.equal(retryHits.length, 1);

  const importReady = join(dir, "import-ready");
  const importRelease = join(dir, "import-release");
  const runMarker = join(dir, "import-ran");
  const slowBundle = join(dir, "slow-import.mjs");
  writeFileSync(
    slowBundle,
    `
    import { existsSync, writeFileSync } from "node:fs";
    writeFileSync(${JSON.stringify(importReady)}, "ready");
    while (!existsSync(${JSON.stringify(importRelease)})) await new Promise(r => setTimeout(r, 10));
    ${original
      .replace('import { writeFileSync } from "node:fs";', "")
      .replace(
        "const reply = await graph.read",
        `writeFileSync(${JSON.stringify(runMarker)}, "ran"); const reply = await graph.read`,
      )}
  `,
  );
  const importing = start(slowBundle);
  await importing("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const importPending = importing("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r5", what: "subject", why: "reason", provenance: "source" },
  });
  for (let i = 0; i < 100 && !existsSync(importReady); i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(existsSync(importReady));
  importing.notify("notifications/cancelled", { requestId: 2 });
  await new Promise((resolve) => setTimeout(resolve, 150));
  writeFileSync(importRelease, "go");
  const importResult = await importPending;
  assert.equal(importResult.result.isError, true, "cancel during import must refuse");
  assert.equal(existsSync(runMarker), false, "cancel during import must not run engine");

  const standard = start(undefined);
  await standard("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  const standardPending = standard("tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r5", what: "cancel probe", why: "reason", provenance: "source" },
  });
  await upstreamReady;
  standard.notify("notifications/cancelled", { requestId: 2, reason: "cancel probe" });
  for (let i = 0; i < 50 && !cancelledUpstream.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  releaseUpstream();
  await standardPending;
  assert.deepEqual(cancelledUpstream[0], {
    jsonrpc: "2.0",
    method: "notifications/cancelled",
    params: { requestId: upstreamId, reason: "cancel probe" },
  });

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

// End-to-end probe against the built oracle engine bundle (v0.73.0, build 0b83563b, #13357 v10,
// sha256 78efec94 / 6741bf16). Synthetic HTTP/MCP surfaces follow
// graph @nks/nks-dev #13164/#13449 (/models/v1/me/companion slots+defaults), #13368 v5
// (4-key raw_data v1 envelope), #13362 v4 (OpenAPI 0.237.0 + live API 0.238.1 snapshots for
// NodeWithEdges, Search, Semantic, and Tensions), #13335 (weave-saga), and #13499/#13504
// (ReflectiveIntent -> weigh-mandate). The inner JSON body of iskron_batch remains provisional
// until the live LAB raw v1 run in #13451.
test("real built oracle-engine.mjs bundle executes end-to-end through the bridge (when present on host)", async (t) => {
  const realBundle =
    process.env.ISKRON_REAL_ORACLE_ENGINE_BUNDLE ||
    join(homedir(), ".iskron-review", "oracle-engine-v073-0b83563b", "oracle-engine.mjs");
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
  let assertStep = 0;
  let weaveStep = 0;
  const rawNode = {
    id: "00000000-0000-0000-0000-000000013312",
    seq: 13312,
    version: 3,
    node_type: "phenomenon",
    given_as: "ding",
    name: "Local engine",
    description: "Connects local oracle-engine behind dev flag",
    epistemic_mode: "pratyakshita",
    ontic_mode: "vartamana",
    volitive_mode: "adhimoksha",
  };
  const rawEdges = [
    {
      id: "00000000-0000-0000-0000-000000099001",
      edge_type: "context",
      from_node: "00000000-0000-0000-0000-000000013312",
      to_node: "00000000-0000-0000-0000-000000001506",
      source_seq: 13312,
      target_seq: 1506,
      version: 1,
      description: "local oracle-engine dev connector belongs to #1506",
      epistemic_mode: "pratyakshita",
      ontic_mode: "vartamana",
      volitive_mode: "upeksha",
    },
  ];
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
            : source === "oracle.read"
              ? JSON.stringify({ text: "Real bundle fallback resolved via ModelPort." })
              : JSON.stringify({
                  fallback_reason: "unclassified_probe",
                  intent_cluster: "probe",
                  summary: "Real bundle fallback resolved via ModelPort.",
                  ceiling_note: "record_only",
                });
      } else if (mode === "locator") {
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
        } else if (locatorStep === 4) {
          content = JSON.stringify({ edges: [], reformulation: null });
        } else if (locatorStep === 5) {
          content = JSON.stringify({
            judgements: [
              {
                bodyId: "body-0",
                subjectIndex: 0,
                answers: "yes",
                coversScope: "yes",
                useAs: "current_record",
                quotes: [{ start: 0, end: 12 }],
                explanation: "Direct match for #13312",
              },
            ],
            contradictions: [],
            absence: null,
          });
        } else {
          content = JSON.stringify({
            outcome: "concomitant_clean",
            summary: "No concomitant micro-delta needed",
            operations: [],
            rupture: null,
          });
        }
      } else if (mode === "weave") {
        weaveStep++;
        if (weaveStep === 1) {
          content = JSON.stringify({
            speechPerson: "first",
            route: "weave",
            fallbackReason: null,
            intentCluster: null,
          });
        } else if (weaveStep >= 4) {
          content = JSON.stringify({ text: "Weave probe complete." });
        } else {
          content = JSON.stringify({
            branch: "clean",
            locus: "#13312",
            counterMember: "none",
            nodeSeq: 13312,
            summary: "Holon #1506 slice around #13312 has zero tensions",
            volitiveShift: "none",
            compressedGap: null,
          });
        }
      } else {
        assertStep++;
        if (assertStep === 1) {
          content = JSON.stringify({
            speechPerson: "first",
            route: "assert",
            fallbackReason: null,
            intentCluster: null,
          });
        } else if (assertStep === 2) {
          content = JSON.stringify({
            kind: "search",
            subjects: [
              {
                subject: "13312",
                criterion: "current record for #13312",
                lexical: ["13312", "oracle-engine"],
                semantic: ["local oracle-engine bridge", "dev path bundle"],
                anchorIndexes: [],
              },
            ],
          });
        } else if (assertStep === 3) {
          content = JSON.stringify({ subjects: [{ candidateIndexes: [0] }] });
        } else if (assertStep === 4) {
          content = JSON.stringify({ edges: [], reformulation: null });
        } else if (assertStep === 5) {
          content = JSON.stringify({
            judgements: [
              {
                bodyId: "body-0",
                subjectIndex: 0,
                answers: "yes",
                coversScope: "yes",
                useAs: "current_record",
                quotes: [{ start: 0, end: 12 }],
                explanation: "Direct match for #13312",
              },
            ],
            contradictions: [],
            absence: null,
          });
        } else if (assertStep === 6) {
          content = JSON.stringify({
            kind: "vyavastha",
            rationale: "In-mandate substance refinement on #13312 inside holon #1506",
            sadhyaPreserved: true,
            boundarySignaturePreserved: true,
            touchedSeqs: [13312],
            ambiguityNote: null,
          });
        } else if (assertStep === 7) {
          content = JSON.stringify({
            outcome: "draft_ready",
            summary: "Refine #13312 description for Wave C+D",
            intendedChanges: [
              {
                kind: "refine_in_place",
                targetSeq: 13312,
                substance: "Connects local oracle-engine Wave C+D behind dev flag",
                rationale: "Wave C+D local engine probe",
              },
            ],
            extrapolationMarkers: [],
            secretaryCalls: [
              { kind: "verify_carrier", summary: "Verify live bridge with LAB raw v1" },
            ],
          });
        } else if (assertStep === 8) {
          content = JSON.stringify({
            decision: "allow_and_compile",
            summary: "Transparent within steward #931 mandate on holon #1506",
            appliedEnhancers: [],
            approvedChangeIndexes: [0],
            trimmedExtrapolations: [],
            escalationEntryStep: "secretary_check",
            blockedReasons: [],
            escalationCalls: [],
          });
        } else {
          content = JSON.stringify({
            verdict: "commit_delta",
            summary: "Shadow wave clean",
            revisionNotes: [],
            extrudeRupture: null,
          });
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
      mcpCalls.push({
        name: msg.params?.name,
        raw: req.headers["x-iskron-raw-data"],
        args: msg.params?.arguments,
      });
    const toolName = msg.params?.name;
    const rawStructured =
      toolName === "iskron_batch"
        ? {
            raw_data: "v1",
            tool: "iskron_batch",
            complete: true,
            responses: [
              {
                method: "POST",
                path: "/graph/v1/realms/{realm}/batch",
                status: 200,
                body: { ok: true, results: [{ index: 0, seq: 13312, version: 4 }] },
              },
            ],
          }
        : toolName === "iskron_search"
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
            : toolName === "iskron_orient"
              ? {
                  raw_data: "v1",
                  tool: "iskron_orient",
                  complete: true,
                  responses: [
                    {
                      method: "GET",
                      path: "/graph/v1/realms/{realm}/tensions",
                      status: 200,
                      // Tensions response shape per @nks/nks-dev #13362 v4 (API 0.238.1 snapshot):
                      body: {
                        realm_id: "00000000-0000-0000-0000-000000000005",
                        scope: { kind: "realm" },
                        coverage: { run: 12, total: 12, withheld: 0 },
                        categories: [],
                        failed: [],
                      },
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
                      body: { ...rawNode, edges: rawEdges },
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

  // 3. Real Wave C+D bundle assert route (discern-revision -> draft-pramiti ReflectiveIntent -> weigh-mandate -> verify-wave -> RawGraphTransport.write iskron_batch -> kind: "asserted"):
  mode = "assert";
  const assertReply = await call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Обнови описание #13312 после Wave C+D",
      why: "проверка маршрута assert (ReflectiveIntent -> weigh-mandate) и RawGraphTransport.write через iskron_batch",
      provenance: "проба Wave C+D",
    },
  });
  assert.equal(Boolean(assertReply.result?.isError), false, JSON.stringify(assertReply));
  assert.equal(assertReply.result.structuredContent.kind, "asserted");
  assert.equal(assertReply.result.structuredContent.route, "assert");
  assert.equal(assertReply.result.structuredContent.routing.route_id, "assert");
  assert.equal(assertReply.result.structuredContent.mandateDecision, "allow_and_compile");
  assert.equal(assertReply.result.structuredContent.reflectiveIntent?.revisionKind, "vyavastha");
  assert.equal(assertReply.result.structuredContent.committedOps.length, 1);
  assert.equal(assertReply.result.structuredContent.committedOps[0].op, "update_node");
  assert.equal(assertReply.result.structuredContent.secretaryCalls.length, 1);
  assert.equal(assertReply.result.structuredContent.secretaryCalls[0].kind, "verify_carrier");
  assert.ok(Array.isArray(assertReply.result.structuredContent.checks));
  assert.equal(assertReply.result._meta["iskron/mediator"].branch, "asserted");
  assert.equal(assertReply.result._meta["iskron/mediator"].committed_ops, 1);
  assert.equal(assertReply.result._meta["iskron/mediator"].mandate_decision, "allow_and_compile");
  assert.equal(assertReply.result._meta["iskron/mediator"].revision_kind, "vyavastha");
  assert.deepEqual(
    assertReply.result._meta["iskron/mediator"].secretary_calls,
    assertReply.result.structuredContent.secretaryCalls,
  );
  assert.deepEqual(
    assertReply.result._meta["iskron/mediator"].checks,
    assertReply.result.structuredContent.checks,
  );
  const realBatch = mcpCalls.find((c) => c.name === "iskron_batch");
  assert.ok(realBatch, "real Wave C+D bundle must invoke iskron_batch via RawGraphTransport.write");
  assert.equal(realBatch.raw, "v1");
  assert.equal(realBatch.args.realm, "@nks/nks-dev");
  assert.equal(realBatch.args.operations[0].action, "update_node");
  assert.ok(!mcpCalls.some((c) => c.name === "iskron_oracle"));

  // 4. Real Wave C+D bundle weave route (weigh-standing -> weave-saga -> triage-rupture -> kind: "woven"):
  mode = "weave";
  const weaveReply = await call("tools/call", {
    name: "iskron_oracle",
    arguments: {
      realm: "@nks/nks-dev",
      what: "Протки участок #13312 в контуре #1506",
      why: "проверка маршрута weave-saga реального бандла Волны C+D",
      provenance: "проба Wave C+D",
    },
  });
  assert.equal(Boolean(weaveReply.result?.isError), false, JSON.stringify(weaveReply));
  assert.equal(weaveReply.result.structuredContent.kind, "woven");
  assert.equal(weaveReply.result.structuredContent.route, "weave");
  assert.equal(weaveReply.result.structuredContent.paused, false);
  assert.equal(weaveReply.result._meta["iskron/mediator"].branch, "woven");
  assert.equal(weaveReply.result._meta["iskron/mediator"].paused, false);
  assert.equal(weaveReply.result._meta["iskron/mediator"].compressed_gaps, 0);
  assert.equal(weaveReply.result.structuredContent.ruptureSeed.paused, false);
  assert.ok(!mcpCalls.some((c) => c.name === "iskron_oracle"));
});
