// The verifier takes its ways of checking from the graph (graph @nks/nks-dev, node #14539): the role
// file and the skill name the same mark, stage and reach, and the folder's REALITY.md is read after it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ROLES } from "../delivery/roles.ts";
import { STAGES } from "../delivery/stages.ts";

const skill = (name) =>
  readFileSync(new URL(`../../skills/${name}/SKILL.md`, import.meta.url), "utf8");
const role = (name) => ROLES.find((r) => r.name === name);

test("the verifier's role reads the ways of stage verify, parts of the holon included", () => {
  for (const lang of ["ru", "en"]) {
    const body = role("verifier").body[lang];
    assert.match(body, /\*\*verifier\*\*/, `${lang}: the skill is named`);
    assert.match(body, /slice="agents"/);
    assert.match(body, /stage="verify"/);
    assert.match(body, /slice="reality"/, `${lang}: the former mark until the nodes are re-marked`);
    // A holon's ways often live in its parts: its own nodes alone gave none of #1506's 34.
    assert.doesNotMatch(body, /transitive=false/);
    // The folder's file is the second source: a human's REALITY.md must not go unread.
    assert.ok(body.indexOf("REALITY.md") > body.indexOf('stage="verify"'), `${lang}: graph first`);
  }
});

test("the skills name the delivery's closed list of stages and no other", () => {
  const rows = [...skill("rules").matchAll(/^\| `([a-z]+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(rows, [...STAGES]);
  assert.match(skill("verifier"), /slice:agents;stage:verify/);
  assert.match(skill("verifier"), /slice:reality/);
  assert.match(skill("verifier"), /REALITY\.md/);
});
