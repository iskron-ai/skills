// Дверь OpenClaw: подкоманда watchdog-openclaw под launchd (дело №6647; граф @nks/nks-dev:
// #13507, #13508, #13509). Держит место независимо от рестарта OpenClaw, шлёт каждый кадр
// POST <url>/hooks/agent с Bearer-токеном и JSON {message, agentId, sessionKey, sessionMode:
// "persistent", deliver: false}, включает полные поля карточек ask (form/options/recommendation),
// повторяет доставку при рестарте/ECONNREFUSED и 503/502/504/429 и помечает .seen только после 2xx.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { OpenClawDeliverer } from "../watchdog/openclaw-http.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { names } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { ask, ME, ME_SEAT, MY_KARTA, roomFrame } from "./room-frames.mjs";

process.env.ISKRON_STANDING_PART = "openclaw";
const { connected, sendRoom, waitFor } = await import("./standing.suite.mjs");

const NODE = process.env.ISKRON_NODE || process.execPath;
const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HOOK_TOKEN = "openclaw-secret-token-42";
const MY_SEAT = { ...ME_SEAT, standing: ME, name: "proba" };
const FAST_RETRY = {
  ISKRON_OPENCLAW_RETRY_MS: "50",
  ISKRON_OPENCLAW_MAX_RETRY_MS: "150",
  ISKRON_OPENCLAW_TIMEOUT_MS: "2000",
  ISKRON_BRIDGE_NO_UPDATE: "1",
};

/**
 * Фейковый HTTP-хук OpenClaw (/hooks/agent) с управляемыми отказами и остановкой/рестартом на том же порту.
 * Происхождение формы мока (#3600, #4313): узел #13507 v1 и дело №6647 [3] (поручение владельца @alari:
 * POST <url>/hooks/agent, Authorization: Bearer <token>, JSON {message, agentId, sessionKey, sessionMode:
 * "persistent", deliver: false}, 503/ECONNREFUSED при рестарте OpenClaw под launchd).
 * Потолок: провизорный контракт до живого наблюдения на реальном OpenClaw под launchd.
 */
async function startFakeOpenClaw(t, { statuses = [] } = {}) {
  const queue = [...statuses];
  const received = [];
  const attempts = [];
  let server = null;
  let port = 0;

  function makeServer() {
    return createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const rawStep = queue.length ? queue.shift() : 200;
        const step = typeof rawStep === "number" ? { status: rawStep } : rawStep;
        const status = step.status;
        let json = null;
        try {
          json = JSON.parse(body);
        } catch {
          /* non-JSON body */
        }
        const entry = {
          method: req.method,
          url: req.url,
          auth: req.headers.authorization ?? "",
          contentType: req.headers["content-type"] ?? "",
          idempotencyKey: req.headers["idempotency-key"] ?? "",
          body,
          json,
          status,
        };
        attempts.push(entry);
        if (status >= 200 && status < 300) received.push(entry);
        res.writeHead(status, { "content-type": "application/json", ...(step.headers ?? {}) });
        res.end(step.body ?? JSON.stringify({ ok: status >= 200 && status < 300 }));
      });
    });
  }

  async function start(atPort = 0) {
    server = makeServer();
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(atPort, "127.0.0.1", () => resolve());
    });
    port = server.address().port;
  }

  async function stop() {
    if (!server) return;
    const s = server;
    server = null;
    await new Promise((resolve) => s.close(() => resolve()));
  }

  await start(0);
  t.after(() => stop());

  return {
    get url() {
      return `http://127.0.0.1:${port}`;
    },
    get port() {
      return port;
    },
    received,
    attempts,
    pushStatus(...codes) {
      queue.push(...codes);
    },
    stop,
    restart: () => start(port),
  };
}

function runOpenClaw(args, env = {}) {
  const proc = spawn(NODE, [FILE, "watchdog-openclaw", ...args], {
    env: { ...process.env, ...FAST_RETRY, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  proc.stdout.on("data", (c) => (out += c));
  proc.stderr.on("data", (c) => (err += c));
  const done = new Promise((resolve) => proc.on("exit", (code, sig) => resolve({ code, sig })));
  return {
    proc,
    done,
    get out() {
      return out;
    },
    get err() {
      return err;
    },
  };
}

function readSeenFiles(authDir) {
  const dir = join(authDir, "standings");
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".seen"))
      .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean));
  } catch {
    return [];
  }
}

/** Whether .seen marks the frame: by its delivery address (deliveryKey), never by the fake's own id. */
const seenIn = (dir, id) => names(readSeenFiles(dir).join("\n"), id);

const word = (entry_id, text = `СЛОВО-${entry_id}`, to = MY_SEAT) => {
  const f = roomFrame("said", { entry_id, key: "said", stack: "interrupt", body: text });
  if (to) f.line.fields = { kind: "text", to };
  return f;
};

const choiceAsk = (entry_id) =>
  ask(
    entry_id,
    MY_KARTA,
    {
      form: "choice",
      options: [
        { id: "canary", label: "Канарка 10%", context: "меньше риск" },
        { id: "full", label: "Сразу 100%", context: "быстрее" },
      ],
      recommendation: { option: "canary", why: "сначала проверить на стенде" },
    },
    "режим выката",
  );

const assignmentAsk = (entry_id) => {
  const f = ask(
    entry_id,
    MY_KARTA,
    {
      form: "assignment",
      recommendation: undefined,
    },
    "поручение openclaw",
  );
  delete f.line.fields.recommendation;
  f.line.done = "Реализовать watchdog-openclaw под launchd";
  return f;
};

test("watchdog-openclaw: rejects missing --url or --token and never leaks token to logs", async () => {
  const noUrl = runOpenClaw(["--token", HOOK_TOKEN]);
  const r1 = await noUrl.done;
  assert.equal(r1.code, 2, `expected exit 2 without --url, got ${r1.code}: ${noUrl.err}`);
  assert.ok(!noUrl.err.includes(HOOK_TOKEN), "token leaked on stderr");

  const noToken = runOpenClaw(["--url", "http://127.0.0.1:18789"]);
  const r2 = await noToken.done;
  assert.equal(r2.code, 2, `expected exit 2 without --token, got ${r2.code}: ${noToken.err}`);

  const halfSeat = runOpenClaw([
    "--url",
    "http://127.0.0.1:18789",
    "--token",
    HOOK_TOKEN,
    "--realm",
    "@nks/nks-dev",
  ]);
  const r3 = await halfSeat.done;
  assert.equal(r3.code, 2, `expected exit 2 with --realm without --karta, got ${r3.code}`);
});

test("watchdog-openclaw: delivers POST /hooks/agent with Bearer, envelope defaults, custom flags, and full ask fields", async (t) => {
  const hook = await startFakeOpenClaw(t);
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "bridge websocket");

  const wd = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.err.includes("слушаю стояние"), "watchdog-openclaw attach");
  assert.ok(!wd.err.includes(HOOK_TOKEN), "token must not appear in attach log");

  // 1. Обычное адресное слово: дело, №, кто, текст
  await sendRoom(fake, word(101, "Проверка доставки в OpenClaw"));
  await waitFor(() => hook.received.length === 1, "first frame delivered");
  const first = hook.received[0];
  assert.equal(first.method, "POST");
  assert.equal(first.url, "/hooks/agent");
  assert.equal(first.auth, `Bearer ${HOOK_TOKEN}`);
  assert.match(first.contentType, /application\/json/);
  assert.equal(first.json.agentId, "main");
  assert.equal(first.json.sessionKey, "agent:main:iskron");
  assert.equal(first.json.sessionMode, "persistent");
  assert.equal(first.json.deliver, false);
  assert.match(first.json.message, /№7/);
  assert.match(first.json.message, /Стенд/);
  assert.match(first.json.message, /\[101\]/);
  assert.match(first.json.message, /@aleksei:probe/);
  assert.match(first.json.message, /Проверка доставки в OpenClaw/);

  // 2. Карточка ask (choice): form, options (id, label, context) и recommendation (option, why)
  await sendRoom(fake, choiceAsk(102));
  await waitFor(() => hook.received.length === 2, "choice ask delivered");
  const msgChoice = hook.received[1].json.message;
  assert.match(msgChoice, /№7/);
  assert.match(msgChoice, /\[102\]/);
  assert.match(msgChoice, /@aleksei:probe/);
  assert.match(msgChoice, /Выкатывать сегодня\?/);
  assert.match(msgChoice, /choice/);
  assert.match(msgChoice, /canary/);
  assert.match(msgChoice, /Канарка 10%/);
  assert.match(msgChoice, /меньше риск/);
  assert.match(msgChoice, /full/);
  assert.match(msgChoice, /Сразу 100%/);
  assert.match(msgChoice, /сначала проверить на стенде/);

  // 3. Карточка ask (assignment): form=assignment не теряется
  await sendRoom(fake, assignmentAsk(103));
  await waitFor(() => hook.received.length === 3, "assignment ask delivered");
  const msgAssign = hook.received[2].json.message;
  assert.match(msgAssign, /\[103\]/);
  assert.match(msgAssign, /assignment/);
  assert.match(msgAssign, /Реализовать watchdog-openclaw под launchd/);

  // 4. Кастомные --session-key и --agent-id
  wd.proc.kill("SIGKILL");
  await wd.done;
  const wd2 = runOpenClaw([
    key,
    "--url",
    `${hook.url}/`,
    "--token",
    HOOK_TOKEN,
    "--session-key",
    "agent:ops:custom",
    "--agent-id",
    "ops",
    "--auth-dir",
    dir,
  ]);
  t.after(() => wd2.proc.kill("SIGKILL"));
  await waitFor(() => wd2.err.includes("слушаю стояние"), "second watchdog attach");
  await sendRoom(fake, word(104, "Кастомная сессия"));
  await waitFor(() => hook.received.length === 4, "custom session frame delivered");
  assert.equal(hook.received[3].json.agentId, "ops");
  assert.equal(hook.received[3].json.sessionKey, "agent:ops:custom");
  assert.equal(hook.received[3].json.sessionMode, "persistent");
  assert.equal(hook.received[3].json.deliver, false);
});

test("watchdog-openclaw: retries on 503/502/429 and marks .seen only after 2xx with zero duplicates", async (t) => {
  const hook = await startFakeOpenClaw(t, { statuses: [503, 503, 502, 429, 200] });
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "bridge websocket");

  const wd = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.err.includes("слушаю стояние"), "watchdog attach");

  const askFrame = choiceAsk(201);
  await sendRoom(fake, askFrame);

  // До 2xx кадр ещё пробуется и НЕ помечен в .seen
  await waitFor(() => hook.attempts.length >= 2, "at least two 503 attempts");
  assert.equal(hook.received.length, 0, "no 2xx yet");
  assert.ok(!seenIn(dir, askFrame.id), ".seen must not be marked before 2xx response");

  // После серии 503/502/429 приходит 200: кадр доставлен полностью и помечен в .seen
  await waitFor(() => hook.received.length === 1, "delivered after retries", 5000);
  assert.equal(hook.attempts.length, 5, "expected 4 failed attempts + 1 success");
  assert.ok(hook.attempts[0].idempotencyKey, "frame has an idempotency key");
  assert.ok(hook.attempts.every((a) => a.idempotencyKey === hook.attempts[0].idempotencyKey));
  assert.match(hook.received[0].json.message, /canary/);
  assert.match(hook.received[0].json.message, /сначала проверить на стенде/);
  await waitFor(() => seenIn(dir, askFrame.id), ".seen marked after 2xx");

  // Перезапуск сторожа и повторный кадр с тем же id не дают дублей
  wd.proc.kill("SIGKILL");
  await wd.done;
  const wd2 = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd2.proc.kill("SIGKILL"));
  await waitFor(() => wd2.err.includes("слушаю стояние"), "restarted watchdog attach");
  await sendRoom(fake, askFrame);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(hook.received.length, 1, "no duplicate delivery after 2xx and restart");
});

test("watchdog-openclaw: survives OpenClaw restart (ECONNREFUSED) and SIGKILL before 2xx without losing frames", async (t) => {
  const hook = await startFakeOpenClaw(t);
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "bridge websocket");

  const wd = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.err.includes("слушаю стояние"), "watchdog attach");

  // OpenClaw остановлен (ECONNREFUSED) — приходит кадр
  await hook.stop();
  const f1 = word(301, "Кадр во время рестарта OpenClaw");
  await sendRoom(fake, f1);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(hook.received.length, 0);
  assert.ok(!seenIn(dir, f1.id), ".seen stays clean while OpenClaw is down");

  // OpenClaw поднялся обратно на том же порту (сначала 503, потом 200)
  hook.pushStatus(503, 200);
  await hook.restart();
  await waitFor(() => hook.received.length === 1, "frame delivered once OpenClaw is back", 5000);
  assert.match(hook.received[0].json.message, /Кадр во время рестарта OpenClaw/);
  assert.ok(seenIn(dir, f1.id));

  // Теперь OpenClaw отвечает 503, а самого сторожа убивают SIGKILL до 2xx -> повторный запуск доставляет кадр
  hook.pushStatus(503, 503, 503, 503, 503, 503);
  const f2 = choiceAsk(302);
  await sendRoom(fake, f2);
  await waitFor(
    () => hook.attempts.filter((a) => a.status === 503).length >= 2,
    "503 attempts for f2",
  );
  wd.proc.kill("SIGKILL");
  await wd.done;
  assert.ok(!seenIn(dir, f2.id), ".seen must stay unmarked after SIGKILL mid-503");

  // Очищаем очередь отказов: при рестарте сторожа кадр приходит из кольца и доставляется
  const hook2 = await startFakeOpenClaw(t);
  const wd2 = runOpenClaw([key, "--url", hook2.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd2.proc.kill("SIGKILL"));
  await waitFor(() => hook2.received.length === 1, "ring frame delivered after restart", 5000);
  assert.match(hook2.received[0].json.message, /\[302\]/);
  assert.match(hook2.received[0].json.message, /Канарка 10%/);
  const firstKey = hook.attempts.find((a) => a.json?.message?.includes("[302]"))?.idempotencyKey;
  assert.ok(firstKey, "first attempt has an idempotency key");
  assert.equal(hook2.received[0].idempotencyKey, firstKey);
  assert.ok(seenIn(dir, f2.id));
});

test("watchdog-openclaw: launchd standalone mode holds the seat across OpenClaw restarts and resumes cleanly", async (t) => {
  const fake = await startFakeNks({ pat: "nks_pat_openclaw" });
  t.after(() => fake.stop());
  const hook = await startFakeOpenClaw(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-openclaw-launchd-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const wd = runOpenClaw(
    [
      "--realm",
      "@nks/nks-dev",
      "--karta",
      "931",
      "--name",
      "proba",
      "--server",
      fake.mcpUrl,
      "--url",
      hook.url,
      "--token",
      HOOK_TOKEN,
      "--auth-dir",
      dir,
    ],
    { ISKRON_BRIDGE_TOKEN: "nks_pat_openclaw" },
  );
  t.after(() => wd.proc.kill("SIGKILL"));

  await waitFor(() => wd.err.includes("слушаю стояние"), "standalone launchd seat up", 10_000);
  assert.equal(fake.state.ws.size, 1, "standalone watchdog holds its own standing websocket");

  // Перезапускаем OpenClaw (порт закрыт -> ECONNREFUSED) и шлём ask-кадр — место на NKS НЕ падает
  await hook.stop();
  const fAsk = choiceAsk(401);
  await sendRoom(fake, fAsk);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(fake.state.ws.size, 1, "standing stays held while OpenClaw restarts");
  assert.ok(!seenIn(dir, fAsk.id), ".seen unmarked before 2xx");

  // OpenClaw возвращается: 503 -> 200
  hook.pushStatus(503, 200);
  await hook.restart();
  await waitFor(() => hook.received.length === 1, "ask delivered in launchd mode", 5000);
  assert.equal(fake.state.ws.size, 1, "standing still held after delivery");
  assert.match(hook.received[0].json.message, /\[401\]/);
  assert.match(hook.received[0].json.message, /canary/);
  assert.match(hook.received[0].json.message, /сначала проверить на стенде/);
  assert.ok(seenIn(dir, fAsk.id), ".seen marked after 2xx");

  // Штатный перезапуск самого watchdog-openclaw под launchd (SIGTERM -> старт заново)
  wd.proc.kill("SIGTERM");
  const exited = await wd.done;
  assert.equal(exited.code, 0, `expected clean SIGTERM exit 0, got ${exited.code}: ${wd.err}`);

  const wd2 = runOpenClaw(
    [
      "--realm",
      "@nks/nks-dev",
      "--karta",
      "931",
      "--name",
      "proba",
      "--server",
      fake.mcpUrl,
      "--url",
      hook.url,
      "--token",
      HOOK_TOKEN,
      "--auth-dir",
      dir,
    ],
    { ISKRON_BRIDGE_TOKEN: "nks_pat_openclaw" },
  );
  t.after(() => wd2.proc.kill("SIGKILL"));
  await waitFor(() => wd2.err.includes("слушаю стояние"), "resumed launchd seat up", 10_000);
  assert.equal(fake.state.ws.size, 1, "resumed seat holds websocket");

  // Повтор того же ask не дублируется, а новый кадр доходит
  await sendRoom(fake, fAsk);
  await sendRoom(fake, word(402, "После рестарта launchd"));
  await waitFor(() => hook.received.length === 2, "only new frame delivered after launchd restart");
  assert.match(hook.received[1].json.message, /После рестарта launchd/);
});

test("watchdog-openclaw: unaddressed batch does not wake alone, rides with addressed frame, and 4001 exits 0 quietly", async (t) => {
  const hook = await startFakeOpenClaw(t);
  const { fake, dir, key } = await connected(t, { env: { ISKRON_BRIDGE_ROOM_BATCH_MS: "200" } });
  await waitFor(() => fake.state.ws.size === 1, "bridge websocket");

  const wd = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.err.includes("слушаю стояние"), "watchdog attach");

  // Неадресованная запись дела — сама по себе не шлёт POST в OpenClaw
  const unaddressed = roomFrame("progress", {
    entry_id: 501,
    key: "bg-step",
    line: { done: "фоновый шаг", verdict: "ok" },
    body: "",
  });
  await sendRoom(fake, unaddressed);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(hook.received.length, 0, "unaddressed batch must not POST alone");

  // Следующий адресный кадр едет вместе со счётом дела
  await sendRoom(fake, word(502, "Адресный после фонового"));
  await waitFor(() => hook.received.length === 1, "addressed frame delivered with count");
  assert.match(hook.received[0].json.message, /Адресный после фонового/);
  assert.match(hook.received[0].json.message, /№7/);

  // Останов владельцем (4001): выход кодом 0 без POST
  await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
  const done = await wd.done;
  assert.equal(done.code, 0, `expected exit 0 on 4001 stopped, got ${done.code}: ${wd.err}`);
  assert.equal(hook.received.length, 1, "stopped 4001 must not wake OpenClaw");
});

test("watchdog-openclaw: handles 504 + Retry-After and redacts token even across 160-char boundary on 401", async (t) => {
  const hook = await startFakeOpenClaw(t, {
    statuses: [
      { status: 504, headers: { "retry-after": "0" } },
      { status: 401, body: `${"x".repeat(152)}${HOOK_TOKEN}` },
      200,
    ],
  });
  const { fake, dir, key } = await connected(t);
  await waitFor(() => fake.state.ws.size === 1, "bridge websocket");

  const wd = runOpenClaw([key, "--url", hook.url, "--token", HOOK_TOKEN, "--auth-dir", dir]);
  t.after(() => wd.proc.kill("SIGKILL"));
  await waitFor(() => wd.err.includes("слушаю стояние"), "watchdog attach");

  const f = word(601, "После 504 и 401");
  await sendRoom(fake, f);
  await waitFor(() => hook.attempts.length >= 2, "504 and 401 attempts");
  assert.ok(!seenIn(dir, f.id), ".seen must stay unmarked after 504/401");
  await waitFor(() => hook.received.length === 1, "delivered after 504 and 401", 5000);
  assert.equal(hook.attempts[0].status, 504);
  assert.equal(hook.attempts[1].status, 401);
  assert.ok(seenIn(dir, f.id), ".seen marked after 200");
  assert.ok(!wd.err.includes(HOOK_TOKEN), "full token never appears in stderr");
  assert.ok(
    !wd.err.includes(HOOK_TOKEN.slice(0, 8)),
    `token prefix must not leak at 160-char boundary:\n${wd.err}`,
  );
});

test("watchdog-openclaw: standalone launchd SIGTERM and SIGKILL mid-503 preserve pending frames via durable outbox", async (t) => {
  const fake = await startFakeNks({ pat: "nks_pat_openclaw" });
  t.after(() => fake.stop());
  const hook = await startFakeOpenClaw(t, { statuses: [503, 503, 503, 503, 503] });
  const dir = mkdtempSync(join(tmpdir(), "iskron-openclaw-outbox-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const launchArgs = [
    "--realm",
    "@nks/nks-dev",
    "--karta",
    "931",
    "--name",
    "proba",
    "--server",
    fake.mcpUrl,
    "--url",
    hook.url,
    "--token",
    HOOK_TOKEN,
    "--auth-dir",
    dir,
  ];
  const patEnv = { ISKRON_BRIDGE_TOKEN: "nks_pat_openclaw" };

  // 1. Автономный процесс получает ask-кадр во время 503 и перезапускается по SIGTERM до 2xx
  const wd1 = runOpenClaw(launchArgs, patEnv);
  t.after(() => wd1.proc.kill("SIGKILL"));
  await waitFor(() => wd1.err.includes("слушаю стояние"), "wd1 up", 10_000);

  const askMidRestart = choiceAsk(701);
  await sendRoom(fake, askMidRestart);
  await waitFor(() => hook.attempts.length >= 2, "two 503 attempts before SIGTERM", 5000);
  assert.equal(hook.received.length, 0);
  assert.ok(!seenIn(dir, askMidRestart.id), ".seen unmarked before SIGTERM");

  wd1.proc.kill("SIGTERM");
  const r1 = await wd1.done;
  assert.equal(r1.code, 0, `expected exit 0 on SIGTERM, got ${r1.code}`);

  // Переключаем OpenClaw на 200 (очищая оставшиеся 503 через новый инстанс на том же порту)
  await hook.stop();
  const hookUp = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      hook.received.push({ json: JSON.parse(body), status: 200 });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => hookUp.listen(hook.port, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => hookUp.close(() => resolve())));

  // Повторный старт автономного watchdog-openclaw досылает кадр из outbox (без повтора от NKS!)
  const wd2 = runOpenClaw(launchArgs, patEnv);
  t.after(() => wd2.proc.kill("SIGKILL"));
  await waitFor(() => hook.received.length === 1, "outbox delivered ask after SIGTERM", 10_000);
  assert.match(hook.received[0].json.message, /\[701\]/);
  assert.match(hook.received[0].json.message, /canary/);
  assert.match(hook.received[0].json.message, /сначала проверить на стенде/);
  await waitFor(() => seenIn(dir, askMidRestart.id), ".seen marked after 200");

  // 2. Теперь SIGKILL посреди ECONNREFUSED -> следующий запуск досылает новый кадр без дубля старого
  await new Promise((resolve) => hookUp.close(() => resolve()));
  const fKill = word(702, "Пережил SIGKILL в outbox");
  await sendRoom(fake, fKill);
  await new Promise((r) => setTimeout(r, 250));
  wd2.proc.kill("SIGKILL");
  await wd2.done;
  assert.ok(!seenIn(dir, fKill.id), ".seen unmarked after SIGKILL");

  const hookUp2 = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      hook.received.push({ json: JSON.parse(body), status: 200 });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => hookUp2.listen(hook.port, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => hookUp2.close(() => resolve())));

  const wd3 = runOpenClaw(launchArgs, patEnv);
  t.after(() => wd3.proc.kill("SIGKILL"));
  await waitFor(() => hook.received.length === 2, "outbox delivered word after SIGKILL", 10_000);
  assert.match(hook.received[1].json.message, /Пережил SIGKILL в outbox/);
  await waitFor(() => seenIn(dir, fKill.id), ".seen marked for fKill");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(hook.received.length, 2, "no duplicates from outbox after 2xx");
});

test("watchdog-openclaw: late 2xx after stop() preserves unsent queued items in outbox", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-openclaw-late2xx-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let respondA = null;
  const gotA = new Promise((resolve) => (respondA = resolve));
  let resA = null;
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      resA = res;
      respondA?.();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(() => resolve())));

  const outboxPath = join(dir, "seat.openclaw-outbox.json");
  const marked = [];
  const d = new OpenClawDeliverer({
    hookUrl: `http://127.0.0.1:${server.address().port}/hooks/agent`,
    token: HOOK_TOKEN,
    agentId: "main",
    sessionKey: "agent:main:iskron",
    retryMs: 20,
    maxRetryMs: 40,
    timeoutMs: 1000,
    outboxPath,
    note: () => assert.ok(marked.includes("id-A"), "cursor marked before delivery log"),
  });

  d.enqueue("frame-A", ["id-A"], () => {
    assert.equal(JSON.parse(readFileSync(outboxPath, "utf8")).length, 2, "cursor before outbox");
    marked.push("id-A");
  });
  d.enqueue("frame-B", ["id-B"], () => marked.push("id-B"));
  await gotA;
  assert.equal(JSON.parse(readFileSync(outboxPath, "utf8")).length, 2);

  // SIGTERM вызывает stop(false), затем на уже ушедший A приходит поздний 200
  d.stop(false);
  assert.ok(existsSync(outboxPath), "outbox preserved on stop(false)");
  resA.writeHead(200, { "content-type": "application/json" });
  resA.end(JSON.stringify({ ok: true }));
  await new Promise((r) => setTimeout(r, 100));

  assert.deepEqual(marked, ["id-A"], "delivered A is marked");
  assert.ok(existsSync(outboxPath), "outbox must survive late 2xx for A while B is unsent");
  const remaining = JSON.parse(readFileSync(outboxPath, "utf8"));
  assert.equal(remaining.length, 1, "only unsent B remains in outbox");
  assert.equal(remaining[0].message, "frame-B");
  assert.deepEqual(remaining[0].keys, ["id-B"]);
});

test("openclaw: identical id-less items have different durable retry keys", async (t) => {
  const hook = await startFakeOpenClaw(t, { statuses: [503] });
  const dir = mkdtempSync(join(tmpdir(), "openclaw-item-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "outbox.json");
  const opts = {
    hookUrl: `${hook.url}/hooks/agent`,
    token: HOOK_TOKEN,
    agentId: "main",
    sessionKey: "test",
    retryMs: 10000,
    maxRetryMs: 10000,
    timeoutMs: 1000,
    outboxPath: path,
    note: () => {},
  };
  const first = new OpenClawDeliverer(opts);
  first.enqueue("same", [], () => {}, true);
  await waitFor(() => hook.attempts.length === 1, "first attempt");
  const key = hook.attempts[0].idempotencyKey;
  assert.ok(key);
  first.stop();
  const second = new OpenClawDeliverer(opts);
  t.after(() => second.stop());
  second.adoptOutbox(
    path,
    () => false,
    () => {},
  );
  await waitFor(() => hook.attempts.length === 2, "restored attempt");
  assert.equal(hook.attempts[1].idempotencyKey, key);
  await waitFor(() => !existsSync(path), "outbox drained");
  second.enqueue("same", [], () => {}, true);
  await waitFor(() => hook.attempts.length === 3, "new identical item");
  assert.notEqual(hook.attempts[2].idempotencyKey, key);
});

test("openclaw: legacy outbox receives a persistent key before retry", async (t) => {
  const hook = await startFakeOpenClaw(t, { statuses: [503] });
  const dir = mkdtempSync(join(tmpdir(), "openclaw-legacy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "outbox.json");
  writeFileSync(path, JSON.stringify([{ message: "old", keys: ["id-old"] }]));
  const d = new OpenClawDeliverer({
    hookUrl: `${hook.url}/hooks/agent`,
    token: HOOK_TOKEN,
    agentId: "main",
    sessionKey: "test",
    retryMs: 10000,
    maxRetryMs: 10000,
    timeoutMs: 1000,
    outboxPath: path,
    note: () => {},
  });
  t.after(() => d.stop());
  d.adoptOutbox(
    path,
    () => false,
    () => {},
  );
  const saved = JSON.parse(readFileSync(path, "utf8"))[0].idempotencyKey;
  assert.ok(saved);
  await waitFor(() => hook.attempts.length === 1, "legacy attempt");
  assert.equal(hook.attempts[0].idempotencyKey, saved);
});

/** A deliverer over an outbox file, its marks and notes collected. */
function delivererAt(t, hook, path, opts = {}) {
  const marked = [];
  const notes = [];
  const d = new OpenClawDeliverer({
    hookUrl: `${hook.url}/hooks/agent`,
    token: HOOK_TOKEN,
    agentId: "main",
    sessionKey: "test",
    retryMs: 20,
    maxRetryMs: 40,
    timeoutMs: 1000,
    outboxPath: path,
    note: (line) => notes.push(line),
    ...opts,
  });
  t.after(() => d.stop());
  return { d, marked, notes };
}

test("openclaw: a former build's item keeps its own key on every repeat, a new item takes the agreed form", async (t) => {
  const hook = await startFakeOpenClaw(t, { statuses: [503, 503] });
  const dir = mkdtempSync(join(tmpdir(), "openclaw-former-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "outbox.json");
  const former = "5f0c2b1e-6f7a-4c0e-9a57-0d8a1f3e2b11";
  writeFileSync(path, JSON.stringify([{ message: "old", keys: ["id-o"], idempotencyKey: former }]));
  const { d, marked } = delivererAt(t, hook, path);
  d.adoptOutbox(
    path,
    () => false,
    (keys) => marked.push(...keys),
  );
  d.enqueue("new", ["id-n"], () => marked.push("id-n"));
  await waitFor(() => marked.length === 2, "both taken");
  assert.deepEqual(
    hook.attempts.slice(0, 3).map((a) => a.idempotencyKey),
    [former, former, former],
  );
  assert.match(hook.attempts[3].idempotencyKey, /^k_[A-Za-z0-9_-]{21}[AQgw]$/);
});

// #15410: 409 request_in_flight — the same item is still being taken: wait and repeat under its key.
test("openclaw: 409 in flight is waited out and repeated under the same key; a bare 409 is a refusal said aloud", async (t) => {
  const hook = await startFakeOpenClaw(t, {
    statuses: [
      { status: 409, body: JSON.stringify({ errors: [{ rule: "request_in_flight" }] }) },
      { status: 409, headers: { "retry-after": "0" }, body: "{}" },
      200,
      { status: 409, body: JSON.stringify({ error: "conflict" }) },
      200,
    ],
  });
  const dir = mkdtempSync(join(tmpdir(), "openclaw-409-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { d, marked, notes } = delivererAt(t, hook, join(dir, "outbox.json"));
  d.enqueue("one", ["id-1"], () => marked.push("id-1"));
  await waitFor(() => marked.length === 1, "taken after the wait");
  assert.equal(hook.attempts.length, 3);
  assert.equal(new Set(hook.attempts.map((a) => a.idempotencyKey)).size, 1);
  d.enqueue("two", ["id-2"], () => marked.push("id-2"));
  d.enqueue("three", ["id-3"], () => marked.push("id-3"));
  await waitFor(() => marked.includes("id-3"), "the queue goes on");
  assert.deepEqual(marked, ["id-1", "id-3"], "a refused item is not marked delivered");
  assert.ok(
    notes.some((n) => n.includes("409")),
    notes.join("\n"),
  );
});

test("openclaw: same outbox adopted during retry does not duplicate id-less item", async (t) => {
  const hook = await startFakeOpenClaw(t, { statuses: [503] });
  const dir = mkdtempSync(join(tmpdir(), "openclaw-handover-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "outbox.json");
  const d = new OpenClawDeliverer({
    hookUrl: `${hook.url}/hooks/agent`,
    token: HOOK_TOKEN,
    agentId: "main",
    sessionKey: "test",
    retryMs: 200,
    maxRetryMs: 200,
    timeoutMs: 1000,
    outboxPath: path,
    note: () => {},
  });
  t.after(() => d.stop());
  d.enqueue("alive", [], () => {});
  await waitFor(() => hook.attempts.length === 1, "first attempt");
  d.adoptOutbox(
    path,
    () => false,
    () => {},
  );
  await waitFor(() => hook.received.length >= 1, "first acceptance");
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(hook.received.length, 1, "one accepted post after handover");
});
