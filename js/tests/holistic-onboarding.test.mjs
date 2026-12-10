// Behavioral suite for the holistic onboarding & multi-graph HQ wave (graph @nks/nks-dev,
// case №6452, nodes #12923..#12927):
// 1. Multi-graph HQ binding (`prepare --hub` -> `graph: '*'`), question gate, memory-guard,
//    HQ startup directive, and silent single-role auto-seating (`readCover === null`);
// 2. Automagic `REALITY.md` -> `slice:reality` migration directive on steward `iskron_stand`
//    when `#holon` holds 0 `slice:reality` kriyas, and silent once `slice:reality` exists;
// 3. `dsh` plugin dynamic question gate (`tools/pre-execute`), `origin` backfill, and registry authDir;
// 4. `pi` extension delegated lifecycle hooks (`before_agent_start`, `tool_call`, `tool_result`, `session_compact`);
// 5. `codex-hook` CLI subcommand (`--install` idempotent merge + daemon/offline lifecycle hooks).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { attempt } from "../opencode/rootseat-attempt.ts";
import { readCover } from "../shared/cover.ts";
import { coverIn } from "../shared/coverin.ts";
import { realityMigrationSlice } from "../shared/realitymigrate.ts";
import { repoSigns } from "../shared/reposigns.ts";
import { ritualCover, startWord } from "../shared/ritualcover.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT, BUILT_BRIDGE, BUILT_EXTENSION, BUILT_RITUALS_HOOK, REPO } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { entrance, env as kitEnv, NODE, rpc } from "./status-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const EXT_SOURCE = process.env.ISKRON_EXTENSION || BUILT_EXTENSION;
const DSH_SOURCE =
  process.env.ISKRON_DSH_PLUGIN ||
  join(BUILT, "skills", "establish-mcp", "references", "dsh-plugin", "index.js");

const scratch = mkdtempSync(join(tmpdir(), "holistic-onboarding-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

let seq = 0;
const nextDir = (prefix = "d") => {
  const dir = join(scratch, `${prefix}-${seq++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

function gitRepo(origin = "https://github.com/acme/widget.git") {
  const dir = nextDir("git");
  spawnSync("git", ["init", "-q", "-b", "main", dir]);
  if (origin) spawnSync("git", ["-C", dir, "remote", "add", "origin", origin]);
  return dir;
}

function runPrepare(dir, args = [], extraEnv = {}) {
  const authDir = extraEnv.ISKRON_BRIDGE_AUTH_DIR || join(scratch, "auth-prep");
  const r = spawnSync(NODE, [BRIDGE, "prepare", "--dir", dir, "--json", ...args], {
    encoding: "utf8",
    timeout: 10_000,
    input: "",
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_LANG: "ru",
      ISKRON_BRIDGE_TOKEN: "",
      ...extraEnv,
    },
  });
  let out = null;
  try {
    out = JSON.parse(r.stdout);
  } catch {}
  return { status: r.status, out, stdout: r.stdout, stderr: r.stderr };
}

async function startTestDaemon(t, authDir, pat) {
  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", authDir], {
    env: {
      ...kitEnv,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_TOKEN: pat,
    },
    stdio: "ignore",
  });
  t.after(async () => {
    if (d.exitCode === null) {
      const exited = new Promise((r) => d.once("exit", r));
      d.kill("SIGKILL");
      await exited;
    }
  });
  (await entrance(authDir)).close();
}

test("1. prepare --hub writes graph: '*' for multi-graph HQ: suppresses single-folder invite, enforces question-gate & memory-guard, and keeps readCover & rootseat silent", async () => {
  const authDir = join(scratch, "auth-hub");
  const hqDir = nextDir("hq");
  const r = runPrepare(hqDir, ["--hub"], { ISKRON_BRIDGE_AUTH_DIR: authDir });
  assert.equal(r.status, 0, `${r.stderr} ${r.stdout}`);
  const yaml = readFileSync(join(hqDir, ".iskron.yaml"), "utf8");
  assert.equal(yaml.trim(), "graph: '*'");

  assert.equal(readCover(hqDir), null, "HQ folder has no single role to auto-seat");
  assert.equal(coverIn(hqDir), null, "coverIn must stay silent in HQ folder without alignment nag");
  const armed = [];
  const seatTry = attempt("sess-hq", {
    d: {
      directoryOf: async () => hqDir,
      halted: () => false,
      seat: async () => {
        throw new Error("HQ folder must never auto-seat");
      },
      release: async () => {},
      finished: () => {},
    },
    stopped: () => false,
    arm: (...x) => armed.push(x),
    line: { at: Promise.resolve() },
  });
  assert.deepEqual(await seatTry.promise, { word: null, seated: false });
  assert.equal(armed.length, 0, "HQ folder must not arm alignment retry");
  const signs = repoSigns(hqDir, "claude-code", undefined, undefined, authDir);
  assert.equal(signs.cover, true);
  assert.equal(signs.verdict, "aligned");

  const rc = ritualCover(hqDir, undefined, authDir);
  assert.ok(rc, "ritualCover must resolve graph: '*'");
  assert.equal(rc.graph, "*");
  assert.match(startWord({ ...rc, lang: "ru" }), /папки-штаба.*graph:\s*'\*'.*iskron_realm/s);

  // Claude plugin hook denies AskUserQuestion and local memory writes in HQ folder
  const pluginRoot = join(scratch, "cc-hq-plugin");
  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  copyFileSync(BUILT_RITUALS_HOOK, join(pluginRoot, "hooks/rituals.mjs"));
  const ccHooks = JSON.parse(readFileSync(join(REPO, "hooks/hooks.json"), "utf8")).hooks;
  const askCmd = ccHooks.PreToolUse.find((e) => e.matcher === "AskUserQuestion").hooks[0].command;
  const askRes = spawnSync(askCmd, {
    shell: true,
    cwd: hqDir,
    encoding: "utf8",
    input: JSON.stringify({
      cwd: hqDir,
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
    }),
    env: {
      ...process.env,
      HOME: scratch,
      CLAUDE_PLUGIN_ROOT: pluginRoot,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  assert.equal(JSON.parse(askRes.stdout).hookSpecificOutput.permissionDecision, "deny");

  const guardCmd = ccHooks.PreToolUse.find((e) => /Write/.test(e.matcher ?? "")).hooks[0].command;
  const memPath = join(scratch, ".claude", "projects", "-hq", "memory", "MEMORY.md");
  const guardRes = spawnSync(guardCmd, {
    shell: true,
    cwd: hqDir,
    encoding: "utf8",
    input: JSON.stringify({
      cwd: hqDir,
      hook_event_name: "PreToolUse",
      tool_name: "Write",
      tool_input: { file_path: memPath },
    }),
    env: {
      ...process.env,
      HOME: scratch,
      CLAUDE_PLUGIN_ROOT: pluginRoot,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  const guardJson = JSON.parse(guardRes.stdout);
  assert.equal(guardJson.hookSpecificOutput.permissionDecision, "deny");
  assert.match(guardJson.hookSpecificOutput.permissionDecisionReason, /целевой проектный граф/);
});

test("2. automagic REALITY.md -> slice:reality directive fires on steward stand when holon has 0 slice:reality kriyas and goes silent once populated", async (t) => {
  const authDir = join(scratch, "auth-reality-migrate");
  mkdirSync(authDir, { recursive: true });
  const fake = await startFakeNks({ pat: "nks_pat_rmig" });
  t.after(() => fake.stop());
  fake.state.realityNodes = new Map();
  fake.state.kartaStewards = { 931: ["1506"], 48: ["40"] };
  await startTestDaemon(t, authDir, "nks_pat_rmig");

  const dir = gitRepo();
  runPrepare(dir, ["--graph", "@nks/nks-dev", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });
  writeFileSync(join(dir, "REALITY.md"), "# Reality\n\n| Claim | Carrier |\n|---|---|\n");

  const standAs = async (role, seatName, realm = "nks-dev") => {
    const hello = helloFrame({
      build: "v8.25.0+test",
      path: BRIDGE,
      argv: [fake.mcpUrl, "--auth-dir", authDir],
      patSha: patShaOf("nks_pat_rmig"),
    });
    hello.cwd = dir;
    const link = await connectSeam(seamSocketPath(authDir), hello, 5000);
    t.after(() => link.close());
    await rpc(
      link,
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "antigravity-client", version: "v1.0.0" },
      },
      1,
    );
    const stood = await rpc(
      link,
      "tools/call",
      {
        name: "iskron_stand",
        arguments: { realm, karta: role, name: seatName, cwd: dir },
      },
      2,
    );
    const text = (stood?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    assert.ok(!stood.result?.isError, text);
    return { text, link };
  };

  // Non-steward standing in the folder does NOT get asked to write slice:reality into #1506
  const foreign = await standAs(48, "foreign-visit");
  assert.doesNotMatch(foreign.text, /\[slice:reality\]/);

  // Standing with matching numeric role #931 in a DIFFERENT graph does NOT leak local REALITY.md there
  const otherGraph = await standAs(931, "other-graph-visit", "@other/project");
  assert.doesNotMatch(otherGraph.text, /\[slice:reality\]/);

  // Steward #931 standing when #1506 has 0 slice:reality kriyas gets the automagic migration directive once per generation!
  const stewardBefore = await standAs(931, "steward-before");
  assert.match(stewardBefore.text, /\[slice:reality\].*REALITY\.md.*#1506.*actor → #931/);
  const repeatSameGen = await rpc(
    stewardBefore.link,
    "tools/call",
    {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "steward-before", cwd: dir },
    },
    3,
  );
  const repeatText = (repeatSameGen?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  assert.doesNotMatch(repeatText, /\[slice:reality\]/, "must not repeat within holder generation");

  // Pagination past 50 retired kriyas to an active kriya on page 2 suppresses duplicate migration
  let searchCalls = 0;
  const paged = await realityMigrationSlice(
    async (_name, args) => {
      searchCalls++;
      const off = Number(args.offset ?? 0);
      const rows = Array.from(
        { length: off === 0 ? 50 : 1 },
        (_, i) => `  check (#${off + i + 1}, kriya, ${off === 50 ? "Pt/Va/Ad" : "Pt/At/Vs"}, v1)`,
      );
      return { text: `Найдено ${rows.length} из 51 узлов:\n${rows.join("\n")}`, isError: false };
    },
    { realm: "@acme/paged", holon: "1506", role: "931", dirs: [dir] },
  );
  assert.equal(paged, null, "active kriya on page 2 must suppress migration directive");
  assert.equal(searchCalls, 2, "must paginate past first page of retired kriyas");

  // Budget exhaustion after 500 retired kriyas (10 full pages) conservatively returns null instead of false empty (#12936)
  let capCalls = 0;
  const capped = await realityMigrationSlice(
    async (_name, args) => {
      capCalls++;
      const off = Number(args.offset ?? 0);
      const rows = Array.from(
        { length: 50 },
        (_, i) => `  check (#${off + i + 1}, kriya, Pt/At/Vs, v1)`,
      );
      return { text: `Найдено 50 из 600 узлов:\n${rows.join("\n")}`, isError: false };
    },
    { realm: "@acme/capped", holon: "1506", role: "931", dirs: [dir] },
  );
  assert.equal(capped, null, "unbounded retired history past 500 rows must fail closed (null)");
  assert.equal(capCalls, 10, "must stop at 10 pages (500 rows)");

  // Once #1506 has an active slice:reality kriya, a fresh steward stand stays silent!
  fake.state.realityNodes.set("7701", {
    seq: 7701,
    name: "🔬 Прогон бандла",
    holon: "1506",
    steward: "931",
    phenomenon: 7702,
  });
  const stewardAfter = await standAs(931, "steward-after");
  assert.doesNotMatch(stewardAfter.text, /\[slice:reality\]/);
});

test("3. dsh plugin enforces dynamic question gate, supports registry bindings, and backfills origin on git push", async (t) => {
  const { apply } = await import(`${DSH_SOURCE}?holistic=${Date.now()}`);
  const authDir = join(scratch, "auth-dsh");
  mkdirSync(authDir, { recursive: true });
  const unattached = gitRepo("");
  const regDir = gitRepo("");
  runPrepare(
    regDir,
    ["--graph", "r5", "--holon", "1506", "--agent-role", "931", "--mode", "registry"],
    { ISKRON_BRIDGE_AUTH_DIR: authDir },
  );

  const prevCwd = process.cwd();
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const prevLang = process.env.ISKRON_BRIDGE_LANG;
  const prevRootSeat = process.env.ISKRON_ROOT_SEAT;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  process.env.ISKRON_BRIDGE_LANG = "ru";
  process.env.ISKRON_ROOT_SEAT = "0";
  t.after(() => {
    process.chdir(prevCwd);
    if (prevAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
    if (prevLang === undefined) delete process.env.ISKRON_BRIDGE_LANG;
    else process.env.ISKRON_BRIDGE_LANG = prevLang;
    if (prevRootSeat === undefined) delete process.env.ISKRON_ROOT_SEAT;
    else process.env.ISKRON_ROOT_SEAT = prevRootSeat;
  });

  const mountDsh = (dir) => {
    process.chdir(dir);
    const handlers = new Map();
    const sections = [];
    const sent = [];
    const agent = {
      session: { id: `dsh-${seq++}` },
      send: (m, target, wakeup) => sent.push({ m, target, wakeup }),
      ctx: { systemPrompt: { section: (s) => sections.push(s) } },
    };
    apply({ on: (name, fn) => handlers.set(name, fn), logger: { info: () => {} } });
    handlers.get("agent/created")?.({ agent, source: "startup" });
    return { handlers, sections, sent, agent };
  };

  // Unattached: ask_user_question is allowed
  const dBare = mountDsh(unattached);
  const allowDec = await dBare.handlers.get("tools/pre-execute")?.(
    { name: "ask_user_question" },
    () => ({ kind: "accept" }),
  );
  assert.deepEqual(allowDec, { kind: "accept" });
  dBare.handlers.get("session/disposed")?.(dBare.agent.session);

  // Attached via registry: startup section carries r5/#1506/#931, ask_user_question is rejected, and push backfills origin!
  const dReg = mountDsh(regDir);
  assert.match(dReg.sections[0]?.text ?? "", /r5.*#1506.*#931/);
  const denyDec = await dReg.handlers.get("tools/pre-execute")?.(
    { name: "ask_user_question" },
    () => ({ kind: "accept" }),
  );
  assert.equal(denyDec?.kind, "reject");

  spawnSync("git", ["-C", regDir, "remote", "add", "origin", "git@github.com:acme/dsh-app.git"]);
  await dReg.handlers.get("tools/post-execute")?.(
    { name: "bash", arguments: { command: "git push -u origin feat/dsh" }, agent: dReg.agent },
    {
      isError: false,
      value: {
        kind: "foreground",
        exitCode: 0,
        stdout: { text: "" },
        stderr: { text: "To github.com:acme/dsh-app.git\n * [new branch] feat/dsh -> feat/dsh\n" },
      },
    },
    async () => ({ kind: "accept" }),
  );
  const foldersJson = JSON.parse(readFileSync(join(authDir, "folders.json"), "utf8"));
  const entry = Object.values(foldersJson.bindings ?? {})[0];
  assert.equal(entry?.repository, "github.com/acme/dsh-app");
  dReg.handlers.get("session/disposed")?.(dReg.agent.session);
});

test("4. pi extension delegates SessionStart (including HQ), PreToolUse memory/question guards, and PostToolUse push + origin backfill", async () => {
  const authDir = join(scratch, "auth-pi");
  mkdirSync(authDir, { recursive: true });
  const prevHome = process.env.HOME;
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const prevLang = process.env.ISKRON_BRIDGE_LANG;
  const prevBridge = process.env.ISKRON_BRIDGE_PATH;
  process.env.HOME = scratch;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  process.env.ISKRON_BRIDGE_LANG = "ru";
  process.env.ISKRON_BRIDGE_PATH = join(scratch, "no-such-bridge.mjs");

  try {
    const piSandbox = nextDir("pi-ext");
    const piPkg = join(piSandbox, "node_modules", "@earendil-works", "pi-coding-agent");
    mkdirSync(piPkg, { recursive: true });
    writeFileSync(
      join(piPkg, "package.json"),
      JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module", main: "index.js" }),
    );
    writeFileSync(join(piPkg, "index.js"), 'export const VERSION = "0.85.1-test";\n');
    const extCopy = join(piSandbox, "iskron.mjs");
    copyFileSync(EXT_SOURCE, extCopy);
    const setupExt = (await import(`${extCopy}?pi=${Date.now()}`)).default;

    const handlers = new Map();
    const sent = [];
    const pi = {
      on: (name, fn) => {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
      registerTool: () => {},
      getActiveTools: () => [],
      setActiveTools: () => {},
      sendMessage: (msg, opts) => sent.push({ msg, opts }),
    };
    setupExt(pi);

    const emit = async (name, ev, ctx) => {
      const out = [];
      for (const fn of handlers.get(name) ?? []) {
        const r = await fn(ev, ctx);
        if (r !== undefined) out.push(r);
      }
      return out;
    };

    const repoDir = gitRepo("");
    runPrepare(repoDir, ["--graph", "r5", "--holon", "1506", "--agent-role", "931"], {
      ISKRON_BRIDGE_AUTH_DIR: authDir,
    });
    const ctx = {
      cwd: repoDir,
      hasUI: false,
      sessionManager: { getSessionId: () => "pi-sess-1" },
    };

    // Start word injected on first before_agent_start only
    for (const fn of handlers.get("session_start") ?? []) {
      // skip setupBridge child spawn by only calling non-bridge or letting session_start run with missing bridge safely
      await fn({}, ctx).catch(() => {});
    }
    const start1 = await emit("before_agent_start", { systemPrompt: "BASE" }, ctx);
    const sys = start1.find((r) => r.systemPrompt)?.systemPrompt ?? "";
    assert.match(sys, /BASE[\s\S]*r5.*#1506.*#931/);
    const start2 = await emit("before_agent_start", { systemPrompt: "BASE" }, ctx);
    assert.equal(
      start2.find((r) => r.systemPrompt),
      undefined,
      "start word fires once per session",
    );

    // PreToolUse blocks local memory write and question tool in attached folder
    const memPath = join(scratch, ".claude", "projects", "-pi", "memory", "MEMORY.md");
    const memBlock = await emit("tool_call", { toolName: "write", input: { path: memPath } }, ctx);
    assert.equal(memBlock[0]?.block, true);
    assert.match(memBlock[0]?.reason ?? "", /BLOCKED/);

    const qBlock = await emit("tool_call", { toolName: "ask_question", input: {} }, ctx);
    assert.equal(qBlock[0]?.block, true);

    // PostToolUse on bash git push appends push ritual note AND backfills origin!
    spawnSync("git", ["-C", repoDir, "remote", "add", "origin", "git@github.com:acme/pi-app.git"]);
    const pushRes = await emit(
      "tool_result",
      {
        toolName: "bash",
        isError: false,
        input: { command: "git push -u origin feat/pi" },
        content: [
          {
            type: "text",
            text: "To github.com:acme/pi-app.git\n * [new branch] feat/pi -> feat/pi\n",
          },
        ],
      },
      ctx,
    );
    const combinedText = (pushRes[0]?.content ?? []).map((c) => c.text).join("\n");
    assert.match(combinedText, /пуш — не отгрузка/);
    assert.match(
      readFileSync(join(repoDir, ".iskron.yaml"), "utf8"),
      /^repository:\s*github\.com\/acme\/pi-app$/m,
    );

    // Compaction recovery
    await emit("session_compact", {}, ctx);
    assert.ok(sent.some((s) => s.msg?.details?.compacted));
    await emit("session_shutdown", { reason: "quit" }, ctx);
  } finally {
    process.env.HOME = prevHome;
    if (prevAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
    if (prevLang === undefined) delete process.env.ISKRON_BRIDGE_LANG;
    else process.env.ISKRON_BRIDGE_LANG = prevLang;
    if (prevBridge === undefined) delete process.env.ISKRON_BRIDGE_PATH;
    else process.env.ISKRON_BRIDGE_PATH = prevBridge;
  }
});

test("5. codex-hook CLI installs idempotently alongside Orca hooks and evaluates SessionStart, PreToolUse, and PostToolUse", () => {
  const authDir = join(scratch, "auth-codex");
  const codexHome = join(scratch, "codex-home");
  mkdirSync(codexHome, { recursive: true });
  writeFileSync(
    join(codexHome, "hooks.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "echo orca" }] }],
      },
    }),
  );

  const inst1 = spawnSync(NODE, [BRIDGE, "codex-hook", "--install", "--codex-home", codexHome], {
    encoding: "utf8",
    env: { ...process.env, HOME: scratch, ISKRON_BRIDGE_NO_UPDATE: "1" },
  });
  assert.equal(inst1.status, 0, inst1.stderr);
  spawnSync(NODE, [BRIDGE, "codex-hook", "--install", "--codex-home", codexHome], {
    encoding: "utf8",
    env: { ...process.env, HOME: scratch, ISKRON_BRIDGE_NO_UPDATE: "1" },
  });
  const hooksDoc = JSON.parse(readFileSync(join(codexHome, "hooks.json"), "utf8"));
  assert.equal(hooksDoc.hooks.SessionStart.length, 2, "must preserve Orca hook and not duplicate");

  const repoDir = gitRepo("");
  runPrepare(repoDir, ["--graph", "r5", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });

  const runCodex = (payload) =>
    spawnSync(NODE, [BRIDGE, "codex-hook"], {
      encoding: "utf8",
      input: JSON.stringify({ cwd: repoDir, ...payload }),
      env: {
        ...process.env,
        HOME: scratch,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_NO_UPDATE: "1",
        ISKRON_BRIDGE_LANG: "ru",
      },
    });

  // Input/output JSON protocol observed live on codex-cli 0.153.4 (graph @nks/nks-dev, node #12932):
  // SessionStart carries { session_id, transcript_path, cwd, hook_event_name, model, permission_mode, source };
  // PreToolUse/PostToolUse carry { ..., turn_id, tool_name: "Bash", tool_input: { command }, tool_use_id }
  // and PostToolUse passes `tool_response` as a plain string.
  const baseCodex = {
    session_id: "01a25cac-653a-7f23-98f2-84f96d946fd5",
    transcript_path: null,
    model: "gpt-6-astra",
    permission_mode: "bypassPermissions",
  };
  const startOut = JSON.parse(
    runCodex({ ...baseCodex, hook_event_name: "SessionStart", source: "startup" }).stdout,
  );
  assert.match(startOut.hookSpecificOutput.additionalContext, /r5.*#1506.*#931/);

  const askOut = JSON.parse(
    runCodex({
      ...baseCodex,
      turn_id: "01a25cac-654b-73d1-a5df-3d803a388174",
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
      tool_input: {},
      tool_use_id: "exec-1",
    }).stdout,
  );
  assert.equal(askOut.hookSpecificOutput.permissionDecision, "deny");

  spawnSync("git", ["-C", repoDir, "remote", "add", "origin", "git@github.com:acme/codex-app.git"]);
  const pushOut = JSON.parse(
    runCodex({
      ...baseCodex,
      turn_id: "01a25cac-654b-73d1-a5df-3d803a388174",
      hook_event_name: "PostToolUse",
      tool_name: "Bash",
      tool_input: { command: "git push -u origin feat/codex" },
      tool_response: "To github.com:acme/codex-app.git\n * [new branch] feat/codex -> feat/codex\n",
      tool_use_id: "exec-2",
    }).stdout,
  );
  assert.match(pushOut.hookSpecificOutput.additionalContext, /пуш — не отгрузка/);
  assert.match(
    readFileSync(join(repoDir, ".iskron.yaml"), "utf8"),
    /^repository:\s*github\.com\/acme\/codex-app$/m,
  );
});
