// Fake harnesses of the oracle-plan probes: a script per name for PATH and OpenCode's background
// service. Their forms are taken from live calls of 31 December 2026 — codex-cli 0.180.0, dsh
// 0.2.2-rc.1, pi 1.11.0, claude, OpenCode 2.6.7 (graph @nks/nks-dev, #15839, #15841, #15842). They
// prove the gates, the choice and the isolation, not the real harness: the live observation is the
// REALITY.md row «Локальный планировщик Оракула».
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

import { NODE } from "./ownseat-kit.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const HARNESSES = ["claude", "codex", "dsh", "pi"];

/** A composed dsh profile: the rows a turn needs, a tool, the bridge's plugin, one of the person's own. */
const DUMP = `# == @deepseek-ai/dsh-base
- id: llm
  name: '@deepseek-ai/dsh-llm'
- id: tool-bash
  name: '@deepseek-ai/dsh-tool-bash'
  disabled: !!js process.platform === 'win32'
- id: session-persistence-jsonl
  name: '@deepseek-ai/dsh-session-persistence-jsonl'
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      zai:
        apiKeyEnv: ZAI_API_KEY
      anthropic:
        baseURL: https://gate.example
        apiKeyEnv: ANTHROPIC_API_KEY
        models:
          - id: m
            name: M
- id: agent-loop
  name: '@deepseek-ai/dsh-agent-loop'
- id: iskron-dsh
  name: '@iskron/dsh-plugin'
- id: my-own-tool
  name: my-own-tool
`;

/**
 * The script of one fake: its mode is read at launch, every launch is one line of the log, with
 * `probe` when the harness is only asked about itself. BUN_BE_BUN lets a run under Bun
 * (ISKRON_NODE) start it from the bare environment; Node does not read it.
 */
export const fakeHarness = (name, log, modeFile) => `#!/usr/bin/env -S BUN_BE_BUN=1 ${NODE}
import { spawn } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
const mode = JSON.parse(readFileSync(${JSON.stringify(modeFile)}, "utf8"));
const name = ${JSON.stringify(name)};
const argv = process.argv.slice(2);
const files = readdirSync(process.cwd());
let stdin = "";
for await (const c of process.stdin) stdin += c;
const line = (o) => JSON.stringify(o) + "\\n";
const note = (o) => appendFileSync(${JSON.stringify(log)}, line({ name, argv, env: process.env, cwd: process.cwd(), files, stdin, ...o }));
const probe = {
  claude: argv[0] === "auth" && [1, line({ loggedIn: true, authMethod: mode.claude ?? "api_key", apiProvider: "firstParty" })],
  codex: argv[0] === "login" && [2, (mode.codex ?? "Logged in using ChatGPT") + "\\n"],
  dsh: argv.includes("--dump-config") && [1, mode.dump ?? ${JSON.stringify(DUMP)}],
  pi: argv[0] === "auth" && [1, line({ status: "ready", provider: argv[3], authType: mode.pi ?? "oauth" })],
}[name];
if (probe) {
  note({ probe: true });
  if (mode.stuck === name) await new Promise(() => setInterval(() => {}, 1000));
  process[probe[0] === 1 ? "stdout" : "stderr"].write(probe[1]);
  process.exit();
}
const patch = argv.includes("--patch") ? JSON.parse(readFileSync(argv[argv.indexOf("--patch") + 1], "utf8")) : null;
const child = mode.kind === "ok" || mode.kind === "raw" ? null
  : spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], { stdio: "inherit" });
process.on("SIGTERM", () => {});
note({ patch, pids: [process.pid, child?.pid].filter(Boolean) });
const say = (result, is_error = false) => process.stdout.write({
  claude: () => line({ type: "result", subtype: "success", is_error, result }),
  codex: () => [{ type: "thread.started" }, ...(mode.item ? [{ type: "item.completed", item: { type: mode.item } }] : []),
    { type: "item.completed", item: { type: "agent_message", text: result } }, { type: "turn.completed" }].map(line).join(""),
  dsh: () => result + "\\n",
  pi: () => result + "\\n",
}[name]());
if (mode.kind === "ok") say(JSON.stringify(mode.plan));
else if (mode.kind === "raw") process.stdout.write(mode.text);
else if (mode.kind === "fail") { say(JSON.stringify(mode.plan), true); process.exitCode = 1; process.exit(); }
else if (mode.kind === "flood") { const row = "x".repeat(65536); setInterval(() => process.stdout.write(row), 1); }
// "hang": a sound plan is already printed, and only the harness's end is missing.
else { say(JSON.stringify(mode.plan)); setInterval(() => {}, 1000); }
`;

/** OpenCode's background service of the rig's machine: its record, its lists, its one generation. */
export async function fakeOpencode(t, r, plan) {
  const s = {
    asked: [],
    paths: new Set(),
    bases: new Set(),
    cut: 0,
    connections: [{ type: "credential", method: "oauth" }],
    baseURL: "https://chatgpt.example",
    operation: true,
    hang: false,
    lost: null,
    // Raised anew after idleness: no plugins yet, providers at the catalog's addresses.
    cold: false,
    onAsk: null,
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    s.paths.add(req.url);
    const { pathname: path, searchParams } = new URL(req.url, "http://x");
    if (/^\/api\/(plugin|provider|integration)$/.test(path))
      s.bases.add(searchParams.get("location[directory]"));
    s.auth = req.headers.authorization;
    const send = (o) => (
      res.setHeader("content-type", "application/json"),
      res.end(JSON.stringify(o))
    );
    if (req.url === "/openapi.json")
      return send({ paths: s.operation ? { "/api/experimental/generate/text": {} } : {} });
    if (path === "/api/plugin")
      return send({
        data: s.cold ? [] : [{ id: "opencode.config.provider", state: { status: "active" } }],
      });
    if (path === "/api/provider")
      return send({
        data: [
          {
            id: "openai",
            integrationID: "gpt",
            settings: { baseURL: s.cold ? "https://api.catalog.example" : s.baseURL },
          },
        ],
      });
    if (path === "/api/integration" && s.lost === "slow") await sleep(1500);
    if (path === "/api/integration" && s.lost === "500") return ((res.statusCode = 500), res.end());
    if (path === "/api/integration")
      return send({ data: [{ id: "gpt", connections: s.connections }] });
    if (req.url !== "/api/experimental/generate/text") return ((res.statusCode = 404), res.end());
    s.asked.push(JSON.parse(body));
    s.onAsk?.();
    res.on("close", () => res.writableEnded || s.cut++);
    if (!s.hang) send({ data: { text: JSON.stringify(plan) } });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const record = join(r.env.XDG_STATE_HOME, "opencode");
  mkdirSync(record, { recursive: true });
  const write = (url) =>
    writeFileSync(
      join(record, "service.json"),
      JSON.stringify({ url, password: "pw", version: "2.6.7" }),
    );
  write(`http://127.0.0.1:${server.address().port}`);
  const stop = () => (server.closeAllConnections(), server.close());
  t.after(stop);
  return Object.assign(s, { stop, write, gone: () => rmSync(record, { recursive: true }) });
}
