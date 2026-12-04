// Блок пропущенных подсказок в тексте побудки (граф nks-dev: #6751): кадр, пачка, счёт
// сторожа — блок один на вывод, из последнего кадра; поля сервера той же формы не доверяются.
import assert from "node:assert/strict";
import { test } from "node:test";

import { takeHints, withHints } from "../bridge/hints.ts";
import { batchText, frameToText } from "../shared/frame-text.ts";
import { hintsOf, hintsText } from "../shared/hints.ts";
import { quiet } from "../shared/quietframe.ts";
import { batchBodyText } from "../shared/stalebatch.ts";
import { heldText } from "../watchdog/client.ts";
import { addressed, progress } from "./room-frames.mjs";

const KEY = "iskron/hints";
const HEAD = "Пропущенные подсказки — ход по ним ещё не сделан:";
const hint = (id, text, nodes = [5]) => ({
  id,
  kind: "weave",
  need: [`anga:r1#${id}`],
  text,
  nodes,
});
const msg = (id, hints) => ({
  type: "message",
  id,
  body: `тело ${id}`,
  ...(hints && { [KEY]: hints }),
});
const times = (text, s) => text.split(s).length - 1;

test("a lone frame closes with its hints and their nodes", () => {
  const text = frameToText(msg("m1", [hint("a", "ПРОТКИ", [5, "r2#7"])]), "");
  assert.match(text, /тело m1\n/);
  assert.ok(text.endsWith(`${HEAD}\n— ПРОТКИ\n  узлы: #5, r2#7`), text);
});

test("a frame without hints, or with a malformed field, prints no block", () => {
  for (const bad of [undefined, [], "ПРОТКИ", [{ id: "x" }], [{ text: "без id" }]])
    assert.equal(times(frameToText(msg("m1", bad), ""), HEAD), 0, JSON.stringify(bad));
});

test("a batch carries one block — of its latest frame", () => {
  const frames = [msg("m1", [hint("a", "СТАРАЯ")]), msg("m2", [hint("b", "СВЕЖАЯ")])];
  const text = batchText(frames);
  assert.equal(times(text, HEAD), 1, text);
  assert.match(text, /СВЕЖАЯ/);
  assert.doesNotMatch(text, /СТАРАЯ/, "a hint cleared since the older frame woke again");
  const latestNone = batchText([msg("m1", [hint("a", "СТАРАЯ")]), msg("m2")]);
  assert.equal(times(latestNone, HEAD), 0, latestNone);
});

test("a stale or wake-up batch body closes with the block once", () => {
  const frames = [msg("m1", [hint("a", "ПРОТКИ")]), msg("m2", [hint("a", "ПРОТКИ")])];
  const text = batchBodyText(frames, { head: "", shown: [0, 1], incomplete: false });
  assert.equal(times(text, "ПРОТКИ"), 1, text);
});

test("the watchdog's counts before a frame apart leave the block to that frame", () => {
  const rider = { ...progress(81), [KEY]: [hint("a", "ПРОТКИ")] };
  const lone = { ...addressed(82), [KEY]: [hint("a", "ПРОТКИ")] };
  assert.equal(times(heldText([[rider]], () => false, [], [lone]).join("\n"), HEAD), 0);
  assert.equal(times(heldText([[rider]], () => false, []).join("\n"), HEAD), 1);
});

test("the block is context, not an address: a count-only text stays quiet", () => {
  const counted = { ...progress(81), [KEY]: [hint("a", "ПРОТКИ")] };
  const text = frameToText(counted, "");
  assert.equal(times(text, HEAD), 1, text);
  assert.equal(quiet(text), true, text);
  assert.equal(quiet(frameToText(msg("m1", [hint("a", "ПРОТКИ")]), "")), false);
});

test("any kind passes as an opaque string; a hint without need is not kept", () => {
  const kinds = ["weave", "search", "address", "enact", "decompose", "thread", "kind-to-come"];
  const got = hintsOf(kinds.map((kind, i) => ({ ...hint(`h${i}`, kind), kind })));
  assert.deepEqual(
    got.map((h) => h.kind),
    kinds,
  );
  assert.deepEqual(
    hintsOf([
      { ...hint("x", "БЕЗ"), need: [] },
      { ...hint("y", "БЕЗ"), need: undefined },
    ]),
    [],
  );
});

test("the session's account: a later done clears by any need key, compared whole", () => {
  const meta = (m) => ({ jsonrpc: "2.0", id: 1, result: { content: [], _meta: m } });
  const a = { ...hint("a", "А"), need: ["arrow:anga:r1#5", "bianhua:r1"] };
  const b = { ...hint("b", "Б"), kind: "thread", need: ["orient:r1#6"] };
  const reply = takeHints(meta({ [KEY]: [a, b], other: 1 }));
  assert.deepEqual(reply.result._meta, { other: 1 }, "hint fields reached the harness");
  const open = () => hintsOf(withHints({ type: "message", id: "w" })[KEY]).map((h) => h.id);
  assert.deepEqual(open(), ["a", "b"]);
  takeHints(meta({ "iskron/done": ["arrow:anga:r1", "orient:r1#66", "anga:r1#5"] }));
  assert.deepEqual(open(), ["a", "b"], "a key is not a prefix or a part of another");
  const cleared = takeHints(meta({ "iskron/done": ["look:r1#1", "bianhua:r1", "orient:r1#6"] }));
  assert.equal(cleared.result._meta, undefined, "an emptied _meta stays");
  assert.deepEqual(open(), []);
});

test("hints of one id come once, the last wins; text is bounded", () => {
  const got = hintsOf([hint("a", "ПЕРВАЯ"), hint("a", "ВТОРАЯ"), hint("b", "x".repeat(900))]);
  assert.deepEqual(
    got.map((h) => h.id),
    ["a", "b"],
  );
  assert.equal(got[0].text, "ВТОРАЯ");
  assert.ok([...got[1].text].length <= 601);
  const block = hintsText([msg("m1", [hint("a", "ПЕРВАЯ"), hint("a", "ВТОРАЯ")])]);
  assert.equal(times(block, "ВТОРАЯ"), 1, block);
  assert.doesNotMatch(block, /ПЕРВАЯ/);
});
