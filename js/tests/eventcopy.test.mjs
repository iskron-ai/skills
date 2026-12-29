// Одно событие — один раз в ход, текстом или числом (граф @nks/nks-dev, узел #5842; #6563):
// копия, чьё событие вошло текстом, не предлагается и не считается — в
// пачках моста, в стопке своей сессии OpenCode, в свёртке pi. Чужую сессию OpenCode кадр
// инбокса не трогает. Исходники импортируются напрямую (Node снимает типы).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Backlog } from "../bridge/backlog.ts";
import { marksOf, redundantCopy } from "../bridge/fanout.ts";
import { RoomBatch } from "../bridge/roomstack.ts";
import { StaleBurst } from "../bridge/stale.ts";
import { FRAME_MARK } from "../delivery/protocol.ts";
import { deliveryKeys } from "../shared/seen.ts";
import { frameKey } from "./fake-addresses.mjs";
import { delivery, graphPosed, progress } from "./room-frames.mjs";

/** pi's channel text without the delivery's mark it must carry (#6815 item 3). */
const unmarked = (text) => {
  assert.ok(text.startsWith(`${FRAME_MARK} `), text);
  return text.slice(FRAME_MARK.length + 1);
};

process.env.ISKRON_OPENCODE_BATCH_MS = "50";
process.env.ISKRON_PI_ASIDE_MS = "50";
const { setupChannel: opencodeChannel } = await import("../opencode/channel.ts");
const { setupChannel: piChannel } = await import("../extension/channel.ts");

const caseCopy = () => ({ ...progress(60), event_id: 5 });
const inbox = () => graphPosed("g-5", 5);
const frameEv = (f) => ({ data: { kind: "frame", frame: f, raw: JSON.stringify(f) } });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const door = () => {
  const d = {
    ring: [],
    seen: new Set(),
    seenPath: join(mkdtempSync(join(tmpdir(), "iskron-evcopy-")), "x.seen"),
  };
  const has = marksOf(d.seen, d.seenPath);
  return { ...d, stale: new StaleBurst(has), roomBatch: new RoomBatch(has) };
};
const none = () => false;
/** Graph events a batch text shows — the batch has no head of its own to count them (#11359). */
const events = (text) => text.split("событие графа").length - 1;

// Копия инбокса, ждущая в пачке лежалых, ещё не вошла текстом: копия дела идёт своим
// путём и не считается, когда текст события уже помечен внёсшим его (граф @nks/nks-dev, узел #5842).
test("a live case copy beside a waiting stale inbox copy goes on, and is not counted once the inbox copy is marked shown", () => {
  const d = door();
  const stale = { ...inbox(), stale: true };
  assert.equal(redundantCopy(stale, d), false);
  d.stale.note(stale, () => {});
  const copy = caseCopy();
  assert.equal(redundantCopy(copy, d), false);
  const out = [];
  d.roomBatch.add(JSON.stringify(copy), copy, (ev) => out.push(ev));
  for (const k of deliveryKeys(stale)) d.seen.add(k); // сторож напечатал пачку лежалых
  d.roomBatch.flushNow();
  assert.deepEqual(out, [], "the case copy of a shown event was counted");
  d.stale.drop();
});

test("a live case copy dies after the stale inbox copy of its event was shown in a burst, not after it was counted", () => {
  const shown = door();
  for (const k of deliveryKeys({ ...inbox(), stale: true })) shown.seen.add(k);
  assert.equal(redundantCopy(caseCopy(), shown), true);
  assert.equal(redundantCopy(inbox(), shown), false, "a live inbox copy still wakes");
  const counted = door();
  for (const k of deliveryKeys({ ...inbox(), stale: true }, true)) counted.seen.add(k);
  assert.equal(
    redundantCopy(caseCopy(), counted),
    false,
    "a counted inbox copy keeps the case copy",
  );
  assert.equal(redundantCopy({ ...inbox(), id: "g-6", stale: true }, counted), true);
});

const opencode = () =>
  opencodeChannel(
    { session: { get: async () => ({}), prompt: async () => ({ id: "in-1" }) } },
    () => {},
    () => "A",
  );

const contextOf = (ch, session) => {
  const system = [];
  ch.ride(session, (text) => system.push(text));
  return system.join("\n");
};

test("OpenCode: an inbox frame of another session leaves this session's case copy counted", async () => {
  const ch = opencode();
  ch.onEvent("A", frameEv(caseCopy()));
  ch.onEvent("B", frameEv(inbox()));
  await pause(300);
  assert.match(contextOf(ch, "A"), /записей 1/);
});

for (const kind of ["backlog", "stale"])
  test(`OpenCode: an inbox frame inside a ${kind} batch takes its case copy out of the pile`, async () => {
    const ch = opencode();
    ch.onEvent("A", frameEv(caseCopy()));
    const frames = [inbox()];
    ch.onEvent("A", { data: { kind, text: "пачка", frames, marks: deliveryKeys(inbox()) } });
    await pause(300);
    const context = contextOf(ch, "A");
    assert.match(context, /5829/, "batch graph waits for next-turn context");
    assert.doesNotMatch(context, /записей/, "room copy is not counted");
  });

// Слово человека в деле входит текстом — и его событие тоже: копия инбокса того же
// события второй раз текстом не входит (находка второго круга, №1).
test("a case record that went in as text marks its event: the inbox copy of it is not offered", () => {
  const d = door();
  const c = caseCopy();
  const word = { ...c, provenance: { ...c.provenance, as_person: true } };
  for (const k of deliveryKeys(word)) d.seen.add(k);
  assert.equal(redundantCopy(inbox(), d), true);
});

// Копия дела за пределом показанных, чья копия инбокса показана пачкой текстом, — не в
// «не вошло»: событие делатель уже прочёл, а шапка послала бы его в history за ним.
const pastCut = (extra = {}) => [
  { ...inbox(), ...extra },
  ...Array.from({ length: 19 }, (_, i) => ({ ...otherQuestion(i), ...extra })),
  { ...caseCopy(), ...extra },
];

// These are nineteen distinct questions, not nineteen superseded edits of one.
function otherQuestion(i) {
  const f = graphPosed(`o-${i}`, 100 + i);
  f.body.vimarsha_seq += i + 1;
  return f;
}

test("a wake-up batch does not count past its cut a case copy whose inbox copy it shows", () => {
  const b = new Backlog(none);
  let text = "";
  b.open(0, (ev) => (text = ev.text));
  for (const f of pastCut()) b.note(f);
  b.flushNow();
  assert.equal(events(text), 20, text);
  assert.doesNotMatch(text, /не вошло|Побудка/, text);
});

test("a stale burst does not count past its cut a case copy whose inbox copy it shows", async () => {
  const s = new StaleBurst(none);
  let got = null;
  for (const f of pastCut({ stale: true })) s.note(f, (ev) => (got = ev));
  await pause(1700);
  assert.ok(got, "the burst went out");
  assert.equal(events(got.text), 20, got.text);
  assert.doesNotMatch(got.text, /не вошло|Лежалых/, got.text);
  assert.ok(
    got.marks?.includes(frameKey("room-msg-60")),
    "the absorbed copy is still marked handed out",
  );
});

// «кадров N» — событий, дошедших текстом или числом, каждое один раз: копия дела, чьё
// событие пачка показала текстом, кадром не считается и внутри показанных.
test("a wake-up batch with an inbox frame and its case copy says one frame", () => {
  const b = new Backlog(none);
  let text = "";
  b.open(0, (ev) => (text = ev.text));
  b.note(inbox());
  b.note(caseCopy());
  b.flushNow();
  assert.equal(events(text), 1, text);
  assert.doesNotMatch(text, /записей/, "the case copy is not counted beside its event");
});

test("a stale burst with an inbox frame and its case copy says one frame", async () => {
  const s = new StaleBurst(none);
  let got = null;
  for (const f of [
    { ...inbox(), stale: true },
    { ...caseCopy(), stale: true },
  ])
    s.note(f, (ev) => (got = ev));
  await pause(1700);
  assert.equal(events(got?.text ?? ""), 1, got?.text);
  assert.doesNotMatch(got.text, /записей/, "the case copy is not counted beside its event");
  assert.ok(got.marks?.includes(frameKey("room-msg-60")), "the absorbed copy is marked handed out");
});

// Поглощённая копия освобождает место показанного: двадцатым входит следующий кадр.
test("a wake-up batch shows twenty frames past the case copies it absorbs", () => {
  const b = new Backlog(none);
  let ev = null;
  b.open(0, (e) => (ev = e));
  b.note(inbox());
  b.note(caseCopy());
  for (let i = 0; i < 19; i++) b.note(otherQuestion(i));
  b.flushNow();
  assert.equal(ev.frames.length, 20);
  assert.equal(events(ev.text), 20, ev.text);
  assert.doesNotMatch(ev.text, /не вошло/, ev.text);
});

// #6569: такты внимания в одной пачке — в ход входит последний; прежние ни текстом, ни
// счётом, метками — как отданные.
const tact = (n, extra = {}) => ({
  type: "message",
  id: `tact-${n}`,
  ...delivery(`tact-${n}`),
  origin: "platform",
  provenance: { via: "platform", wake: "look_up" },
  body: `Час на «вахта ${n}»`,
  ...extra,
});

test("a wake-up batch of three tacts shows the last one, counts one and marks all", () => {
  const b = new Backlog(none);
  let ev = null;
  b.open(0, (e) => (ev = e));
  for (const n of [1, 2, 3]) b.note(tact(n));
  b.flushNow();
  assert.equal(ev.text.split("платформа — побудка").length - 1, 1, ev.text);
  assert.match(ev.text, /вахта 3/);
  assert.doesNotMatch(ev.text, /вахта [12]/, ev.text);
  for (const n of [1, 2, 3])
    assert.ok(ev.marks.includes(frameKey(`tact-${n}`)), `tact-${n} unmarked`);
});

test("a stale burst of three tacts shows the last one and marks all", async () => {
  const s = new StaleBurst(none);
  let got = null;
  for (const n of [1, 2, 3]) s.note(tact(n, { stale: true }), (ev) => (got = ev));
  await pause(1700);
  assert.equal((got?.text ?? "").split("платформа — побудка").length - 1, 1, got?.text);
  assert.doesNotMatch(got.text, /вахта [12]/, got.text);
  for (const n of [1, 2, 3])
    assert.ok(got.marks.includes(frameKey(`tact-${n}`)), `tact-${n} unmarked`);
});

// Последний — по received_at платформы, не по приходу: лежалая копия приходит позже живой.
test("the last tact is the one the platform took last, not the one that came last", () => {
  const b = new Backlog(none);
  let ev = null;
  b.open(0, (e) => (ev = e));
  b.note(tact(3, { received_at: "2026-10-08T03:00:00Z" }));
  b.note(tact(1, { received_at: "2026-10-08T01:00:00Z" }));
  b.flushNow();
  assert.match(ev.text, /вахта 3/);
  assert.doesNotMatch(ev.text, /вахта 1/, ev.text);
});

test("pi: a stale tact older than the one waiting for the busy turn does not replace it", async () => {
  const sent = [];
  const on = new Map();
  let idle = false;
  const deliver = piChannel({
    on: (name, fn) => on.set(name, fn),
    sendMessage: (m) => sent.push(unmarked(m.content)),
  });
  await on.get("session_start")?.({}, { isIdle: () => idle });
  const burst = (f, kind = "backlog") => ({
    data: { kind, frames: [f], marks: [f.id], text: f.body },
  });
  deliver(burst(tact(2, { received_at: "2026-10-08T02:00:00Z" })));
  deliver(burst(tact(1, { received_at: "2026-10-08T01:00:00Z", stale: true }), "stale"));
  idle = true;
  await on.get("agent_end")();
  assert.deepEqual(sent, ["Час на «вахта 2»"]);
});

test("pi: an inbox frame inside a backlog batch takes its case copy out of the aside", async () => {
  const sent = [];
  const on = new Map();
  const deliver = piChannel({
    on: (name, fn) => on.set(name, fn),
    sendMessage: (m) => sent.push(unmarked(m.content)),
  });
  await on.get("session_start")?.({}, { isIdle: () => true });
  deliver(frameEv(caseCopy()));
  deliver({
    data: { kind: "backlog", text: "пачка", frames: [inbox()], marks: deliveryKeys(inbox()) },
  });
  await pause(300);
  assert.deepEqual(sent, [], "graph batch does not start or interrupt a turn");
  const next = await on.get("before_agent_start")();
  assert.match(next.message.content, /5829/);
  assert.doesNotMatch(next.message.content, /записей/, "no second count of the room copy");
});
