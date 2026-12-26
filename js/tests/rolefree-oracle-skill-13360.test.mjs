// Роленезависимый скилл oracle без онтологических гнёзд, проводных кодов и шаблонов ответа (граф @nks/nks-dev, узел #13360).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ORACLE = join(ROOT, "skills", "oracle");
const BANNED_ONTOLOGY =
  "kriyā|φαινόμενον|物 ding|勢 sachverhalt|sachverhalt|名 sinn|理 bildung|行 vollzug|vollzug|法 grundsatz|grundsatz|vimarśa|virodha|badhita|vikalpa|kartā|svatantra|adhikarin|pratibimba|agantuka|holon ὅλον|变化 biànhuà".split(
    "|",
  );
const BANNED_WIRE_AND_FAULTS =
  "need_world_probe|need_independent_witness|need_neighbor_seam|need_owner_will|escalate_subagent|_meta|nothing was written|after K write(s)|402|харнес".split(
    "|",
  );

// The Oracle's answer has no prescribed form (#13307 v8, #13319 v9); retired crutches (#13003 v15).
const BANNED_ANSWER_FORMS = [
  /квитанци/i,
  /рубрик/i,
  /расписк/i,
  /шаблон/i,
  /маркер/i,
  /читай\s+в\s+ответе\s+\S+\s+(?:две|три|четыре|пять)\s+вещи/i,
];
const BANNED_CRUTCHES = [
  /сверь`?\s*≠\s*`?запиши/i,
  /1[–-]2\s+(?:связанн\S*\s+)?узл/i,
  /сузь\S*[\s\S]{0,40}до\s+одного\s+(?:конкретного\s+)?узла/i,
  /запрещ\S*[\s\S]{0,140}дело\s*`?№N/i,
];

function purityViolations(md) {
  const out = [];
  if (/(?:#|№)\d+/.test(md)) out.push("graph seq");
  if (/\b(?:git\s|worktree|pull\s+request|make\s+check)\b/i.test(md)) out.push("code/git binding");
  for (const term of [...BANNED_ONTOLOGY, ...BANNED_WIRE_AND_FAULTS])
    if (md.includes(term)) out.push(term);
  for (const re of [...BANNED_ANSWER_FORMS, ...BANNED_CRUTCHES])
    if (re.test(md)) out.push(String(re));
  return out;
}

const oracleTexts = () => [
  ["SKILL.md", readFileSync(join(ORACLE, "SKILL.md"), "utf8")],
  ...readdirSync(join(ORACLE, "references"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => [`references/${f}`, readFileSync(join(ORACLE, "references", f), "utf8")]),
];

test("#13360: the purity probe goes red on each planted item, green on the shipped oracle texts", () => {
  for (const [name, md] of oracleTexts()) assert.deepEqual(purityViolations(md), [], name);
  const md = readFileSync(join(ORACLE, "SKILL.md"), "utf8");
  for (const plant of [
    "\nЗапиши переход как kriyā.\n",
    "\nЗапиши положение дел (勢 sachverhalt).\n",
    "\nЧитай в ответе Оракула три вещи: картину, потолок и просьбу.\n",
    "\nОтвет Оракула приходит квитанцией «записано».\n",
    "\nОтвет идёт по шаблону из рубрик.\n",
    "\nСм. узел #4057.\n",
    "\nПри 402 не повторяй.\n",
    "\nДержи `сверь` ≠ `запиши`.\n",
    "\nПри поиске запрашивай 1–2 связанных узла одного контура.\n",
    "\nПри таймауте сузь запрос до одного узла.\n",
    "\nВ why запрещено упоминать `дело №N`.\n",
    "\nСигнал need_world_probe велит проверить мир.\n",
    "\nЗакоммить и сделай git push.\n",
  ]) {
    assert.notDeepEqual(purityViolations(md + plant), [], `probe must catch: ${plant.trim()}`);
  }
});

test("#13360: skills/oracle/SKILL.md keeps lifecycles, relays, the return loop and sequential calls", () => {
  const md = readFileSync(join(ORACLE, "SKILL.md"), "utf8");
  for (const re of [
    /сократическ/i,
    /стояни/i,
    /удержани\S*\s+внимани/i,
    /жизненн\S*\s+цикл/i,
    /эстафет/i,
    /вложенн/i,
    /следующий вызов `iskron_oracle` делай только после чтения всего предыдущего ответа/i,
    /читай\s+живой\s+ответ\s+целиком/i,
    /периферию/i,
    /учи\s+оракула/i,
    /возвращай\s+ответы\s+на\s+его\s+вопросы/i,
    /три\s+лица\s+речи/i,
    /эхо\s+слов\s+оракула\s+не\s+рождает\s+нового\s+подтверждения/i,
  ]) {
    assert.match(md, re);
  }
  for (const [, ref] of md.matchAll(/`(references\/[a-z-]+\.md)`/g)) {
    assert.ok(readdirSync(join(ORACLE, "references")).includes(ref.slice(11)), `missing ${ref}`);
  }
});
