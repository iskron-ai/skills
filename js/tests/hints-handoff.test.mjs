// Пропущенные подсказки (граф nks-dev: #6751; дело №6254): в этом PR из побудки их читает только
// OpenCode (архитектор, №6254 [147]). pi ключа моста не объявляет — мост оставляет подсказки его
// сессии в теле ответа тула; блок, если событие его всё же несёт, pi не показывает ни в ходе,
// который открывает, ни во вручении графа, ни в сложенных счетах.
import assert from "node:assert/strict";
import { test } from "node:test";

import { addressed, ask, directWord, graphPosed } from "./room-frames.mjs";

const { setupChannel: piChannel } = await import("../extension/channel.ts");
const { hintsText } = await import("../shared/hints.ts");

const TEXT = "ПОДСКАЗКА-не-привязано-ни-к-какому-превращению";
const HINT = { id: "weave:r1#5", kind: "weave", need: ["anga:r1#5"], text: TEXT, nodes: [5] };
const BLOCK = hintsText([HINT]);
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

test("pi shows no hint block: not in a turn it opens, nor one it steers into", async () => {
  const { sent, deliver, state } = await pi();
  state.idle = false;
  deliver(frameEv(withHint(directWord("dw-1"))));
  state.idle = true;
  deliver(frameEv(withHint(directWord("dw-2"))));
  const woke = sent.filter((m) => m.trigger === true);
  assert.equal(woke.length, 2, JSON.stringify(sent));
  for (const m of woke) assert.doesNotMatch(m.text, new RegExp(TEXT), m.text);
});

test("pi: the graph handoff into a turn a person started carries no hint block", async () => {
  const { sent, on, deliver } = await pi();
  deliver(frameEv(withHint(graphPosed("g-5", 5))));
  assert.deepEqual(sent, [], "a graph event raised a turn");
  const next = await on.get("before_agent_start")();
  assert.match(next.message.content, /5/, "the handoff carries the graph event");
  assert.doesNotMatch(next.message.content, new RegExp(TEXT), next.message.content);
});

test("pi: neither a wake nor a fold of counts into the next turn carries the block", async () => {
  const { sent, deliver } = await pi();
  deliver(frameEv(withHint(addressed(82)))); // a record to another seat: a count in the fold
  deliver(frameEv(withHint(ask(92)))); // a question to the seat: a wake
  assert.ok(
    sent.some((m) => m.trigger === true),
    "the addressed frame woke no turn",
  );
  for (const m of sent) assert.doesNotMatch(m.text, new RegExp(TEXT), m.text);
});
