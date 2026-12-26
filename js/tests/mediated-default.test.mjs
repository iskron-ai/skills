// First contact across roles and skills (#15084, graph @nks/nks-dev).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ROLES } from "../delivery/roles.ts";
import { readCache, writeCache } from "../opencode/bridge-io.ts";
import { devOracleCapabilities, setDevOracleMode } from "../shared/dev-oracle.ts";
import { evaluateLifecycleHook } from "../shared/lifecycle-hook.ts";
import { touchesHiddenSkill } from "../shared/mediator-lifecycle.ts";

test("first bound start and compact teach both mediators before the account cache exists", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "first-mixed-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: @test/demo\nholon: 42\nagent_role: 7\n");
  for (const harness of ["claude-code", "codex", "antigravity"]) {
    const word = (source, capabilities) =>
      evaluateLifecycleHook(
        { cwd, harness, event: "SessionStart", source, session_id: harness, capabilities },
        { authDir: cwd },
      ).messages?.join("\n") ?? "";
    assert.match(word("startup"), /oracle.*work.*collab/);
    const text = word("compact");
    assert.match(text, /iskron_oracle/);
    assert.match(text, /iskron_collab/);
    assert.doesNotMatch(word("startup", "raw"), /iskron_oracle/);
    assert.doesNotMatch(word("compact"), /iskron_oracle/);
  }
});

for (const mode of ["folder", "global", "classic"]) {
  test(`bound hooks respect explicit off on fresh sessions (${mode})`, (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "bound-off-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, ".iskron.yaml"), "graph: @test/demo\nholon: 42\nagent_role: 7\n");
    if (mode === "classic") {
      writeFileSync(join(cwd, "server-flow-mode.json"), JSON.stringify({ flow_mode: mode }));
      const { messages } = evaluateLifecycleHook(
        { cwd, harness: "claude-code", event: "SessionStart", source: "compact", session_id: mode },
        { authDir: cwd },
      );
      assert.match(messages?.join("\n") ?? "", /iskron_oracle/);
      assert.match(messages?.join("\n") ?? "", /iskron_collab/);
    }
    setDevOracleMode("off", { dir: cwd, authDir: cwd, global: mode === "global" });
    for (const source of ["startup", "compact"]) {
      const { messages } = evaluateLifecycleHook(
        { cwd, harness: "claude-code", event: "SessionStart", source, session_id: source },
        { authDir: cwd },
      );
      assert.doesNotMatch(messages?.join("\n") ?? "", /iskron_oracle|iskron_collab/);
    }
  });
}

test("the operational roles start with mediators, without teaching raw calls", () => {
  for (const role of ROLES)
    for (const lang of ["ru", "en"]) {
      const body = role.body[lang];
      assert.match(body, /iskron_oracle/, role.name);
      assert.match(body, /iskron\/references\/direct\.md/, role.name);
      if (["reader", "recaller"].includes(role.name)) assert.doesNotMatch(body, /slice:companion/);
      if (role.name === "reviewer") assert.match(body, /graph-gap/);
      if (!["reader", "recaller", "oracle-architect"].includes(role.name))
        assert.match(body, /iskron_collab/, role.name);
      assert.doesNotMatch(
        body,
        /iskron_(?:orient|look|search|case|channel)\b|cases\.md|\b(?:holons?|kriyas?|open_room|parent_room)\b/,
        role.name,
      );
    }
});

test("primary workflows load the reserve only on failure", () => {
  for (const name of "iskron architect design integrity inquiry assembly intake weaving reconcile chief-of-staff vahta minding rules feedback verifier reality-audit".split(
    " ",
  )) {
    const file = (path) =>
      readFileSync(new URL("../../skills/" + name + "/" + path, import.meta.url), "utf8");
    const main = file("SKILL.md");
    assert.equal(touchesHiddenSkill("Skill", { skill: name }, false), false, name);
    assert.match(main, /references\/direct\.md/, name);
    assert.doesNotMatch(main, /iskron_(?:orient|look|search|case|channel|add_\w+)\b/, name);
    assert.ok(file("references/direct.md").length > 500, name);
  }
});

test("mediator skills contain only the trigger and the reserve location", () => {
  for (const name of ["oracle", "collab", "work", "chief-of-staff"]) {
    const body = readFileSync(
      new URL("../../skills/" + name + "/SKILL.md", import.meta.url),
      "utf8",
    );
    assert.match(body, /direct\.md/);
    assert.doesNotMatch(
      body,
      /iskron_(?:orient|look|case|channel)\b|cases\.md|\b(?:kalpita|kriyas?|open_room|parent_room)\b/,
    );
  }
});

test("old catalogs and account mediation do not hide the reserve", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "mixed-"));
  const old = process.env.ISKRON_BRIDGE_AUTH_DIR;
  t.after(() => {
    if (old === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  writeFileSync(
    join(dir, "opencode-tools.json"),
    JSON.stringify({ asked_at: 99, tools: [{ name: "iskron_look" }] }),
  );
  assert.equal(readCache(), null);
  writeCache([{ name: "iskron_oracle" }], 1);
  assert.equal(readCache(), null);
  const tools = ["look", "case", "oracle", "collab"].map((name) => ({ name: "iskron_" + name }));
  writeCache(tools, 2);
  assert.deepEqual(readCache(), tools);
  writeFileSync(join(dir, "server-flow-mode.json"), JSON.stringify({ flow_mode: "mediated" }));
  assert.equal(devOracleCapabilities(dir, dir), "graph,case,settings,oracle,collab");
});
