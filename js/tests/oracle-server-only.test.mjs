// The Oracle lives on the backend (graph @nks/nks-dev: #12978, #14859): in the bridge iskron_oracle
// is a thin proxy. Every scene carries a models API that counts its calls: whatever the server
// answers, the bridge must never run a model or graph work of its own for the call.
// The zero-write refusals: nks-agents 0.64.0 (#13250) and 0.79.4 (#14808).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";

import { FILE, NODE, PAT, setup, textOf } from "./ownseat-kit.mjs";

const REALM = "@nks/nks-dev";
const schema = (name) => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: { realm: { type: "string" } } },
});
const RAW_TOOLS = [
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_case",
  "iskron_channel",
  "iskron_update",
  "iskron_realm",
  "iskron_me",
].map(schema);
const WITH_ORACLE = [...RAW_TOOLS, schema("iskron_oracle")];
const failure = (text, extra = {}) => ({
  isError: true,
  content: [{ type: "text", text }],
  ...extra,
});

async function modelsApi(t) {
  const runs = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.method === "GET")
      return res.end(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash" }] }));
    runs.push(JSON.parse(Buffer.concat(chunks).toString()));
    const message = { role: "assistant", content: "подмена на машине агента" };
    res.end(JSON.stringify({ model: "deepseek-v4.1-flash", choices: [{ message }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return { runs, base: `http://127.0.0.1:${server.address().port}/api` };
}

async function launch(t, { tools, flags = [], env = {} }) {
  const { fake, dir, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), `graph: '${REALM}'\nholon: 4057\nagent_role: 931\n`);
  fake.state.tools = tools;
  const models = await modelsApi(t);
  const proc = spawn(
    NODE,
    [
      FILE,
      fake.mcpUrl,
      "--no-browser",
      "--auth-dir",
      dir,
      "--capabilities",
      "oracle,collab",
      ...flags,
    ],
    {
      cwd,
      env: {
        ...process.env,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_ORACLE_API_BASE: models.base,
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const waiters = new Map();
  const notifications = [];
  let output = "",
    stderr = "",
    id = 0;
  proc.stdout.on("data", (chunk) => {
    output += chunk;
    let nl;
    while ((nl = output.indexOf("\n")) >= 0) {
      const line = output.slice(0, nl);
      output = output.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined) notifications.push(msg);
      else waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (chunk) => (stderr += chunk));
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((resolve) => proc.once("exit", resolve));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  const call = (method, params = {}) => {
    const n = ++id;
    const result = new Promise((resolve, reject) => {
      waiters.set(n, resolve);
      setTimeout(() => reject(new Error(`timeout ${method}: ${stderr}`)), 15000).unref();
    });
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    return result;
  };
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "pi", version: "1" },
  });
  const oracle = (args = {}) =>
    call("tools/call", {
      name: "iskron_oracle",
      arguments: {
        realm: REALM,
        what: "Какие решения действуют у узла #4057",
        why: "Сверить архитектуру перед правкой",
        provenance: "ещё не проверял",
        ...args,
      },
    });
  const names = () => fake.state.calls.map((c) => c.name);
  return { fake, call, oracle, names, notifications, runs: models.runs };
}

test("a server refusal of the oracle comes back word for word, with no model run on this machine", async (t) => {
  const { fake, oracle, names, runs } = await launch(t, { tools: WITH_ORACLE });
  let said = null;
  fake.state.callReply = (name) => (name === "iskron_oracle" ? said : null);
  for (const text of [
    "Not done: the model failed (the model gave no final answer); nothing was written.",
    "Not done: the model failed (provider overloaded (HTTP 503)); nothing was written.",
    "Not done: the model failed (@justprosh/glm: HTTP 402); nothing was written.",
    "Not done: the model failed (исчерпан лимит внешней подписки @justprosh); nothing was written.",
    "Interrupted: the model failed (overloaded) after 2 write(s).",
  ]) {
    said = failure(text);
    const before = names().length;
    const got = await oracle();
    assert.equal(got.result?.isError, true);
    assert.equal(textOf(got), text);
    assert.deepEqual(names().slice(before), ["iskron_oracle"], "one call, no graph work beside it");
  }
  assert.equal(runs.length, 0, "the bridge ran a model of its own");
});

test("a platform 402 of the server opens the direct tools and still runs no model here", async (t) => {
  const { fake, call, oracle, notifications, runs } = await launch(t, { tools: WITH_ORACLE });
  fake.state.callReply = (name) =>
    name === "iskron_oracle"
      ? failure("usage_quota_exhausted", {
          _meta: { "iskron/refusal": { rule: "usage_quota_exhausted" } },
        })
      : null;
  const got = await oracle();
  assert.equal(got.result?.isError, true);
  assert.match(textOf(got), /\/me\/billing/);
  assert.ok(notifications.some((n) => n.method === "notifications/tools/list_changed"));
  const open = (await call("tools/list")).result.tools.map((tool) => tool.name);
  assert.ok(open.includes("iskron_look"), open.join(","));
  assert.equal(runs.length, 0, "the bridge ran a model of its own");
});

test("a server without the Oracle is said so, and nothing runs in its place", async (t) => {
  // The retired override must not bring the local run back either.
  const { call, oracle, names, runs } = await launch(t, {
    tools: RAW_TOOLS,
    env: { ISKRON_ORACLE_LOCAL_ONLY: "1" },
  });
  assert.ok(!(await call("tools/list")).result.tools.some((t) => t.name === "iskron_oracle"));
  const got = await oracle({ what: "Запиши решение по узлу #4057" });
  assert.equal(got.result?.isError, true);
  assert.match(textOf(got), /сервер не предлагает Оракула/);
  assert.match(textOf(got), /ничего не записано/);
  assert.deepEqual(names(), [], "no graph work of the bridge's own");
  assert.equal(runs.length, 0);
});

test("the delegate sees the remote F7 refusal unchanged, without a local model or retry", async (t) => {
  const { fake, oracle, names, runs } = await launch(t, {
    tools: WITH_ORACLE,
    flags: ["--satellite"],
  });
  fake.state.callReply = (name) =>
    name === "iskron_oracle" ? failure("F7: companion_prompt_is_persons") : null;
  const got = await oracle({ realm: "mind", what: "Какие способы деплоя записаны у человека" });
  assert.equal(got.result?.isError, true);
  assert.match(textOf(got), /F7: companion_prompt_is_persons/);
  assert.equal(names().filter((n) => n === "iskron_oracle").length, 1);
  assert.ok(!names().some((n) => /orient|look|search/.test(n)), "nothing is read here");
  assert.equal(runs.length, 0);
});
