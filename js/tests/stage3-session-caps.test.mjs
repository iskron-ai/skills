import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildClientContext } from "../bridge/oracle-context.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { BUILT_RITUALS_HOOK } from "./built.mjs";
import { setup } from "./ownseat-kit.mjs";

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
    setDevOracleMode("collab", { global: true, authDir: dir });
    assert.equal(devOracleCapabilities(dir, dir), "graph,collab");
  }
});

test("graph and collab profile exposes graph and hides raw case tools", async (t) => {
  const { fake, up, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: r5\nagent_role: '931'\nrole_tier: command\n");
  fake.state.tools = [
    "iskron_orient",
    "iskron_look",
    "iskron_realm",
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
