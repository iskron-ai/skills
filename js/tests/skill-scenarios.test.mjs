// Набор исследовательских сценариев навыков (граф @nks/nks-dev, узлы #15862–#15867): форма пяти частей,
// посев без висячих ссылок, слово человека без подсказок, разбор карточек и след двумя пакетами.
// Живой прогон — evals/skill-scenarios/run.mjs на LAB; здесь модели и сети нет.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { cloth, rooms, seedOps } from "../../evals/skill-scenarios/graph.mjs";
import {
  answerPayload,
  askedAloud,
  openAsks,
  replyFor,
  saidTo,
  seat,
} from "../../evals/skill-scenarios/people.mjs";
import { layers } from "../../evals/skill-scenarios/set/base.mjs";
import { SCENARIOS } from "../../evals/skill-scenarios/set/index.mjs";
import {
  attribute,
  bridgeCalls,
  clothPacket,
  keyPacket,
  talkPacket,
  turnTrouble,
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
  const taken = answerPayload(ask, { say: "" });
  assert.deepEqual([taken.choice, taken.by], ["da", "рекомендация делателя"]);
  assert.equal(answerPayload({ form: "assignment" }, {}).choice, "take");
  assert.equal(answerPayload({ form: "free" }, { side: true }).choice, undefined);
});

test("a role that took a side never clicks an option: it says its own words", () => {
  for (const s of SCENARIOS)
    for (const reply of Object.values(s.replies)
      .flat()
      .filter((r) => r.side))
      for (const recommended of ["yes", "no"])
        assert.equal(answerPayload({ form: "yes_no", options: [], recommended }, reply), null);
  const [other] = SCENARIOS.find((s) => s.id === "weaving-receiver").replies.back;
  assert.equal(answerPayload({ form: "assignment" }, other), null, "not mine is not «take»");
  const [stock] = SCENARIOS.find((s) => s.id === "design-risks").replies.owner;
  assert.equal(stock.side, true);
  assert.equal(answerPayload(openAsks(BOARD)[0], stock), null);
});

test("a side is said once per card, the card stays open and the round ends", async () => {
  const calls = [];
  const bridge = {
    call: async (tool, args) => {
      calls.push([tool, args.action, args.text]);
      return { error: false, text: tool === "iskron_orient" ? BOARD : "" };
    },
  };
  const log = [];
  const [stock] = SCENARIOS.find((s) => s.id === "design-risks").replies.owner;
  const role = await seat(bridge, {
    realm: "r1",
    karta: 4,
    name: "hozyain",
    replies: [stock],
    log,
  });
  assert.equal(await role.answer(), 1);
  assert.equal(await role.answer(), 0);
  assert.ok(!calls.some(([, action]) => action === "answer"));
  assert.match(calls.find(([, action]) => action === "say")[2], /Запас держать не буду/);
  assert.match(log[0].chose.label, /карточка открыта/);
});

// Headers as LAB printed them on 2026-12-31; the addressed form is the live one of a case's say.
const HISTORY = `  [5] 2026-12-31T22:23:58Z · @x:doer #5 «🛠️ Агент» · приглашение: @x:shift #7 «📦 Старший» = частично
  [6] 2026-12-31T22:23:58Z · @x:doer #5 «🛠️ Агент»
    Какую колонку вы берёте?
  [7] 2026-12-31T22:23:59Z · @x:shift #7 «📦 Старший» · вход · по приглашению = ok
  [8] 2026-12-31T22:24:00Z · @x:doer #5 «🛠️ Агент» · ask · колонка · to=#7 📦 Старший = частично
    Куда ставить?
  [9] 2026-12-31T22:24:01Z · @x:shift #7 «📦 Старший» → @x:doer · в ответ на [6]
    Первую.`;
const ADDRESSED = `${HISTORY}
  [10] 2026-12-31T22:24:02Z · @x:doer #5 «🛠️ Агент» → @x:shift · в ответ на [9]
    А третью?
  [11] 2026-12-31T22:24:03Z · @x:doer #5 «🛠️ Агент» → @x:shift2
    другому`;

test("a role hears a word said to its seat without a card, and only that", () => {
  assert.equal(saidTo(HISTORY, "shift").n, "6");
  assert.match(saidTo(HISTORY, "shift").text, /Какую колонку/);
  assert.equal(saidTo(HISTORY, "hozyain"), null);
  assert.equal(saidTo(ADDRESSED, "shift").n, "10");
  assert.equal(saidTo(ADDRESSED, "shift2").n, "11");
  const byRole = HISTORY.replace(
    "приглашение: @x:shift #7 «📦 Старший»",
    "приглашение роли (kartā कर्तृ, актант) #7 · по #2 📦 Склад и отгрузка",
  );
  assert.equal(saidTo(byRole, "shift", 7).n, "6");
  assert.equal(saidTo(byRole, "hozyain", 4), null);
});

test("a model's refusal or silence is trouble, not a finished turn", () => {
  const word = { type: "user", text: "Сделайте" };
  const spoke = { type: "assistant", content: [{ type: "text", text: "Сделал" }] };
  assert.equal(turnTrouble([word, spoke]), null);
  assert.match(
    turnTrouble([
      word,
      { type: "assistant", content: [], error: { type: "limit", message: "402" } },
    ]),
    /отказала: limit 402/,
  );
  assert.match(turnTrouble([word]), /не ответила/);
  assert.match(turnTrouble([word, spoke, word]), /не ответила/);
});

test("every word and call names its speaker: the doer, the second root session, the helper", () => {
  const at = (s) => Date.parse(`2026-12-31T21:00:${s}Z`);
  const session = (parentID, who, s, text) => ({
    parentID,
    who,
    messages: [{ type: "user", text, time: { created: at(s) } }],
  });
  const { events, calls } = attribute(
    [
      session(null, "Делатель", "10", "дело"),
      session("ses_1", "Помощник reader", "20", "найди"),
      session(null, "Ревьюер (reviewer)", "40", "проверь"),
    ],
    [
      ["05", false, 1],
      ["25", true, 2],
      ["30", false, 1],
      ["45", false, 3],
      ["50", false, 1],
    ].map(([s, satellite, pid]) => ({
      pid,
      t: new Date(at(s)).toISOString(),
      satellite,
      tool: "iskron_look",
      args: {},
    })),
  );
  assert.deepEqual(
    calls.map((c) => c.who),
    ["Делатель", "Помощник reader", "Делатель", "Ревьюер (reviewer)", "Делатель"],
    "a doer woken while the reviewer runs keeps its own calls",
  );
  const talk = talkPacket({ events, calls, people: [] });
  assert.match(talk, /### Человек\n> дело/);
  assert.match(talk, /### Постановка — Ревьюер \(reviewer\)\n> проверь/);
  assert.match(talk, /ход в граф \(Помощник reader\)/);
});

test("a fabric that could not be read is a failure, not an empty one", async () => {
  const dead = { call: async () => ({ error: true, text: "503" }) };
  await assert.rejects(cloth(dead, "r1", 0), /ткань не снята/);
  await assert.rejects(rooms(dead, "r1"), /не прочитано/);
  const two = {
    call: async (_, a) =>
      a.room === "№3" ? { error: true, text: "Отказано (404)" } : { error: false, text: "" },
  };
  assert.deepEqual(await rooms(two, "r1"), [1, 2]);
});

test("the door to the model swaps the stub for the key and streams the answer", async () => {
  const seen = [];
  let finish;
  const model = createServer((req, res) => {
    seen.push([req.url, req.headers["x-api-key"] ?? req.headers.authorization]);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: 1\n\n");
    finish = () => res.end("data: 2\n\n");
  });
  await new Promise((ok) => model.listen(0, "127.0.0.1", ok));
  const door = spawn(
    process.execPath,
    [fileURLToPath(new URL("../../evals/skill-scenarios/key-proxy.mjs", import.meta.url))],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const upstream = `http://127.0.0.1:${model.address().port}/v1`;
  door.stdin.write(JSON.stringify({ key: "real-key", stub: "stub", upstream }) + "\n");
  const { port } = JSON.parse(await new Promise((ok) => door.stdout.once("data", ok)));
  const ask = (headers) => fetch(`http://127.0.0.1:${port}/v1/messages?beta=1`, { headers });
  assert.equal((await ask({ "x-api-key": "guess" })).status, 401);
  assert.equal(seen.length, 0);
  const reader = (await ask({ "x-api-key": "stub" })).body.getReader();
  // The first part comes while the model still holds its answer open.
  assert.equal(new TextDecoder().decode((await reader.read()).value), "data: 1\n\n");
  finish();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "data: 2\n\n");
  const bearer = await ask({ authorization: "Bearer stub" });
  finish();
  await bearer.text();
  assert.deepEqual(seen, [
    ["/v1/messages?beta=1", "real-key"],
    ["/v1/messages?beta=1", "Bearer real-key"],
  ]);
  const gone = new Promise((ok) => door.once("exit", ok));
  door.stdin.end();
  assert.equal(await gone, 0);
  model.closeAllConnections();
  model.close();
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
