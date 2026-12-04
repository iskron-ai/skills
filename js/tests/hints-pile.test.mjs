// Куча дел OpenCode берёт подсказки на сбросе, не с последнего кадра (граф nks-dev: #6751; ревью
// №973, круг 2, п. 3): плагин спрашивает мост своей сессии (метод hints, без сервера); не ответил —
// блок последнего кадра кучи.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hintsText } from "../shared/hints.ts";
import { ME, ME_ID, roomFrame } from "./room-frames.mjs";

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
  f.line.fields = { kind: "text", to: { id: ME_ID, standing: ME, name: "proba" } };
  return f;
}

/** The channel of one root over a stand-in bridge; asks — how the bridge answers `hints`. */
function channel(answer) {
  const prompts = [];
  const asked = [];
  const bridge = {
    request: async (method) => {
      asked.push(method);
      return answer(asked.length);
    },
  };
  const ctx = {
    session: {
      get: async () => ({ id: "A" }), // the host calls the session live (host.ts accepting)
      prompt: async (p) => (prompts.push(p.text), { id: "in-1" }),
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
  return { ch, prompts, asked };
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
// подтверждает его — долг открыт (мосту — следующий ответ тула); кадр, открывающий ход, несёт
// блок и подтверждает его печать мосту сессии (локально, метод shown).
test("a steer into an active OpenCode turn carries no hint block and no ack; a prompt opening a turn carries and acks it", async () => {
  const sealed = hintsText([
    { id: "weave:r1#5", kind: "weave", need: ["k"], text: TEXT, nodes: [] },
  ]);
  const c = channel(() => ({ ok: true }));
  const direct = (id) => {
    const f = {
      type: "message",
      id,
      body: id,
      provenance: { from_standing: "@a:b", from_karta_seq: 48 },
    };
    c.ch.onEvent("A", { data: { kind: "frame", frame: f, raw: JSON.stringify(f), hints: sealed } });
  };
  c.ch.status("A", true); // the session's turn runs
  direct("ШАГ-1");
  for (let i = 0; i < 40 && !c.prompts.length; i++) await pause(25);
  assert.equal(c.prompts.length, 1, "the word did not reach the session");
  assert.doesNotMatch(
    c.prompts[0],
    new RegExp(TEXT),
    `a steer into a running turn:\n${c.prompts[0]}`,
  );
  await pause(50);
  assert.ok(!c.asked.includes("iskron/shown"), "a steer acked a block it did not show");
  c.ch.status("A", false); // idle
  direct("ШАГ-2");
  for (let i = 0; i < 40 && c.prompts.length < 2; i++) await pause(25);
  assert.equal(c.prompts[1].split(TEXT).length - 1, 1, c.prompts[1]);
  for (let i = 0; i < 40 && !c.asked.includes("iskron/shown"); i++) await pause(25);
  assert.ok(c.asked.includes("iskron/shown"), "the prompt that opened a turn did not ack");
});
