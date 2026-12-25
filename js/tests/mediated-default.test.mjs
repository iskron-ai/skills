// First contact across roles and skills (#15084, graph @nks/nks-dev).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ROLES } from "../delivery/roles.ts";
import { touchesHiddenSkill } from "../shared/mediator-lifecycle.ts";

test("the operational roles start with mediators, without teaching raw calls", () => {
  for (const role of ROLES)
    for (const lang of ["ru", "en"]) {
      const body = role.body[lang];
      assert.match(body, /iskron_oracle/, role.name);
      if (!["reader", "recaller", "oracle-architect"].includes(role.name))
        assert.match(body, /iskron_collab/, role.name);
      assert.doesNotMatch(body, /iskron_(?:orient|look|search|case|channel)\b/, role.name);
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
