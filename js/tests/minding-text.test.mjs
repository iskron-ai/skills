// Text-contract checks, not an LLM simulation (graph r5, #2109, #2115–2119, #7707).
// Synthetic contrasts name why an anchor matters; no personal graph is read.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { clauses } from "./minding-clauses.mjs";
import { mutants } from "./minding-mutants.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const paths = {
  main: "skills/minding/SKILL.md",
  mind: "skills/minding/references/direct.md",
  personal: "skills/minding/references/personal-realm.md",
  door: "skills/iskron/references/direct.md",
  phrases: "skills/iskron/references/phrasebook.md",
  align: "skills/onboarding/SKILL.md",
  template: "skills/iskron/references/repo-setup.md",
  agents: "AGENTS.md",
};
const texts = Object.fromEntries(
  Object.entries(paths).map(([name, path]) => [
    name,
    process.env.MINDING_TEXT_REF
      ? execFileSync("git", ["show", `${process.env.MINDING_TEXT_REF}:${path}`], {
          cwd: root,
          encoding: "utf8",
        })
      : readFileSync(new URL(path, `file://${root}`), "utf8"),
  ]),
);

function checkClause(text, pattern, label) {
  assert.match(text, pattern, label);
}

for (const [label, file, pattern] of clauses) {
  test(`delivered text: ${label}`, () => {
    checkClause(texts[file], pattern, label);
  });
}

test("independent mutations of real instructions are rejected", () => {
  for (const [file, before, after] of mutants) {
    const changed = texts[file].replaceAll(before, after);
    assert.notEqual(changed, texts[file], `mutation was applied: ${before}`);
    const candidate = { ...texts, [file]: changed };
    assert.throws(
      () => {
        for (const [label, source, pattern] of clauses)
          checkClause(candidate[source], pattern, label);
      },
      assert.AssertionError,
      `reject changed condition: ${before}`,
    );
  }
});

const oldBlankets = [
  /влияющее на процесс и результат(?: разработки)?\s*—\s*(?:это )?(?:`?AGENTS\.md|сюда|этот файл)/iu,
  /промах\s*—\s*это ответ/iu,
  /этого в памяти нет/iu,
  /«всегда показывай план»[^\n]+влияет на процесс разработки: AGENTS\.md/iu,
];
function rejectBlankets(text) {
  for (const pattern of oldBlankets) assert.doesNotMatch(text, pattern);
}

test("all delivery routes reject old blanket formulas", () => {
  for (const text of Object.values(texts)) rejectBlankets(text);
  for (const old of [
    "влияющее на процесс и результат разработки — AGENTS.md репо",
    "промах — это ответ: этого в памяти нет",
  ]) {
    assert.throws(() => rejectBlankets(`${texts.mind}\n${old}`), assert.AssertionError);
  }
});

test("injected and bootstrap routes retain personal/project distinction", () => {
  assert.match(texts.align, /Личн[а-я]+/u);
  assert.match(texts.align, /даже на тему разработки/u);
  assert.match(texts.align, /полномочи/u);
  // AGENTS.md carries no rule about personal memory: where the personal lives and when
  // it is read is the door's (graph @nks/nks-dev, node #8589).
  for (const key of ["template", "agents"]) {
    assert.match(texts[key], /Собственное пользователя сюда не пишется[^\n]+дверь `iskron`/u);
    assert.match(texts[key], /полномочи/u);
    assert.doesNotMatch(
      texts[key],
      /личный mind|Кросс-проектная память|чисто проектная работа|по \*\*minding\*\*/u,
    );
  }
  assert.match(texts.phrases, /личное рабочее предпочтение[^\n]+правило проекта/u);
});

test("minding description keeps recall triggers inside the delivery limit", () => {
  const description = texts.main.split("\n").find((line) => line.startsWith("description:"));
  for (const trigger of [
    "вспомни",
    "что ты знаешь обо мне",
    "как в прошлый раз",
    "что на мне",
    "заведи мне память",
    "do you remember",
    "машины",
    "сроки",
    "люди",
    "Серверы, долги и факты проектов",
  ]) {
    assert.ok(description.includes(trigger), trigger);
  }
  assert.ok(Buffer.byteLength(description) < 900);
});
