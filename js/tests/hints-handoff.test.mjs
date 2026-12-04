// Блок пропущенных подсказок едет только с побудкой (граф nks-dev: #6751; ревью №973, п. 2):
// граф-вручение pi в ход, начатый человеком, и сложенные счёта его не несут — их текст в чужой
// ход не будит агента. Подсказка дана кадру в обеих формах: полем кадра (как штамповал мост до
// ревью) и блоком события (как мост штампует на отправке побудки).
import assert from "node:assert/strict";
import { test } from "node:test";

import { addressed, ask, directWord, graphPosed } from "./room-frames.mjs";

const { setupChannel: piChannel, shownBy } = await import("../extension/channel.ts");
const { hintsText } = await import("../shared/hints.ts");

const TEXT = "ПОДСКАЗКА-не-привязано-ни-к-какому-превращению";
const HINT = { id: "weave:r1#5", kind: "weave", need: ["anga:r1#5"], text: TEXT, nodes: [5] };
const BLOCK = hintsText([HINT]);
const acks = []; // what pi acked to its bridge (round 5): the seals of blocks it showed
shownBy?.((seal) => acks.push(seal));
const withHint = (f) => ({ ...f, "iskron/hints": [HINT] });
const frameEv = (f) => ({
  data: { kind: "frame", frame: f, raw: JSON.stringify(f), hints: BLOCK },
});

async function pi() {
  const sent = [];
  const on = new Map();
  const state = { idle: true };
  const deliver = piChannel({
    on: (name, fn) => on.set(name, fn),
    sendMessage: (m, o) =>
      sent.push({ text: m.content, trigger: o?.triggerTurn, as: o?.deliverAs }),
  });
  await on.get("session_start")?.({}, { isIdle: () => state.idle });
  return { sent, on, deliver, state };
}

// Ревью №973, круг 4, п. 3: кадр, вложенный в идущий ход (steer), блока не несёт — долг остаётся
// открытым; кадр, открывающий ход (агент свободен), несёт.
test("pi: a frame steered into a running turn carries no hint block; one that opens a turn does", async () => {
  const { sent, deliver, state } = await pi();
  state.idle = false; // the agent's turn runs
  deliver(frameEv(withHint(directWord("dw-1"))));
  const steered = sent.filter((m) => m.trigger === true);
  assert.equal(steered.length, 1, JSON.stringify(sent));
  assert.equal(steered[0].as, "steer", "the frame did not go into the running turn");
  assert.doesNotMatch(steered[0].text, new RegExp(TEXT), steered[0].text);
  await new Promise((r) => setTimeout(r, 10));
  const before = acks.length;
  state.idle = true;
  deliver(frameEv(withHint(directWord("dw-2"))));
  const opened = sent.filter((m) => m.trigger === true).slice(1);
  assert.equal(opened.length, 1, JSON.stringify(sent));
  assert.equal(opened[0].text.split(TEXT).length - 1, 1, opened[0].text);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(before, acks.length - 1, "the turn it opened acked once; the steer none");
  assert.equal(acks.at(-1), /⟨([0-9a-f]{8})⟩/.exec(BLOCK)[1]);
});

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
