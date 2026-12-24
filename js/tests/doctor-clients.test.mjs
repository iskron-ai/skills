// doctor's summary of the machine's clients (graph nks-dev: #14823, #14824): one row per client of
// a closed list, by files alone. Every client here is a stub: a program that records its call (none
// may be called), and settings as the client keeps them. ISKRON_BRIDGE_PATH=<an older iskron.mjs>
// shows the red: it refuses --json as an unknown argument.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { entrance, rpc } from "./status-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const SET = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "skills", "establish-mcp");
const IDS = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
  "bb",
  "pi",
  "dsh",
  "cursor",
  "windsurf",
  "claude-desktop",
];
const COMMANDS = ["claude", "codex", "opencode", "agy", "bb", "pi", "dsh", "cursor", "windsurf"];
const SECRET = "sk-чужая-тайна";
const mac = process.platform === "darwin";
const homes = [];
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })));

/** A scratch home with stub programs on a PATH of its own. */
function machine(commands = COMMANDS) {
  const home = mkdtempSync(join(tmpdir(), "iskron-clients-"));
  homes.push(home);
  const bin = join(home, "bin");
  mkdirSync(bin);
  for (const c of commands) {
    writeFileSync(join(bin, c), `#!/bin/sh\necho "${c}" >> "${join(home, "called.txt")}"\n`);
    chmodSync(join(bin, c), 0o755);
  }
  const put = (path, body) => {
    const file = join(home, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
    return file;
  };
  const bridge = join(home, ".iskron-bridge", "iskron-bridge.mjs");
  const entry = { command: "node", args: [bridge], env: { KEY: SECRET } };
  return { home, bin, put, bridge, entry };
}

function doctor(m, args = ["--json"], env = {}) {
  const clean = { ...process.env };
  for (const k of ["CODEX_HOME", "DSH_HOME", "PI_CODING_AGENT_DIR", "BB_DATA_DIR"]) delete clean[k];
  return new Promise((resolve) => {
    const p = spawn(NODE, [FILE, "doctor", ...args, "--auth-dir", join(m.home, "grant")], {
      cwd: m.home,
      env: {
        ...clean,
        HOME: m.home,
        USERPROFILE: m.home,
        PATH: m.bin,
        ISKRON_DOCTOR_APPS: join(m.home, "Applications"),
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_LANG: "ru",
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", // Bun's own cache is not doctor's write
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    p.on("exit", (code) => resolve({ code, out, err }));
  });
}

async function rows(m, env) {
  const r = await doctor(m, ["--json"], env);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, "", "nothing beside the data");
  const { schema, clients } = JSON.parse(r.out);
  assert.equal(schema, 1);
  assert.deepEqual(
    clients.map((c) => c.id),
    IDS,
  );
  assert.ok(!r.out.includes(SECRET), "a stranger's settings must not leak");
  return Object.fromEntries(clients.map((c) => [c.id, c]));
}
const kinds = (row, part) => row.parts.filter((p) => p.part === part).map((p) => p.kind);

/** The delivery laid whole into every client. */
function connectAll(m) {
  const { put, entry, bridge, home } = m;
  put(".agents/skills/establish-mcp/SKILL.md", "x");
  const claude = ".claude/plugins/cache/iskron/iskron/1";
  const own = { args: ["${CLAUDE_PLUGIN_ROOT}/skills/establish-mcp/scripts/iskron.mjs"] };
  put(`${claude}/.mcp.json`, { mcpServers: { iskron: { command: "node", ...own } } });
  put(`${claude}/hooks/hooks.json`, {});
  put(`${claude}/skills/establish-mcp/SKILL.md`, "x");
  put(".claude/plugins/installed_plugins.json", {
    plugins: { "iskron@iskron": [{ scope: "user", installPath: join(home, claude) }] },
  });
  put(".claude/settings.json", { enabledPlugins: { "iskron@iskron": true } });
  put(".codex/config.toml", '[plugins."iskron@iskron"]\nenabled = true\n');
  const codex = ".codex/plugins/cache/iskron/iskron/1";
  put(`${codex}/.codex-plugin/plugin.json`, {
    mcpServers: {
      iskron: { command: "node", args: ["./skills/establish-mcp/scripts/iskron.mjs"] },
    },
  });
  put(`${codex}/skills/establish-mcp/SKILL.md`, "x");
  put(".codex/hooks.json", {
    hooks: { Stop: [{ hooks: [{ type: "command", command: `node "${bridge}" codex-hook` }] }] },
  });
  put(".config/opencode/plugins/iskron.js", "x");
  put(".gemini/config/mcp_config.json", { mcpServers: { "iskron-bridge": entry } });
  cpSync(join(SET, "references", "agy-plugin"), join(home, ".gemini/config/plugins/iskron-agy"), {
    recursive: true,
  });
  put(".gemini/config/skills/establish-mcp/SKILL.md", "x");
  put(".pi/agent/settings.json", { packages: ["git:github.com/iskron-ai/skills"] });
  const pi = ".pi/agent/git/github.com/iskron-ai/skills";
  put(`${pi}/extensions/iskron.js`, "x");
  put(`${pi}/skills/establish-mcp/SKILL.md`, "x");
  put(".dsh/profiles/headless/cordis.yml", "[]\n");
  mkdirSync(join(home, ".dsh/profiles/headless"), { recursive: true });
  cpSync(
    join(SET, "references", "dsh-profile.yml"),
    join(home, ".dsh/profiles/headless/cordis.patch.yml"),
  );
  put(".dsh/profiles/headless/package.json", {
    dsh: { profile: { bundles: ["@deepseek-ai/dsh-base", "@iskron/dsh-plugin"] } },
  });
  put(".cursor/mcp.json", { mcpServers: { "iskron-bridge": entry } });
  put(".cursor/skills/establish-mcp/SKILL.md", "x");
  put(".codeium/windsurf/mcp_config.json", { mcpServers: { "iskron-bridge": entry } });
  put(".codeium/windsurf/skills/establish-mcp/SKILL.md", "x");
  mkdirSync(join(home, "Applications", "Claude.app"), { recursive: true });
  put(desktop, { mcpServers: { "iskron-bridge": entry } });
}
const desktop = mac
  ? "Library/Application Support/Claude/claude_desktop_config.json"
  : ".config/Claude/claude_desktop_config.json";

const sqlite = (() => {
  try {
    return process.getBuiltinModule("node:sqlite");
  } catch {
    return undefined;
  }
})();
function bbBase(m, plugins) {
  mkdirSync(join(m.home, ".bb"), { recursive: true });
  const db = new sqlite.DatabaseSync(join(m.home, ".bb", "bb.db"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("CREATE TABLE plugins (id TEXT PRIMARY KEY, root_dir TEXT, enabled INTEGER)");
  const add = db.prepare("INSERT INTO plugins VALUES (?, ?, ?)");
  for (const [id, enabled] of plugins) add.run(id, `/bb/${id}`, enabled);
  return db;
}
const files = (dir) =>
  readdirSync(dir, { recursive: true })
    .map((f) => `${f} ${statSync(join(dir, f)).mtimeMs}`)
    .sort();
const noWin = process.platform === "win32" ? "stub programs are shell scripts" : false;

test(
  "an empty machine: every client of the list has its row, absent",
  { skip: noWin },
  async () => {
    const m = machine([]);
    // A settings directory without the program is a trace, not a client; the trace is still named.
    m.put(".cursor/mcp.json", { mcpServers: { "iskron-bridge": m.entry } });
    const all = await rows(m);
    for (const id of IDS) assert.equal(all[id].state, "absent", id);
    assert.deepEqual(kinds(all.cursor, "bridge"), ["mcp"]);
    assert.deepEqual(all.cursor.missing, []);
    assert.equal(all.codex.live, null, "no daemon: unknown");
  },
);

test("programs without the delivery are found, with what they lack", { skip: noWin }, async () => {
  const m = machine();
  const all = await rows(m);
  for (const id of IDS.filter((i) => i !== "claude-desktop")) {
    assert.equal(all[id].state, "found", id);
    assert.ok(all[id].missing.includes("bridge"), id);
  }
  assert.deepEqual(all.cursor.missing, ["bridge", "skills"]);
  assert.ok(!existsSync(join(m.home, "called.txt")), "no client command is called");
});

test(
  "the delivery laid whole: connected everywhere, nothing written",
  { skip: noWin },
  async () => {
    const m = machine();
    connectAll(m);
    if (sqlite) {
      const db = bbBase(m, [
        ["iskron", 1],
        ["iskron-wakeup", 0],
        ["verstak", 1],
      ]);
      db.close();
    }
    const before = files(m.home);
    const all = await rows(m);
    const judged = IDS.filter((i) => (i !== "claude-desktop" || mac) && (i !== "bb" || sqlite));
    for (const id of judged) {
      assert.equal(all[id].state, "connected", `${id}: ${JSON.stringify(all[id])}`);
      assert.deepEqual(all[id].missing, [], id);
    }
    assert.deepEqual(files(m.home), before, "doctor --json must write nothing");
    assert.ok(!existsSync(join(m.home, "called.txt")), "no client command is called");
  },
);

test("two bridges are a duplicate only in one place of the client", { skip: noWin }, async () => {
  const m = machine();
  connectAll(m);
  m.put(".claude.json", { mcpServers: { "iskron-bridge": m.entry } });
  m.put(".config/opencode/opencode.jsonc", {
    mcp: { iskron: { type: "local", command: ["node", m.bridge] } },
  });
  m.put(
    ".codex/config.toml",
    `[plugins."iskron@iskron"]\nenabled = true\n[mcp_servers.iskron-bridge]\ncommand = "node"\nargs = ["${m.bridge}"]\n`,
  );
  // A second profile of its own: connected by itself, it doubles nothing.
  m.put(".dsh/profiles/web/cordis.yml", "[]\n");
  for (const f of ["cordis.patch.yml", "package.json"])
    cpSync(join(m.home, ".dsh/profiles/headless", f), join(m.home, ".dsh/profiles/web", f));
  const all = await rows(m);
  assert.deepEqual(kinds(all["claude-code"], "bridge"), ["plugin", "mcp"]);
  for (const id of ["claude-code", "opencode", "codex"])
    assert.equal(all[id].state, "duplicate", id);
  assert.equal(all.dsh.state, "connected");
});

test("a neighbour's bridge, a satellite and a switched-off entry are not parts", async () => {
  if (noWin) return;
  const m = machine();
  const other = join(m.home, ".verstak-bridge", "verstak-bridge.mjs");
  m.put(".cursor/mcp.json", {
    mcpServers: {
      verstak: { command: "node", args: [other] },
      sub: { command: "node", args: [m.bridge, "--satellite"] },
      off: { ...m.entry, disabled: true },
      direct: { url: "https://mcp.iskron.ru/" },
    },
  });
  m.put(".claude/settings.json", { enabledPlugins: { "iskron@iskron": false } });
  m.put(".claude/plugins/installed_plugins.json", {
    plugins: { "iskron@iskron": [{ installPath: "/none" }], "verstak@verstak-ai": [{}] },
  });
  const agy = join(m.home, ".gemini/config/plugins/verstak-agy");
  cpSync(join(SET, "references", "agy-plugin"), agy, { recursive: true });
  const all = await rows(m);
  for (const id of ["cursor", "claude-code", "antigravity"]) {
    assert.equal(all[id].state, "found", id);
    assert.deepEqual(all[id].parts, [], id);
  }
});

test("what is lacking is named with its place", { skip: noWin }, async () => {
  const m = machine();
  connectAll(m);
  rmSync(join(m.home, ".codex/hooks.json"));
  m.put(".dsh/profiles/web/cordis.yml", "[]\n");
  const all = await rows(m);
  assert.equal(all.codex.state, "partial");
  assert.deepEqual(all.codex.missing, ["hooks"]);
  assert.equal(all.dsh.state, "partial");
  assert.deepEqual(all.dsh.missing_at, [
    { part: "bridge", path: join(m.home, ".dsh/profiles/web") },
    { part: "hooks", path: join(m.home, ".dsh/profiles/web") },
  ]);
});

test("a file that does not read or parse is unread with its path, never absent", async () => {
  if (noWin) return;
  const m = machine();
  m.put(".cursor/mcp.json", `{ "mcpServers": { "a": "${SECRET}" `);
  m.put(".codeium/windsurf/mcp_config.json", { mcpServers: [SECRET] });
  m.put(".claude.json", "");
  mkdirSync(join(m.home, ".codex", "config.toml"), { recursive: true });
  m.put(".pi/agent/settings.json", { packages: SECRET });
  m.put(".bb/bb.db", "not a base");
  const all = await rows(m);
  for (const id of ["cursor", "windsurf", "codex", "pi", "bb"]) {
    assert.equal(all[id].state, "unread", id);
    assert.ok(all[id].reason.includes(m.home), all[id].reason);
  }
  assert.equal(all["claude-code"].state, "found", "an empty file is an empty configuration");
});

test("a broken hooks file of a plugin is unread, not connected or merely lacking", async () => {
  if (noWin) return;
  const m = machine();
  connectAll(m);
  const claude = m.put(".claude/plugins/cache/iskron/iskron/1/hooks/hooks.json", "{ broken");
  const agy = m.put(".gemini/config/plugins/iskron-agy/hooks.json", "{ broken");
  const all = await rows(m);
  assert.equal(all["claude-code"].state, "unread");
  assert.ok(all["claude-code"].reason.includes(claude), all["claude-code"].reason);
  assert.equal(all.antigravity.state, "unread");
  assert.ok(all.antigravity.reason.includes(agy), all.antigravity.reason);
});

test("BB broken off: whatever is left of the log's index, nothing is written", async (t) => {
  if (noWin || !sqlite) return t.skip("no stub programs or no node:sqlite here");
  const names = ["bb.db", "bb.db-wal", "bb.db-shm"];
  const bytes = (m) =>
    readdirSync(join(m.home, ".bb"))
      .sort()
      .map((f) => [f, readFileSync(join(m.home, ".bb", f)).toString("base64")]);
  for (const [left, state] of [
    ["none", "unread"],
    ["empty", "connected"],
    ["garbage", "connected"],
    ["whole", "connected"],
  ]) {
    const live = machine();
    const db = bbBase(live, [["iskron", 1]]);
    const m = machine();
    for (const f of names) m.put(`.bb/${f}`, "");
    for (const f of names) cpSync(join(live.home, ".bb", f), join(m.home, ".bb", f));
    db.close();
    const shm = join(m.home, ".bb", "bb.db-shm");
    if (left === "none") rmSync(shm);
    if (left === "empty") writeFileSync(shm, "");
    if (left === "garbage") writeFileSync(shm, Buffer.alloc(32768, 7));
    const before = bytes(m);
    const { bb } = await rows(m);
    assert.deepEqual(bytes(m), before, `index ${left}: nothing is written beside the base`);
    assert.equal(bb.state, state, `index ${left}`);
    if (state === "unread") assert.ok(bb.reason.includes(join(m.home, ".bb", "bb.db")), bb.reason);
  }
});

test("BB: rows still in the log of a running BB are seen; two plugins double", async (t) => {
  if (noWin || !sqlite) return t.skip("no stub programs or no node:sqlite here");
  const m = machine();
  const db = bbBase(m, [
    ["iskron", 1],
    ["iskron-wakeup", 1],
  ]);
  const { bb } = await rows(m);
  db.close();
  assert.equal(bb.state, "duplicate");
  assert.deepEqual(
    bb.parts.map((p) => p.path),
    ["/bb/iskron", "/bb/iskron-wakeup"],
  );
});

test("a live session comes from the running daemon and proves the program", async (t) => {
  if (noWin) return t.skip(noWin);
  const m = machine(["pi"]);
  const dir = join(m.home, "grant");
  const fake = await startFakeNks({ pat: "status-pat" });
  t.after(() => fake.stop());
  const env = { ...process.env, HOME: m.home, ISKRON_BRIDGE_TOKEN: "status-pat" };
  mkdirSync(dir, { mode: 0o700 });
  const daemon = spawn(NODE, [FILE, "daemon", "--auth-dir", dir], { env, stdio: "ignore" });
  t.after(() => daemon.kill("SIGKILL"));
  (await entrance(dir)).close();
  const idle = await rows(m);
  assert.equal(idle.pi.live, false, "a daemon without its session");
  assert.equal(idle.cursor.live, null, "its handshake name was never observed");
  const hello = helloFrame({
    build: "v7.9.0+test",
    path: FILE,
    argv: [fake.mcpUrl, "--auth-dir", dir],
    patSha: patShaOf("status-pat"),
  });
  const link = await connectSeam(
    seamSocketPath(dir),
    { ...hello, env: { ...hello.env, BB_THREAD_ID: "thr_probe" } },
    3000,
  );
  t.after(() => link.close());
  const clientInfo = { name: "codex-mcp-client", version: "0" };
  const params = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo };
  await rpc(link, "initialize", params, 1);
  const all = await rows(m);
  assert.equal(all.codex.live, true);
  assert.equal(all.codex.state, "found", "the session proves a program PATH does not show");
  assert.equal(all.bb.live, true, "a session run for a BB thread is BB's life");
  assert.equal(all.pi.live, false);
  assert.equal(all["claude-code"].state, "absent");
});

test(
  "the text report carries the same rows and its other parts stay",
  { skip: noWin },
  async (t) => {
    const fake = await startFakeNks();
    t.after(() => fake.stop());
    const m = machine();
    connectAll(m);
    const r = await doctor(m, [fake.mcpUrl]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /клиенты машины, по их файлам \(Claude Code, .*Claude Desktop; других/);
    assert.match(r.out, /Cursor \[cursor\]: connected — .*SETUP\.md, «Сверка всех клиентов»/);
    assert.match(r.out, /сервер: [\s\S]*клиенты машины[\s\S]*скиллы: [\s\S]*субагенты/);
    const en = await doctor(m, [fake.mcpUrl], { ISKRON_BRIDGE_LANG: "en" });
    const part = en.out.slice(
      en.out.indexOf("clients of this machine"),
      en.out.indexOf("skills: /"),
    );
    assert.ok(part.includes("[cursor]: connected"), en.out);
    assert.doesNotMatch(part, /[А-Яа-яЁё]/);
  },
);
