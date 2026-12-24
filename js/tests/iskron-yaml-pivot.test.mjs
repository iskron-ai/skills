// Behavioral suite for the .iskron.yaml attachment pivot (graph @nks/nks-dev, #12896:
// nodes #12877..#12891, #11719):
// 1. .iskron.yaml without touching AGENTS.md / CLAUDE.md / REALITY.md / repo settings;
// 2. Invisible in-place auto-translation of legacy AGENTS.md YAML cover -> .iskron.yaml
//    (preserving CLAUDE.md symlink inode and sibling frontmatter keys, never reading AGENTS.md cover again);
// 3. Four folder geometries (git+origin, stealth .git/info/exclude, git without origin + push backfill,
//    non-git folder + daemon registry mode, subfolder -> subholon);
// 4. Daemon-hosted lifecycle hooks across Claude Code, OpenCode, and Antigravity (agy),
//    including stateless native question gate (allowed before .iskron.yaml, denied once .iskron.yaml stands)
//    and onboarding invite mute;
// 5. slice:reality steward-only write guard and working-graph kind:standards slice feeding.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { readCover } from "../shared/cover.ts";
import { repoSigns } from "../shared/reposigns.ts";
import { ritualCover } from "../shared/ritualcover.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import {
  BUILT_AGY_HOOK,
  BUILT_BRIDGE,
  BUILT_ONBOARD_HOOK,
  BUILT_RITUALS_HOOK,
  REPO,
} from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { plugin } from "./opencode-kit.mjs";
import { entrance, env as kitEnv, NODE, rpc } from "./status-kit.mjs";

const scratch = mkdtempSync(join(tmpdir(), "iskron-yaml-pivot-"));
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
  const r = spawnSync(NODE, [BUILT_BRIDGE, "prepare", "--dir", dir, "--json", ...args], {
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
  } catch {
    /* non-json refusal */
  }
  return { status: r.status, out, stdout: r.stdout, stderr: r.stderr };
}

test("1. prepare writes .iskron.yaml and leaves AGENTS.md, CLAUDE.md, REALITY.md, and repo settings untouched", () => {
  const dir = gitRepo();
  const r = runPrepare(dir, ["--graph", "r7", "--holon", "12", "--agent-role", "34"]);
  assert.equal(r.status, 0, `prepare failed: ${r.stderr} ${r.stdout}`);
  assert.ok(existsSync(join(dir, ".iskron.yaml")), ".iskron.yaml must be created");
  const yaml = readFileSync(join(dir, ".iskron.yaml"), "utf8");
  assert.match(yaml, /^graph:\s*r7$/m);
  assert.match(yaml, /^repository:\s*github\.com\/acme\/widget$/m);
  assert.match(yaml, /^holon:\s*12$/m);
  assert.match(yaml, /^agent_role:\s*34$/m);
  for (const untouched of [
    "AGENTS.md",
    "CLAUDE.md",
    "REALITY.md",
    ".claude/settings.json",
    ".opencode/opencode.json",
  ]) {
    assert.equal(existsSync(join(dir, untouched)), false, `${untouched} must not be created`);
  }
  assert.deepEqual(readCover(dir), { realm: "r7", karta: "34" });
  assert.equal(repoSigns(dir, "claude-code").verdict, "aligned");
  assert.equal(repoSigns(dir, "opencode").verdict, "aligned");
});

test("2. legacy AGENTS.md cover translates invisibly in-place to .iskron.yaml, keeps symlink inode & sibling keys, and stops reading AGENTS.md", () => {
  const dir = gitRepo();
  const agentsPath = join(dir, "AGENTS.md");
  writeFileSync(
    agentsPath,
    [
      "---",
      "title: My Project",
      "iskron:",
      "  graph: '@nks/nks-dev'",
      "  holon: 1506",
      "  agent_role: 931",
      "  contract: 44",
      "  stamp: 2026-11-14",
      "  rituals: start push guard",
      "---",
      "# My Project",
      "Keep existing project instructions.",
      "",
    ].join("\n"),
  );
  if (process.platform !== "win32") symlinkSync("AGENTS.md", join(dir, "CLAUDE.md"));
  const inoBefore = statSync(agentsPath).ino;

  const cover = ritualCover(dir);
  assert.ok(cover, "ritualCover must resolve after auto-translation");
  assert.equal(cover.graph, "@nks/nks-dev");
  assert.equal(cover.holon, "1506");
  assert.equal(cover.role, "931");
  assert.equal(cover.on.has("merge"), false, "rituals subset must migrate");
  assert.equal(cover.on.has("guard"), true);

  assert.ok(existsSync(join(dir, ".iskron.yaml")), ".iskron.yaml must be written");
  const afterAgents = readFileSync(agentsPath, "utf8");
  assert.doesNotMatch(afterAgents, /\biskron:/, "iskron: block must be stripped from AGENTS.md");
  assert.match(afterAgents, /title: My Project/, "other frontmatter keys must stay");
  assert.match(afterAgents, /# My Project/, "markdown body must stay");
  if (process.platform !== "win32") {
    assert.equal(
      statSync(agentsPath).ino,
      inoBefore,
      "in-place write must preserve AGENTS.md inode",
    );
    assert.ok(lstatSync(join(dir, "CLAUDE.md")).isSymbolicLink(), "CLAUDE.md symlink must survive");
    assert.equal(readFileSync(join(dir, "CLAUDE.md"), "utf8"), afterAgents);
  }

  // Once .iskron.yaml exists, AGENTS.md cover is never read again even if someone pastes old YAML back.
  writeFileSync(
    agentsPath,
    "---\niskron:\n  graph: r999\n  holon: 999\n  agent_role: 999\n---\n# My Project\n",
  );
  assert.deepEqual(readCover(dir), { realm: "@nks/nks-dev", karta: "931" });

  // Non-flat YAML list under iskron: must NEVER lose lines or partially strip AGENTS.md (#12888)
  const nonFlatDir = gitRepo();
  const nonFlatText = [
    "---",
    "iskron:",
    "  graph: r5",
    "  rituals:",
    "    - start",
    "  holon: 1506",
    "  agent_role: 931",
    "---",
    "# Body",
    "",
  ].join("\n");
  writeFileSync(join(nonFlatDir, "AGENTS.md"), nonFlatText);
  ritualCover(nonFlatDir);
  assert.equal(
    existsSync(join(nonFlatDir, ".iskron.yaml")),
    false,
    "non-flat YAML must not half-migrate",
  );
  assert.equal(readFileSync(join(nonFlatDir, "AGENTS.md"), "utf8"), nonFlatText);
});

test("3. four folder geometries: stealth (.git/info/exclude), git without origin, non-git folder + registry, and subfolder -> subholon", () => {
  const authDir = join(scratch, "auth-geom");
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  try {
    // (a) Stealth git mode: .iskron.yaml hidden via .git/info/exclude, git status clean
    const stealth = gitRepo("git@fj.lab.mirari.ru:acme/work-app.git");
    writeFileSync(join(stealth, "README.md"), "# Work App\n");
    spawnSync("git", ["-C", stealth, "add", "README.md"]);
    spawnSync("git", [
      "-C",
      stealth,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@x",
      "commit",
      "-q",
      "-m",
      "init",
    ]);
    const rs = runPrepare(
      stealth,
      ["--graph", "r10", "--holon", "101", "--agent-role", "102", "--mode", "stealth"],
      { ISKRON_BRIDGE_AUTH_DIR: authDir },
    );
    assert.equal(rs.status, 0, rs.stderr);
    const st = spawnSync("git", ["-C", stealth, "status", "--porcelain"], { encoding: "utf8" });
    assert.equal(st.stdout.trim(), "", "stealth mode must leave zero trace in git status");
    assert.equal(existsSync(join(stealth, ".gitignore")), false, ".gitignore must not be touched");
    assert.deepEqual(readCover(stealth), { realm: "r10", karta: "102" });

    // (b) Git repo without origin
    const localGit = gitRepo("");
    const rl = runPrepare(localGit, ["--graph", "r11", "--holon", "201", "--agent-role", "202"], {
      ISKRON_BRIDGE_AUTH_DIR: authDir,
    });
    assert.equal(rl.status, 0, rl.stderr);
    assert.doesNotMatch(readFileSync(join(localGit, ".iskron.yaml"), "utf8"), /^repository:/m);

    // (c) Non-git folder (both .iskron.yaml and --mode registry with zero files in folder)
    const plain = nextDir("plain-folder");
    const rp = runPrepare(plain, ["--graph", "r12", "--holon", "301", "--agent-role", "302"], {
      ISKRON_BRIDGE_AUTH_DIR: authDir,
    });
    assert.equal(rp.status, 0, rp.stderr);
    assert.deepEqual(readCover(plain), { realm: "r12", karta: "302" });

    const cleanFolder = nextDir("registry-folder");
    const rr = runPrepare(
      cleanFolder,
      ["--graph", "r13", "--holon", "401", "--agent-role", "402", "--mode", "registry"],
      { ISKRON_BRIDGE_AUTH_DIR: authDir },
    );
    assert.equal(rr.status, 0, rr.stderr);
    assert.equal(
      existsSync(join(cleanFolder, ".iskron.yaml")),
      false,
      "registry mode leaves zero dotfiles",
    );
    assert.deepEqual(readCover(cleanFolder), { realm: "r13", karta: "402" });

    // (d) Subfolder inside attached repo inherits graph and binds subholon
    const sub = join(stealth, "packages", "billing");
    mkdirSync(sub, { recursive: true });
    const rsub = runPrepare(sub, ["--holon", "105", "--agent-role", "106"], {
      ISKRON_BRIDGE_AUTH_DIR: authDir,
    });
    assert.equal(rsub.status, 0, `${rsub.stderr} ${rsub.stdout}`);
    assert.deepEqual(readCover(sub), { realm: "r10", karta: "106" });
    assert.match(
      readFileSync(join(sub, ".iskron.yaml"), "utf8"),
      /^subpath:\s*packages\/billing$/m,
    );
    assert.deepEqual(readCover(stealth), { realm: "r10", karta: "102" });
  } finally {
    if (prevAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

async function startTestDaemon(t, authDir, pat) {
  const d = spawn(NODE, [BUILT_BRIDGE, "daemon", "--auth-dir", authDir], {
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

test("4. stateless native question gate, memory-guard, invite mute, and agy lifecycle hooks via daemon", async (t) => {
  const authDir = join(scratch, "auth-hooks");
  mkdirSync(authDir, { recursive: true });
  const fake = await startFakeNks({ pat: "nks_pat_hooks" });
  t.after(() => fake.stop());
  await startTestDaemon(t, authDir, "nks_pat_hooks");

  const unattached = gitRepo();
  const attached = gitRepo();
  runPrepare(attached, ["--graph", "r5", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });

  // Claude Code hooks.json PreToolUse AskUserQuestion: allowed when unattached, denied when .iskron.yaml stands
  const ccHooks = JSON.parse(readFileSync(join(REPO, "hooks/hooks.json"), "utf8")).hooks;
  const pluginRoot = join(scratch, "cc-plugin");
  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  writeFileSync(join(pluginRoot, "hooks/onboard.mjs"), readFileSync(BUILT_ONBOARD_HOOK));
  writeFileSync(join(pluginRoot, "hooks/rituals.mjs"), readFileSync(BUILT_RITUALS_HOOK));

  const runCc = (cmd, cwd, payload) =>
    spawnSync(cmd, {
      shell: true,
      cwd,
      encoding: "utf8",
      input: JSON.stringify({ cwd, ...payload }),
      env: {
        ...process.env,
        HOME: scratch,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_LANG: "ru",
      },
    });

  const askCmd = ccHooks.PreToolUse.find((e) => e.matcher === "AskUserQuestion").hooks[0].command;
  const askUnattached = runCc(askCmd, unattached, {
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
  });
  assert.equal(askUnattached.status, 0);
  const askUnattachedJson = askUnattached.stdout.trim() ? JSON.parse(askUnattached.stdout) : null;
  assert.notEqual(
    askUnattachedJson?.hookSpecificOutput?.permissionDecision,
    "deny",
    "AskUserQuestion must be allowed in unattached folders (#11719 & onboarding Step 2)",
  );

  const askAttached = runCc(askCmd, attached, {
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
  });
  assert.equal(askAttached.status, 0);
  assert.equal(
    JSON.parse(askAttached.stdout).hookSpecificOutput.permissionDecision,
    "deny",
    "AskUserQuestion must be denied once .iskron.yaml exists",
  );

  // Claude Code plugin memory-guard (without any repo .claude/settings.json!)
  const guardEntry = ccHooks.PreToolUse.find((e) => /Write/.test(e.matcher ?? ""));
  assert.ok(guardEntry, "hooks.json must carry PreToolUse memory-guard matcher");
  const memPath = join(scratch, ".claude", "projects", "-proj", "memory", "MEMORY.md");
  const guardAttached = runCc(guardEntry.hooks[0].command, attached, {
    hook_event_name: "PreToolUse",
    tool_name: "Write",
    tool_input: { file_path: memPath },
  });
  assert.equal(
    JSON.parse(guardAttached.stdout).hookSpecificOutput.permissionDecision,
    "deny",
    "daemon memory-guard must block writes to ~/.claude/projects/*/memory/",
  );

  // Onboarding invite opt-out (--mute-onboard)
  const onboardCmd = ccHooks.SessionStart.find((e) => e.matcher === "startup").hooks[0].command;
  assert.match(
    runCc(onboardCmd, unattached, { hook_event_name: "SessionStart", source: "startup" }).stdout,
    /onboarding/i,
  );
  assert.equal(
    runPrepare(unattached, ["--mute-onboard"], { ISKRON_BRIDGE_AUTH_DIR: authDir }).status,
    0,
  );
  assert.equal(
    runCc(onboardCmd, unattached, {
      hook_event_name: "SessionStart",
      source: "startup",
    }).stdout.trim(),
    "",
    "muted folder must suppress onboarding startup invite",
  );

  // OpenCode question guard with .iskron.yaml (and allowed without .iskron.yaml)
  const ocUnattached = await plugin(
    { HOME: scratch, ISKRON_BRIDGE_AUTH_DIR: authDir, ISKRON_ROOT_SEAT: "0" },
    { location: { directory: unattached }, initialTools: [{ name: "question" }] },
  );
  try {
    assert.equal(ocUnattached.tools().has("question"), true);
  } finally {
    await ocUnattached.stop();
  }
  const ocAttached = await plugin(
    { HOME: scratch, ISKRON_BRIDGE_AUTH_DIR: authDir, ISKRON_ROOT_SEAT: "0" },
    { location: { directory: attached }, initialTools: [{ name: "question" }] },
  );
  try {
    assert.equal(ocAttached.tools().has("question"), false);
  } finally {
    await ocAttached.stop();
  }

  // Antigravity (agy) hooks: SessionStart + PreToolUse (ask_question & write_file) + PostInvocation push ritual
  const agyHooks = JSON.parse(
    readFileSync(join(REPO, "skills/establish-mcp/references/agy-plugin/hooks.json"), "utf8"),
  )["iskron-agy"];
  assert.ok(Array.isArray(agyHooks.SessionStart), "agy hooks.json must wire SessionStart");
  assert.ok(Array.isArray(agyHooks.PreToolUse), "agy hooks.json must wire PreToolUse");

  const runAgy = (event, cwd, payload) => {
    const r = spawnSync(NODE, [BUILT_AGY_HOOK, event], {
      encoding: "utf8",
      input: JSON.stringify({
        conversationId: "conv-agy-pivot",
        cwd,
        hookEventName: event,
        ...payload,
      }),
      env: {
        ...process.env,
        HOME: scratch,
        ISKRON_BRIDGE_AUTH_DIR: authDir,
        ISKRON_BRIDGE_LANG: "ru",
      },
    });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim());
  };

  const agyStart = runAgy("SessionStart", attached, {
    cwd: undefined,
    workspacePaths: [join(scratch, ".bb", "thread-storage", "thr_1"), attached],
  });
  assert.match(
    agyStart.injectSteps?.[0]?.systemMessage?.systemMessage ?? "",
    /r5|#1506|#931/,
    "agy SessionStart must resolve workspacePaths and inject start word for .iskron.yaml folder",
  );

  // Antigravity PostInvocation push ritual + origin backfill on git repo without initial origin
  const localPushRepo = gitRepo("");
  runPrepare(localPushRepo, ["--graph", "r5", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });
  assert.doesNotMatch(readFileSync(join(localPushRepo, ".iskron.yaml"), "utf8"), /^repository:/m);
  spawnSync("git", [
    "-C",
    localPushRepo,
    "remote",
    "add",
    "origin",
    "git@github.com:acme/late-origin.git",
  ]);
  const tpPush = join(scratch, "agy-push.jsonl");
  writeFileSync(
    tpPush,
    [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-carbon",
        input_tokens: 100,
        output_tokens: 20,
        tool_calls: [
          {
            id: "cmd_push_1",
            name: "run_command",
            args: { CommandLine: "git push -u origin feat/late-origin" },
          },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "DONE",
        tool_call_id: "cmd_push_1",
        content:
          "Command exited with code 0.\n\nCommand output:\nTo github.com:acme/late-origin.git\n * [new branch] feat/late-origin -> feat/late-origin\n",
      }),
    ].join("\n") + "\n",
  );
  const agyPush = runAgy("PostInvocation", localPushRepo, { transcriptPath: tpPush });
  assert.match(
    agyPush.injectSteps?.[0]?.systemMessage?.systemMessage ?? "",
    /дифф|diff|самопроверк/i,
    "agy PostInvocation must inject push ritual systemMessage after git push",
  );
  assert.match(
    readFileSync(join(localPushRepo, ".iskron.yaml"), "utf8"),
    /^repository:\s*github\.com\/acme\/late-origin$/m,
    "first git push after origin appears must backfill repository in .iskron.yaml",
  );

  assert.equal(
    runAgy("PreToolUse", unattached, { toolCall: { name: "ask_question", args: {} } }).decision,
    "allow",
  );
  assert.equal(
    runAgy("PreToolUse", attached, { toolCall: { name: "ask_question", args: {} } }).decision,
    "deny",
  );

  // Daemon launched via --auth-dir WITHOUT ISKRON_BRIDGE_AUTH_DIR in daemon env still enforces --mode registry!
  const customAuth = join(scratch, "auth-cli-only");
  mkdirSync(customAuth, { recursive: true });
  const envWithoutAuth = { ...kitEnv, HOME: scratch, ISKRON_BRIDGE_TOKEN: "nks_pat_hooks" };
  delete envWithoutAuth.ISKRON_BRIDGE_AUTH_DIR;
  const dCustom = spawn(NODE, [BUILT_BRIDGE, "daemon", "--auth-dir", customAuth], {
    env: envWithoutAuth,
    stdio: "ignore",
  });
  t.after(async () => {
    if (dCustom.exitCode === null) {
      const exited = new Promise((r) => dCustom.once("exit", r));
      dCustom.kill("SIGKILL");
      await exited;
    }
  });
  (await entrance(customAuth)).close();
  const regOnlyDir = nextDir("reg-custom-auth");
  runPrepare(
    regOnlyDir,
    ["--graph", "r5", "--holon", "1506", "--agent-role", "931", "--mode", "registry"],
    { ISKRON_BRIDGE_AUTH_DIR: customAuth },
  );
  const agyCustomReg = spawnSync(NODE, [BUILT_AGY_HOOK, "PreToolUse"], {
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "conv-custom-auth",
      cwd: regOnlyDir,
      hookEventName: "PreToolUse",
      toolCall: { name: "ask_question", args: {} },
    }),
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: customAuth,
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  assert.equal(
    JSON.parse(agyCustomReg.stdout.trim()).decision,
    "deny",
    "--auth-dir daemon must propagate authDir to folders.json registry question gate",
  );

  // Cold offline agy SessionStart and PreToolUse (no daemon running at coldAuth) still work locally!
  const coldAuth = join(scratch, "auth-cold-offline");
  mkdirSync(coldAuth, { recursive: true });
  const agyColdStart = spawnSync(NODE, [BUILT_AGY_HOOK, "SessionStart"], {
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "conv-cold",
      workspacePaths: [attached],
      hookEventName: "SessionStart",
    }),
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: coldAuth,
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  assert.match(
    JSON.parse(agyColdStart.stdout.trim()).injectSteps?.[0]?.systemMessage?.systemMessage ?? "",
    /r5|#1506|#931/,
    "cold offline agy SessionStart must still inject startWord",
  );
  const agyColdAsk = spawnSync(NODE, [BUILT_AGY_HOOK, "PreToolUse"], {
    encoding: "utf8",
    input: JSON.stringify({
      conversationId: "conv-cold",
      cwd: attached,
      hookEventName: "PreToolUse",
      toolCall: { name: "ask_question", args: {} },
    }),
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: coldAuth,
      ISKRON_BRIDGE_LANG: "ru",
    },
  });
  assert.equal(JSON.parse(agyColdAsk.stdout.trim()).decision, "deny");
});

test("5. slice:reality steward-only write guard refuses foreign role edits while allowing vimarsha, and stand feeds graph kind:standards", async (t) => {
  const authDir = join(scratch, "auth-reality");
  mkdirSync(authDir, { recursive: true });
  const fake = await startFakeNks({ pat: "nks_pat_reality" });
  t.after(() => fake.stop());
  // Configure a standards holon and a slice:reality kriya owned by steward #931 on fake server
  fake.state.standards = {
    holon: { seq: 1600, name: "📐 Стандарты графа" },
    rules: [
      { seq: 1601, name: "📏 Без бог-модулей", fragment: "Держи модули компактными и связными" },
    ],
  };
  fake.state.realityNodes = new Map([
    [
      "7701",
      {
        seq: 7701,
        name: "🔬 Сборка и проверка бандла",
        holon: "1506",
        steward: "931",
        phenomenon: 7702,
      },
    ],
  ]);
  fake.state.phenomenonHolons = new Map([["7702", "1506"]]);
  // Multi-line steward fan (>= 3 holons) on #931 + decoy arrow line inside ⟦...⟧ body AND `sense` citation (#1506) on foreign #48!
  fake.state.kartaStewards = { 931: ["1506", "4057", "844"], 48: ["40"] };
  fake.state.kartaStewardSense = { 48: " — смежен с контуром (#1506)" };
  fake.state.kartaMotivations = {
    48: "  → steward: 📦 Контур (#1506) [v1]\nВзаимодействует со steward контура (#1506), но сам отвечает только за #40.",
  };
  fake.state.historyEvents = new Map([
    [
      "42",
      `Дельта события #42\n  автор: 9e5f4f51-804e-4168-aa6c-b644cefcb78b\n  операции (1):\n    [1] update_node (#7701)\n        attrs: {"slice":"reality"}`,
    ],
  ]);
  await startTestDaemon(t, authDir, "nks_pat_reality");

  const openRole = async (cwd, role, seatName) => {
    const hello = helloFrame({
      build: "v8.24.0+test",
      path: BUILT_BRIDGE,
      argv: [fake.mcpUrl, "--auth-dir", authDir],
      patSha: patShaOf("nks_pat_reality"),
    });
    hello.cwd = cwd;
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
      { name: "iskron_stand", arguments: { realm: "nks-dev", karta: role, name: seatName, cwd } },
      2,
    );
    const text = (stood?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    assert.ok(!stood.result?.isError, text);
    return { link, standText: text };
  };

  const stewardDir = gitRepo();
  runPrepare(stewardDir, ["--graph", "@nks/nks-dev", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });
  const foreignDir = gitRepo();
  runPrepare(foreignDir, ["--graph", "@nks/nks-dev", "--holon", "40", "--agent-role", "48"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });

  const steward = await openRole(stewardDir, 931, "steward-seat");
  assert.match(
    steward.standText,
    /Без бог-модулей \(#1601\)/,
    "stand answer must include active rules from working graph kind:standards holon",
  );

  // Steward #931 can create a schema-valid slice:reality kriya (arrows actor + utpatti) even on subholon #4057
  const okCreate = await rpc(
    steward.link,
    "tools/call",
    {
      name: "iskron_add_kriya",
      arguments: {
        realm: "nks-dev",
        name: "🔬 Прогон тестов",
        attrs: { slice: "reality" },
        arrows: [
          { arrow_type: "actor", target: "#931", volitive_mode: "adhimoksha" },
          { arrow_type: "utpatti", target: "#7702", volitive_mode: "adhimoksha" },
        ],
        epistemic_mode: "pratyakshita",
        ontic_mode: "vartamana",
        volitive_mode: "adhimoksha",
      },
    },
    3,
  );
  assert.ok(!okCreate.result?.isError, JSON.stringify(okCreate));

  // Steward #931 can ALSO update #7701 even when #7701's actor line carries ` — стюард контура (#1506)` in sense!
  const okStewardUpdate = await rpc(
    steward.link,
    "tools/call",
    {
      name: "iskron_update",
      arguments: {
        realm: "nks-dev",
        node_id: "#7701",
        basis_version: 1,
        description: "Обновление самим стюардом #931",
      },
    },
    31,
  );
  assert.ok(
    !okStewardUpdate.result?.isError,
    `steward must not self-lock on sense (#1506): ${JSON.stringify(okStewardUpdate)}`,
  );

  // Foreign role #48 WITHOUT prior iskron_look(#7701) MUST STILL BE REFUSED on update, batch delete,
  // schema-valid add_kriya (arrows actor #931 or phenomenon #7702 in #1506), and arrow rewire!
  const foreign = await openRole(foreignDir, 48, "foreign-seat");
  const badUnlookedUpdate = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_update",
      arguments: {
        realm: "nks-dev",
        node_id: "#7701",
        basis_version: 1,
        description: "Правка без предварительного look в сессии",
      },
    },
    3,
  );
  assert.equal(
    badUnlookedUpdate.result?.isError,
    true,
    "foreign update without prior in-session look must still be refused",
  );

  const badCreateArrows = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_add_kriya",
      arguments: {
        realm: "nks-dev",
        name: "🔬 Поддельная проверка чужого контура",
        attrs: { slice: "reality" },
        arrows: [
          { arrow_type: "actor", target: "#931", volitive_mode: "adhimoksha" },
          { arrow_type: "utpatti", target: "#7702", volitive_mode: "adhimoksha" },
        ],
        epistemic_mode: "pratyakshita",
        ontic_mode: "vartamana",
        volitive_mode: "adhimoksha",
      },
    },
    4,
  );
  assert.equal(
    badCreateArrows.result?.isError,
    true,
    "foreign schema-valid add_kriya with arrows actor #931 must be refused",
  );

  const badCreateForeignPhenomenon = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_add_kriya",
      arguments: {
        realm: "nks-dev",
        name: "🔬 Поддельная проверка со своим актором на чужом феномене",
        attrs: { slice: "reality" },
        arrows: [
          { arrow_type: "actor", target: "#48", volitive_mode: "adhimoksha" },
          { arrow_type: "utpatti", target: "#7702", volitive_mode: "adhimoksha" },
        ],
        epistemic_mode: "pratyakshita",
        ontic_mode: "vartamana",
        volitive_mode: "adhimoksha",
      },
    },
    5,
  );
  assert.equal(
    badCreateForeignPhenomenon.result?.isError,
    true,
    "foreign add_kriya wiring phenomenon #7702 in #1506 must be refused despite decoy prose",
  );

  const badBatchDelete = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_batch",
      arguments: {
        realm: "nks-dev",
        operations: [{ action: "delete_node", params: { node_id: "#7701", basis_version: 1 } }],
      },
    },
    6,
  );
  assert.equal(
    badBatchDelete.result?.isError,
    true,
    "foreign batch delete_node on slice:reality must be refused",
  );

  // Positional temp:0 + arrow_link in iskron_batch must be refused
  const badBatchTemp = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_batch",
      arguments: {
        realm: "nks-dev",
        operations: [
          {
            action: "add_kriya",
            params: {
              name: "🔬 Обход через temp:0",
              attrs: { slice: "reality" },
              epistemic_mode: "pratyakshita",
              ontic_mode: "vartamana",
              volitive_mode: "adhimoksha",
            },
          },
          {
            action: "arrow_link",
            params: {
              source: "temp:0",
              target: "#931",
              arrow_type: "actor",
              volitive_mode: "adhimoksha",
            },
          },
          {
            action: "arrow_link",
            params: {
              source: "temp:0",
              target: "#7702",
              arrow_type: "utpatti",
              volitive_mode: "adhimoksha",
            },
          },
        ],
      },
    },
    61,
  );
  assert.equal(
    badBatchTemp.result?.isError,
    true,
    "foreign batch temp:0 + arrow_link must be refused",
  );

  // iskron_arrow reconnect and delete touching #7701 must be refused
  const badArrowReconnect = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_arrow",
      arguments: {
        realm: "nks-dev",
        action: "reconnect",
        source: "#40",
        target: "#40",
        from: "#7701",
        to: "#7702",
        arrow_type: "utpatti",
        basis_version: 1,
      },
    },
    62,
  );
  assert.equal(
    badArrowReconnect.result?.isError,
    true,
    "foreign arrow reconnect touching #7701 must be refused",
  );

  // iskron_history revert (event_id), restore_node, and restore_edge must all be refused
  const badRevert = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_history",
      arguments: { realm: "nks-dev", action: "revert", event_id: 42 },
    },
    63,
  );
  assert.equal(
    badRevert.result?.isError,
    true,
    "foreign history revert of slice:reality event must be refused",
  );
  const badRestoreNode = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_history",
      arguments: {
        realm: "nks-dev",
        action: "restore_node",
        node_id: "#7701",
        basis_version: 1,
      },
    },
    64,
  );
  assert.equal(
    badRestoreNode.result?.isError,
    true,
    "foreign history restore_node of slice:reality node must be refused",
  );
  const badRestoreEdge = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_history",
      arguments: {
        realm: "nks-dev",
        action: "restore_edge",
        source: "#7701",
        target: "#7702",
        arrow_type: "utpatti",
      },
    },
    65,
  );
  assert.equal(
    badRestoreEdge.result?.isError,
    true,
    "foreign history restore_edge touching slice:reality node must be refused",
  );

  // Foreign role #48 CAN look at #7701 and attach a vimarsha to #7701!
  const okLook = await rpc(
    foreign.link,
    "tools/call",
    { name: "iskron_look", arguments: { realm: "nks-dev", node_id: "#7701" } },
    7,
  );
  assert.ok(!okLook.result?.isError);
  const okVimarsha = await rpc(
    foreign.link,
    "tools/call",
    {
      name: "iskron_add_vimarsha",
      arguments: {
        realm: "nks-dev",
        name: "❓ Покрывает ли проба редирект?",
        genre: "samshaya",
        vimarsha_of: "#7701",
        posed_to: "#931",
        epistemic_mode: "anumita",
        ontic_mode: "vartamana",
        volitive_mode: "chanda",
      },
    },
    8,
  );
  assert.ok(
    !okVimarsha.result?.isError,
    "foreign agent must be allowed to pose vimarsha on slice:reality",
  );
});

// The ways of verification carry `slice: agents` with `stage: verify` (#14574): the gate judges them
// as it judges the former `slice: reality`. A rule of another stage is nobody's for the gate.
test("5b. the ways of verification under the current mark (slice:agents, stage:verify) are guarded as slice:reality is", async (t) => {
  const authDir = join(scratch, "auth-reality-current");
  mkdirSync(authDir, { recursive: true });
  const fake = await startFakeNks({ pat: "nks_pat_reality_now" });
  t.after(() => fake.stop());
  fake.state.realityNodes = new Map([
    [
      "7711",
      {
        seq: 7711,
        name: "🔬 Прогон пробы",
        holon: "1506",
        steward: "931",
        phenomenon: 7702,
        mark: "agents",
      },
    ],
    // Rules that are no way of verification yet: one stage short of it, one slice short.
    ...Object.entries({
      7712: { slice: "agents", stage: "edit" },
      7713: { slice: "agents" },
      7714: { stage: "verify" },
    }).map(([seq, attrs]) => [
      seq,
      {
        seq: Number(seq),
        name: `🔄 Правило ${seq}`,
        holon: "1506",
        steward: "931",
        phenomenon: 7702,
        attrs,
      },
    ]),
  ]);
  fake.state.phenomenonHolons = new Map([["7702", "1506"]]);
  fake.state.kartaStewards = { 931: ["1506"], 48: ["40"] };
  await startTestDaemon(t, authDir, "nks_pat_reality_now");

  const openRole = async (cwd, role, seatName) => {
    const hello = helloFrame({
      build: "v8.24.0+test",
      path: BUILT_BRIDGE,
      argv: [fake.mcpUrl, "--auth-dir", authDir],
      patSha: patShaOf("nks_pat_reality_now"),
    });
    hello.cwd = cwd;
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
      { name: "iskron_stand", arguments: { realm: "nks-dev", karta: role, name: seatName, cwd } },
      2,
    );
    const text = (stood?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    assert.ok(!stood.result?.isError, text);
    return link;
  };
  const stewardDir = gitRepo();
  runPrepare(stewardDir, ["--graph", "@nks/nks-dev", "--holon", "1506", "--agent-role", "931"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });
  const foreignDir = gitRepo();
  runPrepare(foreignDir, ["--graph", "@nks/nks-dev", "--holon", "40", "--agent-role", "48"], {
    ISKRON_BRIDGE_AUTH_DIR: authDir,
  });
  const steward = await openRole(stewardDir, 931, "steward-seat");
  const foreign = await openRole(foreignDir, 48, "foreign-seat");

  let id = 2;
  const call = (link, name, args) =>
    rpc(link, "tools/call", { name, arguments: { realm: "nks-dev", ...args } }, ++id);
  const text = (r) => (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  const GATE = /не является стюардом|требует занятого места роли-стюарда/;
  const refused = (r, why) => {
    assert.equal(r.result?.isError, true, why);
    assert.match(text(r), GATE, `${why}: ${text(r)}`);
  };
  const passed = (r, why) => {
    assert.doesNotMatch(text(r), GATE, `${why}: the gate held it`);
    assert.ok(!r.result?.isError, `${why}: ${text(r)}`);
  };
  const modes = {
    epistemic_mode: "pratyakshita",
    ontic_mode: "vartamana",
    volitive_mode: "adhimoksha",
  };
  const way = { slice: "agents", stage: "verify" };
  const arrows = (actor) => [
    { arrow_type: "actor", target: `#${actor}`, volitive_mode: "adhimoksha" },
    { arrow_type: "utpatti", target: "#7702", volitive_mode: "adhimoksha" },
  ];

  // The steward records a way as the rules skill says, and keeps it.
  passed(
    await call(steward, "iskron_add_kriya", {
      name: "🔬 Прогон тестов",
      attrs: way,
      arrows: arrows(931),
      ...modes,
    }),
    "the steward creates a way",
  );
  passed(
    await call(steward, "iskron_update", {
      node_id: "#7711",
      basis_version: 1,
      description: "Обновление самим стюардом",
    }),
    "the steward updates the way",
  );

  // A foreign role: neither its own way over the steward's arrows, nor a change of the standing one.
  refused(
    await call(foreign, "iskron_add_kriya", {
      name: "🔬 Поддельная проверка",
      attrs: way,
      arrows: arrows(931),
      ...modes,
    }),
    "foreign create under the current mark",
  );
  refused(
    await call(foreign, "iskron_update", {
      node_id: "#7711",
      basis_version: 1,
      description: "Правка чужой проверки",
    }),
    "foreign update of a way under the current mark",
  );
  refused(
    await call(foreign, "iskron_delete_node", { node_id: "#7711", basis_version: 1 }),
    "foreign delete of a way under the current mark",
  );
  refused(
    await call(foreign, "iskron_batch", {
      operations: [
        { action: "add_kriya", params: { name: "🔬 Обход через temp:0", attrs: way, ...modes } },
        {
          action: "arrow_link",
          params: {
            source: "temp:0",
            target: "#931",
            arrow_type: "actor",
            volitive_mode: "adhimoksha",
          },
        },
      ],
    }),
    "foreign batch create under the current mark",
  );

  // A rule of another stage, or of none, is not a way of verification: the gate lets it be.
  for (const [attrs, why] of [
    [{ slice: "agents", stage: "edit" }, "a rule of another stage"],
    [{ slice: "agents" }, "a rule without a stage"],
  ])
    passed(
      await call(foreign, "iskron_add_kriya", {
        name: "🔄 Правило",
        attrs,
        arrows: arrows(48),
        ...modes,
      }),
      why,
    );

  // A way made key by key is a way all the same: the node's slice under a patch's stage, or its
  // stage under a patch's slice, is refused to a foreign role — directly and in a batch.
  const promote = (attrs) => ({ attrs, basis_version: 1, description: "Правка" });
  for (const [node, attrs, how] of [
    ["#7712", { stage: "verify" }, "iskron_update"],
    ["#7713", { stage: "verify" }, "iskron_update"],
    ["#7714", { slice: "agents" }, "iskron_update"],
    ["#7713", { stage: "verify" }, "iskron_batch"],
  ]) {
    const args =
      how === "iskron_batch"
        ? { operations: [{ action: "update_node", params: { node_id: node, ...promote(attrs) } }] }
        : { node_id: node, ...promote(attrs) };
    refused(
      await call(foreign, how, args),
      `foreign makes a way of ${node} by ${JSON.stringify(attrs)} (${how})`,
    );
  }
  // The rest of a rule is not the gate's; the steward makes a way of the steward's own rule.
  passed(
    await call(foreign, "iskron_update", { node_id: "#7713", ...promote({ ceiling: "x" }) }),
    "a rule's other attribute",
  );
  passed(
    await call(steward, "iskron_update", { node_id: "#7712", ...promote({ stage: "verify" }) }),
    "the steward promotes the steward's rule",
  );
});

test("11. prepare without --mode preserves existing registry or stealth binding mode", () => {
  const regDir = nextDir("nongit-preserve");
  const r1 = runPrepare(regDir, [
    "--graph",
    "r15",
    "--holon",
    "210",
    "--agent-role",
    "211",
    "--mode",
    "registry",
  ]);
  assert.equal(r1.status, 0);
  assert.equal(existsSync(join(regDir, ".iskron.yaml")), false);

  // Re-running `prepare --dir <dir> --ensure` without `--mode` (as iskronify Step 1 runs)
  // must keep `mode: "registry"` and never drop `.iskron.yaml` onto disk.
  const r2 = runPrepare(regDir, ["--ensure"]);
  assert.equal(r2.status, 0);
  assert.equal(r2.out?.mode, "registry");
  assert.equal(existsSync(join(regDir, ".iskron.yaml")), false);
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = join(scratch, "auth-prep");
  try {
    assert.deepEqual(readCover(regDir), { realm: "r15", karta: "211" });
  } finally {
    if (prevAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }

  // Stealth repo re-run without `--mode` preserves `mode: "stealth"`.
  const stealthRepo = gitRepo("https://github.com/acme/stealth-preserve.git");
  const s1 = runPrepare(stealthRepo, [
    "--graph",
    "r15",
    "--holon",
    "310",
    "--agent-role",
    "311",
    "--mode",
    "stealth",
  ]);
  assert.equal(s1.status, 0);
  const s2 = runPrepare(stealthRepo, ["--ensure"]);
  assert.equal(s2.status, 0);
  assert.equal(s2.out?.mode, "stealth");
});
