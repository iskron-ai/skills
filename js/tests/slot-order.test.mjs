// A role's slot of /me/companion answers for that role (graph @nks/nks-dev, node #14604): the slot's
// main model goes before its backup wherever another role borrows it, and the Companion's root model
// never stands in for a role once the profile carries slots.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { roleQueueFor, slotPairFor } from "../bridge/oracle-slots.ts";
import { companionProfileOf } from "../shared/api/models.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const GOOD = "@prov/works";
const BAD = "@prov/refuses";
const EMPTY = { model: null, backup_model: null };
const both = { model: GOOD, backup_model: BAD };
const profile = (slots, more = {}) => companionProfileOf({ model: "root-model", slots, ...more });

test("a role with an empty slot borrows the parent's main model, not its backup", () => {
  const p = profile({ classifier: EMPTY, oracle_read: EMPTY, oracle: both, secretary: both });
  assert.equal(slotPairFor(p, "decision", "oracle.classify").backup, GOOD);
  assert.equal(slotPairFor(p, "decision", "secretary.triage").backup, GOOD);
  const read = profile({ classifier: EMPTY, oracle_read: both, oracle: EMPTY });
  assert.equal(slotPairFor(read, "decision", "oracle.classify").backup, GOOD);
});

test("a read slot without a backup borrows the oracle's main model first", () => {
  const p = profile({ oracle_read: { model: "plat-read", backup_model: null }, oracle: both });
  assert.deepEqual(slotPairFor(p, "flash", "oracle.read"), { primary: "plat-read", backup: GOOD });
  assert.deepEqual(roleQueueFor(p, "oracle_read"), ["plat-read", GOOD]);
});

test("a platform main model still leaves the parent's personal backup to borrow", () => {
  const p = profile({ oracle: { model: "plat-ora", backup_model: GOOD } });
  assert.equal(slotPairFor(p, "decision", "oracle.classify").backup, GOOD);
});

test("each configured role keeps its own pair in order", () => {
  const own = (n) => ({ model: `@prov/${n}`, backup_model: `@prov/${n}-2` });
  const p = profile({
    companion: own("companion"),
    classifier: own("classifier"),
    oracle_read: own("read"),
    oracle: own("oracle"),
    secretary: own("secretary"),
  });
  for (const [source, tier, n] of [
    ["oracle.classify", "decision", "classifier"],
    ["secretary.triage", "decision", "classifier"],
    ["oracle.read", "flash", "read"],
    ["oracle.write", "craft", "oracle"],
    ["oracle.memory_sync", "flash", "oracle"],
    ["secretary.case_op", "flash", "secretary"],
  ])
    assert.deepEqual(
      slotPairFor(p, tier, source),
      { primary: `@prov/${n}`, backup: `@prov/${n}-2` },
      source,
    );
  for (const [role, n] of [
    ["classifier", "classifier"],
    ["oracle_read", "read"],
    ["oracle", "oracle"],
  ])
    assert.deepEqual(roleQueueFor(p, role), [`@prov/${n}`, `@prov/${n}-2`], role);
});

test("the root model stands in only for a server that sends no slots at all", () => {
  const sources = [
    ["decision", "oracle.classify"],
    ["decision", "secretary.triage"],
    ["flash", "oracle.read"],
    ["craft", "oracle.write"],
    ["flash", "secretary.case_op"],
  ];
  // An empty map is a profile with nothing chosen: the site's default answers, not the Companion's.
  for (const slots of [{}, { oracle: EMPTY }, { companion: { model: "root-model" } }]) {
    const p = profile(slots, { defaults: { oracle: { model: "adm-ora", backup_model: null } } });
    for (const [tier, source] of sources)
      assert.equal(
        slotPairFor(p, tier, source).primary,
        null,
        `${source} ${JSON.stringify(slots)}`,
      );
    assert.deepEqual(roleQueueFor(p, "oracle"), ["adm-ora"], JSON.stringify(slots));
  }
  const former = companionProfileOf({ model: "root-model" });
  assert.equal(slotPairFor(former, "craft", "oracle.write").primary, "root-model");
  assert.deepEqual(roleQueueFor(former, "oracle"), ["root-model"]);
});

/**
 * The api's models area, forms as observed on the live server (case №6881 [5], 23.12.2026): the
 * profile's seven slots; 404 of a Responses-only model on chat/completions; 402 of the platform.
 */
async function modelsApi(t, slots) {
  const asked = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url.endsWith("/models/v1/me/companion"))
      return send(200, { model: "@prov/root", slots });
    if (req.url.endsWith("/models/v1/models"))
      return send(200, { data: [{ id: "qwen3.7-flash" }] });
    if (!req.url.endsWith("/chat/completions")) return send(404, {});
    const { model } = JSON.parse(raw);
    asked.push(model);
    if (!model.startsWith("@")) return send(402, { errors: [{ rule: "usage_quota_exhausted" }] });
    if (model === BAD) return send(404, { error: { message: "served through Responses only" } });
    const classify = req.headers["x-nks-usage-source"] === "oracle.classify";
    const content = classify ? '{"branch":"ask","reason":"read"}' : `via ${model}`;
    const message = { role: "assistant", content };
    return send(200, { model, choices: [{ finish_reason: "stop", message }] });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { asked, base: `http://127.0.0.1:${server.address().port}/api` };
}

test("the built bridge answers an oracle call by the borrowed main model alone", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "slot-order-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  const api = await modelsApi(t, {
    companion: { model: "@prov/root", backup_model: null },
    classifier: EMPTY,
    oracle_read: { model: "plat-read", backup_model: null },
    oracle: both,
    secretary: EMPTY,
  });
  const args = [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir, "--capabilities", "oracle"];
  const bridge = spawn(NODE, args, {
    cwd: dir,
    stdio: ["pipe", "pipe", "ignore"],
    env: {
      ...process.env,
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_ORACLE_LOCAL_ONLY: "1",
      ISKRON_ORACLE_API_BASE: api.base,
    },
  });
  const ended = new Promise((r) => bridge.once("exit", r));
  t.after(async () => {
    bridge.stdin.end();
    const kill = setTimeout(() => bridge.kill("SIGKILL"), 3_000);
    await ended;
    clearTimeout(kill);
  });
  const waiting = new Map();
  createInterface({ input: bridge.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m);
  });
  const call = (id, method, params) =>
    new Promise((r) => {
      waiting.set(id, r);
      bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  await call(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "slot-order", version: "1" },
  });
  const reply = await call(2, "tools/call", {
    name: "iskron_oracle",
    arguments: { realm: "@nks/nks-dev", what: "Стюард #1506", why: "порядок слота" },
  });
  const personal = api.asked.filter((m) => m.startsWith("@"));
  assert.ok(personal.length, `a personal model was asked: ${api.asked.join(", ")}`);
  assert.deepEqual([...new Set(personal)], [GOOD], api.asked.join(", "));
  assert.ok(!reply.result?.isError, textOf(reply));
  assert.match(textOf(reply), /via @prov\/works/);
});
