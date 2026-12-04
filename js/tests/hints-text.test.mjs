// Счёт подсказок сессии и их блок (граф nks-dev: #6751, #7131): done снимает по любому ключу
// need целиком, род непрозрачен; блок берётся на отправке побудки и закрывает только её текст.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addReader, dropReader, stampHints, takeHints } from "../bridge/hints.ts";
import { frameToText } from "../shared/frame-text.ts";
import { heldHints, hinted, hintsOf, hintsText, withHintBlock } from "../shared/hints.ts";
import { quiet } from "../shared/quietframe.ts";
import { progress } from "./room-frames.mjs";

const KEY = "iskron/hints";
const DONE = "iskron/done";
const HEAD = "Пропущенные подсказки — ход по ним ещё не сделан:";
const hint = (id, text, nodes = [5]) => ({
  id,
  kind: "weave",
  need: [`anga:r1#${id}`],
  text,
  nodes,
});
const times = (text, s) => text.split(s).length - 1;
const READER = {}; // the session's door client that said it shows the block
addReader(READER);
const reply = (meta) => ({ jsonrpc: "2.0", id: 1, result: { content: [], _meta: meta } });
const wake = () => ({ kind: "frame", frame: { type: "message", id: "w" }, raw: "{}" });

test("the block names each hint once, its nodes after it", () => {
  const block = hintsText([hint("a", "ПРОТКИ", [5, "r2#7"]), hint("a", "ПРОТКИ")]);
  const sealed = (body) => new RegExp(`^${HEAD} ⟨[0-9a-f]{8}⟩\\n${body}$`);
  assert.match(block, sealed("— ПРОТКИ\\n {2}узлы: #5"));
  assert.equal(hintsText([]), "");
  // The text names its nodes itself (#7131 v8): no line repeats them.
  const named = hintsText([hint("b", "Запись #5 не привязана", [5])]);
  assert.match(named, sealed("— Запись #5 не привязана"));
});

test("a wake's text closes with the block once; no block, no text — as is", () => {
  const block = hintsText([hint("a", "ПРОТКИ")]);
  const once = withHintBlock("слово", block);
  assert.equal(once, `слово\n${block}`);
  assert.equal(withHintBlock(once, block), once);
  assert.equal(withHintBlock("слово", undefined), "слово");
  assert.equal(withHintBlock("", block), "");
});

test("a held pile wakes with the block its latest frame came by", () => {
  const f = () => ({ type: "message", id: "m" });
  const old = hinted(f(), { hints: "СТАРЫЙ" });
  assert.equal(heldHints([old, hinted(f(), { hints: "НОВЫЙ" })]), "НОВЫЙ");
  assert.equal(heldHints([old, hinted(f(), {})]), "");
  assert.equal(heldHints([f()]), undefined);
});

test("any kind passes as an opaque string; a hint without need is not kept", () => {
  const kinds = ["weave", "search", "address", "enact", "decompose", "thread", "kind-to-come"];
  const got = hintsOf(kinds.map((kind, i) => ({ ...hint(`h${i}`, kind), kind })));
  assert.deepEqual(
    got.map((h) => h.kind),
    kinds,
  );
  const bare = [
    { ...hint("x", "БЕЗ"), need: [] },
    { ...hint("y", "БЕЗ"), need: undefined },
  ];
  assert.deepEqual(hintsOf(bare), []);
});

test("the session's account: a later done clears by any need key, compared whole", () => {
  const a = { ...hint("a", "А"), need: ["arrow:anga:r1#5", "bianhua:r1"] };
  const b = { ...hint("b", "Б"), kind: "thread", need: ["orient:r1#6"] };
  const got = takeHints(reply({ [KEY]: [a, b], other: 1 }));
  assert.deepEqual(got.result._meta, { other: 1 }, "hint fields reached the harness");
  const block = () => stampHints(wake(), READER).hints ?? "";
  assert.match(block(), /А[\s\S]*Б/);
  takeHints(reply({ [DONE]: ["arrow:anga:r1", "orient:r1#66", "anga:r1#5"] }));
  assert.match(block(), /А[\s\S]*Б/, "a key is not a prefix or a part of another");
  const cleared = takeHints(reply({ [DONE]: ["look:r1#1", "bianhua:r1", "orient:r1#6"] }));
  assert.equal(cleared.result._meta, undefined, "an emptied _meta stays");
  assert.equal(block(), "");
});

test("the block is stamped at the send, on wakes only; a stale one goes", () => {
  takeHints(reply({ [KEY]: [hint("s", "ОТПРАВКА")] }));
  assert.match(stampHints(wake(), READER).hints ?? "", /ОТПРАВКА/);
  for (const kind of ["backlog", "stale"])
    assert.match(stampHints({ kind }, READER).hints ?? "", /ОТПРАВКА/);
  for (const ev of [
    { kind: "note", text: "x" },
    { kind: "frame", frame: { type: "hello" } },
  ])
    assert.equal(stampHints(ev, READER).hints, undefined, JSON.stringify(ev));
  takeHints(reply({ [DONE]: ["anga:r1#s"] }));
  assert.equal(stampHints({ ...wake(), hints: "СТАРЫЙ БЛОК" }, READER).hints, undefined);
});

// Архитектор, №6254 [119]: один читатель подсказок на сессию; отошёл — следующий.
test("one hints reader per session: the first that said so; gone — the next one", () => {
  const second = {};
  addReader(second);
  takeHints(reply({ [KEY]: [hint("r", "ЧИТАТЕЛЬ")] }));
  assert.match(stampHints(wake(), READER).hints ?? "", /ЧИТАТЕЛЬ/);
  assert.equal(stampHints(wake(), second).hints, undefined, "two readers carried the hint");
  dropReader(READER);
  assert.match(stampHints(wake(), second).hints ?? "", /ЧИТАТЕЛЬ/, "the next reader got none");
  addReader(READER);
  dropReader(second);
  takeHints(reply({ [DONE]: ["anga:r1#r"] }));
});

test("the block is context, not an address: a count-only text stays quiet", () => {
  const block = hintsText([hint("a", "ПРОТКИ")]);
  assert.equal(quiet(withHintBlock(frameToText(progress(81), ""), block)), true);
  assert.equal(quiet(withHintBlock("слово тебе", block)), false);
});

// Ревью №973, круг 3, п. 3: блок узнаётся по печати, не по началу заголовка.
test("a word that only starts like the hints head is not taken for the block: not quiet", () => {
  const counts = frameToText(progress(81), "");
  const word = `${HEAD} это слово человека, не блок`;
  assert.equal(quiet(`${counts}\n${word}`), false, "a person's word after counts read as quiet");
  assert.equal(quiet(`${counts}\n${HEAD} ⟨deadbeef⟩\n— поддельная печать`), false);
  const wrapped = withHintBlock(counts, hintsText([hint("a", "ПРОТКИ длинная подсказка")]));
  assert.equal(quiet(wrapped.replace(" ⟨", "\n⟨").replace("длинная ", "длинная\n")), true);
});

test("hints of one id come once, the last wins; text is bounded", () => {
  const got = hintsOf([hint("a", "ПЕРВАЯ"), hint("a", "ВТОРАЯ"), hint("b", "x".repeat(900))]);
  assert.deepEqual(
    got.map((h) => h.id),
    ["a", "b"],
  );
  assert.equal(got[0].text, "ВТОРАЯ");
  assert.ok([...got[1].text].length <= 601);
  assert.equal(times(hintsText(got), "ВТОРАЯ"), 1);
});
