// Счёт подсказок сессии и их блок (граф nks-dev: #6751, #7131; ревью №973, круг 5; №6254 [129]):
// done снимает по любому ключу need целиком, род непрозрачен; блок — на каждой побудке, пока
// читатель не подтвердил показ (ack, только к мосту); показанная снова — тем же id и «повтор».
import assert from "node:assert/strict";
import { test } from "node:test";

import { ackHints, localHints, stampHints, takeHints } from "../bridge/hints.ts";
import { frameToText } from "../shared/frame-text.ts";
import { heldHints, hinted, hintsOf, hintsText, sealOf, withHintBlock } from "../shared/hints.ts";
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
const reply = (meta = {}) => ({ jsonrpc: "2.0", id: 1, result: { content: [], _meta: meta } });
const textOf = (r) => (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
let wakes = 0;
const wake = () => ({ kind: "frame", frame: { type: "message", id: `w${++wakes}` }, raw: "{}" });
/** Everything open, into one reply now: as for a session no reader reads. */
const flush = () => textOf(takeHints(reply(), false));

test("the block names each hint once under its id, its nodes after it", () => {
  const block = hintsText([hint("a", "ПРОТКИ", [5, "r2#7"]), hint("a", "ПРОТКИ")]);
  const sealed = (body) => new RegExp(`^${HEAD} ⟨[0-9a-f]{8}⟩\\n${body}$`);
  assert.match(block, sealed("— \\[a\\] ПРОТКИ\\n {2}узлы: #5"));
  assert.equal(hintsText([]), "");
  // The text names its nodes itself (#7131 v8): no line repeats them.
  const named = hintsText([hint("b", "Запись #5 не привязана", [5])]);
  assert.match(named, sealed("— \\[b\\] Запись #5 не привязана"));
});

test("a wake's text closes with the block once; no block, no text — as is", () => {
  const block = hintsText([hint("a", "ПРОТКИ")]);
  const once = withHintBlock("слово", block);
  assert.equal(once, `слово\n${block}`);
  assert.equal(withHintBlock(once, block), once);
  assert.equal(withHintBlock("слово", undefined), "слово");
  assert.equal(withHintBlock("", block), "");
  assert.equal(sealOf(once), sealOf(block), "a reader acks the seal of what it showed");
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
  takeHints(reply({ [DONE]: ["arrow:anga:r1", "orient:r1#66", "anga:r1#5"] }));
  assert.match(flush(), /А[\s\S]*Б/, "a key is not a prefix or a part of another");
  takeHints(reply({ [KEY]: [a, b] }));
  const cleared = takeHints(reply({ [DONE]: ["look:r1#1", "bianhua:r1", "orient:r1#6"] }));
  assert.equal(cleared.result._meta, undefined, "an emptied _meta stays");
  assert.equal(flush(), "");
});

test("every wake carries the block until a reader acks its seal; then none, nor the reply", () => {
  takeHints(reply({ [KEY]: [hint("s", "ОТПРАВКА")] }));
  const block = stampHints(wake()).hints ?? "";
  assert.match(block, /ОТПРАВКА/);
  for (const kind of ["backlog", "stale"])
    assert.match(stampHints({ kind, frames: [] }).hints ?? "", /ОТПРАВКА/);
  for (const ev of [
    { kind: "note", text: "x" },
    { kind: "frame", frame: { type: "hello" } },
  ])
    assert.equal(stampHints(ev).hints, undefined, JSON.stringify(ev));
  ackHints(sealOf(block));
  assert.equal(stampHints({ ...wake(), hints: "СТАРЫЙ БЛОК" }).hints, undefined);
  assert.equal(flush(), "", "an acked hint came again");
});

test("one wake stamps one block for every reader of it: the same frame, the same block", () => {
  takeHints(reply({ [KEY]: [hint("o", "ОДНА")] }));
  const ev = wake();
  const first = stampHints(ev).hints;
  assert.equal(stampHints({ ...ev, key: "beside" }).hints, first, "a copy of the wake: a repeat");
  ackHints(sealOf(first));
});

// Архитектор, №6254 [129]: показанная снова до подтверждения — тот же id, помечена повтором.
test("a hint shown again before its ack is the same id, said as a repeat — in a wake and a reply", () => {
  takeHints(reply({ [KEY]: [hint("r", "СНОВА")] }));
  const first = stampHints(wake()).hints ?? "";
  assert.match(first, /— \[r\] СНОВА/);
  assert.doesNotMatch(first, /повтор/);
  const again = stampHints(wake()).hints ?? "";
  assert.match(again, /— \[r\] повтор: СНОВА/, again);
  const inReply = textOf(takeHints(reply()));
  assert.equal(times(inReply, "СНОВА"), 1, "not acked after a wake: the next reply carries it");
  assert.match(inReply, /\[r\] повтор: СНОВА/, inReply);
  assert.equal(flush(), "", "closed in the reply: it does not come back");
});

// Ревью №973, круг 6, п. 4: подтверждение — показа этой побудки, не id подсказки.
test("an ack closes only the occurrence its wake showed: a stale one leaves a hint given anew open", () => {
  takeHints(reply({ [KEY]: [hint("o", "ПОЯВЛЕНИЕ")] }));
  const first = stampHints(wake()).hints ?? "";
  takeHints(reply({ [DONE]: ["anga:r1#o"] }));
  takeHints(reply({ [KEY]: [hint("o", "ПОЯВЛЕНИЕ")] }));
  const second = stampHints(wake()).hints ?? "";
  assert.notEqual(sealOf(first), sealOf(second), "two showings of the same lines, one seal");
  ackHints(sealOf(first));
  assert.match(flush(), /ПОЯВЛЕНИЕ/, "the stale ack closed the hint given anew");
});

// Ревью №973, круг 6, п. 5: потолок не роняет молча — старшие в этот ответ.
test("51 open hints: the oldest goes into the reply that brought the overflow; the rest stay open", () => {
  const many = Array.from({ length: 51 }, (_, i) => ({
    ...hint(`c${i}`, `ПРЕДЕЛ-${i}-`),
    need: [`k${i}`],
  }));
  const got = textOf(takeHints(reply({ [KEY]: many })));
  assert.match(got, /ПРЕДЕЛ-0-/, `the oldest was dropped:\n${got}`);
  assert.doesNotMatch(got, /ПРЕДЕЛ-[1-9]/, got);
  assert.equal(times(flush(), "ПРЕДЕЛ-"), 50, "the open ones were not kept");
});

test("a hint no wake carried within the window waits; a reply after it carries it", () => {
  takeHints(reply({ [KEY]: [hint("w", "ЖДЁТ")] }));
  assert.equal(times(textOf(takeHints(reply())), "ЖДЁТ"), 0, "no wake yet, window open: waits");
  assert.match(flush(), /ЖДЁТ/);
});

test("the plugins' local methods: hints — the block now; shown — an ack, no server", async () => {
  takeHints(reply({ [KEY]: [hint("p", "КУЧА")] }));
  const asked = await localHints({ jsonrpc: "2.0", id: 1, method: "iskron/hints" });
  assert.match(asked.result.hints, /КУЧА/);
  await localHints({
    jsonrpc: "2.0",
    id: 2,
    method: "iskron/shown",
    params: { seal: sealOf(asked.result.hints) },
  });
  assert.equal(flush(), "", "the ack did not close it");
  assert.equal(localHints({ jsonrpc: "2.0", id: 3, method: "tools/call" }), null);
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

test("hints of one id come once, the last wins; text and nodes stay whole", () => {
  const got = hintsOf([hint("a", "ПЕРВАЯ"), hint("a", "ВТОРАЯ"), hint("b", "x".repeat(900))]);
  assert.deepEqual(
    got.map((h) => h.id),
    ["a", "b"],
  );
  assert.equal(got[0].text, "ВТОРАЯ");
  assert.equal(got[1].text, "x".repeat(900));
  const nodes = Array.from({ length: 16 }, (_, i) => String(i));
  assert.deepEqual(
    hintsOf([hint("c", "  full text  ", nodes)])[0],
    hint("c", "  full text  ", nodes),
  );
  assert.equal(times(hintsText(got), "ВТОРАЯ"), 1);
});
