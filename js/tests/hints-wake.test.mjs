// Пропущенная подсказка едет с побудкой места, не в тексте ответа тула (граф nks-dev: #6751,
// #7131; дело №6254). Сервер кладёт в _meta ответа hints и done; мост держит открытые по сессии
// агента минус done и дописывает их блоком к следующей побудке места — здесь к событию сырого
// читателя двери и к кадру уведомления клиента с ключом моста (в этом PR из поставки — только
// OpenCode, №6254 [147]). ISKRON_BRIDGE_PATH наводит пробу на прежнюю сборку.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { test } from "node:test";

import { socketPathOf } from "../shared/standings.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { nameOf } from "./fake-addresses.mjs";
import { pastRelease } from "./fake-nks.mjs";

process.env.ISKRON_STANDING_PART = "hints"; // свод регистрирует свои пробы только в своих частях
const { connected, runClient, waitFor } = await import("./standing.suite.mjs");

const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HINTS = "iskron/hints";
const WAKE_KEY = "iskron/hints-wake"; // a pi/OpenCode client's bridge-local key (round 3)
const DONE = "iskron/done";
const KEY = "anga:r1#5";
const TEXT = "ПОДСКАЗКА-не-привязано-ни-к-какому-превращению";
const HINT = { id: "weave:r1#5", kind: "weave", need: [KEY, "bianhua:r1"], text: TEXT, nodes: [5] };
const LONG_TEXT = `Start ${"длинная подсказка ".repeat(48)}closing advice`;
const LONG_NODES = Array.from({ length: 16 }, (_, i) => 100 + i);
const LONG_HINT = { ...HINT, text: LONG_TEXT, nodes: LONG_NODES };

const look = (bridge, id) =>
  bridge.call("tools/call", id, { name: "iskron_look", arguments: { realm: "r1", node_id: "5" } });
const replyText = (reply) => (reply.result?.content ?? []).map((c) => c.text ?? "").join("\n");

/**
 * Место с мостом и читателем двери, показывающим блок: сырой клиент, отвечающий «беру подсказки»
 * и подтверждающий печать полученного блока. Поставляемые сторожа в этом PR подсказок не берут
 * (№6254 [147]) — механизм двери проверяется таким клиентом.
 */
async function seatWithWatchdog(t) {
  const got = await connected(t);
  await waitFor(() => got.fake.state.ws.size === 1, "the socket");
  const wd = await rawDoor(t, got.standings, { takes: true, acks: true });
  return { ...got, wd };
}

/** Побудка месту: кадр сервера; возвращает её текст у читателя — тело и блок. */
async function wake(fake, wd, body) {
  await fake.control({ ws_send: JSON.stringify({ type: "message", id: body, body }) });
  await waitFor(() => wd.events.some((e) => nameOf(e.frame?.id) === body), `${body} to the reader`);
  await new Promise((r) => setTimeout(r, 200)); // its ack reaches the door
  const ev = wd.events.find((e) => nameOf(e.frame?.id) === body);
  return `${body}\n${ev.hints ?? ""}`;
}

/** Второй мост на том же гранте и сервере — другая сессия агента. */
function otherBridge(t, fake, dir, file = FILE) {
  const proc = spawn(process.execPath, [file, fake.mcpUrl, "--no-browser", "--auth-dir", dir], {
    env: { ...process.env, ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_BRIDGE_DAEMON: "0" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  const waiters = new Map();
  let out = "";
  proc.stdout.on("data", (c) => {
    out += c;
    for (let nl; (nl = out.indexOf("\n")) >= 0;) {
      const line = out.slice(0, nl).trim();
      out = out.slice(nl + 1);
      const msg = line ? JSON.parse(line) : null;
      if (msg?.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  return {
    call: (method, id, params = {}) =>
      new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`no answer for ${method}`)), 15_000).unref();
        proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      }),
  };
}

test("initialize declares the hints capability to the server", async (t) => {
  const { fake } = await connected(t);
  const caps = fake.state.initCaps.filter(Boolean);
  assert.ok(caps.length, "no initialize reached the server");
  for (const c of caps) assert.deepEqual(c.experimental?.[HINTS], {}, JSON.stringify(c));
});

test("an open hint rides the next wake with its node, never the tool reply", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT], [DONE]: [] }] });
  const reply = await look(bridge, 10);
  assert.doesNotMatch(replyText(reply), new RegExp(TEXT), "the hint went into the reply text");
  assert.equal(reply.result?._meta?.[HINTS], undefined, "the hint fields reached the harness");
  assert.equal(reply.result?._meta?.[DONE], undefined, "the done fields reached the harness");
  const printed = await wake(fake, wd, "ПОБУДКА-1");
  assert.match(printed, new RegExp(TEXT), `the wake carries no hint:\n${printed}`);
  assert.match(printed, /#5/, `the wake names no node:\n${printed}`);
  assert.equal(printed.split(TEXT).length - 1, 1, `the hint twice in one wake:\n${printed}`);
  // The watchdog printed it and acked its seal to the door (round 5): shown — closed.
  const again = await wake(fake, wd, "ПОБУДКА-2");
  assert.doesNotMatch(again, new RegExp(TEXT), `an acked hint woke again:\n${again}`);
  assert.equal(replyText(await look(bridge, 11)).split(TEXT).length - 1, 0, "and in the reply");
});

test("a capable reader receives the whole long hint and every node once in its wake", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [LONG_HINT] }] });
  const body = replyText(await look(bridge, 10));
  const printed = await wake(fake, wd, "LONG-WAKE");
  assert.equal(body.split(LONG_TEXT).length - 1, 0);
  assert.equal(printed.split(LONG_TEXT).length - 1, 1, printed);
  for (const n of LONG_NODES) assert.equal(printed.split(`#${n}`).length - 1, 1, printed);
});

test("a reader without hint support receives the whole long hint once in the reply", async (t) => {
  const { fake, dir, key, standings, bridge } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  await oldDoorClient(t, dir, key, standings);
  await fake.control({ look_meta: [{ [HINTS]: [LONG_HINT] }] });
  const body = replyText(await look(bridge, 10));
  assert.equal(body.split(LONG_TEXT).length - 1, 1, body);
});

// Текст подсказки сервера сам несёт номера узлов (#7131 v8): строка узлов их не повторяет.
test("a hint whose text names its node wakes with that number once", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  const named = { ...HINT, text: "Запись #5 не привязана ни к какому превращению" };
  await fake.control({ look_meta: [{ [HINTS]: [named] }] });
  await look(bridge, 10);
  const printed = await wake(fake, wd, "ПОБУДКА-1");
  assert.equal(printed.split("Запись #5 не привязана").length - 1, 1, printed);
  assert.doesNotMatch(printed, /узлы:/, `a nodes line repeats the text's own:\n${printed}`);
});

test("a later done of one of its need keys clears the hint from the next wake", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  const thread = { ...HINT, kind: "decompose" }; // kind is opaque: any passes (#7131 v7)
  const done = ["orient:r1#9", KEY, "arrow-in:anga:r1#7"]; // several keys at once
  await fake.control({ look_meta: [{ [HINTS]: [thread] }, { [DONE]: done }] });
  await look(bridge, 10);
  assert.match(await wake(fake, wd, "ПОБУДКА-1"), new RegExp(TEXT), "no hint to clear");
  await look(bridge, 11);
  const printed = await wake(fake, wd, "ПОБУДКА-2");
  assert.doesNotMatch(printed, new RegExp(TEXT), `a done hint woke again:\n${printed}`);
});

// Пачка пробуждения (backlog.ts) у клиента уведомлений — настоящее окно моста: долг берётся на
// отправке пачки, не на приходе кадра в окно (ревью №973, п. 1).
const BACKLOG_MS = 2500;
async function piSeat(t, declares = true) {
  const init = {
    protocolVersion: "2025-06-18",
    capabilities: declares ? { experimental: { [WAKE_KEY]: {} } } : {},
    clientInfo: { name: "pi-iskron" },
  };
  const env = { ISKRON_BRIDGE_BACKLOG_MS: String(BACKLOG_MS) };
  const got = await connected(t, { init, env });
  await waitFor(() => got.fake.state.ws.size === 1, "the socket");
  return got;
}
/** Кадр платформы открывает окно пачки; текст, которым клиент разбудит агента, — с её блоком. */
async function backlogWake(fake, bridge, body, during) {
  const frame = { type: "message", id: body, body, provenance: { via: "platform" } };
  await fake.control({ ws_send: JSON.stringify(frame) });
  await new Promise((r) => setTimeout(r, 300)); // the frame is in the window
  await during();
  const of = (n) => n.params?.data?.kind === "backlog" && n.params.data.text?.includes(body);
  await waitFor(() => bridge.notifications.some(of), `the wake-up batch with ${body}`, 15_000);
  const ev = bridge.notifications.find(of).params.data;
  return `${ev.text}\n${ev.hints ?? ""}`;
}

test("a hint cleared while its frame waits in the wake-up batch does not wake with it", async (t) => {
  const { fake, bridge } = await piSeat(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }, { [DONE]: [KEY] }] });
  await look(bridge, 10);
  const woke = await backlogWake(fake, bridge, "ПАЧКА-1", () => look(bridge, 11));
  assert.doesNotMatch(woke, new RegExp(TEXT), `a cleared hint woke in the batch:\n${woke}`);
});

test("a hint added while a frame waits in the wake-up batch wakes with it", async (t) => {
  const { fake, bridge } = await piSeat(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  const woke = await backlogWake(fake, bridge, "ПАЧКА-1", () => look(bridge, 10));
  assert.match(woke, new RegExp(TEXT), `the batch missed a hint open at its send:\n${woke}`);
});

// Подсказка не теряется (ревью №973, круг 2, п. 1): сервер снял её из текста по объявлению моста,
// а побудку читает клиент, блока не показывающий (сборка до него), или побудки нет вовсе — текст
// подсказки остаётся в ответе тула, долгом её не держат.
const OLD_WATCHDOG = process.env.ISKRON_HINTS_OLD_WATCHDOG; // сторож прежней сборки, если назван
/** Клиент двери прежней сборки: сторож, названный выше, иначе сырой сокет без строки «беру подсказки». */
async function oldDoorClient(t, dir, key, standings) {
  if (OLD_WATCHDOG) {
    const before = process.env.ISKRON_WATCHDOG_PATH;
    process.env.ISKRON_WATCHDOG_PATH = OLD_WATCHDOG;
    const wd = runClient("watchdog", dir, key, 60_000);
    if (before === undefined) delete process.env.ISKRON_WATCHDOG_PATH;
    else process.env.ISKRON_WATCHDOG_PATH = before;
    t.after(async () => {
      wd.proc.kill("SIGKILL");
      await wd.done;
    });
    return waitFor(() => wd.out.includes("слушаю стояние"), "the old watchdog to attach");
  }
  const file = readdirSync(standings).find((f) => f.endsWith(".sock"));
  const sock = connect(join(standings, file));
  t.after(() => sock.destroy());
  let got = "";
  sock.on("data", (c) => (got += c));
  return waitFor(() => got.includes('"attached"'), "the raw door client to attach");
}

test("a client that shows no block reads the wake: the hint stays in the tool reply", async (t) => {
  const { fake, dir, key, standings, bridge } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  await oldDoorClient(t, dir, key, standings);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  const reply = await look(bridge, 10);
  assert.match(replyText(reply), new RegExp(TEXT), "the hint was lost: not in the reply");
  assert.equal(reply.result?._meta?.[HINTS], undefined, "the hint fields reached the harness");
});

// Куча дел OpenCode спрашивает мост на сбросе (ревью №973, круг 2, п. 3): локальный метод, без сервера.
test("the bridge answers its plugin's local ask with the session's open hints", async (t) => {
  const { fake, bridge } = await piSeat(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }, { [DONE]: [KEY] }] });
  await look(bridge, 10);
  const calls = fake.state.calls.length;
  const open = await bridge.call("iskron/hints", 11);
  assert.match(open.result?.hints ?? "", new RegExp(TEXT), JSON.stringify(open));
  await look(bridge, 12);
  assert.equal((await bridge.call("iskron/hints", 13)).result?.hints, "", "a cleared hint stays");
  assert.equal(fake.state.calls.length, calls + 1, "the ask went to the server");
});

test("a pi or OpenCode client that did not declare hints keeps the hint in the reply", async (t) => {
  const { fake, bridge } = await piSeat(t, false);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.match(replyText(await look(bridge, 10)), new RegExp(TEXT), "the hint was lost");
  const woke = await backlogWake(fake, bridge, "ПАЧКА-1", async () => {});
  assert.doesNotMatch(woke, new RegExp(TEXT), `a hint shown in the reply woke as debt:\n${woke}`);
});

// Ревью №973, круг 3, п. 1: клиент шлёт только ключ моста; серверный ключ объявляет один мост.
// Новый клиент поверх моста прошлого выпуска: тот пересылает ключ моста, сервер его не замечает —
// побуждение остаётся в теле.
const LAST_RELEASE =
  process.env.ISKRON_OLD_BRIDGE_PATH ||
  join(import.meta.dirname, "..", "..", "skills", "establish-mcp", "scripts", "iskron.mjs");
const NO_PAST =
  !process.env.ISKRON_OLD_BRIDGE_PATH && readFileSync(LAST_RELEASE, "utf8").includes("hints-wake")
    ? "the committed outputs are this release: no past release to mix with"
    : false;
test(
  "a new client's local key through the last release's bridge: no iskron/hints upstream, the hint in the body",
  { skip: NO_PAST },
  async (t) => {
    const { fake, dir } = await connected(t);
    const old = pastRelease(fake, LAST_RELEASE, join(dir, "release", "iskron.mjs"));
    const other = otherBridge(t, fake, dir, old);
    const caps = fake.state.initCaps.length;
    const init = {
      protocolVersion: "2025-06-18",
      capabilities: { experimental: { [WAKE_KEY]: {} } },
      clientInfo: { name: "pi-iskron" },
    };
    assert.ok((await other.call("initialize", 1, init)).result, "the old bridge did not open");
    const sent = fake.state.initCaps.slice(caps);
    assert.ok(sent.length, "no initialize reached the server");
    for (const c of sent) assert.ok(!(HINTS in (c?.experimental ?? {})), JSON.stringify(c));
    await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
    const reply = await look(other, 2);
    assert.equal(replyText(reply).split(TEXT).length - 1, 1, replyText(reply));
  },
);

test("this bridge sends the server key itself and never the client's local key", async (t) => {
  const { fake } = await piSeat(t);
  const caps = fake.state.initCaps.filter(Boolean);
  for (const c of caps) {
    assert.deepEqual(c.experimental?.[HINTS], {}, JSON.stringify(c));
    assert.ok(!(WAKE_KEY in c.experimental), `the local key went upstream: ${JSON.stringify(c)}`);
  }
});

// Архитектор, №6254 [119]: два читателя, способных показать блок, у одного места — подсказка в
// побудке одного (первого), не дважды; отошёл он — побудка идёт через следующего.
const count = (text, s = TEXT) => text.split(s).length - 1;
const killed = async (wd) => {
  if (wd.close) return wd.close(); // a raw door reader
  wd.proc.kill("SIGKILL");
  await wd.done;
};
/** The block's seal a reader acks — whatever its form. */
const sealIn = (hints) => /⟨([^⟩]+)⟩/.exec(hints ?? "")?.[1];
// Ревью №973, круг 5: два читателя одной побудки могут оба показать блок до подтверждения —
// редкий дубль, никогда не потеря; после подтверждения ни побудка, ни ответ его не несут.
test("two readers on one seat: the wake shows the hint, its ack closes it for every later one", async (t) => {
  const { fake, bridge, standings, wd } = await seatWithWatchdog(t);
  const second = await rawDoor(t, standings, { takes: true, acks: true });
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "the hint went to the reply too");
  await wake(fake, wd, "ПОБУДКА-1");
  await waitFor(() => second.out().includes("ПОБУДКА-1"), "the second reader's wake");
  await new Promise((r) => setTimeout(r, 300));
  const shown = count(wd.out()) + count(second.out());
  assert.ok(shown >= 1 && shown <= 2, `the hint nowhere, or more than once a reader:\n${shown}`);
  await killed(wd);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(count(await wake(fake, second, "ПОБУДКА-2")), 0, "an acked hint woke again");
  assert.equal(count(replyText(await look(bridge, 11))), 0, "an acked hint came in the reply");
});

// Ревью №973, круг 5, п. 2: побудка на другой двери сессии (место рядом) несёт долг тоже.
test("a wake on the session's other door (a seat beside) carries the open hint", async (t) => {
  const { fake, bridge, dir, standings } = await seatWithWatchdog(t);
  const beside = { realm: "@nks/drugoy", karta: 48, name: "proba-b" };
  const st = await bridge.call("tools/call", 20, { name: "iskron_stand", arguments: beside });
  const keyB = /watchdog (\S+--48--\S+)/.exec(replyText(st))?.[1];
  assert.ok(keyB, replyText(st));
  const path = socketPathOf(dir, keyB);
  const wdB = await rawDoor(t, standings, { takes: true, acks: true, path });
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  const id = [...fake.state.channels.values()]
    .map((c) => c.places.get("@nks/drugoy"))
    .find(Boolean)?.standing_id;
  const f = {
    type: "message",
    id: "РЯДОМ",
    body: "РЯДОМ",
    to_standing_id: id,
    realm: "@nks/drugoy",
  };
  await fake.control({ ws_send: JSON.stringify(f) });
  await waitFor(() => wdB.out().includes("РЯДОМ"), "the wake on the beside door");
  await new Promise((r) => setTimeout(r, 300));
  const printed = wdB.out();
  const next = replyText(await look(bridge, 11));
  assert.equal(count(printed) + count(next), 1, `wake:\n${printed}\nreply:\n${next}`);
  assert.equal(count(printed), 1, "the beside door's wake went without the hint");
});

// Ревью №973, круг 5: читатель, сказавший «беру подсказки», но не подтвердивший показ, — не
// доставка: следующий ответ тула несёт подсказку, помеченную повтором, тем же id.
test("a reader that never acks: the next tool reply carries the hint, said as a repeat", async (t) => {
  const { fake, bridge, standings, wd } = await seatWithWatchdog(t);
  await killed(wd);
  const raw = await rawDoor(t, standings, { takes: true, acks: false });
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(
    count(replyText(await look(bridge, 10))),
    0,
    "a capable reader: no hint in the reply",
  );
  await fake.control({
    ws_send: JSON.stringify({ type: "message", id: "НЕТ-ACK", body: "НЕТ-ACK" }),
  });
  await waitFor(
    () => raw.events.some((e) => nameOf(e.frame?.id) === "НЕТ-ACK"),
    "the wake to the reader",
  );
  assert.equal(count(raw.events.find((e) => nameOf(e.frame?.id) === "НЕТ-ACK").hints ?? ""), 1);
  const next = replyText(await look(bridge, 11));
  assert.equal(count(next), 1, `not acked: the reply lost the hint:\n${next}`);
  assert.match(next, /\[weave:r1#5\] повтор: /, next);
  assert.equal(count(replyText(await look(bridge, 12))), 0, "closed in the reply, it came again");
});

// Ревью №973, круг 5, п. 1: сторож переподключился, ворота открылись раньше его ответа — побудка
// кольца всё равно несёт блок (каждая побудка), и его подтверждение закрывает подсказку.
test("a reattaching reader that answers only after the ring: the ring wake carries the hint, its ack closes it", async (t) => {
  const { fake, bridge, standings, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  await killed(wd);
  await new Promise((r) => setTimeout(r, 200));
  await fake.control({
    ws_send: JSON.stringify({ type: "message", id: "ПОЗДНО", body: "ПОЗДНО" }),
  });
  await new Promise((r) => setTimeout(r, 300)); // in the ring: nobody listens
  const raw = await rawDoor(t, standings, { takes: "after", acks: true });
  await waitFor(() => raw.events.some((e) => nameOf(e.frame?.id) === "ПОЗДНО"), "the ring's wake");
  const ring = raw.events.find((e) => nameOf(e.frame?.id) === "ПОЗДНО");
  assert.equal(
    count(ring.hints ?? ""),
    1,
    `the ring wake went without the hint:\n${JSON.stringify(ring)}`,
  );
  await new Promise((r) => setTimeout(r, 200)); // its ack reached the door
  assert.equal(count(replyText(await look(bridge, 11))), 0, "acked: the reply carried it again");
});

/**
 * A raw door client: it says it takes the hints when asked (`takes: true`), only after its first
 * wake (`"after"`), or never; it acks the seal of a wake's block it got (`acks`).
 */
async function rawDoor(t, standings, { takes, acks, path }) {
  const file = readdirSync(standings).find((f) => f.endsWith(".sock"));
  const sock = connect(path ?? join(standings, file));
  t.after(() => sock.destroy());
  const events = [];
  let buf = "";
  sock.setEncoding("utf8");
  sock.on("data", (c) => {
    const lines = (buf + c).split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines.filter(Boolean)) {
      const ev = JSON.parse(l);
      events.push(ev);
      if (ev.kind === "asks" && takes === true) sock.write('{"takes":["hints"]}\n');
      if (ev.kind === "frame" && ev.hints) {
        if (takes === "after") sock.write('{"takes":["hints"]}\n');
        const seal = sealIn(ev.hints);
        if (acks && seal) sock.write(`${JSON.stringify({ shown: seal })}\n`);
      }
    }
  });
  await new Promise((r) => sock.once("connect", r));
  await waitFor(() => events.some((e) => e.kind === "attached"), "the raw client to attach");
  await new Promise((r) => setTimeout(r, 100));
  const out = () =>
    events
      .filter((e) => e.kind === "frame" && e.frame?.type === "message")
      .map((e) => `${e.frame.body ?? e.frame.id}\n${e.hints ?? ""}`)
      .join("\n");
  const say = (v) => sock.write(`${JSON.stringify(v)}\n`);
  return { events, out, say, close: () => sock.destroy() };
}

// Ревью №973, круг 6, п. 4: подтверждение закрывает только то появление подсказки, которое
// показала его побудка (печать этой побудки), не id: подсказка, снятая done и данная снова, —
// новое появление; запоздалое подтверждение прежней побудки его не закрывает.
test("a stale ack of a wake whose hint was cleared by done and given again leaves the new occurrence open", async (t) => {
  const { fake, bridge, standings, wd } = await seatWithWatchdog(t);
  await killed(wd);
  const raw = await rawDoor(t, standings, { takes: true, acks: false });
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }, { [DONE]: [KEY] }, { [HINTS]: [HINT] }] });
  const blockOf = async (id) => {
    await fake.control({ ws_send: JSON.stringify({ type: "message", id, body: id }) });
    await waitFor(() => raw.events.some((e) => nameOf(e.frame?.id) === id), `the wake ${id}`);
    return raw.events.find((e) => nameOf(e.frame?.id) === id).hints ?? "";
  };
  assert.equal(count(replyText(await look(bridge, 10))), 0, "a capable reader: the reply has it");
  const first = await blockOf("ПЕРВАЯ");
  assert.equal(count(first), 1, first);
  assert.equal(count(replyText(await look(bridge, 11))), 0, "the done: cleared, not in the reply");
  assert.equal(count(replyText(await look(bridge, 12))), 0, "given again: open, not in the reply");
  assert.equal(count(await blockOf("ВТОРАЯ")), 1, "the new occurrence's wake went without it");
  raw.say({ shown: sealIn(first) }); // late: the earlier showing's ack
  await new Promise((r) => setTimeout(r, 200));
  const next = replyText(await look(bridge, 13));
  assert.equal(count(next), 1, `a stale ack closed the new occurrence:\n${next}`);
});

// Ревью №973, круг 6, п. 5: потолок открытых (50) молча не роняет — старшие уходят в следующий
// ответ тула сессии и закрыты там.
test("past the cap of open hints the oldest goes into the session's next tool reply, not nowhere", async (t) => {
  const { fake, bridge } = await seatWithWatchdog(t);
  const nth = (i) => ({
    ...HINT,
    id: `weave:r1#${100 + i}`,
    need: [`anga:r1#${100 + i}`],
    text: `ПОТОЛОК-${i}-`,
  });
  const fifty = Array.from({ length: 50 }, (_, i) => nth(i));
  await fake.control({ look_meta: [{ [HINTS]: fifty }, { [HINTS]: [nth(50)] }] });
  assert.doesNotMatch(replyText(await look(bridge, 10)), /ПОТОЛОК-/, "under the cap: all wait");
  const next = replyText(await look(bridge, 11));
  assert.match(next, /ПОТОЛОК-0-/, `the oldest was dropped past the cap:\n${next}`);
  assert.doesNotMatch(next, /ПОТОЛОК-(?:[1-9]|50)-/, `more than the oldest left:\n${next}`);
});

// Архитектор, №6254 [129]: подтверждение — только читатель → мост; сервера не трогает, контракт
// #7131 прежний.
test("the plugins' ack (method shown) closes the hint at the bridge and never reaches the server", async (t) => {
  const { fake, bridge } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  await look(bridge, 10);
  const asked = await bridge.call("iskron/hints", 30, {});
  const seal = sealIn(asked.result?.hints);
  assert.ok(seal, JSON.stringify(asked));
  const before = fake.state.counts.mcp;
  const acked = await bridge.call("iskron/shown", 31, { seal });
  assert.ok(acked.result, `the bridge did not answer the ack: ${JSON.stringify(acked)}`);
  assert.equal(fake.state.counts.mcp, before, "the ack went to the server");
  assert.equal(count(replyText(await look(bridge, 11))), 0, "an acked hint came in the reply");
});

// Архитектор, №6254 [147]: в этом PR подсказки из побудки читает только OpenCode; сторож Claude
// Code подсказок не берёт — на «asks» не отвечает, блока не печатает, подсказка в теле ответа.
test("the shipped Claude Code watchdog takes no hints: the hint stays in the tool reply", async (t) => {
  const { fake, bridge, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", dir, key, 60_000);
  t.after(() => killed(wd));
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  await new Promise((r) => setTimeout(r, 200)); // an answer to the door's ask would be in by now
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  const reply = replyText(await look(bridge, 10));
  assert.equal(count(reply), 1, `the hint left the body for a watchdog's wake:\n${reply}`);
  const f = { type: "message", id: "ПОБУДКА-1", body: "ПОБУДКА-1" };
  await fake.control({ ws_send: JSON.stringify(f) });
  await waitFor(() => wd.out.includes("ПОБУДКА-1"), "the watchdog's wake");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(count(wd.out), 0, `the watchdog printed a hint:\n${wd.out}`);
  assert.doesNotMatch(wd.out, /asks/, "the door's ask reached the watchdog's output");
});

test("a declaring notified client and the shipped watchdog on one seat: the hint wakes the client once", async (t) => {
  const { fake, bridge, dir } = await piSeat(t);
  const wd = runClient("watchdog", dir, undefined, 60_000);
  t.after(() => killed(wd));
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "the hint went to the reply");
  const f = {
    type: "message",
    id: "СЛОВО-1",
    body: "СЛОВО-1",
    provenance: { from_standing: "@a:b" },
  };
  await fake.control({ ws_send: JSON.stringify(f) });
  const of = (n) => nameOf(n.params?.data?.frame?.id) === "СЛОВО-1";
  await waitFor(() => bridge.notifications.some(of) && wd.out.includes("СЛОВО-1"), "both wakes");
  await new Promise((r) => setTimeout(r, 300));
  const harness = bridge.notifications
    .filter(of)
    .map((n) => n.params.data.hints ?? "")
    .join("\n");
  assert.equal(count(harness), 1, `harness:\n${harness}`);
  assert.equal(count(wd.out), 0, `the watchdog printed a hint:\n${wd.out}`);
});

// Архитектор, №6254 [115] (а): долг открыт, читатель отошёл или места больше нет — долг уходит в
// следующий ответ тула сессии, не пропадает.
// Ревью №973, круг 4, п. 1: побудка, ждавшая в кольце, уходит переподключившемуся сторожу после
// его ответа «беру подсказки» — с открытым долгом, не без него.
test("a wake buffered in the ring while the reader re-arms carries the open hint", async (t) => {
  const { fake, bridge, standings, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  await killed(wd);
  await new Promise((r) => setTimeout(r, 200));
  await fake.control({
    ws_send: JSON.stringify({ type: "message", id: "КОЛЬЦО", body: "КОЛЬЦО" }),
  });
  await new Promise((r) => setTimeout(r, 300)); // the frame waits in the ring: nobody listens
  const again = await rawDoor(t, standings, { takes: true, acks: true });
  await waitFor(() => again.out().includes("КОЛЬЦО"), "the ring's wake to the re-armed reader");
  await new Promise((r) => setTimeout(r, 300));
  const printed = again.out();
  assert.equal(count(printed), 1, `the ring's wake went without the open hint:\n${printed}`);
});

test("open debt whose reader detached goes into the session's next tool reply", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  await killed(wd);
  await new Promise((r) => setTimeout(r, 300));
  const next = replyText(await look(bridge, 11));
  assert.equal(count(next), 1, `the debt was lost with its reader:\n${next}`);
  assert.equal(count(replyText(await look(bridge, 12))), 0, "the flushed debt came again");
});

test("open debt of a seat revoked goes into the session's next tool reply", async (t) => {
  const { fake, bridge } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  const revoke = { realm: "nks-dev", action: "revoke", karta: 931, standing: "proba" };
  const rv = await bridge.call("tools/call", 11, { name: "iskron_channel", arguments: revoke });
  const next = replyText(await look(bridge, 12));
  const both = `${replyText(rv)}\n${next}`;
  assert.equal(count(both), 1, `the debt was lost with the seat:\n${both}`);
});

// Архитектор, №6254 [115] (б): мост перезапущен при открытом долге — долг лежит рядом с записью
// держания места и возвращается к преемнику, который место взял; без читателя — в его ответ.
test("open debt survives a bridge restart: the successor that takes the seat back carries it", async (t) => {
  const { fake, bridge, dir, standings, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  bridge.proc.kill("SIGKILL"); // the harness restarts its bridge: no word, no revoke
  await killed(wd);
  await waitFor(() => fake.state.ws.size === 0, "the old socket to close");
  assert.ok(
    readdirSync(standings).some((f) => f.endsWith(".hold")),
    "the hold record outlives it",
  );
  const second = otherBridge(t, fake, dir);
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "p" } };
  assert.ok((await second.call("initialize", 1, init)).result, "the successor did not open");
  await fake.control({ places: [{ karta: "931", name: "proba", listening: false }] });
  const stand = { realm: "nks-dev", karta: 931, name: "proba" };
  const st = await second.call("tools/call", 2, { name: "iskron_stand", arguments: stand });
  assert.ok(!st.result?.isError, replyText(st));
  const next = replyText(await look(second, 3));
  assert.equal(count(`${replyText(st)}\n${next}`), 1, `the debt was lost in the restart:\n${next}`);
});

// Ревью №973, круг 4, п. 2: долг — сессии агента (её держания места), не ключа места: после
// внешнего снятия другая сессия, взявшая то же место, чужого долга не получает; прежняя, живая и
// без места, получает его в следующем ответе.
test("after an outside revoke, another session taking the same seat gets none of the old debt", async (t) => {
  const { fake, bridge, dir, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  assert.equal(count(replyText(await look(bridge, 10))), 0, "no debt: the hint in the reply");
  await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" }); // the owner's stop
  await waitFor(() => fake.state.ws.size === 0, "the seat to close");
  await killed(wd);
  const other = otherBridge(t, fake, dir);
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "b" } };
  assert.ok((await other.call("initialize", 1, init)).result, "the other session did not open");
  const connect = { realm: "nks-dev", action: "connect", karta: 931, name: "proba" };
  const c = await other.call("tools/call", 2, { name: "iskron_channel", arguments: connect });
  assert.ok(!c.result?.isError, replyText(c));
  await waitFor(() => fake.state.ws.size === 1, "the other session's socket");
  const theirs = `${replyText(c)}\n${replyText(await look(other, 3))}`;
  assert.equal(count(theirs), 0, `another session got the old session's debt:\n${theirs}`);
  const ours = replyText(await look(bridge, 11));
  assert.equal(count(ours), 1, `the old session lost its debt:\n${ours}`);
});

test("a seatless session keeps the hint in the tool reply", async (t) => {
  const { fake, dir } = await connected(t);
  const other = otherBridge(t, fake, dir);
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "b" } };
  assert.ok((await other.call("initialize", 1, init)).result, "the seatless session did not open");
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }] });
  const reply = await look(other, 2);
  assert.match(replyText(reply), new RegExp(TEXT), "the hint was lost: not in the reply");
});

test("a done in another agent session does not clear this session's hint", async (t) => {
  const { fake, dir, bridge, wd } = await seatWithWatchdog(t);
  await fake.control({ look_meta: [{ [HINTS]: [HINT] }, { [DONE]: [KEY] }] });
  await look(bridge, 10);
  const other = otherBridge(t, fake, dir);
  const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "b" } };
  assert.ok((await other.call("initialize", 1, init)).result, "the other session did not open");
  await look(other, 2);
  assert.equal(fake.state.lookMeta.length, 0, "the other session's done was not served");
  const printed = await wake(fake, wd, "ПОБУДКА-1");
  assert.match(printed, new RegExp(TEXT), `another session's done cleared the hint:\n${printed}`);
});
