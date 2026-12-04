// Пропущенная подсказка едет с побудкой места, не в тексте ответа тула (граф nks-dev: #6751,
// #7131; дело №6254). Сервер кладёт в _meta ответа hints и done; мост держит открытые по сессии
// агента минус done и дописывает их блоком к следующей побудке места — здесь к тексту сторожа
// Claude Code и к кадру уведомления pi/OpenCode. ISKRON_BRIDGE_PATH наводит пробу на прежнюю сборку.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";

process.env.ISKRON_STANDING_PART = "hints"; // свод регистрирует свои пробы только в своих частях
const { connected, runClient, waitFor } = await import("./standing.suite.mjs");

const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HINTS = "iskron/hints";
const DONE = "iskron/done";
const KEY = "anga:r1#5";
const TEXT = "ПОДСКАЗКА-не-привязано-ни-к-какому-превращению";
const HINT = { id: "weave:r1#5", kind: "weave", need: [KEY, "bianhua:r1"], text: TEXT, nodes: [5] };

const look = (bridge, id) =>
  bridge.call("tools/call", id, { name: "iskron_look", arguments: { realm: "r1", node_id: "5" } });
const replyText = (reply) => (reply.result?.content ?? []).map((c) => c.text ?? "").join("\n");

/** Место с мостом и сторожем Claude Code, подписанным на его дверь. */
async function seatWithWatchdog(t) {
  const got = await connected(t);
  await waitFor(() => got.fake.state.ws.size === 1, "the socket");
  const wd = runClient("watchdog", got.dir, got.key, 60_000);
  t.after(async () => {
    wd.proc.kill("SIGKILL");
    await wd.done;
  });
  await waitFor(() => wd.out.includes("слушаю стояние"), "the watchdog to attach");
  return { ...got, wd };
}

/** Побудка месту: кадр сервера; возвращает напечатанное сторожем с её строки. */
async function wake(fake, wd, body) {
  await fake.control({ ws_send: JSON.stringify({ type: "message", id: body, body }) });
  await waitFor(() => wd.out.includes(body), `${body} printed by the watchdog`);
  await new Promise((r) => setTimeout(r, 300)); // блок дописан тем же выводом
  return wd.out.slice(wd.out.indexOf(body));
}

/** Второй мост на том же гранте и сервере — другая сессия агента. */
function otherBridge(t, fake, dir) {
  const proc = spawn(process.execPath, [FILE, fake.mcpUrl, "--no-browser", "--auth-dir", dir], {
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
  const note = bridge.notifications.find((n) => n.params?.data?.frame?.id === "ПОБУДКА-1");
  assert.match(note?.params?.data?.hints ?? "", new RegExp(TEXT), "pi/OpenCode wake: no hint");
  const again = await wake(fake, wd, "ПОБУДКА-2");
  assert.match(again, new RegExp(TEXT), `an uncleared hint is not repeated:\n${again}`);
});

// Текст подсказки сервера сам несёт номера узлов (#7131 v8): строка узлов их не повторяет.
test("a hint whose text names its node wakes with that number once", async (t) => {
  const { fake, bridge, wd } = await seatWithWatchdog(t);
  const named = { ...HINT, text: "Запись #5 не привязана ни к какому превращению" };
  await fake.control({ look_meta: [{ [HINTS]: [named] }] });
  await look(bridge, 10);
  const printed = await wake(fake, wd, "ПОБУДКА-1");
  assert.match(printed, /Запись #5 не привязана/, printed);
  assert.equal(printed.split("#5").length - 1, 1, `the node twice in one wake:\n${printed}`);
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
async function piSeat(t) {
  const init = {
    protocolVersion: "2025-06-18",
    capabilities: {},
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
