// Куча дел OpenCode берёт подсказки на сбросе, не с последнего кадра (граф nks-dev: #6751; ревью
// №973, круг 2, п. 3): плагин спрашивает мост своей сессии (метод hints, без сервера); не ответил —
// блок последнего кадра кучи.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hintsText } from "../shared/hints.ts";
import { ME, ME_SEAT, roomFrame } from "./room-frames.mjs";

process.env.ISKRON_OPENCODE_BATCH_MS = "300";
// A prompt not taken within this frees its pile for the next flush (channel.ts PENDING_MAX_MS).
process.env.ISKRON_OPENCODE_PENDING_MS = "200";
const { setupChannel } = await import("../opencode/channel.ts");

const TEXT = "ПРОТКИ запись #5";
const BLOCK = `Пропущенные подсказки — ход по ним ещё не сделан:\n— ${TEXT}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** A deferred word to the seat: it waits in the case pile, flushed by its window. */
function word(entry_id) {
  const f = roomFrame("said", { entry_id, key: "said", stack: "defer", body: `СЛОВО-${entry_id}` });
  f.line.fields = { kind: "text", to: { ...ME_SEAT, standing: ME, name: "proba" } };
  return f;
}

/** The channel of one root over a stand-in bridge; asks — how the bridge answers `hints`. */
function channel(answer) {
  const prompts = [];
  const asked = [];
  const shown = []; // the seals acked to the bridge
  const bridge = {
    request: async (method, params) => {
      asked.push(method);
      if (method === "iskron/shown") shown.push(params?.seal);
      return answer(asked.length);
    },
  };
  const ctx = {
    session: {
      get: async () => ({ id: "A" }), // the host calls the session live (host.ts accepting)
      prompt: async (p) => (prompts.push(p.text), { id: `in-${prompts.length}` }),
    },
  };
  const leads = { ended: () => false, launcherOf: () => null, bridgeOf: () => bridge };
  const ch = setupChannel(
    ctx,
    () => {},
    () => "A",
    new Map(),
    () => {},
    leads,
  );
  return { ch, prompts, asked, shown };
}

const pile = async (c, hints) => {
  const f = word(91);
  c.ch.onEvent("A", {
    data: { kind: "frame", frame: f, raw: JSON.stringify(f), ...(hints && { hints }) },
  });
  for (let i = 0; i < 40 && !c.prompts.length; i++) await pause(50);
  assert.equal(c.prompts.length, 1, "the pile was not flushed into a prompt");
  assert.match(c.prompts[0], /СЛОВО-91/);
  return c.prompts[0];
};

test("a hint cleared between the pile's frame and its flush is not in the turn", async () => {
  const c = channel(() => ({ hints: "" }));
  const text = await pile(c, BLOCK);
  assert.doesNotMatch(text, new RegExp(TEXT), `a cleared hint woke with the pile:\n${text}`);
  assert.deepEqual(c.asked, ["iskron/hints"], "the flush did not ask its bridge");
});

test("a hint given between the pile's frame and its flush wakes with it", async () => {
  const c = channel(() => ({ hints: BLOCK }));
  const text = await pile(c, undefined);
  assert.equal(text.split(TEXT).length - 1, 1, `the hint open at the flush, once:\n${text}`);
});

test("no answer from the bridge: the pile wakes with its latest frame's block", async () => {
  const c = channel(() => Promise.reject(new Error("bridge gone")));
  const text = await pile(c, BLOCK);
  assert.equal(text.split(TEXT).length - 1, 1, text);
});

// Ревью №973, круг 3, п. 2: вопрос на сбросе не даёт поздней куче обогнать раннюю.
test("a slow hints answer to the earlier pile does not let the later pile overtake it", async () => {
  const c = channel(async (n) => (n === 1 ? (await pause(800), { hints: "" }) : { hints: "" }));
  const send = (f) =>
    c.ch.onEvent("A", { data: { kind: "frame", frame: f, raw: JSON.stringify(f) } });
  send(word(91));
  await pause(400); // the first pile flushed, its ask hangs; its prompt is not taken
  send(word(92)); // the next pile goes when the untaken prompt's wait (200 ms) is over
  for (let i = 0; i < 60 && c.prompts.length < 2; i++) await pause(50);
  assert.equal(c.prompts.length, 2, c.prompts.join("\n---\n"));
  assert.match(c.prompts[0], /СЛОВО-91/, "the earlier pile went second");
  assert.match(c.prompts[1], /СЛОВО-92/);
});

// Ревью №973, круг 5, п. 3 (#5048): кадр, вложенный steer'ом в идущий ход, блока не несёт и не
// подтверждает его — долг открыт (мосту — следующий ответ тула); кадр, открывающий ход, несёт блок.
// Круг 6, п. 2: принятие промпта в очередь — не показ: печать блока подтверждается мосту сессии
// (локально, метод shown) только на session.inbox.delivered этого элемента; отменённый — ничего.
const sealed = hintsText([{ id: "weave:r1#5", kind: "weave", need: ["k"], text: TEXT, nodes: [] }]);
const seal = /⟨([^⟩]+)⟩/.exec(sealed)[1];
function directTo(c) {
  return (id) => {
    const f = {
      type: "message",
      id,
      body: id,
      provenance: { from_standing: "@a:b", from_karta_seq: 48 },
    };
    c.ch.onEvent("A", { data: { kind: "frame", frame: f, raw: JSON.stringify(f), hints: sealed } });
  };
}
const DELIVERED = "session.inbox.delivered";

test("a steer into an active OpenCode turn carries no hint block and acks none", async () => {
  const c = channel(() => ({ ok: true }));
  c.ch.status("A", true); // the session's turn runs
  directTo(c)("ШАГ-1");
  for (let i = 0; i < 40 && !c.prompts.length; i++) await pause(25);
  assert.equal(c.prompts.length, 1, "the word did not reach the session");
  assert.doesNotMatch(
    c.prompts[0],
    new RegExp(TEXT),
    `a steer into a running turn:\n${c.prompts[0]}`,
  );
  c.ch.taken("A", "in-1", DELIVERED);
  await pause(50);
  assert.deepEqual(c.shown, [], "a steer acked a block it did not show");
});

test("a prompt opening a turn carries the block; admitted it acks nothing, delivered it acks its seal", async () => {
  const c = channel(() => ({ ok: true }));
  directTo(c)("ШАГ-2");
  for (let i = 0; i < 40 && !c.prompts.length; i++) await pause(25);
  assert.equal(c.prompts[0].split(TEXT).length - 1, 1, c.prompts[0]);
  await pause(100);
  assert.deepEqual(c.shown, [], "the prompt's admission to the queue acked the block");
  c.ch.taken("A", "in-1", DELIVERED);
  for (let i = 0; i < 40 && !c.shown.length; i++) await pause(25);
  assert.deepEqual(c.shown, [seal], "the delivered prompt did not ack its block");
});

// Ревью №973, круг 7: куча дел идёт в очередь (queue) — открывает НОВЫЙ ход после идущего, поэтому
// и при занятой сессии несёт блок и подтверждает его на доставке; без блока — только steer.
test("a busy session: a queued case pile carries the block and acks it on delivery; a steer does not", async () => {
  const c = channel(() => ({ hints: sealed }));
  c.ch.status("A", true); // the session's turn runs
  await pile(c, sealed);
  assert.equal(
    c.prompts[0].split(TEXT).length - 1,
    1,
    `a queued pile lost its block:\n${c.prompts[0]}`,
  );
  await pause(100);
  assert.deepEqual(c.shown, [], "admitted to the queue, it acked");
  c.ch.taken("A", "in-1", DELIVERED);
  for (let i = 0; i < 40 && !c.shown.length; i++) await pause(25);
  assert.equal(c.shown.length, 1, "the delivered pile did not ack its block");
  directTo(c)("ШАГ-5"); // steered into the still running turn
  for (let i = 0; i < 40 && c.prompts.length < 2; i++) await pause(25);
  assert.doesNotMatch(
    c.prompts[1],
    new RegExp(TEXT),
    `a steer carried the block:\n${c.prompts[1]}`,
  );
});

test("a cancelled prompt acks nothing: the hint stays open for the reply", async () => {
  const c = channel(() => ({ ok: true }));
  directTo(c)("ШАГ-3");
  for (let i = 0; i < 40 && !c.prompts.length; i++) await pause(25);
  c.ch.taken("A", "in-1", "session.inbox.cancelled");
  await pause(100);
  assert.deepEqual(c.shown, [], "a cancelled prompt acked its block");
});

test("a delivery seen before the prompt's answer still acks it once the answer names it", async () => {
  const c = channel(() => ({ ok: true }));
  c.ch.taken("A", "in-1", DELIVERED); // OpenCode's event overtook the prompt's answer
  directTo(c)("ШАГ-4");
  for (let i = 0; i < 40 && !c.shown.length; i++) await pause(25);
  assert.deepEqual(c.shown, [seal]);
});
