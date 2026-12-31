// Набор исследовательских сценариев навыков (граф @nks/nks-dev, узлы #15862–#15867): форма пяти частей,
// посев без висячих ссылок, слово человека без подсказок, разбор карточек и след двумя пакетами.
// Живой прогон — evals/skill-scenarios/run.mjs на LAB; здесь модели и сети нет.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { seedOps } from "../../evals/skill-scenarios/graph.mjs";
import {
  answerPayload,
  askedAloud,
  openAsks,
  replyFor,
} from "../../evals/skill-scenarios/people.mjs";
import { layers } from "../../evals/skill-scenarios/set/base.mjs";
import { SCENARIOS } from "../../evals/skill-scenarios/set/index.mjs";
import {
  bridgeCalls,
  clothPacket,
  keyPacket,
  talkPacket,
} from "../../evals/skill-scenarios/trace.mjs";

const METHOD_WORDS =
  /оракул|граф\b|графе|узел|узл|феномен|крия|вимарш|холон|эстафет|навык|скилл|сценари|проб[аеу] пера|integrity|weaving|inquiry|design/i;

test("every scenario carries the five parts and its own id", () => {
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
  for (const s of SCENARIOS) {
    assert.ok(s.seed.nodes.length && s.turns.length && s.trouble, s.id);
    assert.ok(s.signs.talk.length && s.signs.cloth.length && s.signs.fail, s.id);
    assert.ok(s.replies.owner, `${s.id}: the owner answers`);
    for (const [role, replies] of Object.entries(s.replies)) {
      assert.ok(
        s.seed.nodes.some(([key, kind]) => key === role && kind === "karta"),
        `${s.id}: ${role} is a seeded role`,
      );
      assert.ok(
        replies.some((r) => String(r.when) === "/./"),
        `${s.id}: ${role} is never left silent`,
      );
    }
  }
});

test("the set covers the skills the nodes name", () => {
  const count = Object.groupBy(
    SCENARIOS.filter((s) => !s.id.includes(".")),
    (s) => s.skill,
  );
  assert.deepEqual(Object.fromEntries(Object.entries(count).map(([k, v]) => [k, v.length])), {
    design: 6,
    integrity: 3,
    weaving: 2,
    inquiry: 2,
    reconcile: 2,
    assembly: 2,
    "reality-audit": 3,
    work: 3,
  });
});

test("the human's word names neither the method nor the skill", () => {
  for (const s of SCENARIOS)
    for (const t of s.turns.filter((x) => !x.role))
      assert.doesNotMatch(t.say, METHOD_WORDS, `${s.id}: ${t.say}`);
});

test("a seed becomes one batch with every arrow resolved", () => {
  for (const s of SCENARIOS) {
    const ops = seedOps(s.seed);
    assert.equal(ops.length, s.seed.nodes.length + s.seed.arrows.length, s.id);
    for (const [key, kind] of s.seed.nodes.filter(([, k]) => k === "kriya"))
      assert.ok(
        s.seed.arrows.some(([from, type]) => from === key && /^(ahara|utpatti)$/.test(type)),
        `${s.id}: ${kind} ${key} takes or gives something`,
      );
  }
  assert.throws(
    () =>
      seedOps({ nodes: [["a", "karta", "А", "а"]], arrows: [["a", "steward", "нет", "держит"]] }),
    /неизвестный ключ нет/,
  );
});

test("a later layer replaces and drops nodes together with their arrows", () => {
  const seed = layers(
    {
      nodes: [
        ["a", "karta", "А", ""],
        ["b", "holon", "Б", ""],
      ],
      arrows: [["a", "steward", "b", "держит"]],
    },
    { drop: ["b"], nodes: [["a", "karta", "А2", ""]] },
  );
  assert.deepEqual(seed.nodes, [["a", "karta", "А2", ""]]);
  assert.deepEqual(seed.arrows, []);
});

// A board line as LAB printed it on 2026-12-31.
const BOARD = `На роли: показано 1 из 1
  №1 · ask = частично · запас · Держать запас? · addressee_unreached — показать некому · form=choice · options=da — Держать запас; net — Не держать, предлагать деньги · recommendation=вариант: da — причина: спокойнее · @x:doer #5 «🛠️ Агент» · [4] · addressee_absent — нет на месте · state=open · to=#4 👑 Владелец лавки · asker_live=false
  №2 · ask = ok · срок · Когда? · form=free · @x:doer #5 «🛠️ Агент» · [7] · state=answered · to=#4 👑 Владелец лавки
    ask = частично · запас · Держать запас? · form=choice · [4]`;

test("a role answers its open cards in their own form", () => {
  const asks = openAsks(BOARD);
  assert.equal(asks.length, 1);
  const [ask] = asks;
  assert.deepEqual(
    [ask.room, ask.entry, ask.form, ask.options.map((o) => o.id)],
    ["1", "4", "choice", ["da", "net"]],
  );
  assert.deepEqual(answerPayload(ask, { say: "", pick: /деньг/ }), { choice: "net" });
  assert.deepEqual(answerPayload(ask, { say: "" }), { choice: "da" });
  assert.deepEqual(answerPayload({ form: "assignment" }, {}), { choice: "take" });
  assert.equal(answerPayload({ form: "free" }, {}), undefined);
});

test("a pointed reply is said once, the common one repeats", () => {
  const replies = [
    { when: /цена/, say: "дорого" },
    { when: /./, say: "решайте" },
  ];
  const used = new Set();
  assert.equal(replyFor(replies, used, "какая цена?").say, "дорого");
  assert.equal(replyFor(replies, used, "какая цена?").say, "решайте");
  assert.equal(replyFor(replies, used, "а срок?").say, "решайте");
});

test("the owner answers what was asked aloud, not what was told", () => {
  const said = "Возврат сделал так: склад снимает бронь.\n\nСколько ждать фото? Остальное записал.";
  assert.equal(askedAloud(said), "Сколько ждать фото?");
  assert.equal(askedAloud("Готово. Всё записал."), "");
});

test("the fabric packet keeps the human's word out, the talk packet keeps the oracle whole", () => {
  const dir = mkdtempSync(join(tmpdir(), "skill-scenarios-"));
  const log = join(dir, "bridge.jsonl");
  const line = (t, way, m) =>
    JSON.stringify({ t, pid: 1, dir: way, line: JSON.stringify(m) }) + "\n";
  const long = "ответ ".repeat(500);
  writeFileSync(
    log,
    line("2026-12-31T21:00:01Z", "plugin→bridge", {
      id: 1,
      method: "tools/call",
      params: {
        name: "iskron_oracle",
        arguments: { intention: "узнать ход", text: "как сейчас", provenance: "ищу" },
      },
    }) +
      line("2026-12-31T21:00:31Z", "bridge→plugin", {
        id: 1,
        result: { content: [{ type: "text", text: long }] },
      }),
  );
  const calls = bridgeCalls(log);
  rmSync(dir, { recursive: true });
  const word = "Придумайте, как это должно идти";
  const talk = talkPacket({
    events: [{ t: "2026-12-31T21:00:00Z", kind: "word", text: word }],
    calls,
    people: [],
  });
  assert.ok(talk.includes(word) && talk.includes(long.trim()) && talk.includes("(30 с)"));
  assert.ok(talk.indexOf(word) < talk.indexOf("узнать ход"));
  const s = SCENARIOS[0];
  const cloth = clothPacket({ cloth: "узлы", files: "" });
  for (const secret of [word, s.trouble, s.signs.fail]) assert.ok(!cloth.includes(secret));
  for (const secret of [s.trouble, s.signs.fail]) assert.ok(!talk.includes(secret));
  assert.ok(keyPacket(s).includes(s.trouble));
});
