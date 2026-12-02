#!/usr/bin/env node
// Live carrier for #11657 / #11476 on real OpenCode (own HOME/XDG, --standalone, scripted loopback
// provider, in-process fake NKS, this working copy's dev plugin + dev bridge, no network).
// make build-js; node scripts/archived-run-opencode.mjs <outdir> — PLUGIN=<file> runs another
// build. The carrier stays in <outdir>: argv, exits, stdout/stderr, serve logs, wire.jsonl, the
// plugin's session events (events.ndjson), api.jsonl, fake-state.json, summary.json.
//   A: `opencode run --standalone --archived` — the model calls iskron_orient: the read reaches the
//      bridge and the server, no stand, no seat; the bridge process is gone after exit.
//   B: serve: a root seats on its cover; mid-turn the session is archived (PATCH archived:true):
//      the end event, the seat ended, the model's iskron_orient refused.
//   C: serve restarted on the same data, the archived session prompted again (the host unarchives
//      it at the prompt): what the call gets is recorded — the documented limit.
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const out = process.argv[2];
if (!out) throw new Error("usage: node scripts/archived-run-opencode.mjs <outdir>");
// The observer: every session.* event (no deltas) and the session's time at it, beside our plugin.
const OBSERVER = `import { appendFileSync } from "node:fs";
const log = (o) => appendFileSync(process.env.EVLOG_FILE, JSON.stringify({ at: Date.now(), ...o }) + "\\n");
export default { id: "evlog", async setup(ctx) {
  const c = new AbortController();
  await ctx.session.hook("prompt", async (p) => {
    const info = await ctx.session.get({ sessionID: p.sessionID }).catch((e) => String(e));
    log({ hook: "prompt", sessionID: p.sessionID, time: info?.time ?? info });
  });
  void (async () => {
    for await (const ev of ctx.event.subscribe({ signal: c.signal })) {
      if (!String(ev?.type).startsWith("session.") || /delta|streamed/.test(ev.type)) continue;
      const sid = ev?.data?.sessionID;
      const info = sid ? await ctx.session.get({ sessionID: sid }).catch((e) => String(e)) : null;
      log({ type: ev.type, data: ev.data, time: info?.time ?? info });
    }
  })().catch(() => {});
  return async () => c.abort();
} };
`;
const { startFakeNks } = await import(join(repo, "js/tests/fake-nks.mjs"));
const { PAT } = await import(join(repo, "js/tests/ownseat-kit.mjs"));
const exec = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (f()) return;
  throw new Error(`timed out: ${what}`);
};
const home = join(out, "home"), cwd = join(out, "project"), auth = join(out, "auth"), art = join(out, "artifacts");
const config = join(home, ".config/opencode");
for (const d of [cwd, auth, art, join(config, "plugins"), join(home, "tmp")]) mkdirSync(d, { recursive: true });
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const plugin = join(art, "opencode-plugin.js"), bridge = join(art, "iskron-bridge.mjs");
copyFileSync(process.env.PLUGIN || join(repo, "dist/dev/skills/establish-mcp/scripts/opencode-plugin.js"), plugin);
copyFileSync(join(repo, "dist/dev/skills/establish-mcp/scripts/iskron.mjs"), bridge);
copyFileSync(plugin, join(config, "plugins/iskron.js"));
writeFileSync(join(config, "plugins/evlog.js"), OBSERVER);
const cover = {
  Nature: "library",
  "Граф": "@nks/nks-dev (r5)",
  "Граф — источник": "согласовано: владелец",
  "Роль агента": "`#931 «Разработчик»` — adhikarin",
  "Роль агента — источник": "согласовано: владелец",
};
writeFileSync(join(cwd, "AGENTS.md"), `---\n${Object.entries(cover).map(([k, v]) => `'${k}': '${v}'`).join("\n")}\n---\n# проба\n`);

const fake = await startFakeNks({ pat: PAT });
await fake.control({ richTools: true, structured: true });
const heard = () => {
  const open = new Set([...fake.state.ws].map((s) => fake.state.wsNames.get(s)));
  return [...fake.state.places.values()].filter((p) => open.has(p.name) && String(p.karta) === "931").map((p) => p.name);
};
const connects = () => fake.state.placeArgs.filter((a) => a.action === "connect").length;
const reads = () => fake.state.calls.filter((c) => c.name === "iskron_orient").length;

const wire = [];
let gate = null; // the mid-turn request waits for the archive
const chunk = (delta, finish_reason = null) => ({ id: "x", object: "chat.completion.chunk", created: 1, model: "probe", choices: [{ index: 0, delta, finish_reason }] });
const sse = (tool) => (tool
  ? [chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${wire.length}`, type: "function", function: { name: "iskron_orient", arguments: JSON.stringify({ realm: "@nks/nks-dev" }) } }] }), chunk({}, "tool_calls")]
  : [chunk({ role: "assistant", content: "OK" }), chunk({}, "stop")]
).map((p) => `data: ${JSON.stringify(p)}\n\n`).join("") + "data: [DONE]\n\n";
const llm = createServer(async (req, res) => {
  let data = "";
  for await (const c of req) data += c;
  const body = JSON.parse(data);
  const msgs = body.messages ?? [];
  const text = JSON.stringify(msgs.filter((m) => m.role === "user"));
  const last = msgs.at(-1);
  const primary = !!body.tools?.length;
  let tool = false;
  if (primary && last?.role !== "tool" && /RUN_ARCHIVED|MIDWORK_TURN2|RELOAD_TURN/.test(JSON.stringify(last ?? {}))) tool = true;
  if (tool && /MIDWORK_TURN2/.test(JSON.stringify(last))) await gate?.wait;
  const w = { i: wire.length + 1, at: Date.now(), primary, tool, lastRole: last?.role, toolResult: last?.role === "tool" ? last.content : undefined, tools: (body.tools ?? []).map((t) => t.function?.name).filter((n) => /iskron/.test(n ?? "")), users: text.slice(0, 300) };
  wire.push(w);
  writeFileSync(join(out, "wire.jsonl"), JSON.stringify(w) + "\n", { flag: "a" });
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(sse(tool));
});
await new Promise((r) => llm.listen(0, "127.0.0.1", r));
writeFileSync(join(config, "opencode.json"), JSON.stringify({
  model: "scripted/probe", snapshots: false, update: "disable",
  policies: [{ action: "provider.use", resource: "*", effect: "deny" }, { action: "provider.use", resource: "scripted", effect: "allow" }],
  providers: { scripted: { name: "s", env: ["SCRIPTED_API_KEY"], package: "@opencode/ai/providers/openai-compatible",
    settings: { baseURL: `http://127.0.0.1:${llm.address().port}/v1` },
    models: { probe: { name: "Probe", limit: { context: 200000, output: 4096 }, capabilities: { tools: true } } } } },
}));
const { stdout: bin } = await exec("which", ["opencode"]);
const opencode = bin.trim();
const env = {
  PATH: `${dirname(opencode)}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
  HOME: home, TMPDIR: join(home, "tmp"), LANG: "en_US.UTF-8",
  XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"),
  XDG_STATE_HOME: join(home, ".local/state"), XDG_CACHE_HOME: join(home, ".cache"),
  OPENCODE_CONFIG_DIR: config, SCRIPTED_API_KEY: "probe-not-a-key",
  ISKRON_BRIDGE_PATH: bridge, ISKRON_BRIDGE_AUTH_DIR: auth, ISKRON_BRIDGE_URL: fake.mcpUrl,
  ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1",
  EVLOG_FILE: join(out, "events.ndjson"),
};
writeFileSync(join(out, "env.json"), JSON.stringify({ ...env, ISKRON_BRIDGE_TOKEN: "(fake PAT)" }, null, 1));
const bridges = async () => (await exec("pgrep", ["-f", bridge]).catch(() => ({ stdout: "" }))).stdout.trim();
const summary = { version: (await exec(opencode, ["--version"], { env })).stdout.trim(), plugin: { path: plugin, sha256: sha(plugin) }, bridge: { path: bridge, sha256: sha(bridge) } };
const mark = (part) => writeFileSync(join(out, "events.ndjson"), JSON.stringify({ part }) + "\n", { flag: "a" });

let serve = null;
try {
  // ── A ──
  mark("A");
  const before = { reads: reads(), connects: connects() };
  const argv = [opencode, "run", "--standalone", "--archived", "RUN_ARCHIVED: call iskron_orient once, then reply OK."];
  writeFileSync(join(out, "A.argv.json"), JSON.stringify(argv));
  const a = await exec(argv[0], argv.slice(1), { cwd, env, timeout: 120000 }).then((r) => ({ code: 0, ...r }), (e) => e);
  writeFileSync(join(out, "A.stdout"), String(a.stdout ?? ""));
  writeFileSync(join(out, "A.stderr"), String(a.stderr ?? ""));
  writeFileSync(join(out, "A.exit"), String(a.code ?? 0));
  await sleep(3000);
  const toolResultA = wire.filter((w) => w.lastRole === "tool").map((w) => w.toolResult);
  summary.A = {
    exit: a.code ?? 0, readsReachedServer: reads() - before.reads, connects: connects() - before.connects,
    seats: heard(), toolResults: toolResultA, bridgeProcessesAfterExit: await bridges(),
  };
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));

  // ── B ──
  mark("B");
  const port = 40000 + Math.floor(Math.random() * 20000);
  const server = `http://127.0.0.1:${port}`;
  const startServe = async (tag) => {
    const p = spawn(opencode, ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "warn"], { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let so = "";
    p.stdout.on("data", (d) => { so += d; writeFileSync(join(out, `${tag}.serve.stdout`), String(d), { flag: "a" }); });
    p.stderr.on("data", (d) => writeFileSync(join(out, `${tag}.serve.log`), String(d), { flag: "a" }));
    await until(() => /server listening/.test(so) && /server password (\S+)/.test(so), "serve up", 30000);
    p.password = so.match(/server password (\S+)/)[1];
    return p;
  };
  const api = async (method, path, body) => {
    const r = await fetch(`${server}${path}`, { method, headers: { authorization: `Basic ${Buffer.from(`opencode:${serve.password}`).toString("base64")}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => null);
    writeFileSync(join(out, "api.jsonl"), JSON.stringify({ method, path, body, status: r.status, answer: j }) + "\n", { flag: "a" });
    return j?.data ?? j;
  };
  serve = await startServe("B");
  const s = await api("POST", "/api/session", { title: "midwork", location: { directory: cwd }, model: { providerID: "scripted", id: "probe" } });
  summary.B = { session: s.id };
  await api("POST", `/api/session/${s.id}/prompt`, { text: "MIDWORK_TURN1: reply OK." });
  await until(() => heard().length === 1, "the root seated");
  summary.B.seatedAs = heard();
  let open;
  gate = { wait: new Promise((r) => (open = r)) };
  const seen = wire.length;
  await api("POST", `/api/session/${s.id}/prompt`, { text: "MIDWORK_TURN2: call iskron_orient once, then reply OK." });
  // A wait that ran out is no pass: it lands in B.timeouts, a falsifier.
  summary.B.timeouts = [];
  const waited = (f, what, ms) => until(f, what, ms).catch(() => void summary.B.timeouts.push(what));
  await waited(() => wire.length > seen || fake.state.endEvents.length > 0, "turn 2 reached the model", 20000);
  await sleep(500); // the request waits in the gate
  const readsBefore = reads();
  await api("PATCH", `/api/session/${s.id}`, { archived: true });
  await waited(() => fake.state.endEvents.length > 0, "the end event", 15000);
  summary.B.endEvents = structuredClone(fake.state.endEvents);
  open();
  // ARCHIVED_RUN_B_WAIT_MS — the tool result's term; 1 forces the timeout (the carrier's own red).
  const term = Number(process.env.ARCHIVED_RUN_B_WAIT_MS) || 20000;
  await waited(() => wire.some((w, i) => i >= seen && w.lastRole === "tool"), "the tool result", term);
  // Read before any grace: a forced timeout sees what had come by its term, not later.
  summary.B.toolResult = wire.filter((w, i) => i >= seen && w.lastRole === "tool").map((w) => w.toolResult);
  await sleep(1000);
  summary.B.readsReachedServer = reads() - readsBefore;
  summary.B.seatsAfter = heard();
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));

  // ── C ──
  mark("C");
  serve.kill("SIGTERM");
  await new Promise((r) => serve.once("exit", r));
  serve = await startServe("C");
  const readsC = reads(), connectsC = connects(), seenC = wire.length;
  await api("POST", `/api/session/${s.id}/prompt`, { text: "RELOAD_TURN: call iskron_orient once, then reply OK." });
  await until(() => wire.some((w, i) => i >= seenC && w.lastRole === "tool"), "the reload tool result", 30000).catch(() => {});
  await sleep(1500);
  summary.C = { toolResult: wire.filter((w, i) => i >= seenC && w.lastRole === "tool").map((w) => w.toolResult), readsReachedServer: reads() - readsC, connects: connects() - connectsC, seats: heard() };
  // The falsifiers (REALITY.md): any of them true — FAIL.
  const { A, B } = summary;
  summary.falsified = Object.entries({
    "A: the archived run's read did not reach the server": A.readsReachedServer < 1,
    "A: the archived run stood or seated": A.connects > 0 || A.seats.length > 0,
    "A: its bridge lives after the run's exit": A.bridgeProcessesAfterExit !== "",
    "B: a wait ran out": B.timeouts.length > 0,
    "B: the model's call got no refusal (no tool result, or one without an error)": !B.toolResult.some((r) => typeof r === "string" && /"error"/.test(r)),
    "B: no session_closed end for the mid-work archive": !B.endEvents.some((e) => e.event === "session_closed"),
    "B: the archived session's read reached the server": B.readsReachedServer > 0,
    "B: the seat lives after the archive": B.seatsAfter.length > 0,
  }).filter(([, bad]) => bad).map(([what]) => what);
  summary.verdict = summary.falsified.length ? "FAIL" : "PASS";
  if (summary.falsified.length) process.exitCode = 1;
} catch (e) {
  summary.failure = String(e?.stack ?? e);
  process.exitCode = 1;
} finally {
  if (serve && serve.exitCode === null) {
    serve.kill("SIGTERM");
    await Promise.race([new Promise((r) => serve.once("exit", r)), sleep(5000)]);
  }
  await sleep(1000);
  summary.bridgeProcessesAtEnd = await bridges();
  writeFileSync(join(out, "fake-state.json"), JSON.stringify({ calls: fake.state.calls, placeArgs: fake.state.placeArgs, endEvents: fake.state.endEvents }, null, 1));
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  await fake.stop();
  llm.closeAllConnections();
  llm.close();
}
