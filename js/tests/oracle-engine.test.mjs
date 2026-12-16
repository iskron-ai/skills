import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

test("local engine uses graph and model ports, persists the turn, and never delegates", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bundle = join(dir, "engine.mjs");
  const received = join(dir, "received.json");
  writeFileSync(
    bundle,
    `
    import { writeFileSync } from "node:fs";
    export async function runOracleTurn(input, ports) {
      const graph = await ports.graphPort.call("iskron_look", { realm: input.realm, node_id: "42" });
      const model = await ports.modelPort.complete("craft", [{ role: "user", content: "probe" }], { sessionKey: input.context.sessionKey });
      writeFileSync(${JSON.stringify(received)}, JSON.stringify({ input, graph, model, overlay: ports.overlay }));
      return { text: "local answer", structured: { local: true } };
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
      calls.push({ model: true });
      return res.end(
        JSON.stringify({
          model: "qwen3.7-flash",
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
          ISKRON_ORACLE_OVERLAY: "1",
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
  assert.match(textOf(answer), /local answer/);
  assert.deepEqual(answer.result.structuredContent, { local: true });
  const data = JSON.parse(readFileSync(received, "utf8"));
  assert.equal(data.input.realm, "r5");
  assert.equal(data.input.what, "subject");
  assert.equal(data.graph.text, "graph answer");
  assert.deepEqual(data.graph.structured, { node: 42 });
  assert.equal(data.overlay, true);
  assert.equal(data.model.completion.choices[0].message.content, "model answer");
  assert.equal(calls.find((c) => c.name === "iskron_look").raw, "v1");
  assert.ok(calls.some((c) => c.model));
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
  const throws = join(dir, "throws.mjs");
  writeFileSync(noExport, "export const other = 1;\n");
  writeFileSync(
    throws,
    "export function runOracleTurn() { throw new Error('bundle exploded'); }\n",
  );
  for (const [path, message] of [
    [missing, /Cannot find module/],
    [noExport, /missing runOracleTurn export/],
    [throws, /bundle exploded/],
  ]) {
    const count = calls.length;
    const failure = await invoke(path);
    assert.equal(failure.result.isError, true);
    assert.ok(textOf(failure).includes("ISKRON_ORACLE_ENGINE_PATH"));
    assert.ok(textOf(failure).includes(path));
    assert.match(textOf(failure), message);
    assert.ok(!calls.slice(count).some((c) => c.name === "iskron_oracle"));
  }
});
