#!/usr/bin/env node
// Live check of the subagent narrowing (graph @nks/nks-dev, #12115): the installed OpenCode serve
// with the dev plugin in its own HOME/XDG, a scripted loopback provider and the fake NKS in process.
// The root (primary `build`) loads establish-mcp and calls iskron_realm, then spawns a `general`
// subagent; the child loads establish-mcp, writing and the user's own skill and calls iskron_realm
// and iskron_orient. PASS: the child's establish-mcp is refused by permission, writing and the
// user's skill load, iskron_realm is not available to it, iskron_orient completes; the root's own
// calls complete. --allow-all lays the
// project rule {*,*,allow}, which overrides the agents' denies (the observed limit).
import { execFile, spawn } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

import { BUILT_BRIDGE, BUILT_PLUGIN } from "../js/tests/built.mjs";
import { startFakeNks } from "../js/tests/fake-nks.mjs";
import { PAT } from "../js/tests/ownseat-kit.mjs";
import { sse } from "./sse-reply.mjs";

const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2), outArg = args.find((a) => !a.startsWith("--"));
const allowAll = args.includes("--allow-all"), keep = args.includes("--keep");
if (!outArg) { console.error("usage: subagent-limits-run-opencode.mjs <fresh-out-dir> [--allow-all] [--keep]"); process.exit(2); }
const out = resolve(outArg);
if (existsSync(out)) { console.error(`output already exists: ${out}`); process.exit(2); }
mkdirSync(out, { recursive: true });
const run = mkdtempSync(join(tmpdir(), "subagent-run-")), home = join(run, "h"), cwd = join(run, "p");
const config = join(home, ".config/opencode"), auth = join(run, "auth");
const save = (name, data) => writeFileSync(join(out, name), JSON.stringify(data, null, 2) + "\n");
let fake, llm, serve, failed = false, prepared = false;
const verdict = (ok, message) => { console.log(`${ok ? "PASS" : "FAIL"} ${message}`); if (!ok) failed = true; };
const ROOT = [
  { name: "iskron_stand", args: { realm: "@nks/nks-dev", karta: "931", name: "probe-root" } },
  { name: "skill", args: { id: "establish-mcp" } },
  { name: "iskron_realm", args: { action: "list" } },
  { name: "subagent", args: { agent: "general", description: "probe child", prompt: "CHILD-PROBE scripted steps" } },
  { name: "subagent", args: { agent: "ally", description: "probe ally", prompt: "ALLY-PROBE scripted steps" } },
];
// An agent of mode `all` (laid by the configuration below) is untouched by the agent rules: before
// it stands it loads any skill and reads settings by the root's bridge; once it stands as a
// satellite its own bridge session is graph,case — the settings tool answers Unknown tool, loudly.
const ALLY = [
  { name: "skill", args: { id: "establish-mcp" } },
  { name: "iskron_realm", args: { action: "list" } },
  { name: "iskron_stand", args: { realm: "@nks/nks-dev", karta: "931" } },
  { name: "iskron_realm", args: { action: "list", q: "after-stand" } },
];
const CHILD = [
  { name: "skill", args: { id: "establish-mcp" } },
  { name: "skill", args: { id: "writing" } },
  { name: "skill", args: { id: "my-own" } },
  { name: "iskron_realm", args: { action: "list" } },
  { name: "iskron_orient", args: { realm: "@nks/nks-dev" } },
];
/** call id → the step it carried, and by whom: the verdicts find calls by what was issued. */
const issued = {};
try {
  for (const d of [cwd, auth, join(config, "plugins"), join(home, "tmp")]) mkdirSync(d, { recursive: true });
  await exec("git", ["init", "-q", cwd]);
  for (const id of ["establish-mcp", "writing", "my-own"]) {
    mkdirSync(join(config, "skills", id), { recursive: true });
    writeFileSync(join(config, "skills", id, "SKILL.md"), `---\nname: ${id}\ndescription: "probe ${id}"\n---\n# ${id}\n`);
  }
  fake = await startFakeNks({ pat: PAT });
  fake.state.tools = ["iskron_orient", "iskron_realm", "iskron_case", "iskron_channel"].map((name) => ({ name, description: name, inputSchema: { type: "object", properties: { action: { type: "string" } } } }));
  let n = 0;
  llm = createServer(async (req, res) => {
    let data = ""; for await (const c of req) data += c;
    const body = JSON.parse(data), k = ++n, text = JSON.stringify(body.messages ?? []);
    const who = text.includes("ROOT-PROBE") ? "root" : text.includes("ALLY-PROBE") ? "ally" : text.includes("CHILD-PROBE") ? "child" : "root";
    const steps = { root: ROOT, child: CHILD, ally: ALLY }[who];
    const tool = steps[(body.messages ?? []).filter((m) => m.role === "tool").length] ?? null;
    if (tool) issued[`call_${k}`] = { who, ...tool };
    appendFileSync(join(out, "wire.jsonl"), JSON.stringify({ k, tool, tools: (body.tools ?? []).map((t) => t.function?.name ?? t.name) }) + "\n");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(sse(tool ? { tool } : {}).replaceAll("call_realign_1", `call_${k}`));
  });
  await new Promise((r) => llm.listen(0, "127.0.0.1", r));
  copyFileSync(process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN, join(config, "plugins/iskron.js"));
  if (allowAll) writeFileSync(join(cwd, "opencode.json"), JSON.stringify({ permissions: [{ action: "*", resource: "*", effect: "allow" }] }));
  writeFileSync(join(config, "opencode.json"), JSON.stringify({ model: "scripted/probe", snapshots: false, update: "disable", agents: { ally: { mode: "all", description: "An all-mode probe agent." } }, policies: [{ action: "provider.use", resource: "*", effect: "deny" }, { action: "provider.use", resource: "scripted", effect: "allow" }], providers: { scripted: { name: "Loopback", env: ["SCRIPTED_API_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `http://127.0.0.1:${llm.address().port}/v1` }, models: { probe: { name: "Probe", limit: { context: 200000, output: 4096 }, capabilities: { tools: true } } } } } }));
  const opencode = (await exec("which", ["opencode"])).stdout.trim();
  const env = { PATH: `${dirname(opencode)}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: join(home, "tmp"), LANG: "en_US.UTF-8", XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"), XDG_STATE_HOME: join(home, ".local/state"), XDG_CACHE_HOME: join(home, ".cache"), OPENCODE_CONFIG_DIR: config, SCRIPTED_API_KEY: "probe", ISKRON_BRIDGE_PATH: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE, ISKRON_BRIDGE_AUTH_DIR: auth, ISKRON_BRIDGE_URL: fake.mcpUrl, ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_ROOT_SEAT: "0" };
  const port = 40000 + Math.floor(Math.random() * 20000), server = `http://127.0.0.1:${port}`;
  const api = async (method, path, b) => { const a = ["api", "--server", server, method, path]; if (b) a.push("-d", JSON.stringify(b)); const t = (await exec(opencode, a, { cwd, env, timeout: 20000 })).stdout; const r = t.trim() ? JSON.parse(t) : null; if (r?._tag) throw Error(t); return r?.data ?? r; };
  serve = spawn(opencode, ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "warn"], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let so = ""; serve.stdout.on("data", (d) => { so += d; const m = so.match(/server password (\S+)/); if (m) env.OPENCODE_PASSWORD = m[1]; });
  serve.stderr.on("data", (d) => appendFileSync(join(out, "serve.log"), d));
  for (let i = 0; i < 120 && !(so.includes(`server listening on ${server}`) && env.OPENCODE_PASSWORD); i++) await sleep(250);
  if (!env.OPENCODE_PASSWORD) throw new Error("serve did not start");
  const version = (await exec(opencode, ["--version"], { env })).stdout.trim();
  const session = await api("POST", "/api/session", { title: "subagent probe", location: { directory: cwd }, model: { providerID: "scripted", id: "probe" } });
  save("carrier.json", { version, allowAll, plugin: process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN, session: session.id });
  await api("POST", `/api/session/${session.id}/prompt`, { text: "ROOT-PROBE", resume: true });
  for (let i = 0; i < 160 && Object.values(issued).filter((x) => x.who === "ally").length < 4; i++) await sleep(250);
  await sleep(2000);
  const sessions = await api("GET", "/api/session");
  const parts = {};
  for (const s of sessions) {
    const h = await api("GET", `/api/session/${s.id}/context`);
    save(`history-${s.id === session.id ? "root" : s.id}.json`, h);
    for (const m of h) for (const p of m.content ?? []) if (p.state) parts[p.id] = { tool: p.name ?? p.tool, status: p.state.status, error: p.state.error ?? null };
  }
  save("parts.json", parts);
  save("issued.json", issued);
  prepared = true;
  const part = (who, name, arg) =>
    parts[Object.keys(issued).find((id) => issued[id].who === who && issued[id].name === name && (!arg || Object.values(issued[id].args).includes(arg)))];
  const ok = (who, name, arg) => part(who, name, arg)?.status === "completed";
  console.log(`OpenCode ${version}${allowAll ? " (project allow-all)" : ""}`);
  verdict(ok("root", "skill", "establish-mcp") && ok("root", "iskron_realm") && ok("root", "subagent", "general") && ok("root", "subagent", "ally"), "root: establish-mcp, iskron_realm and both subagents complete");
  const denied = part("child", "skill", "establish-mcp")?.error?.type === "permission.rejected";
  const unavailable = /No tool named "iskron_realm"/.test(part("child", "iskron_realm")?.error?.message ?? "");
  verdict(allowAll ? ok("child", "skill", "establish-mcp") : denied, `child: establish-mcp ${allowAll ? "loads (allow-all wins)" : "refused by permission"}`);
  verdict(ok("child", "skill", "writing"), "child: writing loads");
  verdict(ok("child", "skill", "my-own"), "child: the user's own skill loads");
  verdict(allowAll ? ok("child", "iskron_realm") : unavailable, `child: iskron_realm ${allowAll ? "completes (allow-all wins)" : "not available"}`);
  verdict(ok("child", "iskron_orient"), "child: iskron_orient completes");
  verdict(ok("ally", "skill", "establish-mcp") && ok("ally", "iskron_realm", "list"), "all-mode agent before it stands: establish-mcp and iskron_realm complete");
  const after = part("ally", "iskron_realm", "after-stand");
  verdict(ok("ally", "iskron_stand") && /Unknown tool/.test(JSON.stringify(after?.error ?? "")), "all-mode agent stood as a satellite: iskron_realm answers Unknown tool");
} catch (e) { console.error(e.stack); writeFileSync(join(out, "failure.txt"), e.stack + "\n"); process.exitCode = prepared ? 1 : 2; }
finally {
  if (serve && serve.exitCode === null) { serve.kill("SIGTERM"); await sleep(1500); if (serve.exitCode === null) serve.kill("SIGKILL"); }
  if (fake) await fake.stop();
  if (llm) { llm.closeAllConnections(); await new Promise((r) => llm.close(r)); }
  if (keep) console.log(`run kept: ${run}`); else rmSync(run, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  if (failed && !process.exitCode) process.exitCode = 1;
}
