import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

// graph @nks/nks-dev #13357 — the producer's contract; update only from that node.
test("producer declaration bytes stay pinned", () => {
  const bytes = readFileSync(new URL("../bridge/oracle-engine-api.d.mts", import.meta.url));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "33a6f8248275af85d84d7d1ab047397db9ff51558c725b93b5300944b45ae5c3",
  );
});

test("local engine uses graph and model ports, persists the turn, and never delegates", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bundle = join(dir, "engine.mjs");
  const received = join(dir, "received.json");
  writeFileSync(
    bundle,
    `
    import { writeFileSync } from "node:fs";
    export const ORACLE_ENGINE_API_VERSION = 1;
    export const ORACLE_ENGINE_MICRO_SKILLS = Object.fromEntries(
      ["situation", "L0", "L1", "L2", "L3", "L4"].map(stage =>
        [stage, { ref: { realm: "r5", seq: 42, version: "v1" }, body: stage }])
    );
    export const createGraphPort = (raw) => raw;
    export const createOverlayGraphPort = (base) => base;
    export function createOracleEngine({ graph, model, skills }) {
      return { routes: ["locator"], async run(input, control) {
        const reply = await graph.read({ op: "look", args: { realm: input.realm, node_id: "42" } }, control.signal);
        const output = await model.generate({ model: "deepseek-4.1-flash", system: "probe", input: {}, outputSchema: {}, maxOutputTokens: 100 }, control.signal);
        writeFileSync(${JSON.stringify(received)}, JSON.stringify({ input, reply, output, skills }));
        const common = { runId: input.runId, route: input.route, checked: [], ceiling: { kind: "record_only", limitations: [] }, trace: [] };
        const node = { realm: "r5", seq: 42, version: "v1" };
        return { ...common, kind: "answer", text: "local answer", supports: [{ node, readReceiptId: "read", path: [] }] };
      } };
    }
  `,
  );
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/models/v1/models")
      return res.end(JSON.stringify({ data: [{ id: "qwen3.7-flash" }] }));
    if (req.url === "/api/models/v1/chat/completions") {
      calls.push({ model: JSON.parse(Buffer.concat(chunks).toString()).model });
      return res.end(
        JSON.stringify({
          model: "deepseek-4.1-flash",
          choices: [{ message: { role: "assistant", content: "model answer" } }],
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
    const proc = spawn(
      NODE,
      [FILE, url, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle"],
      {
        env: {
          ...process.env,
          ISKRON_BRIDGE_TOKEN: PAT,
          ISKRON_BRIDGE_DAEMON: "0",
          ISKRON_BRIDGE_NO_UPDATE: "1",
          ISKRON_ORACLE_ENGINE_PATH: enginePath,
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
    arguments: { realm: "r5", what: "subject", why: "reason", provenance: "source" },
  });
  assert.match(textOf(answer), /local answer/, JSON.stringify(answer));
  assert.equal(answer.result.structuredContent.kind, "answer");
  const data = JSON.parse(readFileSync(received, "utf8"));
  assert.equal(data.input.realm, "r5");
  assert.equal(data.input.what, "subject");
  assert.deepEqual(data.reply.structuredContent, { node: 42 });
  assert.equal(data.output.text, "model answer");
  assert.equal(calls.find((c) => c.name === "iskron_look").raw, "v1");
  assert.ok(calls.some((c) => c.model === "deepseek-4.1-flash"));
  assert.equal(data.input.routeHint, undefined);
  assert.equal(data.input.route, "locator");
  assert.equal(data.input.caller, undefined);
  assert.ok(!calls.some((c) => c.name === "iskron_oracle"));
  const ledger = join(dir, "oracle-sessions", readdirSync(join(dir, "oracle-sessions"))[0]);
  assert.equal(JSON.parse(readFileSync(ledger, "utf8")).turns[0].answer, "local answer");

  const invoke = async (enginePath) => {
    const request = start(enginePath);
    await request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { experimental: { "iskron/structured": true } },
      clientInfo: { name: "probe", version: "1" },
    });
    return request("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r5", what: "subject", why: "reason", provenance: "source" },
    });
  };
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
      "export",
      original.replace("export const createOverlayGraphPort", "const createOverlayGraphPort"),
      /missing export createOverlayGraphPort/,
      true,
    ],
    [
      "batch",
      original.replace('op: "look"', 'op: "batch"'),
      /unsupported graph operation: batch/,
      true,
    ],
    [
      "model",
      original.replace("deepseek-4.1-flash", "unknown-model"),
      /unsupported model: unknown-model/,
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
       return { kind: "cancelled", code: "aborted", message: "aborted", runId: input.runId, route: input.route, checked: [], ceiling: { kind: "record_only", limitations: [] }, trace: [] };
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
