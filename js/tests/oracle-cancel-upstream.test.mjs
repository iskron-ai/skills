import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { FILE, NODE, PAT } from "./ownseat-kit.mjs";

async function probe(t, early, retry = false, status = 404, sendCancel = true, queue = false) {
  const dir = mkdtempSync(join(tmpdir(), "oracle-cancel-up-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\n");
  let release, upstreamId, cancel;
  const oracleCalls = [];
  let listing = false,
    carrierStarted = false;
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    let body = "";
    for await (const chunk of req) body += chunk;
    const msg = JSON.parse(body || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", sessionId("probe"));
    if (msg.method === "notifications/cancelled") cancel = msg;
    if (queue && msg.method === "ping") {
      carrierStarted = true;
      await new Promise((resolve) => (release = resolve));
    }
    if (early && msg.method === "tools/list") {
      listing = true;
      await new Promise((resolve) => (release = resolve));
    }
    if (msg.params?.name === "iskron_oracle") {
      oracleCalls.push(msg.id);
      upstreamId = msg.id;
      if (!queue && oracleCalls.length === 1) {
        await new Promise((resolve) => (release = resolve));
        if (retry) {
          res.statusCode = status;
          return res.end();
        }
      }
    }
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          }
        : msg.method === "tools/list"
          ? { tools: [{ name: "iskron_oracle", inputSchema: { type: "object" } }] }
          : { content: [{ type: "text", text: "answer" }] };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = { ...process.env, ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_DAEMON: "0" };
  delete env.ISKRON_ORACLE_ENGINE_PATH;
  const proc = spawn(
    NODE,
    [
      FILE,
      `http://127.0.0.1:${server.address().port}`,
      "--no-browser",
      "--auth-dir",
      dir,
      "--capabilities",
      "oracle",
    ],
    { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"] },
  );
  t.after(() => proc.kill());
  let buffer = "";
  const waiters = new Map();
  proc.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      waiters.get(msg.id)?.(msg);
    }
  });
  const call = (id, method, params) =>
    new Promise((resolve) => {
      waiters.set(id, resolve);
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  await call(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  let carrier;
  if (queue) {
    await call(2, "tools/list", {});
    await call(3, "iskron/context-restored", {});
    carrier = call(4, "ping", {});
    for (let i = 0; i < 250 && !carrierStarted; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(carrierStarted, "marked carrier reached server");
  }
  const clientId = queue ? 5 : 2;
  const pending = call(clientId, "tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "r5", what: "subject", why: "reason", provenance: "source" },
  });
  if (queue) await new Promise((r) => setTimeout(r, 250));
  else {
    for (let i = 0; i < 250 && (early ? !listing : upstreamId === undefined); i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.ok(early ? listing : upstreamId !== undefined, "server received expected request");
  }
  if (sendCancel) {
    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/cancelled",
        params: { requestId: clientId, reason: "cancel probe" },
      }) + "\n",
    );
    for (let i = 0; i < 50 && !cancel; i++) await new Promise((r) => setTimeout(r, 20));
  }
  release();
  if (queue) {
    await carrier;
    const reply = await pending;
    assert.equal(oracleCalls.length, 0, "queued cancelled call was not sent");
    assert.equal(cancel, undefined, "no stray cancellation for an unsent call");
    assert.equal(reply.result?.isError, true);
  } else if (early) {
    for (let i = 0; i < 50 && upstreamId === undefined; i++)
      await new Promise((r) => setTimeout(r, 20));
    if (upstreamId !== undefined) release();
    const reply = await pending;
    assert.equal(upstreamId, undefined, "cancelled call was not sent");
    assert.equal(cancel, undefined, "no stray cancellation");
    assert.equal(reply.result?.isError, true);
  } else {
    const reply = await pending;
    if (retry) {
      assert.equal(oracleCalls.length, 1, "cancelled mediator must not be sent again");
      if (status === 404) assert.equal(reply.result?.isError, true);
      else {
        // Sent and unsettled: the unknown-outcome text in the gateway's own shape (#13545).
        assert.equal(reply.result?.isError, true);
        assert.match(reply.result?.content?.[0]?.text ?? "", /THE OUTCOME IS UNKNOWN/);
        assert.equal(reply.result?._meta?.["iskron/mediator"]?.status, "not_established");
      }
    }
    if (sendCancel)
      assert.deepEqual(cancel?.params, { requestId: upstreamId, reason: "cancel probe" });
    return reply;
  }
}

test("upstream oracle cancellation names its upstream request", (t) => probe(t, false));
test("upstream oracle cancellation before dispatch", (t) => probe(t, true));
test("upstream oracle cancellation prevents retry after 404", (t) => probe(t, false, true));
test("upstream oracle 500 preserves unknown outcome with cancellation", async (t) => {
  const normal = await probe(t, false, true, 500, false);
  const cancelled = await probe(t, false, true, 500, true);
  const reason = (r) => r.result?._meta?.["iskron/mediator"]?.reason;
  assert.equal(reason(normal), "http_5xx");
  assert.equal(reason(cancelled), "cancelled", "the cancellation after send is said, not hidden");
});
test("upstream oracle cancellation while restored carrier holds POST", (t) =>
  probe(t, false, false, 404, true, true));
