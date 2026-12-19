// Executable bridge-layer runner for fixtures/oracle-golden/v1.json (graph @nks/nks-dev: #13554, #13543, #13312).
// Runs every fixture listing layer "bridge" through the built dev bridge against a fake MCP server
// seeded from fixture.input.graph_before (iskron_look card per js/bridge/reality-parse.ts,
// iskron_realm list per js/bridge/realms.ts #5838).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { MIND_FENCE } from "../delivery/words/mindfence.ts";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const CORPUS_PATH = fileURLToPath(new URL("../../fixtures/oracle-golden/v1.json", import.meta.url));
const bridgeFixtures = JSON.parse(readFileSync(CORPUS_PATH, "utf8")).fixtures.filter((f) =>
  f.layer.includes("bridge"),
);
const REALMS_TEXT =
  "Графы:\n    @nks/nks-dev  r5  NKS Dev · 2026-01-01\n    @alari/mind  r9  Mind · 2026-01-01\n";
const STRIP_ENV = [
  "ISKRON_SPAWNED_FOR",
  "ISKRON_BRIDGE_AUTH_DIR",
  "ISKRON_ORACLE_ENGINE_PATH",
  "ISKRON_BRIDGE_CAPABILITIES",
  "ISKRON_DEV_ORACLE",
];

function renderLookCard(node) {
  const attrs = Object.entries(node.attrs ?? {})
    .filter(([k]) => k !== "name")
    .map(([k, v]) => `  ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  return [
    `${node.attrs?.name ?? `Node ${node.id}`} (#${node.id}, ${node.type}, v1)`,
    "  ОПИСАНИЕ:",
    "⟦",
    `Fixture node #${node.id}`,
    "⟧",
    ...(attrs.length ? ["", "  АТРИБУТЫ:", ...attrs] : []),
  ].join("\n");
}

async function startFakeServer(t, fixture) {
  const byId = new Map(fixture.input.graph_before.map((n) => [String(n.id), n]));
  const forwarded = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    const msg = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", `og-${fixture.id}`);
    let result = { content: [{ type: "text", text: "ok" }] };
    if (msg.method === "initialize") {
      result = {
        protocolVersion: "2025-06-18",
        capabilities: {},
        serverInfo: { name: "og", version: "1" },
      };
    } else if (msg.method === "tools/list") {
      result = {
        tools: ["iskron_batch", "iskron_look", "iskron_realm"].map((name) => ({
          name,
          inputSchema: { type: "object" },
        })),
      };
    } else if (msg.method === "tools/call") {
      const { name, arguments: args = {} } = msg.params ?? {};
      if (name === "iskron_realm") result = { content: [{ type: "text", text: REALMS_TEXT }] };
      else if (name === "iskron_look") {
        const key = String(args.node_id ?? "").replace(/^#/, "");
        const node = byId.get(key);
        result = node
          ? { content: [{ type: "text", text: renderLookCard(node) }] }
          : { isError: true, content: [{ type: "text", text: `Узел #${key} не найден` }] };
      } else {
        forwarded.push({ name, args });
      }
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}`, forwarded };
}

async function runBridgeFixture(t, fixture) {
  const dir = mkdtempSync(join(tmpdir(), `oracle-golden-${fixture.id}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { url, forwarded } = await startFakeServer(t, fixture);
  const env = {
    ...process.env,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  for (const k of STRIP_ENV) delete env[k];
  const tier = fixture.input.envelope.tier;
  if (tier === "spawned_worker") {
    env.ISKRON_SPAWNED_FOR = JSON.stringify({
      room: "00000000-0000-4000-8000-000000000001",
      invite: 1,
    });
  }
  const extra = tier === "subagent" ? ["--satellite"] : [];
  const proc = spawn(NODE, [FILE, url, "--no-browser", "--auth-dir", dir, ...extra], {
    cwd: dir,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => {
    proc.stdin.end();
    if (proc.exitCode === null) proc.kill("SIGTERM");
  });
  let buf = "";
  let seq = 0;
  const waiters = new Map();
  proc.stdout.on("data", (c) => {
    buf += c;
    for (let nl; (nl = buf.indexOf("\n")) >= 0;) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        const msg = JSON.parse(line);
        waiters.get(msg.id)?.(msg);
      }
    }
  });
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      waiters.set(id, resolve);
      setTimeout(() => reject(new Error(`${fixture.id} timeout on ${method}`)), 15_000).unref();
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "og", version: "1" },
  });
  const reply = await call("tools/call", {
    name: fixture.input.call.tool,
    arguments: fixture.input.call.arguments,
  });
  return { reply, forwarded };
}

test("oracle-golden bridge layer executes every bridge fixture against the built bridge (#13554, #13543)", async (t) => {
  assert.ok(
    bridgeFixtures.length >= 4,
    `expected >= 4 bridge fixtures, got ${bridgeFixtures.length}`,
  );
  assert.ok(
    bridgeFixtures.some((f) => f.polarity === "negative") &&
      bridgeFixtures.some((f) => f.polarity === "twin"),
  );
  for (const fixture of bridgeFixtures) {
    await t.test(`${fixture.id} (${fixture.polarity})`, async (st) => {
      const { reply, forwarded } = await runBridgeFixture(st, fixture);
      const expected = fixture.expect.bridge;
      if (expected.isError) {
        assert.equal(reply.result?.isError, true, `${fixture.id}: expected bridge refusal`);
        assert.equal(forwarded.length, 0, `${fixture.id}: refused call must not reach the server`);
        const fn = MIND_FENCE.ru[expected.refusal];
        assert.equal(
          typeof fn,
          "function",
          `${fixture.id}: unknown refusal key ${expected.refusal}`,
        );
        const want =
          expected.refusal === "refuseWrite"
            ? fn(fixture.input.call.tool, fixture.input.envelope.tier)
            : fn(fixture.input.call.tool);
        assert.equal(textOf(reply), want, `${fixture.id}: refusal text mismatch`);
      } else {
        assert.equal(
          Boolean(reply.result?.isError),
          false,
          `${fixture.id}: unexpected error: ${textOf(reply)}`,
        );
        assert.equal(forwarded.length, 1, `${fixture.id}: expected call forwarded once`);
        assert.deepEqual(forwarded[0], {
          name: fixture.input.call.tool,
          args: fixture.input.call.arguments,
        });
      }
    });
  }
});
