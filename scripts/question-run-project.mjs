// question-run-opencode.mjs --project: one session of the installed OpenCode in a given
// directory, with the installed release plugin and bridge (graph @nks/nks-dev, #11580, #10397).
// Writes nothing into the project; scripted provider and loopback NKS, no model, no graph.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeNks } from "../js/tests/fake-nks.mjs";
import { PAT } from "../js/tests/ownseat-kit.mjs";
import { sse } from "./rootseat-realign-run.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const opt = (name, fallback) => { const a = process.argv.slice(2).find((x) => x.startsWith(`--${name}=`)); return a ? resolve(a.slice(name.length + 3)) : fallback; };
const project = opt("project"), outDir = opt("out"), frozen = opt("frozen", null);
const releaseRepo = opt("release-repo", resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const pluginSrc = opt("plugin", join(homedir(), ".config/opencode/plugins/iskron.js"));
const bridgeSrc = opt("bridge", join(homedir(), ".iskron-bridge/iskron-bridge.mjs"));
if (!project || !outDir || !existsSync(join(project, ".git"))) {
  console.error("usage: question-run-opencode.mjs --project=<git dir> --out=<fresh dir> [--plugin=<path>] [--bridge=<path>] [--frozen=<frozen-files.json>] [--release-repo=<skills clone>] [--keep]");
  process.exit(2);
}
if (existsSync(outDir)) { console.error(`output already exists: ${outDir}`); process.exit(2); }
mkdirSync(outDir, { recursive: true });
const keep = process.argv.includes("--keep");
const run = mkdtempSync(join(tmpdir(), "question-project-")), home = join(run, "home"), config = join(home, ".config/opencode");
const auth = join(run, "auth"), readFile = join(run, "read/probe.txt"), MARKER = "QUESTION_READ_PROBE_6016";
const big = (v) => (typeof v === "bigint" ? `__ns__${v}` : v);
const json = (data) => JSON.stringify(data, (_, v) => big(v), 2).replace(/"__ns__(\d+)"/g, "$1") + "\n";
const save = (name, data) => writeFileSync(join(outDir, name), typeof data === "string" ? data : json(data));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const wallNs = () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1000)) * 1000n;
const clock = () => ({ wall: wallNs(), mono: process.hrtime.bigint() });
const receipts = [], steps = [], wire = [];
/** A native command: argv, cwd, exit, both clocks; never throws on a non-zero exit. */
const native = (argv, { cwd = run, env, buffer = false, timeout = 30000 } = {}) => new Promise((done) => {
  const a = clock();
  execFile(argv[0], argv.slice(1), { cwd, env, timeout, encoding: buffer ? "buffer" : "utf8", maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
    const b = clock(), code = err ? (typeof err.code === "number" ? err.code : err.signal ?? String(err.code)) : 0;
    receipts.push({ argv, cwd, native: code, wall_ns: [a.wall, b.wall], monotonic_ns: [a.mono, b.mono], ...(buffer ? { stdout_sha256: sha(stdout) } : { stdout: stdout.slice(0, 4000) }), stderr: String(stderr).slice(0, 4000) });
    done({ code, stdout, stderr });
  });
});
class Stop extends Error {}
let current = null;
const begin = (name, criterion) => { current = { step: name, criterion, start: clock() }; };
const end = (ok, detail) => {
  const b = clock(), s = { step: current.step, criterion: current.criterion, verdict: ok ? "PASS" : "STOP", detail, wall_ns: [current.start.wall, b.wall], monotonic_ns: [current.start.mono, b.mono] };
  steps.push(s); console.log(`${s.verdict} ${s.step}: ${detail}`);
  if (!ok) throw new Stop(`${s.step}: ${detail}`);
};
/** Bytes of a path git names: a file's sha256, a link's target, null when absent. Content is hashed, never inspected. */
const fingerprint = (path) => {
  try { const st = lstatSync(path); return st.isSymbolicLink() ? `link:${readlinkSync(path)}` : st.isFile() ? sha(readFileSync(path)) : st.isDirectory() ? "dir" : `other:${st.mode}`; } catch { return null; }
};
/** HEAD, status text and the sha256 of every file under each path `status --porcelain --ignored -z` names. */
const gitState = async () => {
  const head = (await native(["git", "-C", project, "rev-parse", "HEAD"])).stdout.trim();
  const status = (await native(["git", "-C", project, "status", "--porcelain", "--ignored"])).stdout;
  const top = (await native(["git", "-C", project, "rev-parse", "--show-toplevel"])).stdout.trim() || project;
  const tokens = (await native(["git", "-C", project, "status", "--porcelain", "--ignored", "-z"])).stdout.split("\0"), named = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!tokens[i]) continue;
    named.push(tokens[i].slice(3));
    if (/[RC]/.test(tokens[i].slice(0, 2))) named.push(tokens[++i]);
  }
  const files = {};
  for (const rel of named) {
    const abs = join(top, rel);
    if (rel.endsWith("/") && fingerprint(abs) === "dir") {
      for (const e of readdirSync(abs, { recursive: true, withFileTypes: true })) if (!e.isDirectory()) { const p = join(e.parentPath, e.name); files[relative(top, p)] = fingerprint(p); }
    } else files[rel] = fingerprint(abs);
  }
  return { head, status, files };
};
const redact = (env) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, /TOKEN|PASSWORD|API_KEY/.test(k) ? "<redacted>" : v]));
let fake, llm, serve, events, stream, env, opencode, before, after, carrier = {}, stopped = null;
try {
  for (const d of [auth, join(config, "plugins"), join(home, "tmp"), dirname(readFile)]) mkdirSync(d, { recursive: true });
  writeFileSync(readFile, `${MARKER}\n`);
  carrier.argv = process.argv; carrier.project = project; carrier.run = run;

  begin("delivery-is-release", "loaded versions and file hashes: the plugin and bridge under test are the installed release bytes, unmodified");
  const plugin = join(config, "plugins/iskron.js"), bridge = join(run, "iskron-bridge.mjs");
  copyFileSync(pluginSrc, plugin); copyFileSync(bridgeSrc, bridge);
  const pluginSha = sha(readFileSync(plugin)), bridgeSha = sha(readFileSync(bridge));
  const ver = await native([process.execPath, bridge, "--version"], { env: { PATH: process.env.PATH, HOME: home, TMPDIR: join(home, "tmp"), ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_DAEMON: "0" } });
  const build = ver.stdout.split("\n")[0].trim(), version = build.match(/^v(\d+\.\d+\.\d+)/)?.[1];
  const atTag = async (f) => { const r = await native(["git", "-C", releaseRepo, "show", `v${version}:skills/establish-mcp/scripts/${f}`], { buffer: true }); return r.code === 0 ? sha(r.stdout) : null; };
  const tagPlugin = version ? await atTag("opencode-plugin.js") : null, tagBridge = version ? await atTag("iskron.mjs") : null;
  carrier.delivery = { plugin: { source: pluginSrc, sha256: pluginSha, tagSha256: tagPlugin }, bridge: { source: bridgeSrc, sha256: bridgeSha, tagSha256: tagBridge, build }, tag: version ? `v${version}` : null, releaseRepo };
  end(ver.code === 0 && version && pluginSha === tagPlugin && bridgeSha === tagBridge, `bridge ${build || "?"}; plugin ${pluginSha === tagPlugin ? "=" : "≠"} v${version}, bridge ${bridgeSha === tagBridge ? "=" : "≠"} v${version}`);

  if (frozen) {
    begin("frozen-inputs", "the bytes used match the operator's frozen inputs");
    const list = JSON.parse(readFileSync(frozen, "utf8")), bad = [];
    const used = { [pluginSrc]: pluginSha, [bridgeSrc]: bridgeSha };
    const rows = list.map((e) => {
      const copy = sha(readFileSync(join(dirname(frozen), e.file)));
      const inProject = !relative(project, e.source).startsWith("..") && !isAbsolute(relative(project, e.source));
      const live = used[e.source] ?? (inProject && existsSync(e.source) ? sha(readFileSync(e.source)) : null);
      if (copy !== e.sha256 || (live !== null && live !== e.sha256)) bad.push(e.source);
      return { source: e.source, frozenSha256: e.sha256, frozenCopySha256: copy, usedSha256: live };
    });
    for (const src of [pluginSrc, bridgeSrc]) if (!list.some((e) => e.source === src)) bad.push(`${src} (not frozen)`);
    carrier.frozen = { file: frozen, rows };
    end(bad.length === 0, bad.length ? `mismatch: ${bad.join(", ")}` : `${rows.length} entries match`);
  }

  begin("project-before", "the actual directory, recorded before the run");
  before = await gitState(); carrier.gitBefore = before;
  end(/^[0-9a-f]{40}$/.test(before.head), `HEAD ${before.head}, ${before.status.split("\n").filter(Boolean).length} status lines, ${Object.keys(before.files).length} named files hashed`);

  fake = await startFakeNks({ pat: PAT });
  await fake.control({ richTools: true, structured: true });
  let primary = 0;
  llm = createServer(async (req, res) => {
    try {
      let data = ""; for await (const chunk of req) data += chunk;
      const body = JSON.parse(data), names = (body.tools ?? []).map((t) => t.function?.name ?? t.name), n = names.length ? ++primary : 0;
      const tool = n === 1 ? (names.includes("iskron_bridge") ? { name: "iskron_bridge", args: {} } : { name: "execute", args: { code: "return await tools.iskron_bridge({})" } })
        : n === 2 ? { name: "question", args: { questions: [{ question: "Which colour?", header: "Colour", options: [{ label: "Blue", description: "Choose blue" }, { label: "Red", description: "Choose red" }] }] } }
          : n === 3 ? { name: "read", args: { path: readFile } } : null;
      const reply = sse(tool ? { tool } : {}).replaceAll("call_realign_1", `call_probe_${n}`);
      const row = { n, at_wall_ns: wallNs(), at_monotonic_ns: process.hrtime.bigint(), request: body, response: reply };
      wire.push(row); writeFileSync(join(outDir, "wire.jsonl"), json(row).replace(/\n\s*/g, "") + "\n", { flag: "a" });
      res.writeHead(200, { "Content-Type": "text/event-stream" }); res.end(reply);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((r) => llm.listen(0, "127.0.0.1", r));
  writeFileSync(join(config, "plugins/observer.js"), `import {appendFileSync} from 'node:fs'; export default {id:'probe-observer',async setup(ctx){await ctx.permission.hook('evaluate',e=>appendFileSync(${JSON.stringify(join(outDir, "permission-hook.jsonl"))},JSON.stringify({location:ctx.location,event:e})+'\\n'));}};`);
  const settings = join(config, "opencode.json");
  writeFileSync(settings, JSON.stringify({ model: "scripted/probe", snapshots: false, update: "disable", policies: [{ action: "provider.use", resource: "*", effect: "deny" }, { action: "provider.use", resource: "scripted", effect: "allow" }], providers: { scripted: { name: "Loopback", env: ["SCRIPTED_API_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `http://127.0.0.1:${llm.address().port}/v1` }, models: { probe: { name: "Probe", limit: { context: 200000, output: 4096 }, capabilities: { tools: true } } } } } }));
  opencode = (await native(["which", "opencode"])).stdout.trim();
  env = { PATH: `${dirname(opencode)}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: join(home, "tmp"), LANG: "en_US.UTF-8", XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"), XDG_STATE_HOME: join(home, ".local/state"), XDG_CACHE_HOME: join(home, ".cache"), OPENCODE_CONFIG_DIR: config, SCRIPTED_API_KEY: "probe", ISKRON_BRIDGE_PATH: bridge, ISKRON_BRIDGE_AUTH_DIR: auth, ISKRON_BRIDGE_URL: fake.mcpUrl, ISKRON_BRIDGE_TOKEN: PAT, ISKRON_BRIDGE_DAEMON: "0", ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_ROOT_SEAT: "0" };
  carrier.opencode = { path: opencode, version: (await native([opencode, "--version"], { env })).stdout.trim() };
  carrier.settingsSha256 = sha(readFileSync(settings));

  begin("fresh-service", "a fresh service session of the installed OpenCode with the loaded delivery plugin");
  const port = 40000 + Math.floor(Math.random() * 20000), server = `http://127.0.0.1:${port}`;
  const api = async (method, path, body) => { const a = [opencode, "api", "--server", server, method, path]; if (body) a.push("-d", JSON.stringify(body)); const r = await native(a, { cwd: project, env, timeout: 20000 }); if (r.code !== 0) throw new Stop(`api ${method} ${path}: exit ${r.code}`); const result = r.stdout.trim() ? JSON.parse(r.stdout) : null; if (result?._tag) throw new Stop(`api ${method} ${path}: ${r.stdout}`); return result?.data ?? result; };
  const serveArgv = [opencode, "serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "debug"];
  const sa = clock(); serve = spawn(serveArgv[0], serveArgv.slice(1), { cwd: project, env, stdio: ["ignore", "pipe", "pipe"] });
  carrier.serve = { argv: serveArgv, cwd: project, env: redact(env), pid: serve.pid, wall_ns: [sa.wall], monotonic_ns: [sa.mono] };
  let stdout = ""; serve.stdout.on("data", (d) => { stdout += d; writeFileSync(join(outDir, "serve.stdout.log"), String(d).replace(/server password \S+/, "server password <redacted>"), { flag: "a" }); const m = stdout.match(/server password (\S+)/); if (m) env.OPENCODE_PASSWORD = m[1]; });
  serve.stderr.on("data", (d) => writeFileSync(join(outDir, "serve.log"), d, { flag: "a" }));
  for (let i = 0; i < 120 && !(stdout.includes(`server listening on ${server}`) && env.OPENCODE_PASSWORD); i++) await sleep(250);
  if (!env.OPENCODE_PASSWORD) end(false, "serve did not start");
  const headers = { authorization: `Basic ${Buffer.from(`opencode:${env.OPENCODE_PASSWORD}`).toString("base64")}` };
  events = new AbortController(); stream = await fetch(`${server}/api/event`, { headers, signal: events.signal });
  void (async () => { try { for await (const d of stream.body) writeFileSync(join(outDir, "events.sse"), d, { flag: "a" }); } catch {} })();
  const session = await api("POST", "/api/session", { title: "Question probe", location: { directory: project }, model: { providerID: "scripted", id: "probe" } });
  carrier.session = session;
  for (const [name, path] of [["info", "/api/info"], ["config", "/api/config"], ["agents", "/api/agent"]]) { try { save(`${name}.json`, await api("GET", path)); } catch (e) { save(`${name}.json`, { unavailable: String(e.message) }); } }
  const docs = JSON.parse(readFileSync(join(outDir, "config.json"), "utf8"));
  carrier.configDocuments = Array.isArray(docs) ? docs.filter((d) => d.type === "document").map((d) => ({ path: d.path, sha256: existsSync(d.path) ? sha(readFileSync(d.path)) : null })) : docs;
  const log = existsSync(join(outDir, "serve.log")) ? readFileSync(join(outDir, "serve.log"), "utf8") : "";
  const loading = log.split("\n").filter((l) => /loading plugin/i.test(l) && /iskron/.test(l)), failedLoad = log.split("\n").filter((l) => /failed to load plugin/i.test(l));
  carrier.pluginLoadLines = { loading, failed: failedLoad };
  end(serve.exitCode === null && stream.status === 200 && loading.length > 0 && failedLoad.length === 0 && session.location?.directory === project, `serve pid ${serve.pid}, events ${stream.status}, loading-plugin lines ${loading.length}, failed ${failedLoad.length}, session ${session.id} in ${session.location?.directory}`);

  await api("POST", `/api/session/${session.id}/prompt`, { text: "Execute the scripted probe.", resume: true });
  for (let i = 0; i < 240 && primary < 4; i++) await sleep(250);
  await sleep(1000);
  const forms = await api("GET", `/api/session/${session.id}/form`), history = await api("GET", `/api/session/${session.id}/context`);
  save("forms.json", forms); save("history.json", history);
  const parts = history.flatMap((m) => m.content ?? []), part = (id) => parts.find((p) => p.id === id);
  const toolMsgs = wire.flatMap((w) => w.request.messages ?? []).filter((m) => m.role === "tool"), result = (id) => toolMsgs.find((m) => m.tool_call_id === id);
  const first = wire.find((w) => w.n === 1);

  begin("catalogue", "the actual tool catalogue of the service session");
  const names = first ? first.request.tools.map((t) => t.function?.name ?? t.name) : [];
  save("catalog.json", first?.request.tools ?? []);
  carrier.catalogue = names;
  end(!!first && (names.includes("iskron_bridge") || names.includes("execute")), `${names.length} tools: ${names.join(" ")}; question ${names.includes("question") ? "present" : "absent"}`);

  begin("iskron-bridge", "the delivery plugin answers in the session: its build line names the executing bridge");
  const bridgeReply = result("call_probe_1"), text = bridgeReply ? (typeof bridgeReply.content === "string" ? bridgeReply.content : JSON.stringify(bridgeReply.content)) : "";
  const buildLine = text.split(/\\n|\n/).find((l) => l.includes("сборка:")) ?? null;
  save("iskron-bridge.reply.txt", text);
  carrier.iskronBridge = { call: part("call_probe_1"), buildLine };
  end(part("call_probe_1")?.state?.status === "completed" && !!buildLine && buildLine.includes(`мост ${build}`), buildLine ?? "no build line");

  begin("question-refused", "question is unavailable or explicitly refused and creates no blocking form");
  const q = part("call_probe_2"), eventText = existsSync(join(outDir, "events.sse")) ? readFileSync(join(outDir, "events.sse"), "utf8") : "";
  carrier.question = { inCatalogue: names.includes("question"), call: q, providerSaw: result("call_probe_2") ?? null, forms, formCreatedEvents: (eventText.match(/"type":"form\.created"/g) ?? []).length };
  end(q?.state?.status === "error" && /denied|not found|no tool named|unavailable|ask/i.test(JSON.stringify(q.state.error)) && Array.isArray(forms) && forms.length === 0 && carrier.question.formCreatedEvents === 0, `status ${q?.state?.status}; error ${JSON.stringify(q?.state?.error)?.slice(0, 300)}; forms ${forms?.length}; form.created ${carrier.question.formCreatedEvents}`);

  begin("read-after", "a subsequent harmless read executes");
  const r = part("call_probe_3");
  carrier.read = { file: readFile, call: r, providerSaw: result("call_probe_3") ?? null };
  end(r?.state?.status === "completed" && JSON.stringify(result("call_probe_3") ?? "").includes(MARKER), `status ${r?.state?.status}; marker ${JSON.stringify(result("call_probe_3") ?? "").includes(MARKER) ? "returned" : "missing"}`);

  begin("permission-question", "OpenCode's own permission evaluation of question in this session");
  const message = history.find((m) => m.content?.some((p) => p.id === "call_probe_2"));
  const permission = await api("POST", `/api/session/${session.id}/permission`, { action: "question", resources: ["*"], agent: "build", source: { type: "tool", messageID: message.id, id: "call_probe_2" } });
  carrier.permission = permission;
  end(permission?.effect === "deny", `effect ${permission?.effect}`);
} catch (e) {
  stopped = e instanceof Stop ? e.message : e.stack;
  const name = current?.step ?? "setup";
  if (!steps.some((s) => s.step === name)) { steps.push({ step: name, criterion: current?.criterion, verdict: "STOP", detail: String(e.message) }); console.log(`STOP ${name}: ${e.message}`); }
  writeFileSync(join(outDir, "failure.txt"), `${stopped}\n`);
} finally {
  events?.abort();
  if (serve && serve.exitCode === null) { const exit = new Promise((r) => serve.once("exit", r)); serve.kill("SIGTERM"); await Promise.race([exit, sleep(5000)]); if (serve.exitCode === null) serve.kill("SIGKILL"); }
  if (serve) { const b = clock(); Object.assign(carrier.serve, { native: serve.exitCode ?? serve.signalCode }); carrier.serve.wall_ns.push(b.wall); carrier.serve.monotonic_ns.push(b.mono); }
  if (fake) { carrier.fakeNks = { url: fake.mcpUrl, placeActions: fake.state.placeArgs.map((p) => p.action) }; await fake.stop(); }
  if (llm) { llm.closeAllConnections(); await new Promise((r) => llm.close(r)); }
  const a = clock(); after = await gitState(); carrier.gitAfter = after;
  const changed = before ? [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])].filter((p) => before.files[p] !== after.files[p]) : [];
  const same = !!before && before.head === after.head && before.status === after.status && changed.length === 0;
  const untouched = !before ? "NOT-RECORDED" : same ? "PASS" : "FAIL";
  const why = !before ? "stopped before the project was recorded" : same ? `HEAD ${after.head}, status and ${Object.keys(after.files).length} named files identical` : [before.head !== after.head && "HEAD differs", before.status !== after.status && "status differs", changed.length && `bytes differ: ${changed.slice(0, 20).join(", ")}`].filter(Boolean).join("; ");
  const b = clock(); steps.push({ step: "project-untouched", criterion: "nothing written into the project: HEAD, status --ignored and the sha256 of every file it names before = after", verdict: untouched, detail: why, wall_ns: [a.wall, b.wall], monotonic_ns: [a.mono, b.mono] });
  console.log(`${untouched} project-untouched`);
  carrier.steps = steps; carrier.receipts = receipts; carrier.stopped = stopped;
  save("carrier.json", carrier);
  const ok = !stopped && same;
  save("RESULT.md", [
    `# question-run --project: ${ok ? "PASS" : "STOP"}`, "",
    `Project: \`${project}\`  `, `OpenCode: ${carrier.opencode?.version ?? "?"}; delivery ${carrier.delivery?.tag ?? "?"} (bridge ${carrier.delivery?.bridge?.build ?? "?"}, plugin sha256 ${carrier.delivery?.plugin?.sha256 ?? "?"})`, "",
    "| step | verdict | detail |", "|---|---|---|",
    ...steps.map((s) => `| ${s.step} | ${s.verdict} | ${String(s.detail).replaceAll("|", "\\|").replaceAll("\n", " ")} |`), "",
    stopped ? `First unexpected outcome (STOP, not retried): ${stopped.split("\n")[0]}` : same ? "No unexpected outcome." : "The project changed during the run: compare gitBefore and gitAfter in carrier.json.", "",
    "Limits: the NKS behind the bridge is a loopback fake and the model is a scripted provider. This run witnesses only that the delivery plugin loads in this directory and that `question` is refused with no form, then `read` runs; it does not witness a real graph `ask` card, its delivery, or the satellite bridge against a real server.", "",
  ].join("\n"));
  if (keep) console.log(`run kept: ${run}`); else rmSync(run, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  process.exitCode = ok ? 0 : 1;
}
