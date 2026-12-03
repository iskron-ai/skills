// Автор пересланного слова человека — из поля, не из тела (граф @nks/nks-dev, #11690, #9385):
// запись с on_behalf_of показывает человека первым и переславшее место вторым; подпись
// в тексте («Дмитрий — Спутнику:») автором не становится; кадр без поля — как прежде.
// ISKRON_BRIDGE_PATH=<мост v8.17.2> — проба сторожа краснеет: автором стоит место Спутника.
import assert from "node:assert/strict";
import { test } from "node:test";

import { batchLine, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { ALEKSEI, ME, ME_ID, roomFrame } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "forwarded"; // свод не регистрирует своих проб в этой части
const { connected, runClient, sendRoom, waitFor } = await import("./standing.suite.mjs");

const MY_SEAT = { id: ME_ID, standing: ME, name: "proba" };
const FORWARDED = /слово от @alari \(человек\), переслал @aleksei:probe/;

/** Слово мне от места ALEKSEI (Спутник); onBehalf — знак сервера в line.fields. */
function word(entry_id, body, onBehalf) {
  const fields = { kind: "text", to: MY_SEAT };
  if (onBehalf !== undefined) fields.on_behalf_of = onBehalf;
  return roomFrame("said", { entry_id, key: "said", stack: "defer", fields, body });
}

const head = (frame) => frameToText(frame, "").split("\n")[0];

test("a word with on_behalf_of names the person first and the forwarding seat second", () => {
  const forms = [
    "alari",
    "@alari",
    { karta: "k-1", seq: 1, name: "Владелец", person: "alari" },
    { person: { handle: "alari" } },
    { handle: "@alari" },
  ];
  for (const form of forms) {
    const f = word(301, "Привет", form);
    assert.match(head(f), FORWARDED, JSON.stringify(form));
    assert.match(batchLine(f), FORWARDED, JSON.stringify(form));
  }
});

test("on_behalf_of on the line or on the envelope counts the same as in line.fields", () => {
  const onLine = word(302, "x");
  onLine.line.on_behalf_of = "alari";
  const onEnvelope = { ...word(303, "x"), on_behalf_of: { person: "alari" } };
  for (const f of [onLine, onEnvelope]) assert.match(head(f), FORWARDED);
});

test("a signature in the body never becomes the author: the head names the field's person", () => {
  const sig = "Дмитрий — Спутнику: сделай сборку";
  const fwd = frameToText(word(304, sig, "alari"), "");
  assert.match(fwd.split("\n")[0], FORWARDED);
  assert.ok(fwd.includes(`\n${sig}`), fwd);
  const plain = head(word(305, `From Dmitry:\n${sig}`));
  assert.match(plain, /слово от @aleksei:probe$/);
  assert.doesNotMatch(plain, /Дмитрий|Dmitry|человек/);
});

test("a malformed or person-less on_behalf_of renders as before", () => {
  const before = head(word(306, "x"));
  assert.match(before, /^№7 «Стенд» \[306\] слово от @aleksei:probe$/);
  for (const bad of [42, "", "  ", null, {}, { karta: "k", seq: 1, name: "Владелец" }, ["alari"]])
    assert.equal(head(word(306, "x", bad)), before, JSON.stringify(bad));
});

test("a direct word (outside a case) with on_behalf_of names the person, then the seat", () => {
  const f = {
    type: "message",
    id: "dm-1",
    body: "Алексей — Спутнику: привет",
    on_behalf_of: "alari",
    provenance: { from_standing: ALEKSEI.standing, from_karta_seq: 48, via: "room" },
  };
  assert.match(head(f), /^@alari \(человек\), переслал @aleksei:probe/);
});

test("English: word of the person, forwarded by the seat", () => {
  setLang("en");
  try {
    assert.match(
      head(word(307, "x", "alari")),
      /message from @alari \(human\), forwarded by @aleksei:probe/,
    );
  } finally {
    setLang("ru");
  }
});

test("the watchdog of the built bridge prints a forwarded word with the person first", async (t) => {
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", dir, key, 15_000);
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  await sendRoom(fake, word(311, "Алексей — Спутнику: ПЕРЕСЛАНО-311", { person: "alari" }));
  await waitFor(() => wd.out.includes("ПЕРЕСЛАНО-311"), "the forwarded word", 5000);
  wd.proc.kill("SIGKILL");
  await wd.done;
  assert.match(wd.out, FORWARDED, wd.out);
});
