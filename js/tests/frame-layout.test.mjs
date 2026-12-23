// Probes for a wake laid out from its frames (graph @nks/nks-dev, #14553, #14555): records of one
// case gathered by several wakes under one head with one window, sections by who waits, one
// snapshot of open cards, no envelope noise; steps of a launch wake nobody.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { batchForWatchdogs } from "../bridge/roomstack.ts";
import { toPile } from "../opencode/piles.ts";
import { addressedToMine } from "../shared/addressed.ts";
import { setSectionsLayout } from "../shared/frame-format.ts";
import { layoutText } from "../shared/frame-layout.ts";
import { setLang } from "../shared/lang.ts";
import { seenIds } from "../shared/seen.ts";
import { staleBatch } from "../shared/stalebatch.ts";
import { WakeFeed } from "../shared/wake.ts";
import { joinPayloads, wakeLine } from "../shared/wakeparts.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import {
  answer,
  ask,
  directWord,
  graphPosed,
  HUMAN,
  ME,
  ME_ID,
  MY_KARTA,
  MY_REALM,
  PLATFORM,
  progress,
  ROOM,
  roomFrame,
} from "./room-frames.mjs";
import { removeDir } from "./teardown-kit.mjs";

setLang("ru");
const times = (text, part) => text.split(part).length - 1;
const seat = { realm: MY_REALM, karta_seq: MY_KARTA };
const inCase = (f, seq = 7, realm = MY_REALM) => ({
  ...f,
  ...seat,
  id: `${f.id}-${seq}`,
  room: { ...ROOM, id: `r-${seq}`, seq, zachin: `Дело ${seq}`, realm },
});
/** A doer's word to the seat. */
const word = (entry_id, body = `слово ${entry_id}`) =>
  inCase(
    roomFrame("said", {
      entry_id,
      fields: { to: { id: ME_ID, standing: ME } },
      envelope: { addressee: ME },
      body,
    }),
  );
const cardOf = (f, key = "k") => ({
  room: { id: f.room.id, number: f.room.seq, realm: f.room.realm },
  entry_id: f.entry_id,
  key,
  asked_at: "2026-12-23T12:00:00Z",
  asker: { standing_id: null, standing: "@x:lead", karta_seq: 5 },
});
const cards = (...items) => ({
  count: items.length,
  oldest_at: items.length ? "2026-12-23T12:00:00Z" : null,
  items,
});
const line = (...frames) => wakeLine({ frames, raw: [] });
const MY_PLACE = { id: ME_ID, standing: ME, name: "proba" };
/** A platform step answering my invite, as the wire carries it (#4939: in_reply_to_from). */
const step = (kind, entry_id, fields = {}, author = PLATFORM) => {
  const f = inCase(roomFrame(kind, { entry_id, author, fields, envelope: { in_reply_to: 9 } }));
  return { ...f, in_reply_to_from: MY_PLACE };
};

test("three gathered wakes of one case: one head, one window, each record once, one snapshot", () => {
  const [a, b, c] = [word(48), word(50), word(53)];
  const stale = ask(40);
  a.my_open_cards = cards(cardOf(inCase(stale), "старая"));
  b.my_open_cards = cards(cardOf(inCase(stale), "старая"));
  c.my_open_cards = cards(cardOf(inCase(ask(41)), "свежая"));
  const text = joinPayloads([line(a, inCase(progress(47))), line(b, { ...a }), line(c)]);
  assert.equal(times(text, "№7 «Дело 7» [47..53]"), 1, text);
  assert.equal(times(text, "Дело 7"), 1, text);
  for (const n of [48, 50, 53]) assert.equal(times(text, `слово ${n}`), 1, text);
  assert.equal(times(text, "карточек к тебе без ответа"), 1, text);
  assert.ok(text.includes("ключ свежая") && !text.includes("ключ старая"), text);
  assert.ok(text.startsWith(`[iskron · ${MY_REALM} · ${ME} (#${MY_KARTA})]\n`), text);
  assert.equal(times(text, "[iskron · "), 1, text);
});

test("no envelope noise: the graph is named in the head alone, no history call, no zero cards", () => {
  const a = { ...word(48), my_open_cards: cards() };
  const text = layoutText([a, inCase(progress(12), 8)]);
  assert.ok(!text.includes("realm="), text);
  assert.equal(times(text, "iskron_case("), 1, "one hint how to read, for the whole wake");
  assert.ok(!text.includes("карточек"), text);
  const foreign = layoutText([a, inCase(progress(12), 8, "@other/graph")]);
  assert.equal(times(foreign, 'realm="@other/graph"'), 1, foreign);
});

test("sections stand by who waits: a person and an open question, then the rest, then the count", () => {
  const question = inCase(ask(60));
  const person = inCase(
    roomFrame("said", {
      entry_id: 61,
      author: HUMAN,
      body: "слово человека",
      fields: { to: { standing: ME } },
    }),
  );
  person.provenance.from_person = true;
  question.my_open_cards = cards(cardOf(question));
  const text = layoutText([
    inCase(progress(12), 8),
    word(59),
    inCase(progress(13), 8),
    question,
    person,
    { ...graphPosed(), my_open_cards: cards(cardOf(question)) },
  ]);
  const at = ["⚡", "Выкатывать сегодня?", "слово человека", "📬", "слово 59", "🔇", "❔"].map(
    (p) => text.indexOf(p),
  );
  assert.ok(
    at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])),
    `${at}\n${text}`,
  );
  assert.match(text, /рекомендация/, "the question keeps its form and advice");
  assert.match(text, /🔇 фоном \(тебе 0\): №8 \+1 \(since 11\)/, text);
  assert.match(text, /❔ вимарша #5829 \(nks-dev, v1\) поставлена твоей роли/, text);
  assert.ok(!text.includes('{"realm_slug"'), text);
  assert.ok(!text.includes("ключ k:"), "a question shown whole is not repeated as a card");
});

test("a question the freshest snapshot no longer names has left the urgent section, not the wake", () => {
  const question = { ...inCase(ask(60)), my_open_cards: cards(cardOf(inCase(ask(60)))) };
  const later = { ...word(62), my_open_cards: cards() };
  const text = layoutText([question, later]);
  assert.ok(!text.includes("⚡"), text);
  assert.match(text, /Выкатывать сегодня\?.*\(ответа уже не ждёт\)/, text);
  // A snapshot naming fewer cards than it counts proves nothing about the unnamed.
  const partial = layoutText([
    question,
    { ...later, my_open_cards: { count: 6, oldest_at: "2026-12-23T12:00:00Z" } },
  ]);
  assert.ok(partial.includes("⚡"), partial);
});

test("a person's answer is their word; a direct word keeps the line to reply by", () => {
  const a = inCase(answer(70, 60));
  const text = layoutText([a, { ...directWord(), ...seat }]);
  assert.ok(text.indexOf("⚡") < text.indexOf("после обеда"), text);
  assert.ok(text.indexOf("📬") < text.indexOf("прямое слово соседа"), text);
  assert.match(text, /ответ: iskron_channel\(action="send"/, text);
});

test("the mark of a cut stands only on a text really cut, with the count and the cursor", () => {
  const whole = layoutText([word(48, "я".repeat(3000))], { maxChars: 16_000 });
  assert.ok(!whole.includes("… [+"), "nothing cut — no mark");
  const text = layoutText([word(48, "я".repeat(30_000)), word(49)], { maxChars: 16_000 });
  assert.ok(text.length <= 16_000, String(text.length));
  const m = /… \[\+(\d+) зн\., since=47\]/.exec(text);
  assert.ok(m, text.slice(-200));
  assert.equal(times(text, "я") - times("Дело 7", "я") + Number(m[1]) >= 30_000, true);
  assert.ok(text.includes("слово 49"), "the short record beside it is whole");
});

test("a call taken and a seat's entry answering my invite are counted; a refused raise is mine", () => {
  const joined = step("joined", 11, { standing: { id: "s", standing: "@x:worker" } }, HUMAN);
  joined.provenance.from_person = true;
  assert.equal(addressedToMine(step("taken", 10)), false);
  assert.equal(addressedToMine(joined), false);
  assert.equal(addressedToMine(step("refused", 12, { reason: "harness_missing" })), true);
});

test("the end of my errand and a case left to me alone are mine; the same marks of another are counted", () => {
  const end = (verdict, asker = MY_PLACE) => ({
    ...inCase(
      roomFrame("progress", { entry_id: 14, key: "долг", line: { done: "сделал", verdict } }),
    ),
    errand: { ask: 6, take: 9, asker },
  });
  const left = (to) => ({
    ...inCase(roomFrame("left", { entry_id: 15 })),
    wake: false,
    left_alone: to,
  });
  const other = { id: "other-id", standing: "@boris:probe" };
  for (const f of [end("ok"), end("bad"), left(MY_PLACE)]) assert.equal(addressedToMine(f), true);
  for (const f of [end("partial"), end("ok", other), left(other), left(undefined)])
    assert.equal(addressedToMine(f), false);
  const text = layoutText([end("ok"), left(MY_PLACE)]);
  assert.match(text, /📬[^]*\[14\] ✓ твоё поручение \[6\] = ok: \[долг\] \[сделал\]/, text);
  assert.match(text, /\[15\] вышел .*остался один ты/, text);
});

test("WakeFeed: taken and joined wait without a wake and ride with the first word of the doer", () => {
  const dir = mkdtempSync(join(tmpdir(), "layout-feed-"));
  const seenPath = join(dir, "seen");
  const wakes = [];
  try {
    const feed = new WakeFeed({
      seenPath: () => seenPath,
      seen: seenIds(seenPath),
      sink: {
        deliver: (_lines, _ids, parts) => (wakes.push(parts), true),
        quiet: () => {},
        note: () => {},
      },
    });
    const batch = (frames) => {
      feed.markBatchHead();
      frames.forEach((frame, i) =>
        feed.frame({
          frame,
          raw: JSON.stringify(frame),
          batch: { at: i + 1, of: frames.length },
        }),
      );
      feed.flush();
    };
    batch([step("taken", 10)]);
    batch([step("joined", 11, { standing: { id: "s", standing: "@x:worker" } })]);
    assert.equal(wakes.length, 0, "a launch's steps wake nobody");
    batch([word(12, "беру")]);
    assert.equal(wakes.length, 1);
    const text = joinPayloads([wakeLine(wakes[0])]);
    assert.match(text, /№7 «Дело 7» \[10\.\.12\]/, text);
    assert.match(text, /фоном \(тебе 0\): №7 \+2 \(since 9\)/, text);
    feed.close();
  } finally {
    removeDir(dir);
  }
});

test("wake-text of the built bridge: parts laid out together, a plain text kept after them", () => {
  const input = JSON.stringify([line(word(48)), "plain text of an older bridge", line(word(49))]);
  const r = spawnSync(process.execPath, [BUILT_BRIDGE, "wake-text", "--lang", "en"], {
    input,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /📬 To you in cases\ncase №7 «Дело 7» \[48\.\.49\]\n/, r.stdout);
  assert.ok(r.stdout.trimEnd().endsWith("plain text of an older bridge"), r.stdout);
  const bad = spawnSync(process.execPath, [BUILT_BRIDGE, "wake-text"], { input: "{}" });
  assert.equal(bad.status, 2);
});

test("a person entering a case goes to the count at every door: the bridge's batch and the pile", () => {
  const joined = inCase(
    roomFrame("joined", {
      entry_id: 11,
      author: HUMAN,
      fields: { standing: { id: "s", standing: HUMAN.standing } },
    }),
  );
  joined.provenance.from_person = true;
  assert.equal(toPile(joined), true, "OpenCode would steer the turn");
  const batched = [];
  const door = {
    roomBatch: { add: (_raw, f) => batched.push(f), flushNow: () => {}, humanWords: {} },
  };
  assert.equal(
    batchForWatchdogs(door, "", joined, () => {}),
    true,
    "a watchdog would wake",
  );
  assert.deepEqual(batched, [joined]);
});

test("frames given for their snapshot alone are never shown", () => {
  setSectionsLayout(true);
  try {
    const all = Array.from({ length: 25 }, (_, i) =>
      word(100 + i, `тело-${100 + i} ${"я".repeat(2000)}`),
    );
    all[0].my_open_cards = cards();
    all[24].my_open_cards = cards(cardOf(inCase(ask(41)), "свежая"));
    const { text } = staleBatch(all, () => false);
    assert.equal((text.match(/тело-\d+/g) ?? []).length, 20, "the batch's limit holds");
    assert.ok(text.includes("ключ свежая"), "the freshest snapshot is still read");
    assert.ok(text.length < 17_000, String(text.length));
  } finally {
    setSectionsLayout(false);
  }
});

test("one case in two sections is named once; two cases keep their labels", () => {
  const question = inCase(ask(60));
  const one = layoutText([question, word(61)]);
  assert.equal(times(one, "№7"), 1, one);
  const two = layoutText([question, word(61), inCase(progress(5), 8)]);
  assert.equal(times(two, "№7"), 2, two);
});

test("no snapshot in any frame is said as unknown, a zero is not said", () => {
  assert.match(layoutText([word(48)]), /карточек к тебе без ответа: неизвестно/);
  assert.doesNotMatch(layoutText([{ ...word(48), my_open_cards: cards() }]), /карточек/);
});
