// Строка-подпись кадра и двери, что её показывают (граф @nks/nks-dev, #14767–#14771): человек
// видит одну строку, модель получает весь текст. Подпись считается от фактов конверта, тело в неё
// не попадает; слово человека и ждущая карточка называются первыми.
import assert from "node:assert/strict";
import { test } from "node:test";

import { fold, setupFeed } from "../extension/feed.ts";
import { lay } from "../opencode/lay.ts";
import { CAPTION_MAX, captionOf } from "../shared/frame-caption.ts";
import { setLang } from "../shared/lang.ts";
import { frameTurn, takesToolOutput } from "../watchdog/codexturn.ts";
import { ask, ME, ME_SEAT, roomFrame } from "./room-frames.mjs";

const said = (entry_id, body = "ТЕЛО СЛОВА") => {
  const f = roomFrame("said", { entry_id, key: "said", stack: "interrupt", body });
  f.id = `f-${entry_id}`;
  f.line.fields = { kind: "text", to: { ...ME_SEAT, standing: ME, name: "proba" } };
  return f;
};
const person = {
  type: "message",
  id: "p-1",
  body: "ТЕЛО ЧЕЛОВЕКА",
  provenance: { from_person: true, user: "dmitry", from_standing: "@dmitry" },
};

test("the caption names the case, the event and the author, never the body", () => {
  const line = captionOf([said(41)]);
  assert.match(line, /^Искрон · дело №7 «Стенд» · слово — /);
  assert.doesNotMatch(line, /ТЕЛО|\n/);
  assert.match(captionOf([person]), /^Искрон · слово — человек @dmitry$/);
});

test("a question that waits and a person's word come before other words; the rest is a number", () => {
  assert.match(captionOf([said(41), said(42), ask(43)]), /вопрос — .*, ждёт ответа · и ещё 2$/);
  assert.match(captionOf([said(41), person]), /человек @dmitry · и ещё 1$/);
});

test("a forwarded word is its person's, an answer on a person's behalf is the seat's", () => {
  const signed = (relays_word) => {
    const f = said(44);
    f.provenance = { from_standing: "@boris:sputnik", user: "boris", from_karta_seq: 5 };
    f.line.fields = {
      ...f.line.fields,
      on_behalf_of: { person: { id: "u-1", handle: "dmitry" } },
      relays_word,
    };
    return captionOf([f]);
  };
  assert.match(signed(true), /слово — человек @dmitry$/);
  assert.match(signed(false), /слово — sputnik$/);
});

test("the caption is one bounded line in the session's language", () => {
  const own = `${"длинное слово ".repeat(60)}\nвторая строка`;
  const line = captionOf([], own);
  assert.equal([...line].length, CAPTION_MAX);
  assert.doesNotMatch(line, /вторая|\n/);
  setLang("en");
  try {
    assert.doesNotMatch(
      captionOf([ask(43)])
        .replace("«Стенд»", "")
        .replace("Стенд", ""),
      /[а-я]/i,
    );
  } finally {
    setLang("ru");
  }
});

const layInto = (session, o = {}) =>
  lay(
    { session },
    {
      sessionID: "s",
      text: "[iskron] весь\nтекст",
      delivery: "steer",
      frames: [said(41)],
      own: "",
      ...o,
    },
    async (p) => void (session.opened ??= []).push(p),
  );

test("OpenCode: the frame is a synthetic message under a caption, opened before it is laid", async () => {
  const got = [];
  const session = { synthetic: async (o) => (got.push(o), { id: o.id }) };
  assert.equal(await layInto(session), got[0].id);
  assert.equal(got[0].text, "[iskron] весь\nтекст");
  assert.match(got[0].description, /^Искрон · дело №7/);
  assert.equal(session.opened[0].messageID, got[0].id, "the stop knows the message by its id");
  await layInto(session);
  assert.equal(got[1].id, got[0].id, "a repeat of the frame is the same message");
  await layInto(session, { frames: [said(41), said(42)] });
  await layInto(session, { frames: [said(41), said(42)] });
  assert.notEqual(got[2].id, got[3].id, "a pile is no repeat");
});

test("OpenCode: a repeat the host refuses as a conflict is delivered already; another refusal is not", async () => {
  const refusing = (e) => ({
    synthetic: async () => {
      throw e;
    },
  });
  const conflict = new Error("Synthetic input ID conflicts with an existing durable record: x");
  assert.equal(await layInto(refusing(conflict)), null);
  await assert.rejects(layInto(refusing(new Error("down"))), /down/);
});

test("OpenCode without synthetic: the frame goes as a prompt, the host calls its own hook", async () => {
  const got = [];
  const session = { prompt: async (o) => (got.push(o), { id: "i" }) };
  assert.equal(await layInto(session), "i");
  assert.equal(got.length, 1);
  assert.equal(session.opened, undefined);
});

test("Codex: a daemon of 0.180 takes the frame as a tool's output, an older or unnamed one as input", () => {
  const by = (userAgent) => takesToolOutput({ result: { userAgent } });
  assert.equal(by("codex-tui/0.180.0-alpha.5.1 (Mac OS 27.2.1; arm64)"), true);
  assert.equal(
    by(
      "Codex Desktop/0.180.0-alpha.5.1 (Mac OS 27.2.1; arm64) xterm-256color (probe-7047-version; 1)",
    ),
    true,
  );
  assert.equal(by("Codex Desktop/0.179.0 (…)"), false);
  assert.equal(by("Codex Desktop (foo/0.180.0)"), false);
  assert.equal(by("codex-tui/1.0.0"), true);
  assert.equal(by("codex-tui/0.179.3"), false);
  assert.equal(by("fake-codex"), false);
  assert.equal(takesToolOutput(null), false);
  assert.deepEqual(frameTurn("t", "весь\nтекст", true).input, []);
  assert.equal(frameTurn("t", "весь\nтекст", true).toolOutput.output, "весь\nтекст");
  assert.equal(frameTurn("t", "весь\nтекст", false).toolOutput, undefined);
});

test("pi: closed — one line with the key, open — the whole text, never wider than the terminal", () => {
  let draw;
  setupFeed({ registerMessageRenderer: (_type, fn) => (draw = fn) });
  const theme = { fg: (_c, s) => s };
  const message = { content: "[iskron] весь\nтекст", details: { caption: "Искрон · подпись" } };
  const at = (expanded, width) =>
    draw(message, { expanded, outputPad: 1, keyHint: (_id, w) => `ctrl+o ${w}` }, theme).render(
      width,
    );
  assert.deepEqual(at(false, 80), [" Искрон · подпись (ctrl+o развернуть)"]);
  assert.deepEqual(at(false, 20), [" Искрон · подпись"]);
  assert.equal(at(false, 9).length, 1);
  assert.deepEqual(at(true, 80), [" [iskron] весь", " текст"]);
  assert.ok(fold("🫥🫥🫥abc", 4).every((l) => [...l].length <= 4));
  assert.deepEqual(fold("a\u001b[31mb", 20), ["a[31mb"], "an escape in a frame does not draw");
  assert.doesNotThrow(() => setupFeed({}), "an older pi keeps the channel");
});
