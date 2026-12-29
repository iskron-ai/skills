// Executable bridge-layer runner for fixtures/oracle-golden/v1.json (graph @nks/nks-dev: #13554, #13543, #13312).
// Mock shapes match live @nks/nks-dev observations (nks-mcp): iskron_look card (<name> (#<seq>, <type>, v<N>),
// ОПИСАНИЕ + ⟦…⟧, АТРИБУТЫ below ⟧ — verified against live #3600/#13554 & js/bridge/reality-parse.ts:88) and
// iskron_realm(action="list") lines (verified against live list & js/tests/oracle-engine-seam.test.mjs:391, #5838).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { MIND_FENCE } from "../delivery/words/mindfence.ts";
import { launchEnv, sessionId, versionDoor } from "./fake-addresses.mjs";
import { startBridge, textOf } from "./ownseat-kit.mjs";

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
const SPAWNED_JSON = launchEnv({ room: 1, invite: 1 });
const INIT = { protocolVersion: "2025-06-18", capabilities: {} };

function renderLookCard(node) {
  const attrs = Object.entries(node.attrs ?? {})
    .filter(([k]) => k !== "name")
    .map(([k, v]) => `  ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  const head = `${node.attrs?.name ?? `Node ${node.id}`} (#${node.id}, ${node.type}, v1)`;
  const body = `${head}\n  ОПИСАНИЕ:\n⟦\nFixture node #${node.id}\n⟧`;
  return attrs.length ? `${body}\n\n  АТРИБУТЫ:\n${attrs.join("\n")}` : body;
}

async function startFakeServer(t, fixture) {
  const byId = new Map(fixture.input.graph_before.map((n) => [String(n.id), n]));
  const forwarded = [];
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.setHeader("content-type", "application/json");
    const msg = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    let result = { content: [{ type: "text", text: "ok" }] };
    if (msg.method === "initialize") {
      res.setHeader("mcp-session-id", sessionId(`og-${fixture.id}`));
      result = { ...INIT, serverInfo: { name: "og", version: "1" } };
    } else if (msg.method === "tools/list") {
      const names = ["iskron_batch", "iskron_look", "iskron_realm"];
      result = { tools: names.map((name) => ({ name, inputSchema: { type: "object" } })) };
    } else if (msg.method === "tools/call") {
      const { name, arguments: args = {} } = msg.params ?? {};
      if (name === "iskron_realm") result = { content: [{ type: "text", text: REALMS_TEXT }] };
      else if (name === "iskron_look") {
        const key = String(args.node_id ?? "").replace(/^#/, "");
        const node = byId.get(key);
        result = node
          ? { content: [{ type: "text", text: renderLookCard(node) }] }
          : { isError: true, content: [{ type: "text", text: `Узел #${key} не найден` }] };
      } else forwarded.push({ name, args });
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}`, forwarded };
}

function withFixtureEnv(tier, fn) {
  const saved = Object.fromEntries(STRIP_ENV.map((k) => [k, process.env[k]]));
  for (const k of STRIP_ENV) delete process.env[k];
  if (tier === "spawned_worker") process.env.ISKRON_SPAWNED_FOR = SPAWNED_JSON;
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function runBridgeFixture(t, fixture) {
  const dir = mkdtempSync(join(tmpdir(), `oracle-golden-${fixture.id}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { url, forwarded } = await startFakeServer(t, fixture);
  const tier = fixture.input.envelope.tier;
  const extra = tier === "subagent" ? ["--satellite"] : [];
  const bridge = withFixtureEnv(tier, () => startBridge(url, dir, extra, dir));
  t.after(() => bridge.stop());
  await bridge.call("initialize", { ...INIT, clientInfo: { name: "og", version: "1" } });
  const reply = await bridge.call("tools/call", {
    name: fixture.input.call.tool,
    arguments: fixture.input.call.arguments,
  });
  return { reply, forwarded };
}

test("oracle-golden bridge layer executes every bridge fixture against built bridge (#13554, #13543)", async (t) => {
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
