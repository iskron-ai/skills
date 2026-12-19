// Взаимность и мера речи Оракула, сквозной цикл стояния в хуках и впуск шабды через Оракула
// (граф @nks/nks-dev, узлы #13360, #13307, #13363, #13364, #13365).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ORACLE_PROMPTS, ORACLE_SKILL_SLICES, ORACLE_WORDS } from "../delivery/index.ts";
import { createCompaction } from "../opencode/compaction.ts";
import { evaluateLifecycleHook } from "../shared/lifecycle-hook.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BANNED_ONTOLOGY =
  "kriyā|φαινόμενον|物 ding|勢 sachverhalt|sachverhalt|名 sinn|理 bildung|行 vollzug|vollzug|法 grundsatz|grundsatz|vimarśa|virodha|badhita|vikalpa|kartā|svatantra|adhikarin|pratibimba|agantuka|holon ὅλον|变化 biànhuà".split(
    "|",
  );

test("#13360 v3 & #13364: oracle skill encodes mirror-triad attentiveness & 3 persons, and references/intake.md models intake ontology-free", () => {
  const oracleMd = readFileSync(join(ROOT, "skills", "oracle", "SKILL.md"), "utf8");
  assert.match(oracleMd, /единственн\S*\s+глаз\S*\s+и\s+рук/i);
  assert.match(oracleMd, /живой\s+ответ\s+целиком/i);
  assert.match(oracleMd, /Возвращай\s+ответы\s+на\s+его\s+вопросы/);
  assert.match(
    oracleMd,
    /эхо\s+слов\s+Оракула|прежн\S*\s+ответ\S*\s+Оракула[\s\S]{0,90}не\s+рожда\S*\s+нов/i,
  );
  assert.match(oracleMd, /references\/intake\.md/);
  for (const lang of ["ru", "en"]) {
    assert.match(ORACLE_WORDS[lang].description(), /глаз\S*\s+и\s+рук|eyes\s+and\s+hands/i);
  }

  const intakeRefPath = join(ROOT, "skills", "oracle", "references", "intake.md");
  assert.equal(existsSync(intakeRefPath), true, "skills/oracle/references/intake.md must exist");
  const intakeMd = readFileSync(intakeRefPath, "utf8");
  assert.doesNotMatch(intakeMd, /(?:#|№)\d+/);
  for (const term of BANNED_ONTOLOGY) {
    assert.equal(intakeMd.includes(term), false, `references/intake.md must not leak "${term}"`);
  }
  for (const re of [
    /три\s+лица/i,
    /не\s+говори\s+человеку|монотонност/i,
    /присвоенн\S*\s+вол/i,
    /три\s+тихи\S*\s+подмен/i,
    /открыти\S*[\s\S]*подач\S*[\s\S]*закрыти/i,
    /\.canvas/,
    /глазами\s+слич/i,
  ]) {
    assert.match(intakeMd, re);
  }
});

test("#13307 v3 & #13365: internal Oracle prompts include intake micro-skill, proportional speech measure, and mirror-triad requests", () => {
  assert.ok(ORACLE_SKILL_SLICES.includes("intake"), "ORACLE_SKILL_SLICES must include intake");
  for (const lang of ["ru", "en"]) {
    assert.match(ORACLE_PROMPTS[lang].decisionModel(), /"intake"/);
    const slice = ORACLE_PROMPTS[lang].skillSlice("intake");
    assert.match(slice, /source_kind[=:]"shabda"/);
    assert.match(slice, /arose_from/);
    assert.match(slice, /slice:intake/);
    const canon = ORACLE_PROMPTS[lang].baseCanon("awareness", "record");
    assert.match(canon, /разност\S*\s+горизонтов|horizon\s+difference/i);
    assert.match(canon, /зеркальн\S*\s+триад|mirror\s+triad/i);
    assert.match(
      ORACLE_PROMPTS[lang].memoryHookFilter("user_word"),
      /мысл\S*\s+вслух|thoughts?\s+aloud/i,
    );
  }
});

test("#13363: narrow standing lifecycle hooks express memory-guard, merge, and OpenCode compaction through iskron_oracle without raw skill leaks", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "narrow-life-13363-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, ".git"));
  writeFileSync(
    join(dir, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );
  writeFileSync(
    join(dir, "AGENTS.md"),
    "# repo\n## Жизненный цикл сессии\n## Правила персистентности\n",
  );

  const guardRes = evaluateLifecycleHook({
    harness: "claude-code",
    event: "PreToolUse",
    cwd: dir,
    capabilities: "oracle,collab",
    tool_name: "Write",
    tool_input: { file_path: join(dir, ".claude", "projects", "p1", "memory", "MEMORY.md") },
  });
  assert.equal(guardRes.decision, "deny");
  assert.match(guardRes.reason ?? "", /iskron_oracle/);
  assert.doesNotMatch(guardRes.reason ?? "", /\bminding\b/i);

  const mergeRes = evaluateLifecycleHook({
    harness: "claude-code",
    event: "PostToolUse",
    cwd: dir,
    capabilities: "oracle,collab",
    tool_name: "Bash",
    shell_calls: [
      {
        command: "gh pr merge 42 --squash",
        output: "✓ Squashed and merged pull request #42",
        exit: 0,
      },
    ],
  });
  const mergeMsg = (mergeRes.messages ?? []).join("\n");
  assert.match(mergeMsg, /мерж|merge/i);
  assert.match(mergeMsg, /iskron_oracle/);
  assert.doesNotMatch(mergeMsg, /\b(?:weaving|reconcile|inquiry)\b/i);

  const c = createCompaction({
    placeOf: () => ({ realm: "@nks/nks-dev", karta: "931", name: "16-m3.skills" }),
    closed: () => false,
    slice: () => Promise.resolve("rules"),
    say: () => {},
    capsOf: () => "oracle,collab",
  });
  const keepReq = { sessionID: "s1", system: [] };
  c.instruct(keepReq);
  assert.match(keepReq.system[0]?.text ?? "", /oracle/);
  assert.doesNotMatch(keepReq.system[0]?.text ?? "", /загрузить iskron|reread the door/i);

  const backReq = { sessionID: "s1", system: [] };
  await c.tell(backReq);
  assert.match(backReq.system[0]?.text ?? "", /iskron_oracle/);
  assert.doesNotMatch(backReq.system[0]?.text ?? "", /\brecall\b/);
});
