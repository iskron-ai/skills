// Автор слова человека, которое несёт место Спутника, — из знака on_behalf_of в line.fields,
// не из тела (граф @nks/nks-dev, #11690, #9385; образцы #48 — ./forward-samples.mjs).
// Пересылка (said с relays_word: true) ставит человека первым, место — вторым; прочая
// запись со знаком (ответ Спутника за человека) — автор место, «за человека». Хэндл null —
// знак остаётся: имя роли человека, иначе «человека без хэндла». Подпись в тексте автором не
// становится; кадр без знака — как прежде.
// ISKRON_BRIDGE_PATH=<мост до правки> — пробы сторожа краснеют.
import assert from "node:assert/strict";
import { test } from "node:test";

import { batchLine, foldAsides, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { roomKind } from "../shared/room-kinds.ts";
import { sample as raw, SAMPLE_LINE } from "./forward-samples.mjs";
import { ME, ME_ID } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "forwarded"; // свод не регистрирует своих проб в этой части
const { connected, runClient, sendRoom, waitFor } = await import("./standing.suite.mjs");

const SEAT = "@alari:companion";
const FORWARDED = /слово от @alari \(человек\), переслано через @alari:companion/;
const HEAD =
  '№31 (realm="@alari/nks-dev") «…» [14] слово от @alari (человек), переслано через @alari:companion';

/**
 * Образец кадра, адресованный месту кадра: образец даёт `to` «при адресате» (#48 [347]),
 * без него слово в деле — счёт, не строка (#6574). Правка change может назвать свой `to`.
 */
const sample = (change = () => {}) =>
  raw((f) => {
    change(f);
    if (f.line?.fields) f.line.fields.to ??= { id: f.to_standing_id, standing: f.to_standing };
  });

const head = (frame) => frameToText(frame, "").split("\n")[0];
const noSign = (f) => {
  delete f.line.fields.on_behalf_of;
  delete f.line.fields.relays_word;
  delete f.line.fields.by_word_of;
};

test("the sample frame: the person from line.fields.on_behalf_of first, the companion second", () => {
  const f = sample();
  assert.deepEqual(frameToText(f, "").split("\n").slice(0, 2), [
    HEAD,
    "<текст сообщения человека>",
  ]);
  assert.match(batchLine(f), FORWARDED);
});

test("a frame carrying the sample history-shaped line (with done) renders the same head", () => {
  assert.equal(head(sample((f) => (f.line = structuredClone(SAMPLE_LINE)))), HEAD);
});

test("handle null keeps the sign: the role name, else a person without a handle — never the companion", () => {
  const withRole = sample((f) => (f.line.fields.on_behalf_of.person.handle = null));
  assert.match(
    head(withRole),
    /слово от <роль человека> \(человек\), переслано через @alari:companion$/,
  );
  const bare = sample((f) => {
    const s = f.line.fields.on_behalf_of;
    s.person.handle = null;
    delete s.karta;
    delete s.seq;
    delete s.name;
  });
  assert.match(head(bare), /слово от человека без хэндла, переслано через @alari:companion$/);
  for (const f of [withRole, bare]) assert.doesNotMatch(head(f), /слово от @alari:companion/);
  const bareOwn = sample((f) => {
    f.line.fields.on_behalf_of = { person: { id: "<uuid учётки человека>", handle: null } };
    delete f.line.fields.relays_word;
  });
  assert.match(head(bareOwn), /слово от @alari:companion за человека без хэндла$/);
});

test("without relays_word the companion stays the author, on the person's behalf", () => {
  const said = sample((f) => delete f.line.fields.relays_word);
  assert.match(head(said), /слово от @alari:companion за человека @alari$/);
  const answer = (relays) =>
    sample((f) => {
      f.event_kind = "room.answer";
      f.kind = "answer";
      Object.assign(f.line, { kind: "answer", refers_to: 101, done: "Да" });
      f.line.fields = { to: { id: f.to_standing_id, standing: f.to_standing } };
      f.line.fields.on_behalf_of = structuredClone(SAMPLE_LINE.fields.on_behalf_of);
      if (relays) f.line.fields.relays_word = true;
      f.in_reply_to = 101;
      f.body = "Да";
    });
  for (const a of [answer(false), answer(true)]) {
    const text = frameToText(a, "");
    assert.match(text, /@alari:companion за человека @alari отвечает на \[101\]: «Да»/, text);
    assert.doesNotMatch(text, /переслан/, text);
  }
});

test("a signature in the body never becomes the author", () => {
  const sig = "Дмитрий — Спутнику: сделай сборку";
  const text = frameToText(
    sample((f) => (f.body = sig)),
    "",
  );
  assert.equal(text.split("\n")[0], HEAD);
  assert.ok(text.includes(`\n${sig}`), text);
  const plain = head(sample((f) => (noSign(f), (f.body = `From Dmitry:\n${sig}`))));
  assert.match(plain, /слово от @alari:companion$/);
  assert.doesNotMatch(plain, /Дмитрий|Dmitry|человек/);
});

test("a malformed or misplaced sign renders as a frame without one", () => {
  const before = head(sample(noSign));
  assert.match(before, /^№31 \(realm="@alari\/nks-dev"\) «…» \[14\] слово от @alari:companion$/);
  const bad = ["alari", 42, null, {}, { person: "alari" }, { person: { handle: 42 } }];
  bad.push({ person: { id: "", handle: "  " } }, { realm: "@alari/nks-dev", seq: 3, name: "x" });
  for (const s of bad)
    assert.equal(head(sample((f) => (f.line.fields.on_behalf_of = s))), before, JSON.stringify(s));
  const payload = sample((f) => {
    f.payload = structuredClone(f.line.fields);
    noSign(f);
  });
  assert.equal(head(payload), before, "the frame has no payload key: it is not read");
});

test("a forwarded body equal to the person's handle is never hidden by the author match", () => {
  for (const body of ["@alari", "alari"]) {
    const f = sample((x) => (x.body = body));
    assert.deepEqual(frameToText(f, "").split("\n").slice(0, 2), [HEAD, body]);
    assert.match(batchLine(f), new RegExp(`: ${body}$`), batchLine(f));
  }
});

test("a companion's own word and its forward to the same addressee never fold together", () => {
  const aside = (signed) =>
    sample((f) => {
      if (!signed) noSign(f);
      f.line.fields.to = { id: "<uuid другого места>", standing: "@x:other" };
      f.body = "";
      f.body_withheld = true;
    });
  const own = aside(false);
  const fwd = aside(true);
  assert.notEqual(roomKind(own).aside.pair, roomKind(fwd).aside.pair);
  assert.deepEqual(foldAsides([own, fwd]), [1, 1]);
  assert.deepEqual(foldAsides([fwd, aside(true)]), [null, 2]);
});

test("a direct word (outside a case) with the sign names the person, then the seat", () => {
  const f = sample((x) => delete x.room);
  assert.match(head(f), /^@alari \(человек\), переслано через @alari:companion/);
});

test("English: forwarded by, on behalf of, a person without a handle", () => {
  setLang("en");
  try {
    assert.match(head(sample()), /message from @alari \(human\), forwarded by @alari:companion$/);
    assert.match(
      head(sample((f) => delete f.line.fields.relays_word)),
      /message from @alari:companion on behalf of @alari$/,
    );
    const bare = sample(
      (f) => (f.line.fields.on_behalf_of = { person: { id: "u", handle: null } }),
    );
    assert.match(head(bare), /message from a person without a handle, forwarded by/);
  } finally {
    setLang("ru");
  }
});

/** Сторож собранного моста: образец кадра на моё место, вывод — после его появления. */
async function watched(t, frame, until) {
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", dir, key, 15_000);
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  const mine = { ...frame, to_standing_id: ME_ID, to_standing: ME };
  mine.line = { ...frame.line, fields: { ...frame.line.fields, to: { id: ME_ID, standing: ME } } };
  await sendRoom(fake, mine);
  await waitFor(() => wd.out.includes(until), `[${frame.entry_id}] printed`, 5000);
  await new Promise((r) => setTimeout(r, 300));
  wd.proc.kill("SIGKILL");
  await wd.done;
  return wd.out;
}

test("the watchdog of the built bridge prints the sample forward with the person first", async (t) => {
  const out = await watched(
    t,
    sample((f) => (f.body = "ПЕРЕСЛАНО-14")),
    "ПЕРЕСЛАНО-14",
  );
  assert.ok(out.includes(`${HEAD}\nПЕРЕСЛАНО-14\n`), out);
});

test("the watchdog of the built bridge keeps a forwarded body equal to the person's handle", async (t) => {
  const out = await watched(
    t,
    sample((f) => (f.body = "@alari")),
    "[14]",
  );
  assert.ok(out.includes(`${HEAD}\n@alari\n`), out);
});

test("the watchdog of the built bridge keeps the companion as author without relays_word", async (t) => {
  const f = sample((x) => (delete x.line.fields.relays_word, (x.body = "СВОЁ-14")));
  const out = await watched(t, f, "СВОЁ-14");
  assert.match(out, new RegExp(`слово от ${SEAT} за человека @alari\\nСВОЁ-14`), out);
});
