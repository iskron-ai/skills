// Блок пропущенных подсказок едет только с побудкой (граф nks-dev: #6751; ревью №973, п. 2):
// граф-вручение pi в ход, начатый человеком, и сложенные счёта его не несут — их текст в чужой
// ход не будит агента. Подсказка дана кадру в обеих формах: полем кадра (как штамповал мост до
// ревью) и блоком события (как мост штампует на отправке побудки).
import assert from "node:assert/strict";
import { test } from "node:test";

import { addressed, ask, graphPosed } from "./room-frames.mjs";

const { setupChannel: piChannel } = await import("../extension/channel.ts");

const TEXT = "ПОДСКАЗКА-не-привязано-ни-к-какому-превращению";
const HINT = { id: "weave:r1#5", kind: "weave", need: ["anga:r1#5"], text: TEXT, nodes: [5] };
const BLOCK = `Пропущенные подсказки — ход по ним ещё не сделан:\n— ${TEXT}`;
const withHint = (f) => ({ ...f, "iskron/hints": [HINT] });
const frameEv = (f) => ({
  data: { kind: "frame", frame: f, raw: JSON.stringify(f), hints: BLOCK },
});

async function pi() {
  const sent = [];
  const on = new Map();
  const deliver = piChannel({
    on: (name, fn) => on.set(name, fn),
    sendMessage: (m, o) => sent.push({ text: m.content, trigger: o?.triggerTurn }),
  });
  await on.get("session_start")?.({}, { isIdle: () => true });
  return { sent, on, deliver };
}

test("pi: the graph handoff into a turn a person started carries no hint block", async () => {
  const { sent, on, deliver } = await pi();
  deliver(frameEv(withHint(graphPosed("g-5", 5))));
  assert.deepEqual(sent, [], "a graph event raised a turn");
  const next = await on.get("before_agent_start")();
  assert.match(next.message.content, /5/, "the handoff carries the graph event");
  assert.doesNotMatch(next.message.content, new RegExp(TEXT), next.message.content);
});

test("pi: a wake carries the block once; a fold of counts into the next turn does not", async () => {
  const { sent, deliver } = await pi();
  deliver(frameEv(withHint(addressed(82)))); // a record to another seat: a count in the fold
  deliver(frameEv(withHint(ask(92)))); // a question to the seat: a wake
  const woke = sent.filter((m) => m.trigger === true);
  const quiet = sent.filter((m) => m.trigger !== true);
  assert.ok(woke.length, "the addressed frame woke no turn");
  for (const m of woke) assert.equal(m.text.split(TEXT).length - 1, 1, m.text);
  for (const m of quiet) assert.doesNotMatch(m.text, new RegExp(TEXT), m.text);
});
