// A mediator call's fate on the bridge ↔ gateway seam (graph @nks/nks-dev, nodes #13545, #12991):
// the bridge stamps one idempotency key per call, checks its echo, closes a call that left and
// lost its answer — or was cancelled after it left — as not_established, and resends only a
// request the gateway certainly did not accept.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { method, tool } from "../delivery/protocol.ts";
import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { FILE, NODE, PAT } from "./ownseat-kit.mjs";

const ORACLE = tool("oracle");
const META = method("mediator");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A fake gateway whose oracle answers come from `onOracle(msg, res, n)`; true — it answered.
 * `keyless` — a gateway before 0.177.0: its oracle schema does not declare idempotency_key.
 */
async function rig(t, onOracle, keyless = false) {
  const what = { what: { type: "string" } };
  const properties = keyless ? what : { ...what, idempotency_key: { type: "string" } };
  const inputSchema = { type: "object", properties };
  const dir = mkdtempSync(join(tmpdir(), "mediator-ne-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\n");
  const oracle = [];
  const cancels = [];
  const handler = async (req, res) => {
    if (versionDoor(req, res)) return;
    let body = "";
    for await (const chunk of req) body += chunk;
    const msg = JSON.parse(body || "{}");
    if (msg.method === "initialize") res.setHeader("mcp-session-id", sessionId("probe"));
    if (msg.method === "notifications/cancelled") cancels.push(msg);
    if (msg.params?.name === ORACLE) {
      oracle.push(msg);
      if (await onOracle(msg, res, oracle.length)) return;
    }
    const result =
      msg.method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          }
        : msg.method === "tools/list"
          ? { tools: [{ name: ORACLE, inputSchema }] }
          : { content: [{ type: "text", text: "answer" }] };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  };
  let server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  t.after(() => server.close());
  const env = {
    ...process.env,
    HOME: dir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_NET_BACKOFF_MS: "400,400,400",
  };
  delete env.ISKRON_ORACLE_ENGINE_PATH;
  const args = [`http://127.0.0.1:${port}`, "--no-browser", "--auth-dir", dir];
  const proc = spawn(NODE, [FILE, ...args, "--capabilities", "oracle"], {
    cwd: dir,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => proc.kill());
  let buffer = "";
  let stderr = "";
  const waiters = new Map();
  proc.stderr.on("data", (c) => (stderr += c));
  proc.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      waiters.get(msg.id)?.(msg);
    }
  });
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  const call = (id, m, params) =>
    new Promise((resolve) => {
      waiters.set(id, resolve);
      send({ id, method: m, params });
    });
  await call(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "probe", version: "1" },
  });
  await call(2, "tools/list", {});
  const ask = (id, extra = {}, pair = { what: "subject", why: "reason" }) =>
    call(id, "tools/call", {
      name: ORACLE,
      arguments: { realm: "r5", ...pair, provenance: "source", ...extra },
    });
  /** Down while the call is refused, back on the same port after `ms`. */
  const away = async (ms) => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    setTimeout(() => {
      server = createServer(handler);
      server.listen(port, "127.0.0.1");
    }, ms);
  };
  return { oracle, cancels, send, ask, away, stderr: () => stderr };
}

const within = (p, ms, what) =>
  Promise.race([p, sleep(ms).then(() => assert.fail(`${what}: no answer within ${ms} ms`))]);

/** A client's own key in the agreed form (#15410): k_ + base64url of 16 bytes. */
const CLIENT_KEY = "k_clientkeyoneclientkeyA";
const meta = (reply) => reply.result?._meta?.[META];

test("a mediator call cancelled after it left answers at once as not_established, unsent again", async (t) => {
  let hold;
  const held = new Promise((r) => (hold = r));
  t.after(() => hold());
  const r = await rig(t, async (_msg, res) => {
    await Promise.race([held, new Promise((done) => res.on("close", done))]);
    return true;
  });
  const pending = r.ask(3);
  for (let i = 0; i < 250 && !r.oracle.length; i++) await sleep(20);
  assert.equal(r.oracle.length, 1, "the call reached the gateway");
  r.send({ method: "notifications/cancelled", params: { requestId: 3, reason: "probe" } });
  const reply = await within(pending, 3000, "cancelled after send");
  const key = r.oracle[0].params.arguments.idempotency_key;
  assert.equal(reply.result?.isError, true);
  assert.match(reply.result.content[0].text, /THE OUTCOME IS UNKNOWN/);
  assert.deepEqual(meta(reply), {
    kind: "oracle",
    status: "not_established",
    reason: "cancelled",
    idempotency_key: key,
  });
  for (let i = 0; i < 50 && !r.cancels.length; i++) await sleep(20);
  assert.equal(r.cancels[0]?.params?.requestId, r.oracle[0].id, "cancel goes on upstream");
  await sleep(600);
  assert.equal(r.oracle.length, 1, "not sent again");
});

// Both public forms must preserve the same retry contract (graph @nks/nks-dev, #15557).
async function checkResend(t, pair) {
  const r = await rig(t, async (_msg, res, n) => {
    if (n > 1) return false;
    res.statusCode = 404;
    res.end();
    return true;
  });
  const reply = await within(r.ask(3, {}, pair), 10000, "404 resend");
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal(r.oracle.length, 2, "resent after the 404");
  for (const { params } of r.oracle) {
    assert.equal(params.arguments.what, "subject");
    assert.equal(params.arguments.why, "reason");
    assert.equal("intention" in params.arguments || "text" in params.arguments, false);
  }
  const [a, b] = r.oracle.map((m) => m.params.arguments.idempotency_key);
  assert.equal(typeof a, "string");
  assert.ok(a.length > 0, "a key is stamped");
  assert.equal(b, a, "the resend carries the same key");
}

test("a call without a key gets one upstream, the same on the resend after 404", (t) =>
  checkResend(t, { what: "subject", why: "reason" }));
test("intention and text keep their key and wire form on the resend after 404", (t) =>
  checkResend(t, { intention: "reason", text: "subject" }));

test("the client's own key goes upstream and a wrong echo is logged", async (t) => {
  const r = await rig(t, async (msg, res) => {
    res.setHeader("content-type", "application/json");
    const _meta = { [META]: { kind: "oracle", idempotency_key: "echo-other" } };
    const result = { content: [{ type: "text", text: "answer" }], _meta };
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
    return true;
  });
  const reply = await within(r.ask(3, { idempotency_key: CLIENT_KEY }), 5000, "echo");
  assert.equal(reply.result?.isError, undefined);
  assert.equal(r.oracle[0].params.arguments.idempotency_key, CLIENT_KEY);
  for (let i = 0; i < 50 && !/echo mismatch/.test(r.stderr()); i++) await sleep(20);
  assert.match(r.stderr(), /oracle: idempotency_key echo mismatch/);
  assert.ok(!r.stderr().includes(CLIENT_KEY), "the key itself stays out of the journal");
  assert.ok(!r.stderr().includes("echo-other"), "nor is the foreign echo repeated");
});

test("a 503 after the call left is not_established/http_5xx and not resent", async (t) => {
  const r = await rig(t, async (_msg, res) => {
    res.statusCode = 503;
    res.end("down");
    return true;
  });
  const reply = await within(r.ask(3), 5000, "503");
  assert.equal(reply.result?.isError, true);
  assert.match(reply.result.content[0].text, /THE OUTCOME IS UNKNOWN/);
  assert.equal(meta(reply)?.status, "not_established");
  assert.equal(meta(reply)?.reason, "http_5xx");
  assert.equal(meta(reply)?.kind, "oracle");
  assert.equal(meta(reply)?.idempotency_key, r.oracle[0].params.arguments.idempotency_key);
  await sleep(600);
  assert.equal(r.oracle.length, 1, "not resent");
});

test("a connection reset mid-response is not_established/network and not resent", async (t) => {
  const r = await rig(t, async (_msg, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(": open\n\n");
    setTimeout(() => res.socket?.destroy(), 50);
    return true;
  });
  const reply = await within(r.ask(3), 5000, "reset");
  assert.equal(reply.result?.isError, true);
  assert.match(reply.result.content[0].text, /THE OUTCOME IS UNKNOWN/);
  assert.equal(meta(reply)?.status, "not_established");
  assert.equal(meta(reply)?.reason, "network");
  await sleep(600);
  assert.equal(r.oracle.length, 1, "not resent");
});

test("a call refused before it left is resent", async (t) => {
  const r = await rig(t, async () => false);
  await r.away(150);
  const reply = await within(r.ask(3), 10000, "refused");
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal(r.oracle.length, 1, "the resend reached the gateway");
  // The journal is another pipe: it may land after the answer.
  const refused = /ECONNREFUSED|ConnectionRefused/;
  for (let i = 0; i < 50 && !refused.test(r.stderr()); i++) await sleep(20);
  assert.match(r.stderr(), refused);
});

// #15410: a key of a wrong form is refused before the effect. Replaced by a fresh one, two repeats of
// one call of the client's would run as two actions.
test("a client key of a wrong form is refused by the bridge, nothing sent; an empty one is stamped", async (t) => {
  const r = await rig(t, async () => false);
  for (const [id, bad] of [
    [3, "has space"],
    [4, "x".repeat(129)],
    [5, "client-key-1"], // the former free form: no k_ and 16 bytes behind it
  ]) {
    const reply = await within(r.ask(id, { idempotency_key: bad }), 5000, "bad key");
    assert.equal(reply.result?.isError, true, JSON.stringify(reply));
    const { text } = reply.result.content[0];
    assert.match(text, /k_ и 22 знака base64url/, "the form is named");
    assert.match(text, /можно не передавать/);
    assert.match(text, /Ничего не отправлено/);
    assert.ok(!text.includes(bad), "no echo of the key");
  }
  assert.equal(r.oracle.length, 0, "nothing reached the gateway");
  const said = () => r.stderr().match(/idempotency_key of a wrong form refused/g) ?? [];
  for (let i = 0; i < 50 && said().length < 3; i++) await sleep(20);
  assert.equal(said().length, 3, "every refusal is in the journal");
  await within(r.ask(6, { idempotency_key: "" }), 5000, "empty key");
  assert.match(r.oracle.at(-1).params.arguments.idempotency_key, /^k_[A-Za-z0-9_-]{21}[AQgw]$/);
});

test("a gateway whose schema does not declare the key is sent none", async (t) => {
  const r = await rig(
    t,
    async (_msg, res, n) => {
      if (n === 1) return false;
      res.statusCode = 503;
      res.end("down");
      return true;
    },
    true,
  );
  await within(r.ask(3, { idempotency_key: CLIENT_KEY }), 5000, "keyless");
  assert.equal("idempotency_key" in r.oracle[0].params.arguments, false, "no key upstream");
  const lost = await within(r.ask(4), 5000, "keyless 503");
  assert.equal("idempotency_key" in r.oracle[1].params.arguments, false, "no key upstream");
  assert.deepEqual(meta(lost), { kind: "oracle", status: "not_established", reason: "http_5xx" });
});

// #13563: the answer came by SSE, then the connection broke — the bridge gave not_established
// /network instead of the answer it had, and the agent's resend ran the call a second time.
test("an answer that came by SSE before the connection broke is the answer, not not_established", async (t) => {
  const r = await rig(t, async (msg, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const result = { content: [{ type: "text", text: "answer" }] };
    res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n\n`);
    setTimeout(() => res.socket?.destroy(), 100);
    return true;
  });
  const reply = await within(r.ask(3), 5000, "answer then reset");
  assert.equal(reply.result?.isError, undefined, JSON.stringify(reply));
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  await sleep(600);
  assert.equal(r.oracle.length, 1, "not resent");
});

test("a cancel after the answer came keeps the real answer", async (t) => {
  let hold;
  const held = new Promise((r) => (hold = r));
  t.after(() => hold());
  const r = await rig(t, async (msg, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const result = { content: [{ type: "text", text: "answer" }] };
    res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n\n`);
    await Promise.race([held, new Promise((done) => res.on("close", done))]);
    return true;
  });
  const pending = r.ask(3);
  for (let i = 0; i < 250 && !r.oracle.length; i++) await sleep(20);
  await sleep(300); // the answer is in, the stream still open
  r.send({ method: "notifications/cancelled", params: { requestId: 3, reason: "probe" } });
  const reply = await within(pending, 3000, "cancel after answer");
  assert.equal(reply.result?.isError, undefined);
  assert.equal(reply.result?.content?.[0]?.text, "answer");
});
