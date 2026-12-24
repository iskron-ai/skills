// Behavioral suite for the holistic onboarding wave (graph @nks/nks-dev,
// case №6452, nodes #12925..#12927):
// 1. Automagic `REALITY.md` migration directive on steward `iskron_stand` (#12925), into the ways
//    of verification of the holon (`slice:agents` with `stage:verify`, #14574) when it holds none
//    under either mark, and silent once one stands under either;
// 2. `dsh` plugin dynamic question gate (`tools/pre-execute`), `origin` backfill, and registry authDir;
// 3. `pi` extension delegated lifecycle hooks (`before_agent_start`, `tool_call`, `tool_result`, `session_compact`);
// 4. `codex-hook` CLI subcommand (`--install` idempotent merge + daemon/offline lifecycle hooks).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { realityMigrationSlice } from "../shared/realitymigrate.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT, BUILT_BRIDGE, BUILT_EXTENSION } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { entrance, env as kitEnv, NODE, rpc } from "./status-kit.mjs";

/** The directive's own first words: the filter its ways of verification are asked by. */
const MIGRATE = /\[slice:agents;stage:verify\]/;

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

test("1. automagic REALITY.md migration directive fires on steward stand when holon has 0 ways of verification under either mark and goes silent once populated", async (t) => {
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

  // Non-steward standing in the folder does NOT get asked to write ways of verification into #1506
  const foreign = await standAs(48, "foreign-visit");
  assert.doesNotMatch(foreign.text, MIGRATE);

  // Standing with matching numeric role #931 in a DIFFERENT graph does NOT leak local REALITY.md there
  const otherGraph = await standAs(931, "other-graph-visit", "@other/project");
  assert.doesNotMatch(otherGraph.text, MIGRATE);

  // Steward #931 standing when #1506 has no way of verification gets the directive once per generation.
  const stewardBefore = await standAs(931, "steward-before");
  assert.match(
    stewardBefore.text,
    /\[slice:agents;stage:verify\].*REALITY\.md.*#1506.*actor → #931/,
  );
  // The ways are recorded as the rules skill records them (#14574): never under the former slice.
  assert.match(stewardBefore.text, /attrs=\{"slice":"agents","stage":"verify"\}/);
  assert.doesNotMatch(stewardBefore.text, /slice="reality"|attrs\.slice="reality"/);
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
  assert.doesNotMatch(repeatText, MIGRATE, "must not repeat within holder generation");

  // A way of verification under the current mark alone populates the holon: the former slice is not asked.
  const asked = [];
  const current = await realityMigrationSlice(
    async (_name, args) => {
      asked.push(args.attrs_filter);
      return {
        text: "Найдено 1 из 1 узлов:\n  проверка (#8802, kriya, Pt/Va/Ad, v1)",
        isError: false,
      };
    },
    { realm: "@acme/current", holon: "1506", role: "931", dirs: [dir] },
  );
  assert.equal(current, null, "a way under slice:agents;stage:verify suppresses the directive");
  assert.deepEqual(asked, ["slice:agents;stage:verify"]);

  // Both marks spent: the directive names the current one, and asks by neither in a narrow session.
  const spent = [];
  const none = async () => ({ text: "Найдено 0 из 0 узлов:", isError: false });
  const directive = await realityMigrationSlice(
    async (_name, args) => {
      spent.push(args.attrs_filter);
      return none();
    },
    { realm: "@acme/spent", holon: "1506", role: "931", dirs: [dir] },
  );
  assert.match(
    directive,
    /^\[slice:agents;stage:verify\].*REALITY\.md.*#1506.*attrs=\{"slice":"agents","stage":"verify"\}.*actor → #931/,
  );
  assert.doesNotMatch(directive, /slice="reality"/);
  assert.deepEqual(spent, ["slice:agents;stage:verify", "slice:reality"]);
  const narrowWord = await realityMigrationSlice(async () => none(), {
    realm: "@acme/spent",
    holon: "1506",
    role: "931",
    dirs: [dir],
    narrow: true,
  });
  assert.match(narrowWord, /^\[slice:agents;stage:verify\].*iskron_oracle\(realm="@acme\/spent"/);
  assert.doesNotMatch(narrowWord, /slice:reality|slice="reality"/);

  // A repository's checks live in its sub-holons (live r5: #1506 holds its slice:reality kriyas
  // only through sub-holons, #13631): a sub-holon's active kriya means the holon is populated.
  const parentWithChildOnly = await realityMigrationSlice(
    async (_name, args) => {
      if (args.transitive !== false) {
        return {
          text: "Найдено 1 из 1 узлов:\n  child check (#8801, kriya, Pt/Va/Ad, v1)",
          isError: false,
        };
      }
      return { text: "Найдено 0 из 0 узлов:", isError: false };
    },
    { realm: "@acme/parent-child", holon: "1506", role: "931", dirs: [dir] },
  );
  assert.equal(parentWithChildOnly, null, "a sub-holon's active check suppresses the directive");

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

  // Once #1506 has an active way of verification (here: the former mark), a fresh steward stand stays silent!
  fake.state.realityNodes.set("7701", {
    seq: 7701,
    name: "🔬 Прогон бандла",
    holon: "1506",
    steward: "931",
    phenomenon: 7702,
  });
  const stewardAfter = await standAs(931, "steward-after");
  assert.doesNotMatch(stewardAfter.text, MIGRATE);
  // The ways of acceptance are the verifier's to read (#14574): no stand carries them.
  assert.doesNotMatch(stewardAfter.text, /Прогон бандла/);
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
