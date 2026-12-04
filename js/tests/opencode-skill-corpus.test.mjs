// The satellite corpus is derived from skills/*/groups (graph @nks/nks-dev, #12115, #12121): a skill
// whose body makes a tool beyond graph,case a mandatory step lays `groups` beside its SKILL.md.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { CORPUS_MODULE, corpusModule, satelliteCorpus } from "../../scripts/skill-groups.mjs";
import { SATELLITE_SKILLS, SETTINGS_SKILLS } from "../delivery/index.ts";
import { REPO } from "./built.mjs";

const SKILLS = join(REPO, "skills");

test("every satellite corpus name is a skill of the set", () => {
  for (const s of SATELLITE_SKILLS)
    assert.ok(existsSync(join(SKILLS, s, "SKILL.md")), `no skill ${s}`);
});

test("the corpus module is the derivation of the groups files: architect in, minding, assistant and product-roadmap out, 16 skills", () => {
  assert.equal(readFileSync(join(REPO, CORPUS_MODULE), "utf8"), corpusModule(SKILLS));
  assert.deepEqual([...SATELLITE_SKILLS], satelliteCorpus(SKILLS));
  assert.ok(SATELLITE_SKILLS.includes("architect"), "architect's realm list is conditional");
  assert.equal(SATELLITE_SKILLS.length, 16);
  assert.deepEqual(
    [...SETTINGS_SKILLS],
    [
      "assistant",
      "chief-of-staff",
      "establish-mcp",
      "help",
      "iskronify",
      "minding",
      "onboarding",
      "product-roadmap",
      "vahta",
    ],
    "the subagents' denied skills — the groups files beyond graph,case",
  );
  for (const s of SETTINGS_SKILLS) assert.ok(!SATELLITE_SKILLS.includes(s), `${s} needs settings`);
});

test("removing a skill's groups file moves it into the corpus", (t) => {
  const copy = mkdtempSync(join(tmpdir(), "groups-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(SKILLS, copy, { recursive: true, filter: (p) => !p.includes("/scripts") });
  assert.ok(!satelliteCorpus(copy).includes("minding"));
  unlinkSync(join(copy, "minding", "groups"));
  assert.ok(satelliteCorpus(copy).includes("minding"), "no file — graph,case");
});
