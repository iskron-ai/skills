import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fixture, refreshSkills, skillsAttr, skillsRoot } from "./skillrefresh-kit.mjs";

test("a git installation without a version marker reads its own plugin manifest", async () => {
  await fixture(async ({ dir, root }) => {
    writeFileSync(join(root, "establish-mcp", "scripts", "iskron.mjs"), "// git bridge");
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, ".claude-plugin"));
    writeFileSync(
      join(dir, ".claude-plugin", "plugin.json"),
      JSON.stringify({ version: "8.24.0" }),
    );
    assert.equal(skillsAttr().version, "8.24.0");
    writeFileSync(join(root, "establish-mcp", "scripts", "iskron.mjs"), 'const VERSION = "7.9.0";');
    assert.equal(skillsAttr().version, "7.9.0", "the installed bridge marker wins");
    writeFileSync(join(root, "establish-mcp", "scripts", "iskron.mjs"), "// git bridge");
    writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "bad" }));
    assert.equal(skillsAttr().version, "unknown");
  });
});

test("plugin refresh is explicitly excluded, not an old-version disk watcher", async () => {
  await fixture(async ({ dir, root, scope, calls }) => {
    scope.origin.env.CLAUDE_PLUGIN_ROOT = dir;
    writeFileSync(join(root, "establish-mcp", "SKILL.md"), "after");
    await refreshSkills();
    assert.equal(calls.length, 0);
  });
});

test("removed plugin root cannot switch to a flat set and reports the missing root", async () => {
  await fixture(async ({ dir, root, scope }) => {
    scope.origin.env.CLAUDE_PLUGIN_ROOT = dir;
    skillsAttr();
    const logs = [];
    scope.log = (line) => logs.push(line);
    rmSync(root, { recursive: true });
    assert.equal(skillsRoot(), null);
    assert.equal(skillsAttr().version, "unknown");
    assert.ok(logs.some((line) => /skills.*missing|missing.*skills/.test(line)));
  });
});
