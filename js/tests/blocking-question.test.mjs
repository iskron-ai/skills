// Mechanical denial of blocking questionnaires scoped to attached workspaces (#10397, #11719, #12883):
// enforced by plugin/daemon hooks whenever .iskron.yaml (or auto-migrated legacy cover) stands,
// allowed in unattached directories, and audited by check-rituals without repo-local settings.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { BUILT_BRIDGE, BUILT_PLUGIN, BUILT_RITUALS_HOOK, REPO } from "./built.mjs";

const scratch = mkdtempSync(join(tmpdir(), "blocking-question-"));
after(() => {
  rmSync(scratch, { recursive: true, force: true });
});
const bridge = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const run = (args, env = {}) =>
  spawnSync(process.execPath, [bridge, ...args], {
    encoding: "utf8",
    input: "",
    timeout: 15000,
    env: {
      ...process.env,
      HOME: scratch,
      ISKRON_BRIDGE_AUTH_DIR: join(scratch, "auth"),
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_TOKEN: "",
      ...env,
    },
  });

test("Claude plugin: AskUserQuestion PreToolUse denies attached (.iskron.yaml) folders and allows unattached (#11719)", () => {
  const hooks = JSON.parse(readFileSync(join(REPO, "hooks/hooks.json"), "utf8"));
  const entry = hooks.hooks.PreToolUse?.find((e) => e.matcher === "AskUserQuestion");
  assert.ok(entry, "plugin must carry its own AskUserQuestion PreToolUse hook");
  const pluginRoot = join(scratch, "plugin-root");
  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  copyFileSync(BUILT_RITUALS_HOOK, join(pluginRoot, "hooks/rituals.mjs"));

  const bare = join(scratch, "bare-repo");
  mkdirSync(bare, { recursive: true });
  spawnSync("git", ["init", "-q", bare]);
  const rBare = spawnSync(entry.hooks[0].command, {
    shell: true,
    cwd: bare,
    encoding: "utf8",
    env: { ...process.env, HOME: scratch, CLAUDE_PLUGIN_ROOT: pluginRoot },
    input: JSON.stringify({
      cwd: bare,
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
    }),
  });
  assert.equal(rBare.status, 0);
  assert.equal(rBare.stdout.trim(), "");

  const attached = join(scratch, "attached-repo");
  mkdirSync(attached, { recursive: true });
  writeFileSync(join(attached, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const rAttached = spawnSync(entry.hooks[0].command, {
    shell: true,
    cwd: attached,
    encoding: "utf8",
    env: { ...process.env, HOME: scratch, CLAUDE_PLUGIN_ROOT: pluginRoot },
    input: JSON.stringify({
      cwd: attached,
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
    }),
  });
  assert.equal(rAttached.status, 0);
  assert.equal(JSON.parse(rAttached.stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("prepare: leaves foreign repo settings and JSONC files untouched without injecting repo-local question policies", () => {
  const dir = join(scratch, "repo-untouched");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  mkdirSync(join(dir, ".opencode"), { recursive: true });
  spawnSync("git", ["init", "-q", dir]);
  const claudeBefore = JSON.stringify({
    permissions: { allow: ["Read"], deny: ["Bash(rm *)"] },
    extra: 42,
  });
  const jsoncBefore = '{\n// keep my policy\n"policies": []\n}\n';
  writeFileSync(join(dir, ".claude/settings.json"), claudeBefore);
  writeFileSync(join(dir, ".opencode/opencode.jsonc"), jsoncBefore);

  const r = run([
    "prepare",
    "--dir",
    dir,
    "--graph",
    "r7",
    "--holon",
    "12",
    "--agent-role",
    "34",
    "--json",
  ]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.equal(readFileSync(join(dir, ".claude/settings.json"), "utf8"), claudeBefore);
  assert.equal(readFileSync(join(dir, ".opencode/opencode.jsonc"), "utf8"), jsoncBefore);
  assert.equal(existsSync(join(dir, ".opencode/opencode.json")), false);
  assert.equal(existsSync(join(dir, "AGENTS.md")), false);
});

test("check-rituals: attached workspace passes plugin question layers without repo-local files", () => {
  const dir = join(scratch, "complete");
  const config = join(scratch, "complete-oc");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(config, "plugins"), { recursive: true });
  copyFileSync(
    process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN,
    join(config, "plugins/iskron.js"),
  );
  spawnSync("git", ["init", "-q", dir]);
  run(["prepare", "--dir", dir, "--graph", "r7", "--holon", "12", "--agent-role", "34", "--json"]);
  const complete = run(["check-rituals", "--json", dir], { OPENCODE_CONFIG_DIR: config });
  assert.equal(complete.status, 0, `${complete.stdout}\n${complete.stderr}`);
  const verdicts = JSON.parse(complete.stdout);
  assert.equal(verdicts.filter((v) => v.layer === "question.plugin").length, 2);
  assert.ok(verdicts.every((v) => !v.hole));
});

test("check-rituals: the Claude plugin denial is found by the installed plugins registry", () => {
  const home = join(scratch, "registry-home");
  const install = join(home, ".claude/plugins/cache/iskron/iskron/9.9.9");
  const foreignInstall = join(home, ".claude/plugins/cache/iskron/iskron/foreign");
  mkdirSync(join(install, "hooks"), { recursive: true });
  mkdirSync(join(foreignInstall, "hooks"), { recursive: true });
  copyFileSync(join(REPO, "hooks/hooks.json"), join(install, "hooks/hooks.json"));
  writeFileSync(join(foreignInstall, "hooks/hooks.json"), "{}");
  writeFileSync(
    join(home, ".claude/plugins/installed_plugins.json"),
    JSON.stringify({
      plugins: {
        "iskron@iskron": [
          {
            scope: "project",
            projectPath: join(scratch, "other-repo"),
            installPath: foreignInstall,
          },
          { scope: "user", installPath: install },
        ],
      },
    }),
  );
  const copy = join(home, ".iskron-bridge/iskron-bridge.mjs");
  mkdirSync(join(home, ".iskron-bridge"), { recursive: true });
  copyFileSync(bridge, copy);
  const dir = join(scratch, "registry-repo");
  mkdirSync(dir);
  spawnSync("git", ["init", "-q", dir]);
  writeFileSync(join(dir, ".iskron.yaml"), "graph: r5\nholon: 1506\nagent_role: 931\n");
  const r = spawnSync(process.execPath, [copy, "check-rituals", "--json", dir], {
    encoding: "utf8",
    input: "",
    timeout: 15000,
    env: {
      ...process.env,
      HOME: home,
      CLAUDE_PLUGIN_ROOT: "",
      ISKRON_BRIDGE_AUTH_DIR: join(home, "auth"),
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_TOKEN: "",
    },
  });
  const row = JSON.parse(r.stdout).find(
    (v) => v.layer === "question.plugin" && v.file.endsWith("hooks/hooks.json"),
  );
  assert.ok(row, r.stdout + r.stderr);
  assert.equal(row.file, join(install, "hooks/hooks.json"));
  assert.equal(row.hole, false, r.stdout);
});

test("question audit never starts the plugin's adjacent bridge", () => {
  const dir = join(scratch, "adjacent-audit");
  const config = join(scratch, "adjacent-config");
  const plugins = join(config, "plugins");
  const marker = join(scratch, "adjacent-started");
  mkdirSync(dir);
  mkdirSync(plugins, { recursive: true });
  spawnSync("git", ["init", "-q", dir]);
  run(["prepare", "--dir", dir, "--graph", "r7", "--holon", "12", "--agent-role", "34", "--json"]);
  copyFileSync(process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN, join(plugins, "iskron.js"));
  writeFileSync(
    join(plugins, "iskron.mjs"),
    `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'started');`,
  );
  const result = run(["check-rituals", "--json", dir], { OPENCODE_CONFIG_DIR: config });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.doesNotMatch(result.stderr, /bridge not found|мост не найден/i);
  assert.equal(existsSync(marker), false, "auditing hooks must not start a colocated bridge");
});
