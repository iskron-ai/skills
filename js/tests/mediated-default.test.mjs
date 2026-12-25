// First contact across roles and skills (#15084, graph @nks/nks-dev).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ROLES } from "../delivery/roles.ts";
import { readCache, writeCache } from "../opencode/bridge-io.ts";
import { devOracleCapabilities } from "../shared/dev-oracle.ts";
import { touchesHiddenSkill } from "../shared/mediator-lifecycle.ts";

test("the operational roles start with mediators, without teaching raw calls", () => {
  for (const role of ROLES)
    for (const lang of ["ru", "en"]) {
      const body = role.body[lang];
      assert.match(body, /iskron_oracle/, role.name);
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
