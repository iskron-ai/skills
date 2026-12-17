// Защита Оракула от таймаутов и раздувания схем (#365), ложной атрибуции слова человека (#362),
// утечки онтологических меток, верхние справки inquiry/design и эпистемический sitrep Секретаря (граф @nks/nks-dev: #13307, #13360, #13365).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { guardOracleToolCall } from "../bridge/oracle-guards.ts";
import { candidatesForTier } from "../bridge/oracle-router.ts";
import { buildCompactOracleTools, isReadOnlyDraftInquiry } from "../bridge/oracle-schemas.ts";
import { ORACLE_PROMPTS, sanitizeMediatorProse, SECRETARY_PROMPTS } from "../delivery/index.ts";
import { newScope, runIn } from "../shared/scope.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BANNED_ONTOLOGY =
  "kriyā|φαινόμενον|物 ding|勢 sachverhalt|sachverhalt|名 sinn|理 bildung|行 vollzug|vollzug|法 grundsatz|grundsatz|vimarśa|virodha|badhita|vikalpa|kartā|svatantra|adhikarin|pratibimba|agantuka|holon ὅλον|变化 biànhuà".split(
    "|",
  );
const BANNED_WIRE =
  "need_world_probe|need_independent_witness|need_neighbor_seam|need_owner_will|escalate_subagent|_meta|nothing was written|after K write(s)|402|харнес".split(
    "|",
  );

test("#365: compact inner Oracle tool schemas stay under 9 KB and steer multi-node writes through atomic iskron_batch", () => {
  const sampleSchemas = new Map([
    [
      "iskron_orient",
      {
        name: "iskron_orient",
        description: "orient",
        inputSchema: {
          type: "object",
          properties: {
            realm: { type: "string" },
            focus: { type: "string" },
            lens: { type: "string" },
            unused1: { type: "string" },
          },
        },
      },
    ],
    [
      "iskron_look",
      {
        name: "iskron_look",
        description: "look",
        inputSchema: {
          type: "object",
          properties: { realm: { type: "string" }, node_id: { type: "string" } },
        },
      },
    ],
    [
      "iskron_search",
      {
        name: "iskron_search",
        description: "search",
        inputSchema: {
          type: "object",
          properties: {
            realm: { type: "string" },
            q: { type: "string" },
            node_type: { type: "string" },
          },
        },
      },
    ],
    [
      "iskron_semantic_search",
      {
        name: "iskron_semantic_search",
        description: "sem",
        inputSchema: {
          type: "object",
          properties: { realm: { type: "string" }, q: { type: "string" } },
        },
      },
    ],
    [
      "iskron_history",
      {
        name: "iskron_history",
        description: "hist",
        inputSchema: {
          type: "object",
          properties: { realm: { type: "string" }, action: { type: "string" } },
        },
      },
    ],
    [
      "iskron_add_phenomenon",
      {
        name: "iskron_add_phenomenon",
        description: "add",
        inputSchema: { type: "object", properties: { realm: { type: "string" } } },
      },
    ],
    [
      "iskron_add_kriya",
      {
        name: "iskron_add_kriya",
        description: "add",
        inputSchema: { type: "object", properties: { realm: { type: "string" } } },
      },
    ],
    [
      "iskron_batch",
      {
        name: "iskron_batch",
        description: "batch",
        inputSchema: {
          type: "object",
          properties: {
            realm: { type: "string" },
            operations: { type: "array" },
            reasoning: { type: "string" },
          },
        },
      },
    ],
    [
      "iskron_update",
      {
        name: "iskron_update",
        description: "upd",
        inputSchema: {
          type: "object",
          properties: {
            realm: { type: "string" },
            node_id: { type: "string" },
            basis_version: { type: "integer" },
          },
        },
      },
    ],
  ]);

  const writeTools = buildCompactOracleTools(sampleSchemas, true);
  const writeNames = writeTools.map((t) => t.function.name);
  assert.equal(writeNames.includes("iskron_batch"), true);
  assert.equal(writeNames.includes("iskron_add_phenomenon"), false);
  assert.equal(writeNames.includes("iskron_add_kriya"), false);
  assert.ok(
    JSON.stringify(writeTools).length < 9000,
    `expected compact write tools < 9000 bytes, got ${JSON.stringify(writeTools).length}`,
  );

  const readTools = buildCompactOracleTools(sampleSchemas, false);
  const readNames = readTools.map((t) => t.function.name);
  assert.equal(readNames.includes("iskron_batch"), false);
  assert.equal(readNames.includes("iskron_update"), false);
  assert.equal(
    isReadOnlyDraftInquiry(
      "Нужно подготовить впуск письма (ещё НЕ записывая узлы окончательно, сначала сверить расхождение и показать набросок)",
      "Сверить сложный внешний рассказ прежде чем класть структуру в память",
    ),
    true,
  );
  assert.equal(
    isReadOnlyDraftInquiry(
      "Сверил набросок по оригиналу письма: вплети эту выверенную структуру в память",
      "Завершить впуск внешнего источника",
    ),
    false,
  );
});

test("#365: candidatesForTier puts noreason classifier first on decision and deepseek/glm flash ahead of slow reasoning qwen3.7-flash on craft", () => {
  const catalog = new Set([
    "deepseek-v4.1-flash",
    "qwen3.7-flash",
    "qwen4-35b-a3b-noreason",
    "glm-5.3-flash",
  ]);
  const sc = newScope(
    "tier-365",
    { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
    () => true,
  );
  const dec = runIn(sc, () => candidatesForTier("decision", catalog));
  assert.equal(dec[0], "qwen4-35b-a3b-noreason");
  assert.equal(dec.at(-1), "qwen3.7-flash");

  const craft = runIn(sc, () => candidatesForTier("craft", catalog));
  assert.equal(craft[0], "deepseek-v4.1-flash");
  assert.equal(craft[1], "glm-5.3-flash");
  assert.equal(craft.at(-1), "qwen3.7-flash");
});

test("#362: guardOracleToolCall blocks unverified speaker attribution in reasoning when session key owner differs", () => {
  const wrongSpeaker = guardOracleToolCall(
    "iskron_batch",
    {
      realm: "@nks/nks-dev",
      reasoning: "Утверждено по слову @aleksei в текущей сессии без ссылки на запись",
      operations: [
        {
          action: "update_node",
          params: { node_id: "#42", basis_version: 1, volitive_mode: "adhimoksha" },
        },
      ],
    },
    "record",
    "слово человека в чате сессии",
    { present: true, sawExec: false, hasUserTurn: true },
    "tool",
    { actorTier: "root", authenticatedUser: "@alari" },
  );
  assert.ok(
    wrongSpeaker && /@alari/.test(wrongSpeaker),
    `expected speaker mismatch guard, got: ${wrongSpeaker}`,
  );

  const rightSpeaker = guardOracleToolCall(
    "iskron_batch",
    {
      realm: "@nks/nks-dev",
      reasoning: "Утверждено по слову @alari в текущей сессии",
      operations: [
        {
          action: "update_node",
          params: { node_id: "#42", basis_version: 1, volitive_mode: "adhimoksha" },
        },
      ],
    },
    "record",
    "слово человека в чате сессии",
    { present: true, sawExec: false, hasUserTurn: true },
    "tool",
    { actorTier: "root", authenticatedUser: "@alari" },
  );
  assert.equal(rightSpeaker, null);

  const citedRecord = guardOracleToolCall(
    "iskron_batch",
    {
      realm: "@nks/nks-dev",
      reasoning: "По слову @aleksei, записанному в деле №6594 [12]",
      operations: [
        {
          action: "update_node",
          params: { node_id: "#42", basis_version: 1, volitive_mode: "adhimoksha" },
        },
      ],
    },
    "record",
    "пересланное решение из дела №6594",
    { present: true, sawExec: false, hasUserTurn: true },
    "tool",
    { actorTier: "root", authenticatedUser: "@alari" },
  );
  assert.equal(citedRecord, null);
});

test("sanitizeMediatorProse strips leaked CJK+ontology compound tags while keeping domain prose intact", () => {
  const dirty =
    "Источник: 物 ding (письмо поставщика). Положение: 勢 sachverhalt в работе, роль 主 svatantra примет решение.";
  const clean = sanitizeMediatorProse(dirty, true);
  assert.doesNotMatch(clean, /物\s*ding|勢\s*sachverhalt|主\s*svatantra/);
  assert.match(clean, /письмо поставщика/);
});

test("inquiry.md, design.md, collab/SKILL.md, and mediator slices carry role-free inquiry/design and epistemic sitrep micro-assembly", () => {
  for (const rel of ["skills/oracle/references/inquiry.md", "skills/oracle/references/design.md"]) {
    const md = readFileSync(join(ROOT, rel), "utf8");
    assert.doesNotMatch(md, /(?:#|№)\d+/);
    assert.doesNotMatch(md, /\b(?:git\s|worktree|pull\s+request|make\s+check)\b/i);
    for (const term of [...BANNED_ONTOLOGY, ...BANNED_WIRE]) {
      assert.equal(md.includes(term), false, `${rel} must not leak "${term}"`);
    }
  }
  const inquiryMd = readFileSync(
    join(ROOT, "skills", "oracle", "references", "inquiry.md"),
    "utf8",
  );
  assert.match(inquiryMd, /четыр\S*\s+род/i);
  assert.match(inquiryMd, /оспариван|возражен/i);

  const designMd = readFileSync(join(ROOT, "skills", "oracle", "references", "design.md"), "utf8");
  assert.match(designMd, /справа\s+налево|от\s+получател/i);
  assert.match(designMd, /положительн\S*\s+образ|отрицательн\S*\s+образ/i);

  const collabMd = readFileSync(join(ROOT, "skills", "collab", "SKILL.md"), "utf8");
  assert.match(collabMd, /малая\s+сборка|сборк\S*\s+при\s+закрытии/i);
  assert.match(collabMd, /iskron_oracle/);
  assert.match(SECRETARY_PROMPTS.ru.system(true, true), /трипути|мал\S*\s+сборк/i);
  assert.match(ORACLE_PROMPTS.ru.skillSlice("inquiry"), /четыр|рефакторинг|маршрут/i);
});
