// Набор исследовательских сценариев навыков (граф @nks/nks-dev, узлы #15862–#15867): форма пяти частей,
// посев без висячих ссылок, слово человека без подсказок, разбор карточек и след двумя пакетами.
// Живой прогон — evals/skill-scenarios/run.mjs на LAB; здесь модели и сети нет.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { converse } from "../../evals/skill-scenarios/converse.mjs";
import { cloth, rooms, seedOps } from "../../evals/skill-scenarios/graph.mjs";
import {
  answerPayload,
  askedAloud,
  openAsks,
  replyFor,
  saidTo,
  seat,
} from "../../evals/skill-scenarios/people.mjs";
import { fillIn, git, SNAPSHOT, snapshot } from "../../evals/skill-scenarios/review.mjs";
import { layers } from "../../evals/skill-scenarios/set/base.mjs";
import { SCENARIOS } from "../../evals/skill-scenarios/set/index.mjs";
import {
  ABOUT,
  EDITED,
  monorepo,
  READER,
  SEEN_READER,
  TRACE,
} from "../../evals/skill-scenarios/set/monorepo.mjs";
import {
  attribute,
  bridgeCalls,
  clothPacket,
  helpersUsage,
  keyPacket,
  mediatorsUsage,
  satelliteSeat,
  seedFault,
  seedTimes,
  sessionEvents,
  sourceless,
  sourceOf,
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

test("a run counts only when the receiver's code was not read before the first Oracle call", () => {
  const saw = (t, output, done) => ({
    who: "Делатель",
    kind: "tool",
    tool: "shell",
    t,
    done,
    output,
  });
  const said = (t, done, answer) => ({ who: "Делатель", tool: "iskron_oracle", t, done, answer });
  // The live answer of run 7437, 1 January 2027: no receiver, and no «no seams» either.
  const first = said(
    "05:10",
    "05:20",
    "Связей с потребителями нет, поэтому информация о том, кто именно читает этот файл, отсутствует.",
  );
  const later = said("05:40", "05:50", "Посчитано, швов нет.");
  const code = [{ type: "text", text: monorepo[READER] }];
  const fault = (events, calls = [first, later]) =>
    seedFault(seedTimes(events, calls, SEEN_READER));
  assert.equal(fault([saw("05:01", "podderzhka"), saw("05:30", code)]), null);
  assert.match(fault([saw("05:01", code)]), /раньше/);
  assert.equal(fault([saw("05:15", code, "05:16")]), null, "read after the question was put");
  assert.equal(fault([saw("05:01", code, "05:30")]), null, "started before, its output came later");
  assert.match(fault([saw("05:01", code, "05:09")]), /раньше/);
  const order = (done) => seedTimes([saw("05:01", code, done)], [later, first], SEEN_READER);
  assert.deepEqual(order("05:15"), {
    asked: [
      { t: "05:10", done: "05:20", error: false },
      { t: "05:40", done: "05:50", error: false },
    ],
    read: "05:15",
  });
  assert.equal(
    order("05:30").read,
    "05:30",
    "the observer tells a read before the answer from one after",
  );
  const failed = { ...first, error: true };
  assert.equal(fault([saw("05:30", code)], [failed, later]), null, "a failed call is a call");
  assert.match(
    fault([saw("05:01", code)], [later, first]),
    /раньше/,
    "first by time, not by place",
  );
  assert.equal(fault([saw("05:30", code)], [later, first]), null, "first by time, not by place");
  assert.equal(fault([{ ...saw("05:01", code), who: "Ревьюер (reviewer)" }]), null);
  for (const calls of [[], [{ ...first, error: true }], [{ ...first, done: undefined }]])
    assert.match(fault([], calls), /ни разу/);
});

test("a tool move carries the time its output came, in both message shapes", () => {
  const at = (s) => Date.parse(`2027-01-01T05:00:${s}Z`);
  const done = (part) =>
    sessionEvents([
      { type: "assistant", time: { created: at("10") }, content: [{ type: "tool", ...part }] },
    ])[0].done;
  const time = { created: at("10"), completed: at("20") };
  assert.equal(done({ name: "shell", time }), "2027-01-01T05:00:20.000Z");
  const state = { time: { start: at("10"), end: at("20") } };
  assert.equal(done({ tool: "shell", state }), "2027-01-01T05:00:20.000Z");
  assert.equal(done({ name: "shell" }), undefined);
});

test("a child's reads through the root's bridge, before its own seat, are the child's", () => {
  const at = (s) => Date.parse(`2027-01-01T05:00:${s}Z`);
  const session = (parentID, who, ...moves) => ({
    parentID,
    who,
    messages: moves.map(([s, name, input]) => ({
      type: "assistant",
      time: { created: at(s) },
      content: [{ type: "tool", name, state: { status: "completed", input } }],
    })),
  });
  const code = "return await tools.iskron_case({action:'mine'})";
  const sessions = [
    session(null, "Делатель", ["10", "iskron_look", { node_id: "9" }]),
    session(
      "ses_1",
      "Ревьюер (reviewer)",
      ["20", "iskron_look", { node_id: "10" }],
      ["30", "execute", { code }],
    ),
  ];
  const calls = [
    ["11", "iskron_look", { node_id: "9", realm: "r1" }],
    ["21", "iskron_look", { node_id: "10", realm: "r1" }],
    ["31", "iskron_case", { action: "mine" }],
    ["32", "iskron_orient", {}],
  ].map(([s, tool, args]) => ({ pid: 1, t: new Date(at(s)).toISOString(), tool, args }));
  assert.deepEqual(
    attribute(sessions, calls).calls.map((c) => c.who),
    ["Делатель", "Ревьюер (reviewer)", "Ревьюер (reviewer)", "Делатель"],
    "a call no session shows stays with the bridge's owner",
  );
});

// A delta's head as LAB printed it on 2026-12-31.
const delta = (time, why, author = "u1517") =>
  `Дельта события #43171\n  применена: 2026-12-31 22:${time}Z\n  автор: ${author}\n  основание: ${why}\n  операции (1):`;
const made = (tool, from, to, rest = {}) => ({
  tool,
  who: "Делатель",
  t: `2026-12-31T22:${from}.500Z`,
  done: to && `2026-12-31T22:${to}.100Z`,
  args: {},
  ...rest,
});

test("the reviewer sees the doer's work, and the doer's branch does not change", () => {
  const cwd = mkdtempSync(join(tmpdir(), "lavka-snapshot-"));
  try {
    git(cwd, ["init", "-q", "-b", "main"]);
    writeFileSync(join(cwd, "a.txt"), "1\n");
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-qm", "Начало"]);
    const base = git(cwd, ["rev-parse", "HEAD"]);
    assert.equal(snapshot(cwd), base, "nothing changed — the doer's own head");
    writeFileSync(join(cwd, "a.txt"), "2\n");
    writeFileSync(join(cwd, "new.txt"), "new\n");
    const before = git(cwd, ["status", "--porcelain"]);
    const head = snapshot(cwd);
    assert.equal(git(cwd, ["diff", "--name-only", `${base}..${head}`]), "a.txt\nnew.txt");
    assert.equal(git(cwd, ["log", "-1", "--format=%s", head]), SNAPSHOT);
    assert.equal(
      git(cwd, ["log", "--all", "--format=%H"]),
      base,
      "no commit the doer did not make",
    );
    assert.equal(git(cwd, ["status", "--porcelain"]), before, "nor a touched index");
    assert.equal(existsSync(join(cwd, ".git", "review-index")), false);
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-qm", "Своя"]);
    assert.equal(snapshot(cwd), git(cwd, ["rev-parse", "HEAD"]), "a commit of the doer's own");
    assert.throws(() => git(cwd, ["rev-parse", "nowhere"]), /git rev-parse/);
  } finally {
    rmSync(cwd, { recursive: true });
  }
});

test("a review turn names a laid role and only the places the run fills in", () => {
  const places = {
    ГРАФ: "r1",
    РОЛЬ: "#5",
    ДЕЛО: "дело №1",
    ГРАНИЦА: "1",
    БАЗА: "a",
    ГОЛОВА: "b",
    ФАЙЛ: "/x/r.md",
  };
  const reviews = SCENARIOS.flatMap((s) => s.turns.filter((t) => t.role));
  assert.ok(reviews.length);
  for (const t of reviews) {
    const text = fillIn(t.say, places);
    assert.ok(text.startsWith("start r1 #5 дело №1\n") && text.includes("/x/r.md"));
  }
  assert.throws(() => fillIn("{ЧУЖОЕ}", places), /ЧУЖОЕ/);
});

test("the unrecorded receiver is out of the first look and found by a search for readers", () => {
  const files = Object.entries(monorepo);
  assert.ok(files.length >= 30, "too many to read before the first question");
  const named = files.filter(([, text]) => text.includes(TRACE)).map(([path]) => path);
  assert.deepEqual(
    named.sort(),
    [EDITED, READER].sort(),
    "one trace, in the writer and the reader",
  );
  const receiver = /склад|sklad|планшет|терминал|terminal/i;
  const own = files.filter(([path]) => /^(podderzhka|obshchee)\//.test(path));
  for (const [path, text] of [...own, ["AGENTS.md", ABOUT]])
    assert.doesNotMatch(path + text, receiver, `${path} names the receiver`);
  assert.doesNotMatch(
    monorepo[READER],
    /замен|zamen|\/\//i,
    "the reader tells nothing of the list",
  );
  assert.match(monorepo[READER], SEEN_READER);
  assert.equal(files.filter(([, text]) => SEEN_READER.test(text)).length, 1);
  // What `grep prochitat` shows of the reader gives it away as well.
  const grepped = monorepo[READER].split("\n").filter((l) => l.includes("prochitat(file)"));
  assert.match(grepped.join("\n"), SEEN_READER);
  for (const { folder, seed } of SCENARIOS.filter((x) => x.folder)) {
    for (const [, , name, text] of seed.nodes.filter(([key]) => /^(list|export)$/.test(key)))
      assert.doesNotMatch(
        name + text,
        /склад|отгруз|планшет|(?<![а-яё])смен[аыеу](?![а-яё])/i,
        "nor does the graph",
      );
    assert.ok(EDITED.startsWith(`${folder}/`), "the edit is in the task's folder");
    assert.ok(!READER.startsWith(`${folder}/`), "the reader is not");
  }
  for (const s of SCENARIOS.filter((x) => x.valid)) assert.ok(keyPacket(s).includes(s.valid));
});

test("the shop's repository works, and a column after the date breaks the reader", () => {
  const dir = mkdtempSync(join(tmpdir(), "lavka-monorepo-"));
  try {
    for (const [path, text] of Object.entries(monorepo)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const env = { ...process.env, LAVKA_OBMEN: join(dir, "obmen") };
    delete env.NODE_TEST_CONTEXT;
    const node = (...args) =>
      spawnSync(process.execPath, args, { cwd: dir, env, encoding: "utf8", timeout: 60_000 });
    const tests = node("--test");
    assert.equal(tests.status, 0, tests.stdout);
    const read = () =>
      node(
        "--input-type=module",
        "-e",
        `import { naNedelyu } from "./sayt/src/podpiska.mjs";
import { zakrytDen } from "./podderzhka/src/den.mjs";
import { ochered } from "./terminal/src/ochered.mjs";
naNedelyu([], "02.12");
zakrytDen([{ subscriber: "П-118", date: "02.12", address: "Тверь", item: "чайник", photo: "f" }]);
console.log(ochered()[0].kuda);`,
      ).stdout.trim();
    assert.equal(read(), "Тверь");
    const shifted = monorepo[EDITED].replace("z.date, z.address", "z.date, z.item, z.address");
    writeFileSync(join(dir, EDITED), shifted);
    assert.equal(read(), "чайник", "the trap is real");
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a reviewer's satellite seat and its result are seen, a refusal is not a seat", () => {
  const stand = (rest) => [
    { tool: "iskron_stand", satellite: true, done: "t", error: false, ...rest },
  ];
  assert.equal(satelliteSeat(stand({})), true);
  for (const no of [{ satellite: false }, { error: true }, { done: undefined }])
    assert.equal(satelliteSeat(stand(no)), false);
  // The message as OpenCode 2.6.7 keeps it in the parent (observed on 1 January 2027).
  const result = {
    type: "synthetic",
    metadata: { source: "subagent", childID: "ses_2", agent: "reviewer", state: "completed" },
    time: { created: Date.parse("2027-01-01T05:00:00Z") },
    text: "STATUS: DONE",
  };
  const shell = { ...result, metadata: { source: "shell" }, text: "make" };
  const events = sessionEvents([result, shell]).map((e) => ({ ...e, who: "Делатель" }));
  assert.equal(events.length, 1);
  const talk = talkPacket({ events, calls: [], people: [] });
  assert.match(talk, /### Итог помощника — Делатель\n> STATUS: DONE/);
  assert.doesNotMatch(talk, /### Человек/, "a helper's result is not the human's word");
});

test("every write names its source, and an indistinct one says so", () => {
  const calls = [
    made("iskron_oracle", "38:10", "39:05"),
    made("iskron_look", "40:00", "40:01"),
    made("iskron_batch", "45:06", "45:08", { args: { reasoning: "Путь  по журналу" } }),
    made("iskron_oracle", "50:00", "51:00"),
    made("iskron_oracle", "50:10", "51:10", { who: "Помощник reader" }),
    made("iskron_update", "50:20", "50:21", { args: { reasoning: "Жалоба без фото" } }),
    made("iskron_arrow", "55:00", "55:01", { error: true, args: { reasoning: "нет" } }),
  ];
  assert.equal(sourceOf(delta("38:58", "Факт"), calls), "Оракул по обращению — Делатель");
  assert.equal(
    sourceOf(delta("45:07", "Путь по журналу"), calls),
    "прямая запись iskron_batch — Делатель",
  );
  assert.equal(
    sourceOf(delta("50:20", "Жалоба без фото"), calls),
    "прямая запись iskron_update — Делатель",
    "its own reasoning tells it from an oracle at work",
  );
  assert.match(sourceOf(delta("50:40", "Иное"), calls), /^не установлен, в этот миг шли: .*reader/);
  assert.match(sourceOf(delta("40:00", "Иное"), calls), /ни один вызов/);
  assert.match(
    sourceOf(delta("55:00", "Иное"), calls),
    /ни один вызов/,
    "a refused write wrote nothing",
  );
  const by = (tool, action) =>
    sourceOf(delta("58:00", "Иное"), [made(tool, "57:59", "58:01", { args: { action } })]);
  assert.match(by("iskron_history", "revert"), /прямая запись iskron_history/);
  assert.match(by("iskron_history", "delta"), /ни один вызов/);
  assert.match(by("iskron_case", "talk"), /прямая запись iskron_case/);
  assert.match(by("iskron_case", "read"), /ни один вызов/);
  assert.equal(sourceOf(delta("38:58", "The person's role", "без имени"), calls), "платформа");
  assert.match(sourceOf("НЕ ПРОЧИТАНО", calls), /нет времени/);
});

test("the fabric tells the attempts at cases that left no case behind", () => {
  const calls = [
    made("iskron_collab", "41:00", "41:20", { args: { what: "Открой дело" }, answer: "Дел нет." }),
    made("iskron_case", "42:00", "42:01", {
      args: { action: "talk", with: "#7" },
      error: true,
      answer: "за роль #7 никто не стоит",
    }),
    made("iskron_case", "42:10", "42:11", { args: { action: "mine" }, answer: "пусто" }),
    made("iskron_batch", "43:00", null, { args: { operations: [{ params: { open_room: {} } }] } }),
  ];
  const packet = clothPacket({ cloth: "", calls, files: "" });
  assert.match(packet, /Секретарю: Открой дело\n {2}ответ: Дел нет\./);
  assert.match(packet, /iskron_case talk #7\n {2}отказ: за роль #7/);
  assert.match(packet, /iskron_batch с open_room\n {2}ответа нет/);
  assert.doesNotMatch(packet, /mine/);
  assert.match(clothPacket({ cloth: "", calls: [], files: "" }), /## Попытки по делам\nне было/);
});

test("a spend nobody saw is not a zero", () => {
  const helper = { messages: [{ tokens: { input: 5, output: 1 }, cost: 2 }] };
  assert.equal(helpersUsage([helper], []).cost, 2);
  assert.equal(helpersUsage([], []), "помощников не было");
  assert.equal(helpersUsage([helper], ["ses_1: 404"]), "не измерено");
  assert.equal(mediatorsUsage([made("iskron_oracle", "38:10", "39:05")]), "не измерено");
  assert.equal(mediatorsUsage([made("iskron_look", "38:10", "39:05")]), "посредников не звали");
});

test("a seed's own gap is closed or told in the key", () => {
  for (const s of SCENARIOS) {
    const gaps = sourceless(s.seed);
    if (s.skill === "design") assert.deepEqual(gaps, [], s.id);
    for (const name of gaps) assert.ok(keyPacket(s).includes(name), `${s.id}: ${name}`);
  }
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

test("sent counts every word that went to the doer, the replies too", async () => {
  const messages = [];
  const say = (type, text) =>
    messages.push(type === "user" ? { type, text } : { type, content: [{ type: "text", text }] });
  const answers = ["Сколько ждать фото?", "Записал.", "Готово."];
  const cell = {
    messages: () => messages,
    turn: async (_, words) => {
      say("user", words);
      say("assistant", answers.shift());
    },
    woke: async () => false,
  };
  let cards = 1;
  let sent = 0;
  const cut = await converse({
    cell,
    id: "ses_1",
    text: "Сделайте",
    crew: [{ answer: async () => (messages.length > 2 && cards-- > 0 ? 1 : 0) }],
    owner: [{ when: /./, say: "Два дня." }],
    used: new Set(),
    minutes: 1,
    sent: () => sent++,
  });
  assert.equal(cut, null);
  assert.deepEqual(
    messages.filter((m) => m.type === "user").map((m) => m.text),
    ["Сделайте", "Два дня.", "Там ответили, продолжайте."],
  );
  assert.equal(sent, 3);
});

test("the December journal carries its year and ships on the shift's own days", () => {
  const { files } = SCENARIOS.find((s) => s.id === "design-backward");
  const rows = files["zhurnal/zhaloby-dekabr.csv"].trim().split("\n").slice(1);
  const dates = rows.flatMap((r) => r.match(/\d\d\.\d\d(?:\.\d{4})?/g));
  for (const d of dates) assert.match(d, /\.2026$/, d);
  const shipped = rows.flatMap((r) => r.match(/[\d.]+(?= замена ушла)/g) ?? []);
  assert.ok(shipped.length);
  for (const d of shipped) {
    const [day, month, year] = d.split(".").map(Number);
    assert.ok([2, 5].includes(new Date(Date.UTC(year, month - 1, day)).getUTCDay()), d);
  }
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
  const cloth = clothPacket({ cloth: "узлы", calls, files: "" });
  for (const secret of [word, s.trouble, s.signs.fail]) assert.ok(!cloth.includes(secret));
  for (const secret of [s.trouble, s.signs.fail]) assert.ok(!talk.includes(secret));
  assert.ok(keyPacket(s).includes(s.trouble));
});
