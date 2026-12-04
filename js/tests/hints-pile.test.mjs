// Куча дел OpenCode берёт подсказки на сбросе, не с последнего кадра (граф nks-dev: #6751; ревью
// №973, круг 2, п. 3): плагин спрашивает мост своей сессии (метод hints, без сервера); не ответил —
// блок последнего кадра кучи.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ME, ME_ID, roomFrame } from "./room-frames.mjs";

process.env.ISKRON_OPENCODE_BATCH_MS = "300";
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
      return answer();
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
