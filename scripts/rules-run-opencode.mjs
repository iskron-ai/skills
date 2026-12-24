#!/usr/bin/env node
// Real OpenCode serve, built plugin + bridges, loopback MCP and a scripted provider only (the pattern
// of compaction-run-opencode.mjs). Falsifies #14689: a root nobody seats and its built-in `general`
// child without a seat have the start's records in EVERY provider request, once; the child's first push
// is stopped with the push record and the repeat goes, its first write brings the edit record once; after
// a restart of the serve the root's FIRST request has the start again. Exit 1 otherwise.
// node scripts/rules-run-opencode.mjs <fresh-out-dir>   (ISKRON_OPENCODE_PLUGIN / ISKRON_BRIDGE_PATH — other bytes)
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { BUILT_BRIDGE, BUILT_PLUGIN } from "../js/tests/built.mjs";
import { startFakeNks } from "../js/tests/fake-nks.mjs";
import { PAT } from "../js/tests/ownseat-kit.mjs";

const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.argv[2];
assert.ok(out, "usage: rules-run-opencode.mjs <fresh-out-dir>");
mkdirSync(out, { recursive: true });
assert.ok(!existsSync(join(out, "wire.jsonl")), "use a fresh output directory (never mix runs)");
const run = mkdtempSync(join(tmpdir(), "rules-serve-"));
const [home, cwd, auth] = ["home", "project", "auth"].map((d) => join(run, d));
const config = join(home, ".config/opencode");

const START = "НАЧАЛО: читай граф до кода.";
const PUSH = "ПУШ: прогони гейт.";
const EDIT = "ПРАВКА: файл не длиннее 150 строк.";
const rule = (seq, stage, body) => ({ seq, holon: "4057", slice: "agents", stage, body });
const fake = await startFakeNks({ pat: PAT });
await fake.control({ richTools: true, structured: true, mind: { rules: [] } });
fake.state.agentRecords = [rule(60, "start", START), rule(61, "push", PUSH), rule(63, "edit", EDIT)];

const ROOT = "ROOT_PROBE";
const CHILD = "CHILD_PROBE";
const wire = [];
/** The model's next move by what stands in its history: the script of the probe. */
function move(who, body) {
  if (who === "root") {
    const called = JSON.stringify(body.messages).includes(CHILD);
    return called || !JSON.stringify(body.messages).includes(`${ROOT}_1`)
      ? null
      : ["subagent", { agent: "general", description: "probe", prompt: `${CHILD}: act.` }];
  }
  const n = body.messages.filter((m) => m.role === "tool").length;
  const push = ["shell", { command: "git push -u origin fix/probe", description: "push" }];
  const write = (f) => ["write", { path: join(cwd, f), content: "x\n" }];
  return [push, push, write("a.txt"), write("b.txt")][n] ?? null;
}
const llm = createServer(async (req, res) => {
  try {
    let data = "";
    for await (const chunk of req) data += chunk;
    const body = JSON.parse(data);
    const users = JSON.stringify(body.messages.filter((m) => m.role === "user"));
    // A request without tools is the host's own (a title, a summary), not a turn of an agent.
    const who = !body.tools?.length ? "host" : users.includes(CHILD) ? "child" : "root";
    const next = who === "host" ? null : move(who, body);
    const seen = { i: wire.length + 1, who, next: next?.[0] ?? null, body };
    wire.push(seen);
    writeFileSync(join(out, "wire.jsonl"), `${JSON.stringify(seen)}\n`, { flag: "a" });
    const chunk = (delta, finish_reason = null) =>
      `data: ${JSON.stringify({ id: "probe", object: "chat.completion.chunk", created: 1, model: "probe", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    const call = next && {
      index: 0, id: `call_${wire.length}`, type: "function",
      function: { name: next[0], arguments: JSON.stringify(next[1]) },
    };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(
      chunk({ role: "assistant", ...(call ? { tool_calls: [call] } : { content: "OK" }) }) +
        chunk({}, call ? "tool_calls" : "stop") +
        "data: [DONE]\n\n",
    );
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});
await new Promise((r) => llm.listen(0, "127.0.0.1", r));
for (const dir of [cwd, auth, join(config, "plugins"), join(home, "tmp")]) mkdirSync(dir, { recursive: true });
// No role in the binding: nobody seats the root.
writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\n");
copyFileSync(process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN, join(config, "plugins/iskron.js"));
writeFileSync(join(config, "opencode.json"), JSON.stringify({
  model: "scripted/probe", snapshots: false, update: "disable",
  permissions: [{ action: "*", resource: "*", effect: "allow" }],
  policies: [
    { action: "provider.use", resource: "*", effect: "deny" },
    { action: "provider.use", resource: "scripted", effect: "allow" },
  ],
  providers: { scripted: {
    name: "Loopback script (no model)", env: ["SCRIPTED_API_KEY"],
    package: "@opencode/ai/providers/openai-compatible",
    settings: { baseURL: `http://127.0.0.1:${llm.address().port}/v1` },
    models: { probe: { name: "Probe", limit: { context: 200000, output: 4096 }, capabilities: { tools: true } } },
  } },
}));
const opencode = (await exec("which", ["opencode"])).stdout.trim();
const env = {
  PATH: `${dirname(opencode)}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
  HOME: home, TMPDIR: join(home, "tmp"), LANG: "en_US.UTF-8",
  XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"),
  XDG_STATE_HOME: join(home, ".local/state"), XDG_CACHE_HOME: join(home, ".cache"),
  OPENCODE_CONFIG_DIR: config, SCRIPTED_API_KEY: "probe-not-a-key",
  ISKRON_BRIDGE_PATH: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE,
  ISKRON_BRIDGE_AUTH_DIR: auth, ISKRON_BRIDGE_URL: fake.mcpUrl, ISKRON_BRIDGE_TOKEN: PAT,
  ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1",
  ISKRON_BRIDGE_LANG: "ru",
};
async function until(pred, what, ms = 60000) {
  for (let t = 0; t < ms && !pred(); t += 250) await sleep(250);
  assert.ok(pred(), `timeout: ${what}`);
}
let serve, server;
async function up() {
  const port = 40000 + Math.floor(Math.random() * 20000);
  server = `http://127.0.0.1:${port}`;
  delete env.OPENCODE_PASSWORD;
  serve = spawn(opencode, ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "warn"], { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  serve.stdout.on("data", (d) => {
    stdout += d;
    env.OPENCODE_PASSWORD ??= stdout.match(/server password (\S+)/)?.[1];
  });
  serve.stderr.on("data", (d) => writeFileSync(join(out, "serve.log"), d, { flag: "a" }));
  await until(() => stdout.includes(`server listening on ${server}`) && env.OPENCODE_PASSWORD, "the serve listens", 30000);
}
async function down() {
  if (!serve || serve.exitCode !== null) return;
  const exited = new Promise((r) => serve.once("exit", r));
  serve.kill("SIGTERM");
  await Promise.race([exited, sleep(5000)]);
  if (serve.exitCode === null) serve.kill("SIGKILL");
}
async function api(method, path, body) {
  const args = ["api", "--server", server, method, path, ...(body ? ["-d", JSON.stringify(body)] : [])];
  const { stdout } = await exec(opencode, args, { cwd, env, timeout: 20000 });
  const data = stdout.trim() ? JSON.parse(stdout) : null;
  if (data?._tag) throw new Error(stdout);
  return data?.data ?? data;
}
const count = (v, s) => JSON.stringify(v).split(s).length - 1;
const systemOf = (w) => w.body.messages.filter((m) => m.role === "system");
const toolsOf = (w) => w.body.messages.filter((m) => m.role === "tool").map((m) => JSON.stringify(m.content));
try {
  await up();
  const session = await api("POST", "/api/session", { title: "Rules probe", location: { directory: cwd }, model: { providerID: "scripted", id: "probe" } });
  const say = (text) => api("POST", `/api/session/${session.id}/prompt`, { text, resume: true });
  await say(`${ROOT}_1: launch the child.`);
  const kid = () => wire.filter((w) => w.who === "child");
  await until(() => kid().some((w) => w.next === null), "the child's last request");
  await sleep(2000);
  const before = wire.length;
  await down();
  await up();
  await say(`${ROOT}_2: reply OK.`);
  await until(() => wire.slice(before).some((w) => w.who === "root"), "the root's request after the restart");
  await sleep(1000);

  const summary = wire.map((w) => ({ i: w.i, who: w.who, next: w.next, afterRestart: w.i > before, start: count(systemOf(w), START), pushInHistory: count(toolsOf(w), PUSH), editInHistory: count(toolsOf(w), EDIT) }));
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ opencode: (await exec(opencode, ["--version"], { env })).stdout.trim(), seats: fake.state.placeArgs.length, requests: summary }, null, 2));
  assert.equal(fake.state.placeArgs.length, 0, "nobody took a seat");
  for (const w of summary.filter((x) => x.who !== "host")) assert.equal(w.start, 1, `request ${w.i} (${w.who}): the start once in the system`);
  const results = toolsOf(kid().at(-1));
  assert.equal(results.length, 4, "the child made its four calls");
  assert.ok(results[0].includes(PUSH) && results[0].includes("Вызов не исполнен"), `the first push is stopped: ${results[0]}`);
  assert.ok(!results[1].includes(PUSH), `the repeat goes: ${results[1]}`);
  assert.ok(results[2].includes(EDIT), `the first write brings its record: ${results[2]}`);
  assert.ok(!results[3].includes(EDIT), `the second write does not: ${results[3]}`);
  console.log(JSON.stringify({ verdict: "PASS" }));
} catch (e) {
  writeFileSync(join(out, "failure.txt"), `${e.stack}\n`);
  console.error(e);
  process.exitCode = 1;
} finally {
  await down();
  await fake.stop();
  llm.closeAllConnections();
  await new Promise((r) => llm.close(r));
  rmSync(run, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
