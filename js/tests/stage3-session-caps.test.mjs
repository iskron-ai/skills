import assert from "node:assert/strict";
import childProcess, { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { handleDaemonHook } from "../bridge/lifecycle-hook-host.ts";
import { buildClientContext } from "../bridge/oracle-context.ts";
import { createRites } from "../opencode/rites.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { evaluateLifecycleHook } from "../shared/lifecycle-hook.ts";
import { isMediatorCaps, isNarrowMediatorCaps } from "../shared/mediator-lifecycle.ts";
import { latchSessionCapabilities, resolveSessionCapabilities } from "../shared/session-caps.ts";
import { BUILT_RITUALS_HOOK } from "./built.mjs";
import { setup } from "./ownseat-kit.mjs";

test("OpenCode rites honor explicit graph,case over dev-oracle", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-rites-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nagent_role: '931'\n");
  setDevOracleMode("collab", { dir, authDir: dir });
  const prior = process.env.ISKRON_BRIDGE_CAPABILITIES;
  process.env.ISKRON_BRIDGE_CAPABILITIES = "graph,case";
  t.after(() => {
    if (prior === undefined) delete process.env.ISKRON_BRIDGE_CAPABILITIES;
    else process.env.ISKRON_BRIDGE_CAPABILITIES = prior;
  });
  const rites = createRites(
    { location: { directory: dir }, session: { get: async () => ({}) } },
    () => dir,
  );
  await rites.word("explicit-rites");
  assert.equal(
    resolveSessionCapabilities("explicit-rites", () => "oracle", dir),
    "graph,case",
  );
});

test("daemon hooks latch raw sessions and handle Antigravity events per conversation", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-daemon-latch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nagent_role: '931'\n");
  const script = join(dir, "bridge.mjs");
  writeFileSync(script, "");
  const previous = process.env.ISKRON_BRIDGE_SCRIPT;
  process.env.ISKRON_BRIDGE_SCRIPT = script;
  const spawned = [];
  t.mock.method(childProcess, "spawn", (...args) => {
    spawned.push(args);
    return { stdin: { write() {}, end() {} }, unref() {} };
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    if (previous === undefined) delete process.env.ISKRON_BRIDGE_SCRIPT;
    else process.env.ISKRON_BRIDGE_SCRIPT = previous;
  });
  const run = (req) => handleDaemonHook(new Map(), () => false, dir, { cwd: dir, ...req });
  run({
    harness: "claude-code",
    event: "UserPromptSubmit",
    session_id: "raw",
    user_prompt: "hello",
  });
  assert.equal(spawned.length, 0);
  setDevOracleMode("collab", { global: true, authDir: dir });
  run({
    harness: "claude-code",
    event: "UserPromptSubmit",
    session_id: "raw",
    user_prompt: "again",
  });
  run({
    harness: "claude-code",
    event: "Stop",
    session_id: "raw",
    transcript_path: join(dir, "transcript"),
  });
  assert.equal(spawned.length, 0, "raw session must not dispatch memory sync");
  run({
    harness: "antigravity",
    event: "PreInvocation",
    conversation_id: "agy",
    transcript_path: join(dir, "transcript"),
  });
  assert.equal(spawned.length, 1, "narrow conversation dispatches memory sync");
  assert.equal(spawned[0][1][1], "memory-sync");
  const tool = run({
    harness: "antigravity",
    event: "PreToolUse",
    conversation_id: "agy",
    tool_name: "ask_question",
    tool_input: {},
  });
  assert.equal(tool.decision, "deny");
  assert.equal(spawned.length, 1);
});

test("session lock respects live owners and recovers dead owners", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-lock-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "run"));
  const lock = join(dir, "run", "session-caps.json.lock");
  const old = new Date(Date.now() - 3000);
  const live = `${process.pid}:live`;
  writeFileSync(lock, live);
  utimesSync(lock, old, old);
  latchSessionCapabilities("live-lock", "oracle", dir);
  assert.equal(readFileSync(lock, "utf8"), live);
  writeFileSync(lock, "99999999:dead");
  utimesSync(lock, old, old);
  latchSessionCapabilities("dead-lock", "oracle", dir);
  assert.equal(
    JSON.parse(readFileSync(join(dir, "run", "session-caps.json"), "utf8"))["dead-lock"],
    "oracle",
  );
});

test("parallel processes persist every distinct session", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-concurrent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const module = new URL("../shared/session-caps.ts", import.meta.url).href;
  const script = `import { latchSessionCapabilities } from ${JSON.stringify(module)};
    latchSessionCapabilities(process.argv[1], "oracle", process.argv[2]);`;
  const count = 32;
  await Promise.all(
    Array.from(
      { length: count },
      (_, i) =>
        new Promise((resolve, reject) => {
          const child = spawn(
            process.execPath,
            ["--input-type=module", "-e", script, `session-${i}`, dir],
            { stdio: "ignore" },
          );
          child.on("error", reject);
          child.on("exit", (code) =>
            code === 0 ? resolve() : reject(new Error(`child exited ${code}`)),
          );
        }),
    ),
  );
  const entries = JSON.parse(readFileSync(join(dir, "run", "session-caps.json"), "utf8"));
  assert.equal(Object.keys(entries).length, count);
  for (let i = 0; i < count; i++) assert.equal(entries[`session-${i}`], "oracle");
});

test("Antigravity first events latch conversation profiles without hijacking explicit graph,case", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-agy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nagent_role: '931'\n");
  const prior = process.env.ISKRON_BRIDGE_CAPABILITIES;
  t.after(() => {
    if (prior === undefined) delete process.env.ISKRON_BRIDGE_CAPABILITIES;
    else process.env.ISKRON_BRIDGE_CAPABILITIES = prior;
  });
  const run = (event, id) =>
    evaluateLifecycleHook(
      {
        harness: "antigravity",
        event,
        conversation_id: id,
        cwd: dir,
        ...(event === "PreToolUse"
          ? { tool_name: "Read", tool_input: { file_path: "/external/skills/writing/SKILL.md" } }
          : {}),
      },
      { authDir: dir },
    );
  setDevOracleMode("collab", { dir, authDir: dir });
  run("PreInvocation", "narrow-invocation");
  assert.equal(run("PreToolUse", "narrow-tool").decision, "deny");
  process.env.ISKRON_BRIDGE_CAPABILITIES = "graph,case";
  assert.equal(run("PreToolUse", "explicit-raw").decision, "allow");
  setDevOracleMode("off", { dir, authDir: dir });
  assert.equal(run("PreToolUse", "narrow-invocation").decision, "deny");
  assert.equal(run("PreToolUse", "narrow-tool").decision, "deny");
  assert.equal(run("PreToolUse", "explicit-raw").decision, "allow");
});

test("first hook latches the current profile, and explicit starts relatch", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-first-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(
    resolveSessionCapabilities("old", () => undefined, dir),
    undefined,
  );
  assert.equal(
    resolveSessionCapabilities("old", () => "oracle", dir),
    undefined,
  );
  assert.equal(
    resolveSessionCapabilities("new", () => "oracle", dir),
    "oracle",
  );
  assert.equal(
    resolveSessionCapabilities("old", () => "oracle", dir, { isStart: true }),
    "oracle",
  );
  for (const caps of ["graph,case", "graph,case,settings"])
    assert.equal(isMediatorCaps(caps), false);
  assert.equal(isMediatorCaps("graph,collab"), true);
  assert.equal(isNarrowMediatorCaps("graph,oracle"), false);
  assert.equal(isNarrowMediatorCaps("oracle,case"), true);
});

test("developer mode never writes into the workspace", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-clean-"));
  const authDir = mkdtempSync(join(tmpdir(), "stage3-auth-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(authDir, { recursive: true, force: true });
  });
  setDevOracleMode("command", { dir, authDir });
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(devOracleCapabilities(dir, authDir), "graph,collab");
});

test("command roles keep graph access under global collab", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-roles-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const extra of [
    "role_tier: COMMAND\n",
    "command_roles: ['#931', '1226']\n",
    "command_roles: [#931, #1226]\n",
  ]) {
    writeFileSync(join(dir, ".iskron.yaml"), `graph: r5\nagent_role: '931'\n${extra}`);
    setDevOracleMode("off", { global: true, authDir: dir });
    assert.equal(devOracleCapabilities(dir, dir), undefined);
    setDevOracleMode("collab", { global: true, authDir: dir });
    assert.equal(devOracleCapabilities(dir, dir), "graph,collab");
  }
});

test("graph and collab profile exposes graph and hides raw case tools", async (t) => {
  const { fake, up, cwd } = await setup(t);
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: r5\nagent_role: '931'\nrole_tier: command\nexperimental: collab\n",
  );
  fake.state.tools = [
    "iskron_collab",
    "iskron_orient",
    "iskron_look",
    "iskron_realm",
    "iskron_me",
    "iskron_case",
    "iskron_channel",
  ].map((name) => ({
    name,
    description: name,
    inputSchema: { type: "object", properties: {} },
  }));
  const b = await up(undefined, undefined, [], undefined, cwd);
  const list = await b.call("tools/list");
  const names = list.result.tools.map((tool) => tool.name);
  for (const name of [
    "iskron_orient",
    "iskron_look",
    "iskron_realm",
    "iskron_me",
    "iskron_collab",
    "iskron_stand",
  ])
    assert.ok(names.includes(name), name);
  for (const name of ["iskron_case", "iskron_channel", "iskron_oracle"])
    assert.ok(!names.includes(name), name);
  const realm = await b.call("tools/call", {
    name: "iskron_realm",
    arguments: { action: "care_debt" },
  });
  assert.ok(!realm.error, JSON.stringify(realm));
  assert.ok(
    fake.state.calls.some(
      (call) => call.name === "iskron_realm" && call.arguments.action === "care_debt",
    ),
  );
});

test("mediator chain accepts only known entries", () => {
  const ctx = { sessionKey: "test", realm: "r5", transcriptSawExec: false };
  for (const mediator_chain of ["bad", 42, ["unknown"]])
    assert.equal(
      Object.hasOwn(buildClientContext(ctx, "tool", { mediator_chain }), "mediator_chain"),
      false,
    );
  assert.deepEqual(
    buildClientContext(ctx, "tool", { mediator_chain: ["oracle", "unknown"] }).mediator_chain,
    ["oracle"],
  );
});

test("built bridge rejects empty why before any upstream tool call", async (t) => {
  const { fake, up } = await setup(t);
  const b = await up(undefined, undefined, ["--capabilities", "oracle"]);
  const before = fake.state.calls.length;
  for (const why of [undefined, "   "]) {
    const result = await b.call("tools/call", {
      name: "iskron_oracle",
      arguments: { realm: "r5", what: "test", ...(why === undefined ? {} : { why }) },
    });
    assert.equal(result.result?.isError, true);
  }
  assert.equal(fake.state.calls.length, before);
});

test("built hook keeps older sessions raw when a neighboring session turns narrow", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "stage3-session-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nagent_role: '931'\n");
  const run = (event, session, skill = "writing") => {
    const r = spawnSync(process.execPath, [BUILT_RITUALS_HOOK], {
      cwd: dir,
      env: { ...process.env, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_DAEMON: "0" },
      input: JSON.stringify({
        hook_event_name: event,
        cwd: dir,
        session_id: session,
        ...(event === "PreToolUse"
          ? {
              tool_name: "Read",
              tool_input: { file_path: `/external/skills/${skill}/SKILL.md` },
            }
          : {}),
      }),
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  run("PreToolUse", "sess-raw-before");
  setDevOracleMode("collab", { dir, authDir: dir });
  run("SessionStart", "sess-narrow-after");
  assert.doesNotMatch(run("PreToolUse", "sess-raw-before"), /deny/);
  assert.match(run("PreToolUse", "sess-narrow-after"), /deny/);
  setDevOracleMode("command", { dir, authDir: dir });
  const start = run("SessionStart", "sess-command");
  assert.match(start, /iskron_collab/);
  assert.doesNotMatch(run("PreToolUse", "sess-command"), /deny/);
  assert.doesNotMatch(run("PreToolUse", "sess-command", "architect"), /deny/);
  assert.match(run("PreToolUse", "sess-narrow-after"), /deny/);
});
