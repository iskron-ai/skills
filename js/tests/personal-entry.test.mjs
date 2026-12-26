// Text contract, not an API or model run (graph @nks/nks-dev, node #8200).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO } from "./built.mjs";

const root = process.env.MINDING_ENTRY_ROOT || REPO;
const files = {
  mind: "skills/minding/references/direct.md",
  reference: "skills/minding/references/personal-realm.md",
  onboarding: "skills/onboarding/SKILL.md",
  door: "skills/iskron/references/direct.md",
  start: "skills/iskron/references/start.md",
};
const texts = Object.fromEntries(
  Object.entries(files).map(([key, path]) => [key, readFileSync(join(root, path), "utf8")]),
);
// Every folder path converges on step 4; earlier steps are skipped by a bound folder.
files.folderFinal = "skills/onboarding/references/folder.md";
texts.folderFinal = readFileSync(join(root, files.folderFinal), "utf8").split("\n## 4. ")[1] ?? "";
const cases = [
  ["personal mind is always addressed as mind", "mind", 'пиши `realm="mind"` во всех вызовах'],
  [
    "mind is read only when the own graph is established",
    "mind",
    "Читать и писать `mind` — только когда свой граф установлен",
  ],
  // Risk #8661 (graph @nks/nks-dev): without an own graph the short name may resolve to a foreign one.
  [
    "the door requires the start reference before completion",
    "door",
    "Теперь открой `references/start.md` целиком и исполни",
  ],
  ["the start slice reads mind only after readiness", "start", "`mind` не читай и не заводи"],
  [
    "a missing own graph is created at the start, not skipped",
    "start",
    "заведи его сразу, без вопроса",
  ],
  ["no handle, no constructed address", "onboarding", "Адрес личного графа — всегда `mind`"],
  [
    "refusal is not absence",
    "mind",
    "Отказ доступа, транспорта или неоднозначная ошибка не подтверждают отсутствие",
  ],
  ["missing role is not missing realm", "reference", "нехватка карт означает существующий граф"],
  [
    "repeat create rereads after conflict",
    "reference",
    "Конфликт 409, таймаут или неизвестный исход → перечитай readiness прежде повторения",
  ],
  [
    "repeat role provisioning reuses",
    "reference",
    "прочти и переиспользуй подходящую, не заводи вторую",
  ],
  [
    "no persistent locator",
    "mind",
    "не читай, не записывай и не сохраняй специальные properties/attrs профиля, узлов или графов, конфиг, агентскую память либо перенаправляющий узел",
  ],
  [
    "no progress marker",
    "onboarding",
    "Признаки прохождения не читаются и не записываются в свойства и атрибуты",
  ],
  [
    "structural facts need no receipt",
    "onboarding",
    "Структурному признаку достаточно существования предмета с нужной принадлежностью или связью: отдельная квитанция поверх этого не нужна",
  ],
  [
    "another member cannot confer progress",
    "onboarding",
    "чужая роль или квитанция не засчитываются текущему человеку",
  ],
  // Owner's rule, lost once in a rewrite (graph @nks/nks-dev, nodes #15131 and #9313).
  [
    "a prepared unbound role with the person's name is bound silently",
    "onboarding",
    "Совпадения имени для этого достаточно",
  ],
  [
    "agent roles are never offered as prepared",
    "onboarding",
    "роли агентов не бери даже при совпадении имени",
  ],
  [
    "without a prepared role one is created by name",
    "onboarding",
    "подходящей нет — сразу заведи одну роль `svatantra` по имени человека",
  ],
  [
    "an already bound folder ensures the person's role too",
    "folderFinal",
    "обеспечь её без вопроса по правилу «Роль человека»",
  ],
  [
    "persona is not a progress predicate",
    "onboarding",
    "Действующая роль ассистента в сессии не входит в признаки прохождения онбординга",
  ],
  [
    "operational persona is preserved",
    "reference",
    "`persona=companion` различает действующую роль для приёма и цикла ассистента",
  ],
  [
    "cleanup requires provenance",
    "reference",
    "история создания которой доказывает служебный локатор или маркер прогресса",
  ],
];

function checkClause(text, key, clause) {
  assert.ok(text.includes(clause), `${files[key]}: ${clause}`);
}

// Negative control: MINDING_ENTRY_ROOT on old copies of the sources (REALITY.md).
for (const [name, key, clause] of cases) {
  test(`personal entry text: ${name}`, () => {
    checkClause(texts[key], key, clause);
  });
}

const stale = /@<?handle>?\/mind|\*\*стаб на|\b(?:features\.)?items\[key=personal_mind\]/;
function checkRecipes(text, key) {
  assert.doesNotMatch(text, stale, key);
}
test("sources carry no constructed address, redirect recipe or assumed envelope", () => {
  for (const [key, text] of Object.entries(texts)) checkRecipes(text, key);
});
test("negative controls reject the old address and redirect recipe", () => {
  checkRecipes(texts.mind, "mind");
  for (const recipe of [
    'realm="@<handle>/mind"',
    "оставь **стаб на личном адресе",
    "features.items[key=personal_mind]",
  ])
    assert.throws(() => checkRecipes(texts.mind + recipe, "mind"), { code: "ERR_ASSERTION" });
});
