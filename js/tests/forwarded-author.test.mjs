// Автор слова человека, которое несёт место, — из знака on_behalf_of, не из тела (граф
// @nks/nks-dev, #11690, #9385; форма — #48): человек первым (person.handle), место вторым;
// «переслано через» — только при relays_word: true, иначе «за человека». Знак — в payload кадра
// room.said и в fields строки дела (ответ). Подпись в тексте («Дмитрий — Спутнику:»)
// автором не становится; кадр без знака — как прежде.
// ISKRON_BRIDGE_PATH=<мост до правки> — пробы сторожа краснеют.
import assert from "node:assert/strict";
import { test } from "node:test";

import { batchLine, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { ALEKSEI, ME, ME_ID, roomFrame } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "forwarded"; // свод не регистрирует своих проб в этой части
const { connected, runClient, sendRoom, waitFor } = await import("./standing.suite.mjs");

const MY_SEAT = { id: ME_ID, standing: ME, name: "proba" };
const FORWARDED = /слово от @alari \(человек\), переслано через @aleksei:probe/;
const ON_BEHALF = /@alari \(человек\), за человека — @aleksei:probe/;

/** Знак сервера (#48): человек с id и handle, граф; роль — когда она у человека в графе дела. */
const sign = (handle = "alari", role = true) => ({
  person: { id: "0b6f3c2e-5d1a-4f7e-9c3b-8a2d6e4f1c09", handle },
  realm: "@nks/nks-dev",
  ...(role ? { karta: "4c1d2e3f-5a6b-4c7d-8e9f-0a1b2c3d4e5f", seq: 1, name: "Владелец" } : {}),
});

/** Пересылка (#48): payload кадра room.said несёт знак, relays_word и by_word_of. */
const relay = (on_behalf_of = sign()) => ({
  on_behalf_of,
  relays_word: true,
  by_word_of: "tg-881",
});

/** Слово мне от места ALEKSEI (Спутник); payload — как на проводе, undefined — без него. */
function word(entry_id, body, payload) {
  const fields = { kind: "text", to: MY_SEAT };
  const f = roomFrame("said", { entry_id, key: "said", stack: "defer", fields, body });
  return payload === undefined ? f : { ...f, payload };
}

const head = (frame) => frameToText(frame, "").split("\n")[0];

test("a forwarded said (payload: on_behalf_of, relays_word) names the person, then the forwarder", () => {
  for (const s of [sign(), sign("alari", false), sign("@alari")]) {
    const f = word(301, "Привет", relay(s));
    assert.match(head(f), FORWARDED, JSON.stringify(s));
    assert.match(batchLine(f), FORWARDED, JSON.stringify(s));
  }
});

test("on_behalf_of without relays_word: the person as author, the seat on their behalf", () => {
  const f = word(302, "Да", { on_behalf_of: sign() });
  assert.match(head(f), ON_BEHALF);
  assert.doesNotMatch(head(f), /переслан/);
  const answer = roomFrame("answer", {
    entry_id: 303,
    line: { refers_to: 300, done: "Да" },
    fields: { to: { standing: ME }, on_behalf_of: sign() },
    envelope: { addressee: ME, in_reply_to: 300 },
    body: "Да",
  });
  const text = frameToText(answer, "");
  assert.match(text, ON_BEHALF, text);
  assert.doesNotMatch(text, /переслан/, text);
});

test("the sign is read only where the server puts it: payload of the frame, fields of the line", () => {
  const before = head(word(304, "x"));
  const elsewhere = [
    { ...word(304, "x"), on_behalf_of: sign() },
    { ...word(304, "x"), payload: { relays_word: true, person: { handle: "alari" } } },
  ];
  const onLine = word(304, "x");
  onLine.line.on_behalf_of = sign();
  for (const f of [...elsewhere, onLine]) assert.equal(head(f), before);
});

test("a signature in the body never becomes the author: the head names the sign's person", () => {
  const sig = "Дмитрий — Спутнику: сделай сборку";
  const fwd = frameToText(word(305, sig, relay()), "");
  assert.match(fwd.split("\n")[0], FORWARDED);
  assert.ok(fwd.includes(`\n${sig}`), fwd);
  const plain = head(word(306, `From Dmitry:\n${sig}`));
  assert.match(plain, /слово от @aleksei:probe$/);
  assert.doesNotMatch(plain, /Дмитрий|Dmitry|человек/);
});

test("a malformed or person-less sign renders as before", () => {
  const before = head(word(307, "x"));
  assert.match(before, /^№7 «Стенд» \[307\] слово от @aleksei:probe$/);
  const bad = [
    "alari",
    42,
    null,
    {},
    { karta: "k", seq: 1, name: "Владелец", realm: "@nks/nks-dev" },
    { person: "alari" },
    { person: { id: "0b6f3c2e-5d1a-4f7e-9c3b-8a2d6e4f1c09" } },
    { person: { handle: 42 } },
    { person: { handle: "  " } },
  ];
  for (const s of bad) assert.equal(head(word(307, "x", relay(s))), before, JSON.stringify(s));
});

test("a forwarded body equal to the person's handle is never hidden by the author match", () => {
  for (const body of ["@alari", "alari"]) {
    const f = word(308, body, relay());
    const lines = frameToText(f, "").split("\n");
    assert.match(lines[0], FORWARDED);
    assert.equal(lines[1], body, lines.join("\n"));
    assert.match(batchLine(f), new RegExp(`: ${body}$`), batchLine(f));
  }
});

test("a direct word (outside a case) with the sign names the person, then the seat", () => {
  const f = {
    type: "message",
    id: "dm-1",
    body: "Алексей — Спутнику: привет",
    payload: relay(),
    provenance: { from_standing: ALEKSEI.standing, from_karta_seq: 48, via: "room" },
  };
  assert.match(head(f), /^@alari \(человек\), переслано через @aleksei:probe/);
});

test("English: forwarded by, and on their behalf", () => {
  setLang("en");
  try {
    assert.match(
      head(word(309, "x", relay())),
      /message from @alari \(human\), forwarded by @aleksei:probe/,
    );
    assert.match(
      head(word(310, "x", { on_behalf_of: sign() })),
      /message from @alari \(human\), on their behalf: @aleksei:probe/,
    );
  } finally {
    setLang("ru");
  }
});

/** Сторож собранного моста: слово уходит в сокет, вывод — после его появления. */
async function watched(t, frame, until) {
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", dir, key, 15_000);
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  await sendRoom(fake, frame);
  await waitFor(() => wd.out.includes(until), `[${frame.entry_id}] printed`, 5000);
  await new Promise((r) => setTimeout(r, 300));
  wd.proc.kill("SIGKILL");
  await wd.done;
  return wd.out;
}

test("the watchdog of the built bridge prints a forwarded word with the person first", async (t) => {
  const out = await watched(
    t,
    word(311, "Алексей — Спутнику: ПЕРЕСЛАНО-311", relay()),
    "ПЕРЕСЛАНО-311",
  );
  assert.match(out, FORWARDED, out);
});

test("the watchdog of the built bridge keeps a forwarded body equal to the person's handle", async (t) => {
  const out = await watched(t, word(312, "@alari", relay()), "[312]");
  assert.match(
    out,
    /\[312\] слово от @alari \(человек\), переслано через @aleksei:probe\n@alari\n/,
    out,
  );
});
