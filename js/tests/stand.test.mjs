// Проба тула моста iskron_stand (граф nks-dev: #4508, #4511 под #4504): один
// вызов — доска, выведенное имя, connect и register, стук в место человека по
// полному адресу (хука инбокса роли нет, #6973); повторный вызов не ротирует живое место и не
// шлёт второго join; повтор стука — только осознанный и не раньше двух минут.
//
// ISKRON_BRIDGE_PATH наводит пробу на любую копию: против моста без тула
// tools/list его не несёт и вызов уходит на сервер как чужое имя — та
// краснота, ради которой проба написана.
//
// Пробы идут тремя файлами: этот и stand-2/stand-3.test.mjs, которые ставят
// ISKRON_STAND_PART и импортируют его; каждая проба регистрируется лишь в своей
// трети по порядку регистрации — последовательно весь файл не укладывался в
// предел файла на раннере CI.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { test as nodeTest } from "node:test";

import { seatKey } from "../shared/public-address.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { frameKey, launchEnv } from "./fake-addresses.mjs";
import { startFakeCodex } from "./fake-codex.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { progress } from "./room-frames.mjs";
import { putDownRaised } from "./teardown-kit.mjs";

const PARTS = 3;
const PART = Number(process.env.ISKRON_STAND_PART ?? 1) - 1;
let registered = 0;
const test = (...args) => (registered++ % PARTS === PART ? nodeTest(...args) : undefined);

const NODE = process.env.ISKRON_NODE || process.execPath;
const FILE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "stand-probe", version: "0" },
};
const PAT = "nks_pat_stand";
/** Харнес, объявивший поля ответа (#6731), — как плагин OpenCode и расширение pi. */
const ASKS_FIELDS = { ...INIT, capabilities: { experimental: { "iskron/structured": {} } } };

function startBridge(serverUrl, authDir, cwd = process.cwd(), env = {}, args = [], file = FILE) {
  const notifications = [];
  const url = serverUrl ? [serverUrl] : []; // null — адрес из окружения или файла выбора
  const proc = spawn(NODE, [file, ...url, "--no-browser", "--auth-dir", authDir, ...args], {
    cwd,
    env: {
      ...process.env,
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_DAEMON: "0", // полный мост в процессе: эти пробы о нём, не о шве
      ISKRON_STAND_KNOCK_REPEAT_MS: "300", // шов проб: окно повтора 300 мс вместо 2 минут
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let out = "";
  let stderr = "";
  proc.stdout.on("data", (c) => {
    out += c;
    let nl;
    while ((nl = out.indexOf("\n")) >= 0) {
      const line = out.slice(0, nl).trim();
      out = out.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined && msg.method) {
        notifications.push(msg);
        continue;
      }
      const w = waiters.get(msg.id);
      if (w) {
        waiters.delete(msg.id);
        w(msg);
      }
    }
  });
  proc.stderr.on("data", (c) => (stderr += c));
  let id = 0;
  return {
    proc,
    notifications,
    get stderr() {
      return stderr;
    },
    call(method, params = {}, as = undefined) {
      const myId = as ?? ++id;
      const p = new Promise((res, rej) => {
        waiters.set(myId, res);
        setTimeout(() => rej(new Error(`no answer for ${method} (id ${myId})`)), 20_000).unref();
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
      return p;
    },
    stop: () =>
      proc.exitCode !== null
        ? Promise.resolve()
        : new Promise((r) => {
            proc.once("exit", r);
            proc.stdin.end();
            setTimeout(() => proc.kill("SIGKILL"), 3000).unref();
          }),
  };
}

const textOf = (reply) => (reply.result?.content ?? []).map((c) => c.text ?? "").join("\n");
// Аргументы каждого iskron_channel, какими мост их ПОСЛАЛ — до отсева фейком по схеме снимка.
const sentToChannel = (fake) =>
  fake.state.calls.filter((c) => c.name === "iskron_channel").map((c) => c.arguments);

const SPAWN = { invite: 7, room: 1317 };
for (const kind of [
  "foreign only",
  "foreign pair",
  "same name foreign owner",
  "contradictory address",
  "duplicate own",
  "root only",
  "wrong action",
  "missing identity",
  "own among others",
])
  test(`spawned_for receipt selects own seat: ${kind}`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    fake.state.registerFields = (a, seatId) => {
      const own = { seat_id: seatId, standing: `@tester:${a.name}`, spawned_for: SPAWN };
      const foreign = { seat_id: "foreign-seat", standing: "@other:foreign", spawned_for: SPAWN };
      const out = { action: "register", seats: [own] };
      if (kind === "foreign only") out.seats = [foreign];
      if (kind === "foreign pair")
        out.seats = [{ ...own, spawned_for: { ...SPAWN, invite: 8 } }, foreign];
      if (kind === "same name foreign owner")
        out.seats = [{ ...foreign, standing: `@other:${a.name}` }];
      if (kind === "contradictory address") out.seats = [{ ...own, standing: "@other:foreign" }];
      if (kind === "duplicate own") out.seats = [own, own];
      if (kind === "root only") {
        delete own.spawned_for;
        out.spawned_for = SPAWN;
      }
      if (kind === "wrong action") out.action = "connect";
      if (kind === "missing identity") out.seats = [{ spawned_for: SPAWN }];
      if (kind === "own among others") out.seats = [foreign, own];
      return out;
    };
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "@nks/nks-dev", karta: "931", name: "receipt-probe", spawned_for: SPAWN },
    });
    assert.equal(!!(r.error || r.result?.isError), kind !== "own among others", textOf(r));
  });
for (const env of [
  "",
  "null",
  "[]",
  "7",
  "bad json",
  "{}",
  `{"realm":"r5","spawned_for":{"invite":7,"invite":7,"room":${SPAWN.room}}}`,
  JSON.stringify(SPAWN), // the pair without its graph, as before #15405
  launchEnv({ ...SPAWN, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" }),
  launchEnv(SPAWN, "@nks/nks-dev"),
  launchEnv({ ...SPAWN, invite: 8 }),
])
  test(`spawned_for invalid/conflicting environment ${env} refuses before connect/register`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS, { ISKRON_SPAWNED_FOR: env });
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "@nks/nks-dev",
        karta: "931",
        name: "bad-env",
        spawned_for: SPAWN,
      },
    });
    assert.ok(r.error || r.result?.isError, textOf(r));
    assert.equal(
      sentToChannel(fake).filter((a) => ["connect", "register"].includes(a.action)).length,
      0,
    );
  });

for (const rule of [
  "spawned_for_claimed",
  "spawned_for_held",
  "spawned_for_unknown",
  "cursor_before_renumbering",
  "missing_echo",
])
  test(`spawned_for ${rule}: no retry or success, new own seat removed`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    // missing_echo — сервер до spawned_for в channel: поле молча роняется, эха нет.
    if (rule === "missing_echo") fake.state.pastArgs.iskron_channel = ["spawned_for"];
    else {
      fake.state.futureArgs.iskron_channel = ["spawned_for"];
      fake.state.registerRefuseNext = [
        { text: rule, status: rule.includes("claimed") || rule.includes("held") ? 409 : 422, rule },
      ];
    }
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "@nks/nks-dev",
        karta: "931",
        name: "claim-loser",
        spawned_for: SPAWN,
      },
    });
    assert.ok(r.error || r.result?.isError, textOf(r));
    const sent = sentToChannel(fake);
    assert.equal(sent.filter((a) => a.action === "connect").length, 1);
    assert.equal(sent.filter((a) => a.action === "register").length, 1);
    assert.equal(sent.filter((a) => a.action === "revoke").length, 1);
    assert.equal(sent.find((a) => a.action === "revoke").standing, "claim-loser");
    const work = await bridge.call("tools/call", {
      name: "iskron_add_phenomenon",
      arguments: { realm: "@nks/nks-dev", name: "must not work after claim refusal" },
    });
    assert.ok(work.error || work.result?.isError);
    assert.equal(fake.state.calls.filter((c) => c.name === "iskron_add_phenomenon").length, 0);
  });

test("spawned_for raw register receives explicit pair and raw connect refuses before wire", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const connected = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      action: "connect",
      realm: "@nks/nks-dev",
      karta: "931",
      name: "raw-spawn",
      spawned_for: SPAWN,
    },
  });
  assert.ok(connected.error || connected.result?.isError);
  assert.match(textOf(connected), /iskron_stand/);
  assert.equal(sentToChannel(fake).filter((a) => a.action === "connect").length, 0);
  await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", karta: "931", name: "raw-spawn" },
  });
  const r = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      action: "register",
      realm: "@nks/nks-dev",
      karta: "931",
      name: "raw-spawn",
      spawned_for: SPAWN,
    },
  });
  assert.ok(!r.error && !r.result?.isError, textOf(r));
  assert.deepEqual(
    sentToChannel(fake)
      .filter((a) => a.action === "register")
      .at(-1).spawned_for,
    SPAWN,
  );
});

test("spawned_for identical sources allowed, not inherited by another graph/role", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS, {
    ISKRON_SPAWNED_FOR: launchEnv(SPAWN),
  });
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: {
      realm: "@nks/nks-dev",
      karta: "931",
      name: "same-sources",
      spawned_for: SPAWN,
    },
  });
  assert.ok(!r.error && !r.result?.isError, textOf(r));
  assert.deepEqual(r.result.structuredContent.seats[0].spawned_for, SPAWN);
  await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: {
      realm: "@nks/other",
      karta: "932",
      name: "other-target",
    },
  });
  assert.ok(
    sentToChannel(fake)
      .filter((a) => a.realm === "@nks/other")
      .every((a) => !a.spawned_for),
  );
});
for (const source of ["explicit", "env"])
  test(`spawned_for ${source}: register carries the pair, connect does not`, async (t) => {
    const { bridge, fake } = await ready(
      t,
      ASKS_FIELDS,
      source === "env" ? { ISKRON_SPAWNED_FOR: launchEnv(SPAWN) } : {},
    );
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "@nks/nks-dev",
        karta: "931",
        name: `spawn-${source}`,
        ...(source === "explicit" ? { spawned_for: SPAWN } : {}),
      },
    });
    assert.ok(!r.error && !r.result?.isError, textOf(r));
    const sent = sentToChannel(fake);
    assert.deepEqual(sent.find((a) => a.action === "register")?.spawned_for, SPAWN);
    assert.equal(sent.find((a) => a.action === "connect")?.spawned_for, undefined);
  });

// The fake answers a repeat the way the contract was told (case №3991, item 8): the same pair to
// the same seat — 200 with the pair. Not observed on the live server.
for (const repeat of ["stand again", "session rotation"])
  test(`spawned_for ${repeat} on the own seat keeps the session working`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-repeat", spawned_for: SPAWN };
    const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!first.result?.isError, textOf(first));
    const regs = () => sentToChannel(fake).filter((a) => a.action === "register");
    const before = regs().length;
    if (repeat === "stand again") {
      const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
      assert.ok(!again.error && !again.result?.isError, textOf(again));
    } else await fake.control({ kill_session: true });
    const work = await bridge.call("tools/call", {
      name: "iskron_add_phenomenon",
      arguments: { realm: "@nks/nks-dev", name: `after ${repeat}` },
    });
    assert.ok(!work.error && !work.result?.isError, JSON.stringify(work));
    assert.equal(fake.state.writes.at(-1)?.author, "spawn-repeat");
    // A stand again inside the launch answers the launch seat, no second claim (#12942, case
    // №6456 [71]); a new server session re-registers it with its pair.
    if (repeat === "stand again")
      assert.equal(regs().length, before, `a second claim: ${JSON.stringify(regs())}`);
    else assert.ok(regs().length > before, `no repeated register: ${JSON.stringify(regs())}`);
    for (const reg of regs().slice(before)) assert.deepEqual(reg.spawned_for, SPAWN);
  });

// The OpenCode plugin lets take:true on the held pair through without the pair (#9959): the
// bridge's own basis keeps the seat the orchestrator raised — its address, id and spawned_for.
test("spawned_for take:true on the held seat keeps the seat, its id and its pair", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const seat = (r) => r.result?.structuredContent?.seats?.[0];
  const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-take" };
  const first = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, spawned_for: SPAWN },
  });
  assert.ok(!first.result?.isError, textOf(first));
  const before = sentToChannel(fake).length;
  const took = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, take: true },
  });
  assert.ok(!took.error && !took.result?.isError, textOf(took));
  assert.equal(seat(took)?.standing, seat(first)?.standing, textOf(took));
  assert.ok(seatKey(seat(first)), JSON.stringify(first.result?.structuredContent));
  assert.equal(seatKey(seat(took)), seatKey(seat(first)), textOf(took));
  // Inside the launch take:true moves nothing: the launch seat answers, no second claim (#12942).
  assert.deepEqual(sentToChannel(fake).slice(before), [], "nothing sent for the take");
});

// A passing refusal of the replay is the hour's, not the seat's (standing.ts): the bridge registers
// again before the next call. The same must hold for a seat taken with spawned_for; the run
// without the pair is the control that the fake's refusal itself passes.
for (const pair of [false, true])
  test(`spawned_for ${pair ? "seat" : "control without pair"}: a passing 503 of the replay after rotation is retried, not a lasting refusal`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-503" };
    const first = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { ...args, ...(pair ? { spawned_for: SPAWN } : {}) },
    });
    assert.ok(!first.result?.isError, textOf(first));
    const regs = () => sentToChannel(fake).filter((a) => a.action === "register");
    const before = regs().length;
    await fake.control({
      kill_session: true,
      registerRefuseNext: [{ text: "upstream unavailable", status: 503 }],
    });
    const work = (n) =>
      bridge.call("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "@nks/nks-dev", name: `after 503 ${n}` },
      });
    const one = await work(1);
    const afterOne = regs().length;
    const two = await work(2);
    const seen = JSON.stringify({
      registersAfterRotation: regs().slice(before),
      one: one.result ?? one.error,
      two: two.result ?? two.error,
      writes: fake.state.writes.map((w) => w.author),
    });
    assert.deepEqual(fake.state.registerRefuseNext, [], `the 503 went to the replay: ${seen}`);
    assert.ok(afterOne > before, `the replay register was sent: ${seen}`);
    assert.ok(regs().length >= before + 2, `register retried after the 503: ${seen}`);
    assert.ok(!two.error && !two.result?.isError, `the next call works: ${seen}`);
    assert.equal(fake.state.writes.at(-1)?.author, "spawn-503", seen);
    assert.equal(fake.state.counts.unattributed, 0, `no call went without its author: ${seen}`);
  });

/** A seat taken with the pair, then the server session turned over under `patch`. */
async function rotatedClaim(t, patch) {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-held", spawned_for: SPAWN };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!first.result?.isError, textOf(first));
  const regs = () => sentToChannel(fake).filter((a) => a.action === "register");
  const before = regs().length;
  await fake.control({ kill_session: true, ...patch });
  const work = (n) =>
    bridge.call("tools/call", {
      name: "iskron_add_phenomenon",
      arguments: { realm: "@nks/nks-dev", name: `after rotation ${n}` },
    });
  const failed = (r) => !!(r.error || r.result?.isError);
  return { bridge, fake, args, regs, before, work, failed };
}

test("spawned_for: the first claim refused with a passing 503 stays a lasting refusal", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  await fake.control({ registerRefuseNext: [{ text: "upstream unavailable", status: 503 }] });
  const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-first", spawned_for: SPAWN };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(first.result?.isError, textOf(first));
  for (const call of [
    { name: "iskron_add_phenomenon", arguments: { realm: "@nks/nks-dev", name: "no work" } },
    { name: "iskron_stand", arguments: args },
    { name: "iskron_stand", arguments: { realm: "@nks/other", karta: "932", name: "elsewhere" } },
  ]) {
    const r = await bridge.call("tools/call", call);
    assert.ok(r.error || r.result?.isError, JSON.stringify(r));
  }
  assert.equal(sentToChannel(fake).filter((a) => a.action === "connect").length, 1);
  assert.equal(fake.state.writes.length, 0);
});

// The api's temporary rules (#9959 v13, refusal as data — #6637) as the MCP surface 0.139.0
// passes them by its code (case №3949 [33]): a word, not observed live. The first claim stays
// strict under them; a confirmed claim's replay under them at 5xx or 429 is the hour's.
const BUSY_RULES = ["db_pool_busy", "db_unreachable", "realm_busy"];
for (const rule of BUSY_RULES)
  test(`spawned_for: the first claim refused with 503 ${rule} stays a lasting refusal`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    await fake.control({ registerRefuseNext: [{ text: rule, status: 503, rule }] });
    const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-first", spawned_for: SPAWN };
    const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(first.result?.isError, textOf(first));
    const work = await bridge.call("tools/call", {
      name: "iskron_add_phenomenon",
      arguments: { realm: "@nks/nks-dev", name: "no work" },
    });
    assert.ok(work.error || work.result?.isError, JSON.stringify(work));
    assert.equal(fake.state.writes.length, 0);
  });
for (const [status, rule] of [...BUSY_RULES.map((r) => [503, r]), [429, "db_pool_busy"]])
  test(`spawned_for: a confirmed claim's replay refused with ${status} ${rule} is retried before the next call`, async (t) => {
    const { fake, regs, before, work, failed } = await rotatedClaim(t, {
      registerRefuseNext: [{ text: rule, status, rule }],
    });
    const one = await work(1);
    const two = await work(2);
    const seen = JSON.stringify({ one, two, regs: regs().slice(before) });
    assert.deepEqual(fake.state.registerRefuseNext, [], `the refusal went to the replay: ${seen}`);
    assert.ok(regs().length >= before + 2, `register retried: ${seen}`);
    assert.ok(!failed(two), seen);
    assert.equal(fake.state.writes.at(-1)?.author, "spawn-held", seen);
    assert.equal(fake.state.counts.unattributed, 0, seen);
  });

// #10801: предел частоты источника — тоже не слово о приглашении: перепривязка ждёт
// data.retry_after_secs внутри себя и шлёт второй register по-настоящему (попытка не
// умирает в терминальном claimRefusal до запроса).
test("spawned_for: a confirmed claim's replay refused with 429 rate_limited waits out retry_after_secs and registers again", async (t) => {
  const { fake, regs, before, work, failed } = await rotatedClaim(t, {
    registerRefuseNext: [
      {
        text: "Too Many Requests (429): rate_limited — retry after 1s",
        status: 429,
        rule: "rate_limited",
        data: { retry_after_secs: 1, key: "opening" },
      },
    ],
  });
  const one = await work(1);
  const two = await work(2);
  const seen = JSON.stringify({
    one: one.result ?? one.error,
    two: two.result ?? two.error,
    regs: regs().slice(before),
  });
  assert.deepEqual(fake.state.registerRefuseNext, [], `the refusal went to the replay: ${seen}`);
  assert.equal(
    regs().length,
    before + 2,
    `two register requests — the refused one and the real one after the wait: ${seen}`,
  );
  assert.ok(!failed(one), `the wait is inside the rebind — the first call works: ${seen}`);
  assert.ok(!failed(two), seen);
  assert.equal(fake.state.writes.at(-1)?.author, "spawn-held", seen);
  assert.equal(fake.state.counts.unattributed, 0, seen);
});

// #9959: a terminal claim refusal forbids any later register of the pair, the bridge's own
// background ones too (skills refresh after a call's answer); cleanup revoke stays allowed.
test("spawned_for: after the first claim's terminal refusal no register goes out, the background ones included", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  await fake.control({ registerRefuseNext: [{ text: "upstream unavailable", status: 503 }] });
  const args = { realm: "@nks/nks-dev", karta: "931", name: "spawn-late", spawned_for: SPAWN };
  const wire = () =>
    sentToChannel(fake).map(
      (a) => `${a.action}${a.spawned_for ? "+P" : ""}:${a.name ?? a.standing}`,
    );
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(first.result?.isError, textOf(first));
  const atReply = wire();
  await new Promise((r) => setTimeout(r, 800));
  const quiet = wire().slice(atReply.length);
  const later = await bridge.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: { realm: "@nks/nks-dev", name: "refused work" },
  });
  assert.ok(later.error || later.result?.isError, JSON.stringify(later));
  await new Promise((r) => setTimeout(r, 800));
  const seen = JSON.stringify({
    atReply,
    quiet,
    after: wire().slice(atReply.length),
    successfulRegisters: fake.state.counts.register_standing,
  });
  assert.equal(fake.state.counts.register_standing, 0, seen);
  assert.deepEqual(wire().slice(atReply.length), [], `a register after the refusal: ${seen}`);
});

for (const [kind, patch] of [
  [
    "no echo of the pair",
    {
      registerFields: (a, seat_id) => ({
        action: "register",
        seats: [{ seat_id, standing: `@tester:${a.name}` }],
      }),
    },
  ],
  [
    "spawned_for_held",
    { registerRefuseNext: [{ text: "held", status: 409, rule: "spawned_for_held" }] },
  ],
  [
    "spawned_for_unknown",
    { registerRefuseNext: [{ text: "unknown", status: 422, rule: "spawned_for_unknown" }] },
  ],
  [
    "seat gone",
    { registerRefuseNext: [{ text: "not held", status: 409, rule: "standing_not_held" }] },
  ],
  // The neighbours of the temporary class stay terminal (#9959 v13).
  ["403 without a rule", { registerRefuseNext: [{ text: "forbidden", status: 403 }] }],
  ["429 without a rule", { registerRefuseNext: [{ text: "slow down", status: 429 }] }],
  ["403 db_pool_busy", { registerRefuseNext: [{ text: "x", status: 403, rule: "db_pool_busy" }] }],
  ["503 unknown rule", { registerRefuseNext: [{ text: "x", status: 503, rule: "db_busy" }] }],
  [
    "503 spawned_for_unknown",
    { registerRefuseNext: [{ text: "x", status: 503, rule: "spawned_for_unknown" }] },
  ],
  [
    "503 standing_not_held",
    { registerRefuseNext: [{ text: "x", status: 503, rule: "standing_not_held" }] },
  ],
])
  test(`spawned_for: after a confirmed claim the replay's ${kind} stays a lasting refusal`, async (t) => {
    const { fake, args, regs, before, work, failed, bridge } = await rotatedClaim(t, {});
    if (patch.registerFields) fake.state.registerFields = patch.registerFields;
    else await fake.control(patch);
    const one = await work(1);
    const after = regs().length;
    assert.ok(after > before, "the replay register was sent");
    const two = await work(2);
    const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(failed(one) && failed(two) && failed(again), JSON.stringify({ one, two, again }));
    // The call answered 404 by the dead session is recorded by the fake, but nothing was written.
    assert.equal(fake.state.writes.length, 0, JSON.stringify(fake.state.writes));
    assert.equal(sentToChannel(fake).filter((a) => a.action === "connect").length, 1);
  });

test("spawned_for: while the claim's binding is not restored, another seat or raw connect does not bypass the wait", async (t) => {
  const passing = { text: "upstream unavailable", status: 503 };
  const { bridge, fake, regs, before, work, failed } = await rotatedClaim(t, {
    registerRefuseNext: [passing, passing, passing],
  });
  const asked = (name, a) => bridge.call("tools/call", { name, arguments: a });
  const other = await asked("iskron_stand", {
    realm: "@nks/other",
    karta: "932",
    name: "elsewhere",
  });
  const plain = await asked("iskron_stand", { realm: "@nks/nks-dev", karta: "931", name: "plain" });
  const raw = await asked("iskron_channel", {
    action: "connect",
    realm: "@nks/nks-dev",
    karta: "931",
    name: "raw",
  });
  const seen = JSON.stringify({ other, plain, raw, regs: regs().slice(before) });
  assert.ok(failed(other) && failed(plain) && failed(raw), seen);
  assert.match(textOf(other), /spawned_for/, seen);
  assert.equal(sentToChannel(fake).filter((a) => a.action === "connect").length, 1, seen);
  assert.ok(
    regs()
      .slice(before)
      .every((a) => a.name === "spawn-held"),
    seen,
  );
  fake.state.registerRefuseNext = []; // the hour passes
  const back = await work(1);
  assert.ok(!failed(back), JSON.stringify(back));
  assert.equal(fake.state.writes.at(-1)?.author, "spawn-held");
  assert.equal(fake.state.counts.unattributed, 0);
});

test("spawned_for: a replay register dropped by the transport is retried before the next call", async (t) => {
  const { fake, regs, before, work, failed } = await rotatedClaim(t, {
    mcpDrop: 1,
    mcpDropAction: "iskron_channel:register",
  });
  await work(1);
  const two = await work(2);
  const seen = JSON.stringify({ two, regs: regs().slice(before), writes: fake.state.writes });
  assert.equal(fake.state.mcpDrop, 0, `the drop went to the replay: ${seen}`);
  assert.ok(!failed(two), seen);
  assert.equal(fake.state.writes.at(-1)?.author, "spawn-held", seen);
  assert.equal(fake.state.counts.unattributed, 0, seen);
});

// Empty strict-schema placeholders (null, {}, {invite: 0, room: ""}) are treated as unset (#13197);
// every non-empty malformed value is still rejected before connect/register.
for (const value of [
  7,
  [],
  { extra: 1 },
  { invite: 1 },
  { invite: 0, room: "not-empty" },
  { ...SPAWN, invite: 0 },
  { ...SPAWN, invite: -1 },
  { ...SPAWN, invite: 1.5 },
  { ...SPAWN, invite: Number.MAX_SAFE_INTEGER + 1 },
  { ...SPAWN, invite: "7" },
  { ...SPAWN, room: "3952" },
  { ...SPAWN, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" },
])
  test(`spawned_for rejects invalid explicit pair ${JSON.stringify(value)} before seating`, async (t) => {
    const { bridge, fake } = await ready(t);
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "@nks/nks-dev",
        karta: "931",
        name: "invalid-spawn",
        spawned_for: value,
      },
    });
    assert.ok(r.error || r.result?.isError, textOf(r));
    assert.equal(
      sentToChannel(fake).filter((a) => ["connect", "register"].includes(a.action)).length,
      0,
    );
  });

for (const invite of [1, Number.MAX_SAFE_INTEGER])
  test(`spawned_for safe integer boundary ${invite} is accepted`, async (t) => {
    const { bridge, fake } = await ready(t, ASKS_FIELDS);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const pair = { ...SPAWN, invite };
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "@nks/nks-dev",
        karta: "931",
        name: "spawn-boundary",
        spawned_for: pair,
      },
    });
    assert.ok(!r.error && !r.result?.isError, textOf(r));
    assert.deepEqual(r.result.structuredContent.seats[0].spawned_for, pair);
  });

async function ready(t, init = INIT, env = {}, cwd = process.cwd()) {
  const fake = await startFakeNks({ pat: PAT });
  const dir = mkdtempSync(join(tmpdir(), "iskron-stand-"));
  const bridge = startBridge(fake.mcpUrl, dir, cwd, env);
  t.after(async () => {
    await bridge.stop();
    await putDownRaised(dir); // with ISKRON_BRIDGE_DAEMON=1 the bridge raised one of its own
    await fake.stop();
  });
  const reply = await bridge.call("initialize", init);
  assert.ok(reply.result, `initialize: ${JSON.stringify(reply)}`);
  return { fake, dir, bridge };
}

test("journey: unbound folder lists projects before any stand", async (t) => {
  const { fake, bridge } = await ready(t, INIT, {}, tmpdir());
  for (let i = 0; i < 2; i++)
    await bridge.call("tools/call", { name: "iskron_realm", arguments: { action: "list" } });
  assert.deepEqual(
    fake.state.mcpRequests.filter((r) => r.stall).map((r) => r.stall),
    ["no_realm"],
  );
});

// A shared OpenCode server runs every session's bridge in its own folder; the session's folder
// comes with the start (graph @nks/nks-dev, #15299).
test("journey: the session's folder decides no_realm, not the bridge's own", async (t) => {
  const bound = mkdtempSync(join(tmpdir(), "iskron-bound-"));
  const free = mkdtempSync(join(tmpdir(), "iskron-free-"));
  writeFileSync(
    join(bound, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: 1506\nagent_role: 931\n",
  );
  t.after(() => [bound, free].forEach((d) => rmSync(d, { recursive: true, force: true })));
  const stalls = async (own, session) => {
    const { fake, bridge } = await ready(t, INIT, {}, own);
    await bridge.call("iskron/stage", { phase: "start", cwd: session });
    await bridge.call("iskron/stage", { phase: "start", cwd: own, child: "ses_child" });
    for (let i = 0; i < 2; i++)
      await bridge.call("tools/call", { name: "iskron_realm", arguments: { action: "list" } });
    return fake.state.mcpRequests.filter((r) => r.stall).map((r) => r.stall);
  };
  assert.deepEqual(await stalls(bound, free), ["no_realm"]);
  assert.deepEqual(await stalls(free, bound), []);
});

test("journey: no realm, then successful stand and repeat", async (t) => {
  const { fake, bridge } = await ready(t, INIT, {}, tmpdir());
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok((await stand({ karta: "931" })).result?.isError);
  assert.ok((await stand({ realm: "@nks/nks-dev" })).result?.isError);
  const args = { realm: "@nks/nks-dev", karta: "931", name: "journey-probe" };
  for (let i = 0; i < 2; i++) assert.ok(!(await stand(args)).result?.isError);
  const events = fake.state.mcpRequests.filter((r) => r.step || r.stall);
  assert.deepEqual(
    events.map((r) => [r.msg.method, r.step, r.stall]),
    [
      ["ping", undefined, "no_realm"],
      ["ping", "agent_stood", undefined],
    ],
  );
});

test("tools/list carries iskron_stand — the bridge's own tool, in the server's list", async (t) => {
  const { bridge } = await ready(t);
  const list = await bridge.call("tools/list");
  const stand = (list.result?.tools ?? []).find((x) => x.name === "iskron_stand");
  assert.ok(stand, `no iskron_stand in ${JSON.stringify(list.result?.tools?.map((x) => x.name))}`);
  // karta — только для занятия места; занятость на держимом месте без неё (#6509).
  assert.deepEqual(stand.inputSchema.required, ["realm"]);
  assert.match(stand.inputSchema.properties.status.description, /обновить занятость/);
  // Смена собственного места и вытеснение другого держателя — разные основания.
  assert.match(
    stand.inputSchema.properties.take.description,
    /роль, которую агент сам создал или на которую назначен, — take=true без слова человека/,
  );
  assert.match(
    stand.inputSchema.properties.take.description,
    /Вытеснить держателя ДРУГОЙ сессии, в том числе со своего имени, — только по слову человека/,
  );
  assert.doesNotMatch(stand.inputSchema.properties.take.description, /5 минут|пробу словом/);
  assert.ok(
    stand.description.startsWith("[мост]"),
    "the tool must name the bridge as its executor",
  );
});

for (const fields of [false, true])
  test(`round3 P1: stand preserves prose and only gives fields to an opted-in harness (${fields})`, async (t) => {
    const { bridge } = await ready(t, fields ? ASKS_FIELDS : INIT);
    const r = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "@nks/nks-dev", karta: 931, name: "round3-fields" },
    });
    assert.ok(!r.result?.isError, textOf(r));
    assert.match(textOf(r), /стояние round3-fields/);
    if (fields) assert.equal(r.result?.structuredContent?.provisional, false);
    else
      assert.equal(
        r.result?.structuredContent,
        undefined,
        "fields must not hide the stand prose in text-only harnesses",
      );
  });

test("iskron_stand: one call takes the place and knocks; a second call neither rotates nor knocks again", async (t) => {
  // «Повтор рано» — внутри окна: окно шва в 300 мс под нагрузкой истекает между вызовами.
  const { fake, bridge } = await ready(t, INIT, { ISKRON_STAND_KNOCK_REPEAT_MS: "120000" });
  await fake.control({
    rooms: [
      { karta: "3505", address: "@tester:thread-k2" },
      { karta: "3505", address: "@tester:thread-k3" },
    ],
  });
  const args = {
    realm: "nks-dev",
    karta: 931,
    name: "proba",
    room: "@tester:thread-k2",
    status: "на вахте",
  };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const text = textOf(first);
  assert.ok(!first.result?.isError, `stand refused:\n${text}\n${bridge.stderr}`);
  // Голый слаг графа организации уходит к серверу полным адресом (#8677).
  assert.match(text, /стояние proba — роль #931, граф @nks\/nks-dev: connect и register/, text);
  assert.match(
    text,
    /Слушать: .*node ".*" watchdog \S+/,
    "the answer must carry the watchdog command",
  );
  assert.match(text, /hello получен: ожидало кадров — 0/, text);
  assert.match(text, /Место человека @tester:thread-k2: стук отправлен/, text);
  assert.match(text, /встанешь рядом с человеком/, text);
  assert.doesNotMatch(text, /[Кк]омнат/, text);
  // Ответ занятия места со строкой занятости называет место, как отдельный status (#6634).
  assert.match(text, /^занятость @tester:proba: на вахте$/m, text);
  let counts = (await fake.control({})).counts;
  assert.equal(counts.connect, 1);
  assert.equal(counts.status_posts, 1);
  assert.deepEqual(
    fake.state.sends.map((s) => [s.karta, s.standing, s.text]),
    [["3505", "@tester:thread-k2", "join"]],
    "the knock is one send of `join` to the room's own standing, under the human's karta",
  );

  const second = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const again = textOf(second);
  assert.match(again, /сокет уже держит этот мост — register/, again);
  assert.match(again, /стук уже отправлен .* — жди приглашения/, again);
  counts = (await fake.control({})).counts;
  assert.equal(counts.connect, 1, "a live place held by this bridge is not rotated");
  assert.equal(fake.state.sends.length, 1, "no second join without a deliberate repeat");

  const early = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, repeat_knock: true },
  });
  assert.match(textOf(early), /повтор рано/, textOf(early));
  assert.equal(fake.state.sends.length, 1, "a deliberate repeat before two minutes is refused");

  const other = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, room: "@tester:thread-k3" },
  });
  assert.match(textOf(other), /Место человека @tester:thread-k3: стук отправлен/, textOf(other));
  assert.equal(
    fake.state.sends.length,
    2,
    "a different room in the same session gets its own knock",
  );

  const unknown = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, room: "@tester:thread-none" },
  });
  assert.match(
    textOf(unknown),
    /Место человека @tester:thread-none: на доске графа @nks\/nks-dev этого места нет, а send требует роль его держателя/,
    textOf(unknown),
  );
  assert.equal(fake.state.sends.length, 2, "an address absent from the board is never guessed at");
  const byKarta = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, room: "@tester:thread-none", room_karta: "#77" },
  });
  assert.match(
    textOf(byKarta),
    /Место человека @tester:thread-none: стук отправлен/,
    textOf(byKarta),
  );
  assert.equal(
    fake.state.sends.at(-1).karta,
    "77",
    "room_karta names the room's holder when the board does not",
  );
});

// A unix socket path is capped at 104 bytes on macOS and BSD: a long grant
// directory must not leave the watchdog nothing to attach to while the stand
// answer still promises hearing (graph nks-dev: case №22).
test("iskron_stand under a long --auth-dir: the watchdog attaches and gets hello", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  const base = mkdtempSync(join(tmpdir(), "iskron-stand-long-"));
  const dir = join(
    base,
    "a-grant-directory-whose-path-is-long-enough",
    "to-overrun-the-socket-limit",
  );
  mkdirSync(dir, { recursive: true });
  assert.ok(Buffer.byteLength(join(dir, "standings", "0123456789abcdef.sock")) > 104);
  const bridge = startBridge(fake.mcpUrl, dir);
  let wd = null;
  t.after(async () => {
    wd?.kill("SIGKILL");
    await bridge.stop();
    await fake.stop();
    rmSync(base, { recursive: true, force: true });
  });
  assert.ok((await bridge.call("initialize", INIT)).result);
  const reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  const text = textOf(reply);
  assert.ok(!reply.result?.isError, text);
  const key = / watchdog (\S+)/.exec(text)?.[1];
  assert.ok(key, text);
  wd = spawn(NODE, [FILE, "watchdog", key], {
    env: { ...process.env, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_NO_UPDATE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const heard = await new Promise((res) => {
    wd.stdout.on("data", (c) => {
      out += c;
      if (/"type":"hello"/.test(out)) res(true);
    });
    setTimeout(() => res(false), 10_000).unref();
  });
  assert.ok(heard, `no hello through the watchdog:\n${out}\n${bridge.stderr}`);
});

// The session's spend rides the place's attrs (graph nks-dev: #6271): the plugin
// hands the numbers over by iskron/usage, the bridge re-registers its place with
// attrs.usage — only when the numbers moved, never every step.
const PI_INIT = { ...INIT, clientInfo: { name: "pi-iskron", version: "0" } };
async function usageBridge(t, { gap = "0", init = PI_INIT, args = [], fake: given } = {}) {
  const fake = given ?? (await startFakeNks({ pat: PAT }));
  const dir = mkdtempSync(join(tmpdir(), "iskron-usage-"));
  const env = { ISKRON_USAGE_GAP_MS: gap };
  const bridge = startBridge(fake.mcpUrl, dir, process.cwd(), env, args);
  t.after(async () => {
    await bridge.stop();
    if (!given) await fake.stop();
  });
  assert.ok((await bridge.call("initialize", init)).result);
  return { fake, bridge };
}
const usageRegisters = (fake) => sentToChannel(fake).filter((a) => a.action === "register");
const SPEND = { tokens: 1000, input: 700, output: 300, cache_read: 40000, cache_write: 0 };

// #6401: by_model {<model>: {input, output, cache_read, cache_write}} — the same counters split by
// model, cumulative; the former keys unchanged. Malformed entries are not carried.
test("iskron/usage carries by_model into attrs.usage, the former keys unchanged", async (t) => {
  const { fake, bridge } = await usageBridge(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  const by_model = {
    "p/m1": { input: 600, output: 200, cache_read: 30000, cache_write: 0 },
    "p/m2": { input: 100, output: 100, cache_read: 10000, cache_write: 0 },
    bad: { input: "x" },
  };
  const r = await bridge.call("iskron/usage", { ...SPEND, model: "p/m2", by_model });
  assert.equal(r.result?.pushed, true, JSON.stringify(r));
  const usage = fake.state.placeAttrs.get("931:proba")?.usage;
  assert.deepEqual(usage?.by_model, { "p/m1": by_model["p/m1"], "p/m2": by_model["p/m2"] });
  assert.equal(usage?.tokens, 1000, JSON.stringify(usage));
  assert.equal(usage?.model, "p/m2", JSON.stringify(usage));
});

test("iskron/usage puts the session's spend into the place's attrs, once per real move", async (t) => {
  const { fake, bridge } = await usageBridge(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  const registers = () => usageRegisters(fake);
  const before = registers().length;
  const first = await bridge.call("iskron/usage", {
    ...SPEND,
    model: "claude-opus-5-5",
    context: 50000,
    window: 200000,
  });
  assert.equal(first.result?.pushed, true, JSON.stringify(first));
  const last = registers().at(-1);
  assert.equal(registers().length, before + 1, "one register carries the spend");
  const { at, ...rest } = last.attrs.usage;
  assert.ok(!Number.isNaN(Date.parse(at)), `at is ISO: ${at}`);
  assert.deepEqual(rest, {
    ...SPEND,
    model: "claude-opus-5-5",
    context: 50000,
    window: 200000,
    percent: 25,
  });
  assert.ok(last.attrs.build, "the full attrs set stays: build is not lost");
  const same = await bridge.call("iskron/usage", { tokens: 1005, context: 51000, window: 200000 });
  assert.equal(same.result?.pushed, false, "a small move is not a server call");
  const grown = await bridge.call("iskron/usage", { tokens: 5000, context: 90000, window: 200000 });
  assert.equal(grown.result?.pushed, true, JSON.stringify(grown));
  assert.equal(registers().at(-1).attrs.usage.percent, 45);
});

// usage is absent, never zero (#6401): Claude Code and Codex give no numbers, so
// their place carries no usage key at all — whatever reaches the bridge; and a
// snapshot with no number and no model is no snapshot.
test("iskron/usage: a Claude Code place carries no usage; a snapshot without numbers leaves the key absent", async (t) => {
  const cc = await usageBridge(t, { init: { ...INIT, clientInfo: { name: "claude-code" } } });
  const stand = (b, name) =>
    b.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name },
    });
  assert.ok(!(await stand(cc.bridge, "cc")).result?.isError, cc.bridge.stderr);
  const said = await cc.bridge.call("iskron/usage", { ...SPEND, context: 9000, window: 200000 });
  assert.equal(said.result?.pushed, false, JSON.stringify(said));
  await cc.bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  await cc.bridge.stop();
  for (const r of usageRegisters(cc.fake)) assert.ok(!("usage" in r.attrs), JSON.stringify(r));
  assert.ok(!("usage" in (cc.fake.state.placeAttrs.get("931:cc") ?? {})), "no usage at the place");

  const pi = await usageBridge(t);
  const empty = await pi.bridge.call("iskron/usage", { tokens: "lots", window: 0 });
  assert.equal(empty.result?.usage, null, JSON.stringify(empty));
  assert.ok(!(await stand(pi.bridge, "pi")).result?.isError, pi.bridge.stderr);
  await pi.bridge.call("iskron/usage", {});
  await pi.bridge.stop();
  const attrs = pi.fake.state.placeAttrs.get("931:pi");
  assert.ok(attrs?.build, `the place stood with attrs: ${JSON.stringify(attrs)}`);
  assert.ok(!("usage" in attrs), JSON.stringify(attrs));
  for (const r of usageRegisters(pi.fake)) assert.ok(!("usage" in r.attrs), JSON.stringify(r));
});

// The last snapshot goes past the gap before the place goes (#6401): leave by
// word and the session's end each re-register the place with the latest numbers
// the gap held back.
test("iskron/usage: the snapshot the gap held back is flushed before leave and at the session's end", async (t) => {
  for (const how of ["leave", "end"]) {
    const { fake, bridge } = await usageBridge(t, { gap: "600000" });
    const stood = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: how },
    });
    assert.ok(!stood.result?.isError, textOf(stood));
    assert.equal((await bridge.call("iskron/usage", SPEND)).result?.pushed, true);
    const held = await bridge.call("iskron/usage", { ...SPEND, tokens: 9000, model: "m2" });
    assert.equal(held.result?.pushed, false, "the gap holds the second snapshot back");
    if (how === "leave") {
      const left = await bridge.call("tools/call", {
        name: "iskron_channel",
        arguments: { realm: "nks-dev", action: "leave" },
      });
      assert.ok(!left.result?.isError, textOf(left));
    } else await bridge.stop();
    const usage = fake.state.placeAttrs.get(`931:${how}`)?.usage;
    assert.equal(usage?.tokens, 9000, `${how}: ${JSON.stringify(usage)}\n${bridge.stderr}`);
    assert.equal(usage?.model, "m2", how);
  }
});

// A usage snapshot does not return the seat: on a 429 rate_limited it sends once and does not
// wait (ratelimit.ts MoveKind "once", #10801) — a retry outliving leave would write the former
// holder's numbers over the next holder's.
test("iskron/usage: the last snapshot met by a 429 is not retried after leave over the next holder's numbers", async (t) => {
  const { fake, bridge } = await usageBridge(t, { gap: "600000" });
  const standAs = (b, extra = {}) =>
    b.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "proba", ...extra },
    });
  assert.ok(!(await standAs(bridge)).result?.isError, bridge.stderr);
  assert.equal((await bridge.call("iskron/usage", SPEND)).result?.pushed, true);
  const held = { ...SPEND, tokens: 200, context: 40000, window: 200000 };
  assert.equal((await bridge.call("iskron/usage", held)).result?.pushed, false);
  await fake.control({
    registerRefuseNext: [
      {
        text: "Too Many Requests (429): rate_limited — retry after 4s",
        status: 429,
        rule: "rate_limited",
        data: { retry_after_secs: 4, key: "opening" },
      },
    ],
  });
  const left = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  const next = await usageBridge(t, { fake });
  assert.ok(!(await standAs(next.bridge, { take: true })).result?.isError, next.bridge.stderr);
  const mine = { ...SPEND, tokens: 999, context: 180000, window: 200000 };
  assert.equal((await next.bridge.call("iskron/usage", mine)).result?.pushed, true);
  await new Promise((d) => setTimeout(d, 5000)); // a retry after the 4 s wait would land by now
  const usage = fake.state.placeAttrs.get("931:proba")?.usage;
  assert.equal(usage?.tokens, 999, `the next holder's numbers stand: ${JSON.stringify(usage)}`);
  assert.equal(usage?.percent, 90, JSON.stringify(usage));
});

// The third part of a derived name is the model the agent runs on, never the
// branch: at session start the branch is almost always main and tells two
// sessions of one machine over one repository apart from nothing.
// A name is the place's address: an explicit one is taken exactly or refused
// aloud — never shortened in silence to a name that addresses another place; a
// derived one is cut to the server's limit with a note (graph nks-dev: #5068).
test("an explicit name past the server's rule is refused aloud, not truncated; a long derived name is cut to the limit and said so", async (t) => {
  const { fake, bridge } = await ready(t);
  const long = "alekseis-macbook-pro.some-very-long-repository-name.fable-5-1";
  const refused = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: long },
  });
  const said = textOf(refused);
  assert.ok(refused.result?.isError, said);
  assert.match(said, /длиннее предела: \d+ знаков/, said);
  assert.match(said, /не укорачивается молча/, said);
  assert.equal(
    fake.state.counts.connect,
    0,
    "no place is taken under a name the doer did not ask for",
  );
  const upper = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "Proba" },
  });
  assert.match(textOf(upper), /заглавные буквы/, textOf(upper));
  assert.equal(fake.state.counts.connect, 0);
  const exact = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "alekseis-macbook-pro.rauthy.fable-5-1" },
  });
  assert.match(
    textOf(exact),
    /стояние alekseis-macbook-pro\.rauthy\.fable-5-1 — роль #931/,
    "a 37-char explicit name is taken exactly, not cut at 32",
  );
});

// The model id may carry dots (glm-5.3 — the very model of the field case), so
// the name is cut by parts, never split on dots; the repo part goes first, the
// model survives whole, and the note names what was cut.
for (const model of ["claude-opus-5", "glm-5.3"]) {
  test(`a derived name longer than the limit is cut on the repository part, the model (${model}) survives, and the note says what was cut`, async (t) => {
    const fake = await startFakeNks({ pat: PAT });
    const dir = mkdtempSync(join(tmpdir(), "iskron-stand-"));
    const cwd = mkdtempSync(join(tmpdir(), "a-very-long-repository-directory-name-for-the-probe-"));
    const bridge = startBridge(fake.mcpUrl, dir, cwd);
    t.after(async () => {
      await bridge.stop();
      await fake.stop();
    });
    assert.ok((await bridge.call("initialize", INIT)).result);
    const reply = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: "#931", model },
    });
    const text = textOf(reply);
    assert.ok(!reply.result?.isError, text);
    const name = /стояние (\S+) — роль #931/.exec(text)?.[1];
    assert.ok(name && name.length <= 48, `the derived name must fit the limit: ${name}`);
    const short = model.replace(/^claude-/, "");
    assert.ok(name.endsWith(`.${short}`), `the model part survives the cut whole: ${name}`);
    const host = hostname().split(".")[0].toLowerCase();
    assert.ok(
      name.startsWith(`${host}.`),
      `the machine part is kept when the repo alone suffices: ${name}`,
    );
    assert.match(text, /укорочено до \S+ \(срезано: репо\)/, text);
    assert.ok(
      [...fake.state.places.keys()].includes(`931:${name}`),
      "the place is taken under the cut name",
    );
  });
}

test("iskron_stand derives the name from machine, repository and the model given — not the branch", async (t) => {
  const { fake, bridge } = await ready(t);
  const reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: "#931", model: "claude-opus-5" },
  });
  const text = textOf(reply);
  assert.ok(!reply.result?.isError, text);
  const host = hostname().split(".")[0].toLowerCase();
  const name = /стояние (\S+) — роль #931/.exec(text)?.[1];
  assert.ok(
    name && name.startsWith(`${host}.`),
    `the derived name must start with the machine: ${text}`,
  );
  assert.ok(
    name.endsWith(".opus-5"),
    `the model, without the vendor prefix, must be the last part: ${name}`,
  );
  assert.equal(name.split(".").length, 3, `machine.repo.model, nothing else: ${name}`);
  assert.ok(
    [...fake.state.places.keys()].includes(`931:${name}`),
    "the place is taken under the derived name",
  );
});

// The bridge is not always started from the working copy: the OpenCode plugin
// spawns it from the server's cwd, so the repository part of the name comes from
// the harness session's directory when the call names one (r5 #5108).
test("iskron_stand names the repository of the session directory given as cwd, not the bridge's own", async (t) => {
  const { fake, bridge } = await ready(t);
  const host = hostname().split(".")[0].toLowerCase();
  const scratch = mkdtempSync(join(tmpdir(), "stand-cwd-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const repo = join(scratch, "harness-repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", repo]);
  const inside = join(repo, "src");
  mkdirSync(inside);
  let reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: "#931", model: "opus-5", cwd: inside },
  });
  let text = textOf(reply);
  assert.ok(!reply.result?.isError, text);
  assert.equal(
    /стояние (\S+) — роль #931/.exec(text)?.[1],
    `${host}.harness-repo.opus-5`,
    `the repository is the git toplevel of cwd, not of the bridge's cwd: ${text}`,
  );
  assert.ok(
    [...fake.state.places.keys()].includes(`931:${host}.harness-repo.opus-5`),
    "the place is taken under that name",
  );

  const plain = join(scratch, "no-repo-here");
  mkdirSync(plain);
  reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    // The bridge already leads the first place: another derived name is a deliberate move (take, #5154).
    arguments: { realm: "nks-dev", karta: "#931", model: "opus-5", cwd: plain, take: true },
  });
  text = textOf(reply);
  assert.ok(!reply.result?.isError, text);
  assert.equal(
    /стояние (\S+) — роль #931/.exec(text)?.[1],
    `${host}.no-repo-here.opus-5`,
    `outside any git repository the directory's own name stands in: ${text}`,
  );

  // A cwd that is not an existing absolute directory would name a place out of
  // nowhere, or out of the bridge's own repository: refused aloud, nothing taken.
  const taken = fake.state.places.size;
  for (const bad of [join(scratch, "gone"), "relative/path"]) {
    reply = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: "#931", model: "opus-5", cwd: bad },
    });
    text = textOf(reply);
    assert.ok(reply.result?.isError, `a bad cwd is refused: ${text}`);
    assert.match(text, /cwd должен быть существующим абсолютным каталогом/, text);
    assert.equal(fake.state.places.size, taken, "a refused call takes no place");
  }
});

// A linked worktree's toplevel is the task directory, not the repository: the
// repository part comes from the main checkout (r5 #5108, second case).
test("iskron_stand names the main checkout's repository from a linked worktree, and a plain checkout as before", async (t) => {
  const { fake, bridge } = await ready(t);
  const host = hostname().split(".")[0].toLowerCase();
  const scratch = mkdtempSync(join(tmpdir(), "stand-wt-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const repo = join(scratch, "repoA");
  mkdirSync(repo);
  const g = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  g("init", "-q");
  g(
    "-c",
    "user.name=probe",
    "-c",
    "user.email=probe@example.invalid",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "init",
  );
  g("worktree", "add", "-q", join(scratch, "taskdir"));

  const stand = async (cwd, take) => {
    const reply = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: {
        realm: "nks-dev",
        karta: "#931",
        model: "opus-5",
        cwd,
        ...(take ? { take: true } : {}),
      },
    });
    const text = textOf(reply);
    assert.ok(!reply.result?.isError, text);
    return /стояние (\S+) — роль #931/.exec(text)?.[1];
  };

  const inWorktree = join(scratch, "taskdir");
  assert.equal(
    await stand(inWorktree, false),
    `${host}.repoa.opus-5`,
    "in a linked worktree the repository is the main checkout's, not the task directory's",
  );
  assert.ok([...fake.state.places.keys()].includes(`931:${host}.repoa.opus-5`));

  // The plain checkout names the same repository, exactly as before.
  const plain = join(scratch, "repoB");
  mkdirSync(plain);
  execFileSync("git", ["init", "-q", plain]);
  assert.equal(await stand(plain, true), `${host}.repob.opus-5`, "a plain checkout: its toplevel");
});

test("iskron_stand refuses without realm and karta, naming what it needs", async (t) => {
  const { bridge } = await ready(t);
  const reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev" },
  });
  assert.equal(reply.result?.isError, true);
  assert.match(textOf(reply), /требует realm и karta/);
});

test("iskron_stand: a deliberate repeat after the window, one only; a new entry cycle resets the count", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ rooms: [{ karta: "3505", address: "@tester:thread-k2" }] });
  const args = { realm: "nks-dev", karta: 931, name: "proba", room: "@tester:thread-k2" };
  await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(fake.state.sends.length, 1);
  await new Promise((r) => setTimeout(r, 350));
  const repeat = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, repeat_knock: true },
  });
  assert.match(textOf(repeat), /повторный стук отправлен/, textOf(repeat));
  assert.equal(fake.state.sends.length, 2, "the deliberate repeat after the window goes out");
  await new Promise((r) => setTimeout(r, 350));
  const third = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, repeat_knock: true },
  });
  assert.match(textOf(third), /стучал дважды, приглашения нет — больше не стучу/, textOf(third));
  assert.equal(fake.state.sends.length, 2, "the limit holds within one entry cycle");
  const taken = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, take: true },
  });
  assert.match(
    textOf(taken),
    /стук отправлен/,
    `a new connect resets the count:\n${textOf(taken)}`,
  );
  assert.equal(fake.state.sends.length, 3);
  assert.equal(
    (await fake.control({})).counts.connect,
    2,
    "take=true is the one cause for a second connect",
  );
});

// An explicit name another holder listens on is neither signed with nor taken
// over (the owner's decision #6706): the bridge stands beside on name.N with
// hearing, no role-inbox hook; take=true stays the human's word for eviction.
test("iskron_stand: an explicit name another holder listens on is left alone — the bridge stands beside on name.2 with hearing, unless take=true", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ places: [{ karta: "931", name: "proba", listening: true }] });
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const text = textOf(first);
  assert.ok(!first.result?.isError, text);
  assert.match(text, /стояние (?:@tester:)?proba\.2 — роль #931/, text);
  assert.match(
    text,
    /место proba держит другая сессия той же роли — .*встаю рядом на proba\.2 со слухом/,
    text,
  );
  // Держатель — живой агент, место мёртвого закрывается само (#7493): ни пробы, ни подхвата
  // по молчанию — работа рядом, вытеснение только словом человека.
  assert.match(
    text,
    /работай здесь, её дела не бери и её не жди; вытеснить ту сессию \(take=true\): только словом человека/,
    text,
  );
  assert.doesNotMatch(text, /жив\? что держишь|5 минут/, text);
  assert.doesNotMatch(text, /твоего имени/, text);
  assert.doesNotMatch(text, /только register|по памяти|атрибуция/, text);
  assert.match(text, /Слушать: .*node "/, "the seat beside is heard here");
  assert.match(text, /hello получен/, text);
  let counts = (await fake.control({})).counts;
  assert.equal(counts.connect, 1, "one connect — for the seat beside");
  assert.equal(fake.state.placeArgs.find((p) => p.action === "connect")?.name, "proba.2");
  assert.equal(counts.webhooks_added, 0, "no role-inbox hook for a seat beside");
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(textOf(again), /стояние @tester:proba\.2 — .*сокет уже держит этот мост/);
  assert.equal((await fake.control({})).counts.connect, 1, "the second call comes back");
  const taken = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, take: true },
  });
  assert.match(textOf(taken), /стояние @tester:proba — .*connect по take/, textOf(taken));
  assert.match(textOf(taken), /hello получен/, "a fresh hello after the explicit take");
  counts = (await fake.control({})).counts;
  assert.equal(counts.connect, 2, "take=true is the named cause for rotation");
});

// A session whose seat another session took (close 4000) is not left deaf (#6706,
// #5402): the bridge stands beside on name.N with hearing by itself and says so
// into the session; a repeated stand comes back there, the busy line goes from it,
// and take=true — the human's word — brings the evicted name back.
test("iskron_stand after an eviction: the bridge stands beside on name.2 by itself, says so, and a repeated stand comes back there", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(textOf(first), /connect и register/, textOf(first));
  const waitFor = async (check, what) => {
    const deadline = Date.now() + 10_000;
    while (!check()) {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  await waitFor(() => fake.state.ws.size === 1, "the socket");
  // 4000 — место взял другой держатель: доска читает его слушающим. Фейк не держит этого
  // сам (он снимает слушание с закрытием сокета), держатель-вытеснитель ставится явно.
  await fake.control({ ws_close: 4000 });
  await fake.control({ places: [{ karta: 931, name: "proba", listening: true }] });
  const said = (kind) => bridge.notifications.find((n) => n.params?.data?.kind === kind);
  await waitFor(() => said("evicted"), "the eviction");
  assert.match(said("evicted").params.data.text, /место отняли \(proba\).*встаю рядом на proba\.N/);
  await waitFor(() => said("resumed"), "the word about the seat beside");
  const word = said("resumed").params.data.text;
  assert.match(word, /место proba отняли \(4000\) — мост встал рядом своим местом со слухом/, word);
  assert.match(word, /стояние (?:@tester:)?proba\.2 — роль #931/, word);
  assert.match(word, /Слушать: .*watchdog proba\.2--931--_nks_nks-dev/, word);
  assert.equal(fake.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name, "proba.2");
  // Повтор тем же именем — на место рядом, не подпись чужим; занятость уходит от него.
  const connects = fake.state.counts.connect;
  const again = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, model: "opus-5", status: "после отъёма" },
  });
  const text = textOf(again);
  assert.match(text, /стояние @tester:proba\.2 — .*сокет уже держит этот мост — register/, text);
  assert.doesNotMatch(text, /только register|место отняли у этого моста/, text);
  assert.match(text, /^занятость @tester:proba\.2: после отъёма$/m, text);
  assert.equal(fake.state.counts.connect, connects, "no new connect");
  const taken = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, take: true },
  });
  assert.match(textOf(taken), /стояние @tester:proba — .*connect по take/, textOf(taken));
  assert.match(textOf(taken), /hello получен/, "a fresh hello after the explicit take");
});

// The seat beside taken in its turn (#6706): the next seat beside comes from the
// base name — proba.3, not proba.2.2 — and a repeated stand with the base name
// comes back there by register, not into a refusal advising take=true.
async function besideTaken(t, dropBoard = 0) {
  const { fake, bridge } = await ready(t);
  await fake.control({ places: [{ karta: "931", name: "proba", listening: true }] });
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(textOf(first), /стояние (?:@tester:)?proba\.2 — роль #931/, textOf(first));
  await until(() => fake.state.ws.size === 1, "the socket");
  if (dropBoard) await fake.control({ mcpDrop: dropBoard, mcpDropAction: "iskron_channel:list" });
  await fake.control({ ws_close: 4000 });
  // Закрытый сокет фейк снимает со слуха; держатель-вытеснитель ставится после этого.
  await until(() => fake.state.places.get("931:proba.2")?.listening === false, "the closed socket");
  await fake.control({
    places: [
      { karta: "931", name: "proba", listening: true },
      { karta: "931", name: "proba.2", listening: true },
    ],
  });
  return { fake, bridge, args };
}
const besideWord = (bridge, re) => () =>
  bridge.notifications
    .map((n) => n.params?.data)
    .find((d) => d?.kind === "resumed" && re.test(d.text ?? ""));

test("iskron_stand after the seat beside is taken: the bridge stands on proba.3, and a repeated stand by the base name comes back there", async (t) => {
  const { fake, bridge, args } = await besideTaken(t);
  const word = besideWord(bridge, /мост встал рядом/);
  await until(word, `the word about the seat beside:\n${bridge.stderr}`);
  assert.match(word().text, /стояние (?:@tester:)?proba\.3 — роль #931/, word().text);
  assert.equal(fake.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name, "proba.3");
  const connects = fake.state.counts.connect;
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const text = textOf(again);
  assert.ok(!again.result?.isError, text);
  assert.match(text, /стояние @tester:proba\.3 — .*сокет уже держит этот мост — register/, text);
  assert.equal(fake.state.counts.connect, connects, "no new connect");
});

test("iskron_stand after the seat beside is taken and the network kept it from standing beside: a repeated stand by the base name stands on proba.3", async (t) => {
  const { fake, bridge, args } = await besideTaken(t, 8);
  await until(besideWord(bridge, /встать рядом мост не смог/), `the failure:\n${bridge.stderr}`);
  await fake.control({ mcpDrop: 0, mcpDropAction: null });
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const text = textOf(again);
  assert.ok(!again.result?.isError, text);
  assert.match(text, /стояние (?:@tester:)?proba\.3 — роль #931/, text);
  assert.match(text, /Слушать: /, "the seat beside is heard here");
  assert.equal(fake.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name, "proba.3");
});

// The base of a seat is what the bridge chose it from, never guessed from the
// name's shape (#6706): a model carries dots (glm-5.3), an explicit name too.
// The primary seat taken (4000) — the bridge stands beside on <name>.2 without
// a role-inbox hook, and a repeated stand by the same name registers there.
async function primaryWithDotTaken(t, args) {
  const { fake, bridge } = await ready(t);
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const seat = placeOf(first);
  assert.ok(seat && !first.result?.isError, textOf(first));
  await until(() => fake.state.ws.size === 1, "the socket");
  const hooks = fake.state.counts.webhooks_added;
  await fake.control({ ws_close: 4000 });
  await until(() => fake.state.places.get(`931:${seat}`)?.listening === false, "the closed socket");
  await fake.control({ places: [{ karta: "931", name: seat, listening: true }] });
  const word = besideWord(bridge, /мост встал рядом/);
  await until(word, `the word about the seat beside:\n${bridge.stderr}`);
  const connects = fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  assert.deepEqual(connects, [seat, `${seat}.2`], word().text);
  assert.equal(fake.state.counts.webhooks_added, hooks, "no role-inbox hook for the seat beside");
  const count = fake.state.counts.connect;
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(placeOf(again), `${seat}.2`, textOf(again));
  assert.match(textOf(again), /сокет уже держит этот мост — register/, textOf(again));
  assert.equal(fake.state.counts.connect, count, "no new connect");
}

test("iskron_stand: a derived name whose model carries a dot (x-5.3), taken by 4000 — the bridge stands beside on x-5.3.2, no role hook; a repeat registers there", async (t) => {
  await primaryWithDotTaken(t, { realm: "nks-dev", karta: 931, model: "glm-5.3" });
});

test("iskron_stand: an explicit name x.3 taken by 4000 — the bridge stands beside on x.3.2, not on x", async (t) => {
  await primaryWithDotTaken(t, { realm: "nks-dev", karta: 931, name: "proba.3" });
});

// The seat beside called by its own name (#6706): its base stays the one the
// bridge chose it from — no role-inbox hook there, a stand by the base comes
// back to it, and the next eviction stands on base.3, not on proba.2.2.
async function besideCalledByName(t) {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  await until(() => fake.state.ws.size === 1, "the socket");
  await fake.control({ ws_close: 4000 });
  await until(() => fake.state.places.get("931:proba")?.listening === false, "the closed socket");
  await fake.control({ places: [{ karta: "931", name: "proba", listening: true }] });
  await until(besideWord(bridge, /мост встал рядом/), `the seat beside:\n${bridge.stderr}`);
  const hooks = fake.state.counts.webhooks_added;
  const named = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, name: "proba.2" },
  });
  assert.ok(!named.result?.isError, textOf(named));
  assert.equal(placeOf(named), "proba.2", textOf(named));
  return { fake, bridge, args, hooks };
}

test("iskron_stand: the seat beside called by its own name arms no role-inbox hook", async (t) => {
  const { fake, hooks } = await besideCalledByName(t);
  assert.equal(fake.state.counts.webhooks_added, hooks, "no role-inbox hook for the seat beside");
});

test("iskron_stand: the seat beside called by its own name keeps its base — a stand by the base registers on it", async (t) => {
  const { fake, bridge, args } = await besideCalledByName(t);
  const count = fake.state.counts.connect;
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(placeOf(again), "proba.2", textOf(again));
  assert.match(textOf(again), /сокет уже держит этот мост — register/, textOf(again));
  assert.equal(fake.state.counts.connect, count, "no new connect");
});

test("iskron_stand: the seat beside called by its own name, then taken by 4000 — the bridge stands on proba.3, not proba.2.2", async (t) => {
  const { fake, bridge } = await besideCalledByName(t);
  await fake.control({ ws_close: 4000 });
  await until(() => fake.state.places.get("931:proba.2")?.listening === false, "the closed socket");
  await fake.control({
    places: [
      { karta: "931", name: "proba", listening: true },
      { karta: "931", name: "proba.2", listening: true },
    ],
  });
  const word = besideWord(bridge, /стояние (?:@tester:)?proba\.(?:3|2\.2) — /);
  await until(word, `the seat beside after the second eviction:\n${bridge.stderr}`);
  assert.equal(fake.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name, "proba.3");
});

// One seat per bridge: asked for a seat another live session listens on, the
// refusal does not advise take=true — that would evict it without the human's word.
test("iskron_stand refusal «already leads another seat»: no take=true advice when another session listens on the asked seat", async (t) => {
  const { fake, bridge } = await ready(t);
  const own = { realm: "nks-dev", karta: 931, name: "zond" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: own })).result?.isError,
  );
  await fake.control({ places: [{ karta: "931", name: "proba", listening: true }] });
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...own, name: "proba" },
  });
  const text = textOf(r);
  assert.ok(r.result?.isError, text);
  assert.match(text, /уже ведёт место/, text);
  assert.match(text, /слушает другая сессия/, text);
  assert.doesNotMatch(text, /iskron_stand с take=true/, text);
});

// The board may not read the asked seat listening while a live local holder of
// another session hears it: no take=true advice then either (as in seat choice).
test("iskron_stand refusal «already leads another seat»: no take=true advice when a live local holder of another session hears the asked seat", async (t) => {
  const { fake, second, args, base } = await twoSessions(t);
  const own = await second.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, name: "zond" },
  });
  assert.equal(placeOf(own), "zond", textOf(own));
  await fake.control({ places: [{ karta: "931", name: base, listening: false }] });
  const r = await second.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, name: base },
  });
  const text = textOf(r);
  assert.ok(r.result?.isError, text);
  assert.match(text, /уже ведёт место/, text);
  assert.match(text, /слушает другая сессия/, text);
  assert.doesNotMatch(text, /iskron_stand с take=true/, text);
});

// Where the bridge does not know who hears the asked seat — the board did not
// read, or a bare connect/register/mint that reads no board — the refusal stays
// neutral: this bridge's own seat, the move beside, take=true by the take rule — only on
// the human's word; the board is no evidence of life (#6976, #7194, #7493, №677).
const neutralRefusal = (text, led) => {
  assert.match(text, /уже ведёт место/, text);
  assert.match(text, new RegExp(`своё место этого моста — ${led}`), text);
  assert.match(text, /встать рядом — iskron_stand без name/, text);
  assert.match(
    text,
    /отнять место \(take=true\): только словом человека; место на доске — не свидетельство, что держатель жив: место умершего закроется примерно через минуту, если он держал его мостом машины с демоном, иначе — сроком платформы/,
    text,
  );
  assert.doesNotMatch(text, /iskron_stand с take=true/, text);
};

test("iskron_stand refusal «already leads another seat» with an unread board: no take=true advice, the neutral word", async (t) => {
  const { fake, bridge } = await ready(t);
  const own = { realm: "nks-dev", karta: 931, name: "zond" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: own })).result?.isError,
  );
  await fake.control({ mcpDrop: 8, mcpDropAction: "iskron_channel:list" });
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...own, name: "proba" },
  });
  await fake.control({ mcpDrop: 0, mcpDropAction: null });
  assert.ok(r.result?.isError, textOf(r));
  neutralRefusal(textOf(r), "zond--931--_nks_nks-dev");
});

test("a bare iskron_channel connect, register or mint under another seat: refused with no take=true advice", async (t) => {
  const { bridge } = await ready(t);
  const own = { realm: "nks-dev", karta: 931, name: "zond" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: own })).result?.isError,
  );
  for (const action of ["connect", "register", "mint"]) {
    const r = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action, karta: 931, name: "proba" },
    });
    assert.ok(r.result?.isError, `${action}: ${textOf(r)}`);
    neutralRefusal(textOf(r), "zond--931--_nks_nks-dev");
  }
});

// In the window of the bridge's own reopening (a close that is not an eviction —
// the socket is re-opened after 2 s) the busy line goes out too, and the answer
// says the hearing comes back by itself — not «another holder, take» (#6509).
test("iskron_stand busy line while the bridge reopens its own socket: published, and the answer says the hearing comes back by itself", async (t) => {
  const { fake, bridge } = await ready(t);
  const first = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!first.result?.isError, textOf(first));
  const deadline = Date.now() + 10_000;
  while (fake.state.ws.size !== 1) {
    if (Date.now() > deadline) throw new Error("timed out waiting for the socket");
    await new Promise((r) => setTimeout(r, 50));
  }
  const known = new Set(fake.state.ws);
  await fake.control({ ws_close: 1011 }); // не отъём: мост переоткроет сокет через 2 с
  await new Promise((r) => setTimeout(r, 500));
  const said = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", status: "в окне переоткрытия" },
  });
  const text = textOf(said);
  assert.ok(!said.result?.isError, text);
  assert.match(text, /^занятость @tester:proba: в окне переоткрытия; сокет переоткрывается/);
  assert.doesNotMatch(text, /другого держателя|take=true/, text);
  assert.equal(fake.state.status, "в окне переоткрытия");
  assert.equal(
    [...fake.state.ws].filter((s) => !known.has(s)).length,
    0,
    "the answer came inside the reopen window",
  );
});

// Live on 7.2.1 and 7.2.2: the first busy line after a returned place failed with «the
// socket connection was closed unexpectedly», the next one passed — a keep-alive
// connection the server had closed. A closed connection is retried once; an HTTP
// answer of the surface is not.
test("iskron_stand busy line over a connection closed under the request: one retry, the line lands", async (t) => {
  const { fake, bridge } = await ready(t);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!(await stand({ realm: "nks-dev", karta: 931, name: "proba" })).result?.isError);
  const tries = () => fake.state.counts.status_requests;
  let before = tries();
  await fake.control({ statusDrop: 1 });
  const said = await stand({ realm: "nks-dev", status: "после закрытого соединения" });
  assert.ok(!said.result?.isError, textOf(said));
  assert.match(textOf(said), /^занятость @tester:proba: после закрытого соединения/);
  assert.equal(fake.state.status, "после закрытого соединения");
  assert.equal(tries() - before, 2, "the dropped POST and its one retry");

  before = tries();
  await fake.control({ statusDrop: 3 });
  const twice = await stand({ realm: "nks-dev", status: "дважды" });
  assert.ok(twice.result?.isError, "only one retry");
  assert.match(textOf(twice), /статусный адрес не ответил/, textOf(twice));
  assert.equal(tries() - before, 2, "two attempts, not more");
  await fake.control({ statusDrop: 0 });

  before = tries();
  await fake.control({ statusGone: true });
  const gone = await stand({ realm: "nks-dev", status: "ответ поверхности" });
  assert.match(textOf(gone), /Отказано \(404\)/, textOf(gone));
  assert.equal(tries() - before, 1, "an HTTP answer is not retried");
});

// The owner's role (主 svatantra) is not an agent's to take without the human's word
// (#6550 rule 2; seen live: a child haiku stood #1226 and wrote as the owner). The
// bridge reads the role's type from its node and refuses the stand and the raw
// channel moves; the human's word is the bridge's environment, not an argument.
test("a stand or a raw channel take in the owner's role (主) is refused aloud without the human's setting, and passes with it", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ kartaTypes: { 1226: "主" } });
  const connects = () => fake.state.counts.connect;
  const before = connects();
  const stand = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 1226, name: "proba" },
  });
  assert.ok(stand.result?.isError, textOf(stand));
  assert.match(textOf(stand), /роль владельца \(主\)[\s\S]*ISKRON_BRIDGE_OWNER_ROLE=1/);
  // Род — фильтром сервера (manifested_as), не прозой шапки узла под чужой локалью.
  assert.ok(fake.state.counts.search > 0, "the kind is asked of the server's filter");
  assert.ok(!(fake.state.counts.look > 0), "the header's prose is not read");
  for (const karta of ["#1226", "me"]) {
    const raw = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action: "connect", karta, name: "proba" },
    });
    assert.ok(raw.result?.isError, `${karta}: ${textOf(raw)}`);
    assert.match(textOf(raw), /роль владельца/, `${karta}: ${textOf(raw)}`);
  }
  assert.equal(connects(), before, "no place was taken");
  const own = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!own.result?.isError, `an agent's role stands as before: ${textOf(own)}`);
});

// The kind is the server's filter only: a refused or partial search does not fall back to
// the node header's prose — the stand, in any role, is refused with «retry» (#147 [100]).
test("a refused search of the owner's roles refuses the stand with «retry», in any role, and reads no node header", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ kartaTypes: { 1226: "主" }, searchRefuse: true });
  const stand = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(stand.result?.isError, textOf(stand));
  assert.match(textOf(stand), /тип роли #931 не прочитался[\s\S]*повтори/);
  assert.ok(!(fake.state.counts.look > 0), "no fallback to the header's prose");
  assert.equal(fake.state.counts.connect ?? 0, 0, "no place taken");
});

// A full page of the owner's roles may hide more behind it: incompleteness by count, not
// by a phrase of the answer (#147 [119]) — the kind is not read, the stand is refused.
test("a full page of the owner's roles is incomplete by count: the stand is refused with «retry»", async (t) => {
  const { fake, bridge } = await ready(t);
  const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [String(2000 + i), "主"]));
  await fake.control({ kartaTypes: many });
  const stand = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(stand.result?.isError, textOf(stand));
  assert.match(textOf(stand), /неполон[\s\S]*повтори/);
});

test("with the human's setting ISKRON_BRIDGE_OWNER_ROLE=1 the owner's role stands", async (t) => {
  const { fake, bridge } = await ready(t, INIT, { ISKRON_BRIDGE_OWNER_ROLE: "1" });
  await fake.control({ kartaTypes: { 1226: "主" } });
  const stand = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 1226, name: "proba" },
  });
  assert.ok(!stand.result?.isError, textOf(stand));
  assert.equal(fake.state.counts.connect, 1);
});

// The same closed keep-alive connection under a request to MCP (seen live on the
// launch line: «upstream unreachable: The socket connection was closed unexpectedly»,
// the satellite did not stand). The bridge repeats once a request whose repeat
// applies nothing twice — the board read here; a write is not repeated.
test("a request to MCP whose connection closed before the answer is repeated once when a repeat applies nothing twice; a write is not", async (t) => {
  const { fake, bridge } = await ready(t);
  const mcp = () => fake.state.counts.mcp;
  let before = mcp();
  await fake.control({ mcpDrop: 1, mcpDropAction: "iskron_channel:list" });
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.error && !stood.result?.isError, JSON.stringify(stood.error) + textOf(stood));
  assert.ok(mcp() - before >= 2, "the dropped board read went once more");
  before = fake.state.calls.length;
  await fake.control({ mcpDrop: 1, mcpDropAction: "iskron_case:say" });
  const said = await bridge.call("tools/call", {
    name: "iskron_case",
    arguments: { realm: "nks-dev", action: "say", room: "#77", text: "слово" },
  });
  assert.ok(said.error || said.result?.isError, "a write is not repeated blindly");
  assert.equal(
    fake.state.calls.length,
    before,
    "the dropped write was never processed — and not sent again",
  );
  // register — тоже не повторяется: что двойной ничего не меняет на сервере, мост не знает.
  before = mcp();
  await fake.control({ mcpDrop: 1, mcpDropAction: "iskron_channel:register" });
  const reg = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "register", karta: 931, name: "proba" },
  });
  assert.ok(
    reg.error || reg.result?.isError,
    "a register under a closed connection is not repeated",
  );
  assert.equal(mcp() - before, 1, "one request, no repeat");
  await fake.control({ mcpDrop: 0, mcpDropAction: null });
});

// The busy line is the standing's word — of THIS standing: a call for another
// name must not post onto the address the bridge holds for the first one.
test("iskron_stand with status for another standing is refused outright — one standing per bridge — and the held one's line stays untouched", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ places: [{ karta: "931", name: "chuzhoe", listening: true }] });
  const mine = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "svoe", status: "своё дело" },
  });
  assert.match(textOf(mine), /^занятость @\S+: своё дело$/m, textOf(mine));
  const posts = fake.state.counts.status_posts;
  const other = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "chuzhoe", status: "чужое дело" },
  });
  assert.equal(other.result?.isError, true, textOf(other));
  assert.match(textOf(other), /уже ведёт место svoe--931--_nks_nks-dev/, textOf(other)); // #5154
  assert.equal(fake.state.status, "своё дело", "the held standing's line must stay untouched");
  assert.equal(fake.state.counts.status_posts, posts, "nothing is posted anywhere");
});

test("iskron_stand refuses control actions on a board it does not recognize", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ boardText: "Something entirely different came back from the server." });
  const reply = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", room: "@tester:thread-k2" },
  });
  assert.equal(reply.result?.isError, true);
  assert.match(textOf(reply), /форма доски не распознана/, textOf(reply));
  const counts = (await fake.control({})).counts;
  assert.equal(counts.connect, 0, "no connect on an unrecognized board");
  assert.equal(counts.webhooks_added, 0, "no hook on an unrecognized board");
  assert.equal(fake.state.sends.length, 0, "no join on an unrecognized board");
});

test("iskron_stand refuses a truncated or ambiguous board", async (t) => {
  const { fake, bridge } = await ready(t);
  const line = (name) =>
    `  #931 👨‍💻 Роль 能 · @tester:${name} — живой · простой 6h · слушает · сокет был сейчас · открыл @tester\n     📥 http://x/api/channel/in/${name}`;
  await fake.control({ boardText: `Каналы (3):\n${line("other")}` });
  const short = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.equal(short.result?.isError, true);
  assert.match(textOf(short), /объявляет 3 мест, разобрано 1/, textOf(short));
  await fake.control({ boardText: `Каналы (2):\n${line("proba")}\n${line("proba")}` });
  const twice = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.equal(twice.result?.isError, true);
  assert.match(textOf(twice), /2 места с именем proba/, textOf(twice));
  assert.equal(
    (await fake.control({})).counts.connect,
    0,
    "no connect on a truncated or ambiguous board",
  );
});

// The English bridge asks accept-language: en (#6632 п.2); a server that honours
// it prints the board in English. mcp.iskron.ru ignores the header (observed
// 2026-10-03), so the English forms here are assumed, not seen.
test("English surface: iskron_stand reads an English board — the held place is not rotated", async (t) => {
  const { fake, bridge } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: "en" });
  await fake.control({ english: true });
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!first.result?.isError, `${textOf(first)}\n${bridge.stderr}`);
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(fake.state.counts.connect, 1, "the held place is not rotated");
});

test("English surface: the place id comes from the English register reply — the place beside gets its busy line", async (t) => {
  const { fake, bridge } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: "en" });
  await fake.control({ english: true });
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const a = await stand({ realm: "@nks/nks-dev", karta: 931, name: "proba" });
  assert.ok(!a.result?.isError, textOf(a));
  const b = await stand({ realm: "@nks/drugoy", karta: 48, name: "proba-b" });
  assert.ok(!b.result?.isError, textOf(b));
  assert.doesNotMatch(textOf(b), /did not name the seat's id/, textOf(b));
  const said = await stand({ realm: "@nks/drugoy", status: "seat beside" });
  assert.ok(!said.result?.isError, textOf(said));
  assert.equal(fake.state.status, "seat beside");
});

test("English surface: a place the English board reads listening under another holder is left alone — the bridge stands beside; iskron/check reads hearing and undelivered", async (t) => {
  const { fake, bridge } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: "en" });
  await fake.control({
    english: true,
    places: [{ karta: "931", name: "chuzhoe", listening: true }],
  });
  const other = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "chuzhoe" },
  });
  assert.match(
    textOf(other),
    /another session of the same role holds the seat chuzhoe .*do not wait for it; evicting that session \(take=true\): only on the human's word/,
    textOf(other),
  );
  assert.match(textOf(other), /standing beside as chuzhoe\.2 with hearing/, textOf(other));
  assert.equal(
    fake.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name,
    "chuzhoe.2",
    "the holder's seat is not rotated",
  );

  const { fake: f2, bridge: b2 } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: "en" });
  await f2.control({ english: true });
  const mine = await b2.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!mine.result?.isError, textOf(mine));
  await f2.control({ places: [{ karta: "931", name: "proba", listening: true, pending: 2 }] });
  const check = await b2.call("iskron/check", {});
  assert.equal(check.result?.listening, true, JSON.stringify(check));
  assert.equal(
    check.result.pending,
    undefined,
    "local hearing cannot know the board's pending count",
  );
  assert.notEqual(check.result.reopened, true, "a listening place is not reopened");
});

// What the place is travels with every taking and registration (#5174): model
// without the vendor prefix, attrs with the build sign {name, version, stamp}
// and the harness — the whole set each time, since attrs replace whole.
test("iskron_stand names the place: model and attrs ride connect and register", async (t) => {
  const { fake, bridge } = await ready(t);
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", model: "anthropic/claude-opus-5" },
  });
  assert.ok(!r.result?.isError, textOf(r));
  const connect = fake.state.placeArgs.find((x) => x.action === "connect");
  const register = fake.state.placeArgs.find((x) => x.action === "register");
  for (const got of [connect, register]) {
    assert.ok(got, JSON.stringify(fake.state.placeArgs));
    assert.equal(got.model, "claude-opus-5");
    assert.equal(got.attrs?.build?.name, "iskron-bridge");
    assert.match(String(got.attrs?.build?.version), /^\d+\.\d+\.\d+$/);
    assert.match(String(got.attrs?.build?.stamp), /^[0-9a-f]{8}$/);
  }
});

// What else the place is (#6226, the form — #6211): the host's version beside
// its name, and the skill set INSTALLED at the holder at the moment of taking —
// the version of the bridge file inside that set (not the running bridge's) and
// a stamp of 8 hex telling sets apart within one version: a flat install folds
// skillFolderHash of the set's entries in ~/.agents/.skill-lock.json, a plugin
// tree hashes its skills/*/SKILL.md. No set found — version "unknown", no stamp.
const SET = "iskron-ai/skills";
const MINE = /^(?:const|let|var)\s+VERSION\s*=\s*"([^"]+)"/m.exec(readFileSync(FILE, "utf8"))?.[1];
const sha8 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 8);
// The lock's form (v3, source, skillFolderHash of 40 hex) — observed on the
// machine fluence (case №39 [3293], [5726]).
const lockFold = (lock, source = SET) =>
  sha8(
    Object.entries(lock.skills)
      .filter(([, s]) => s.source === source)
      .map(([n, s]) => `${n}:${s.skillFolderHash}\n`)
      .sort()
      .join(""),
  );
const treeStamp = (root) => {
  const h = createHash("sha256");
  for (const n of readdirSync(root).sort()) {
    let body;
    try {
      body = readFileSync(join(root, n, "SKILL.md"));
    } catch {
      continue;
    }
    h.update(`${n}\0`);
    h.update(body);
    h.update("\0");
  }
  return h.digest("hex").slice(0, 8);
};
/** A skill set laid out as `<root>/<skill>/SKILL.md` with the bridge at establish-mcp/scripts. */
function skillSet(root, bridgeText) {
  const scripts = join(root, "establish-mcp", "scripts");
  mkdirSync(scripts, { recursive: true });
  if (bridgeText === undefined) copyFileSync(FILE, join(scripts, "iskron.mjs"));
  else writeFileSync(join(scripts, "iskron.mjs"), bridgeText);
  for (const n of ["entry", "iskron"]) {
    mkdirSync(join(root, n), { recursive: true });
    writeFileSync(join(root, n, "SKILL.md"), `---\nname: ${n}\n---\n${n}\n`);
  }
  return join(scripts, "iskron.mjs");
}
/** No inherited pointer at a set: the probe decides where the set is. */
const NO_SET = { ISKRON_SKILLS_ROOT: "", CLAUDE_PLUGIN_ROOT: "", ISKRON_HARNESS_VERSION: "" };
async function holderReady(t, { file = FILE, env = {}, init = INIT } = {}) {
  const fake = await startFakeNks({ pat: PAT });
  const dir = mkdtempSync(join(tmpdir(), "iskron-stand-"));
  const bridge = startBridge(fake.mcpUrl, dir, process.cwd(), { ...NO_SET, ...env }, [], file);
  t.after(async () => {
    await bridge.stop();
    await putDownRaised(dir); // with ISKRON_BRIDGE_DAEMON=1 the bridge raised one of its own
    await fake.stop();
  });
  const reply = await bridge.call("initialize", init);
  assert.ok(reply.result, `initialize: ${JSON.stringify(reply)}`);
  return { fake, bridge };
}
const placeSends = (fake) =>
  fake.state.placeArgs.filter((x) => x.action === "connect" || x.action === "register");
const stand = (bridge) =>
  bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", model: "opus-5" },
  });

// clientInfo {name: "claude-code", version: "2.1.273"} — caught by a probe from a
// live Claude Code handshake, as was Codex's "codex-mcp-client" 0.154.0 (case №39 [3460]).
test("iskron_stand: a Claude Code handshake gives harness_version — clientInfo.version beside the name", async (t) => {
  const { fake, bridge } = await holderReady(t, {
    init: { ...INIT, clientInfo: { name: "claude-code", version: "2.1.273" } },
  });
  const r = await stand(bridge);
  assert.ok(!r.result?.isError, textOf(r));
  const sent = placeSends(fake);
  assert.ok(sent.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const got of sent) {
    assert.equal(got.attrs?.harness, "claude-code");
    assert.equal(got.attrs?.harness_version, "2.1.273", JSON.stringify(got.attrs));
    assert.equal(got.attrs?.skills?.name, SET, JSON.stringify(got.attrs));
  }
});

test("iskron_stand: skills of a flat install — the set's bridge version and the lock's fold; a later register keeps build and harness", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "iskron-flat-"));
  const root = join(home, ".agents", "skills");
  const file = skillSet(root);
  const lock = {
    version: 3,
    skills: {
      entry: { source: SET, skillFolderHash: "a".repeat(40) },
      iskron: { source: SET, skillFolderHash: "b".repeat(40) },
      stranger: { source: "someone/else", skillFolderHash: "c".repeat(40) },
    },
  };
  const lockPath = join(home, ".agents", ".skill-lock.json");
  writeFileSync(lockPath, JSON.stringify(lock));
  const { fake, bridge } = await holderReady(t, {
    file,
    env: { HOME: home },
    init: { ...INIT, clientInfo: { name: "claude-code", version: "2.1.273" } },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  assert.ok(!(await stand(bridge)).result?.isError);
  const sent = placeSends(fake);
  assert.ok(sent.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const got of sent)
    assert.deepEqual(got.attrs?.skills, { name: SET, version: MINE, stamp: lockFold(lock) });

  // npx skills update between two takings: the next register names the new set,
  // and the agent's own register keeps the holder's keys beside its own.
  lock.skills.entry.skillFolderHash = "d".repeat(40);
  writeFileSync(lockPath, JSON.stringify(lock));
  const again = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      realm: "nks-dev",
      action: "register",
      karta: 931,
      name: "proba",
      attrs: { purpose: "p" },
    },
  });
  assert.ok(!again.result?.isError, textOf(again));
  const last = placeSends(fake).at(-1);
  assert.equal(last.attrs?.purpose, "p");
  assert.equal(last.attrs?.build?.name, "iskron-bridge");
  assert.equal(last.attrs?.harness, "claude-code");
  assert.equal(last.attrs?.harness_version, "2.1.273");
  assert.deepEqual(last.attrs?.skills, { name: SET, version: MINE, stamp: lockFold(lock) });
  assert.notEqual(lockFold(lock), sent[0].attrs.skills.stamp, "the stamp follows the lock");
});

// The set is named by where it came from (nks-dev graph: #6211, #6226): the
// lock's establish-mcp entry carries the bridge, so its source is
// the set's name, and only that source's entries fold into the stamp — a fork
// is not called iskron-ai/skills, and a stranger set beside it does not move it.
test("iskron_stand: skills of a flat install from a fork — name and stamp follow the establish-mcp entry's source", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "iskron-fork-"));
  const root = join(home, ".agents", "skills");
  const file = skillSet(root);
  const FORK = "someone/skills";
  const lock = {
    version: 3,
    skills: {
      "establish-mcp": { source: FORK, skillFolderHash: "1".repeat(40) },
      entry: { source: FORK, skillFolderHash: "2".repeat(40) },
      iskron: { source: SET, skillFolderHash: "3".repeat(40) },
      stranger: { source: "someone/else", skillFolderHash: "4".repeat(40) },
    },
  };
  writeFileSync(join(home, ".agents", ".skill-lock.json"), JSON.stringify(lock));
  const { fake, bridge } = await holderReady(t, { file, env: { HOME: home } });
  assert.ok(!(await stand(bridge)).result?.isError);
  const sent = placeSends(fake);
  assert.ok(sent.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const got of sent)
    assert.deepEqual(got.attrs?.skills, {
      name: FORK,
      version: MINE,
      stamp: lockFold(lock, FORK),
    });
});

// A lock without an establish-mcp entry does not say which source carries the
// bridge: the set keeps the default name and folds that name's entries, as
// before the fork rule; no entry of it — the SKILL.md hash of the tree.
test("iskron_stand: skills of a flat install whose lock has no establish-mcp entry — iskron-ai/skills, its entries' fold, else the tree", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "iskron-nobridge-"));
  const root = join(home, ".agents", "skills");
  const file = skillSet(root);
  const lockPath = join(home, ".agents", ".skill-lock.json");
  const lock = {
    version: 3,
    skills: {
      entry: { source: SET, skillFolderHash: "5".repeat(40) },
      stranger: { source: "someone/else", skillFolderHash: "6".repeat(40) },
    },
  };
  writeFileSync(lockPath, JSON.stringify(lock));
  const { fake, bridge } = await holderReady(t, {
    file,
    env: { HOME: home },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  assert.deepEqual(placeSends(fake).at(-1).attrs?.skills, {
    name: SET,
    version: MINE,
    stamp: lockFold(lock),
  });

  writeFileSync(
    lockPath,
    JSON.stringify({ version: 3, skills: { stranger: lock.skills.stranger } }),
  );
  assert.ok(!(await stand(bridge)).result?.isError);
  assert.deepEqual(placeSends(fake).at(-1).attrs?.skills, {
    name: SET,
    version: MINE,
    stamp: treeStamp(root),
  });
});

// npx skills 1.7.1 keeps the global lock in $XDG_STATE_HOME/skills/.skill-lock.json when
// that is set, a project's in <dir>/skills-lock.json (getSkillLockPath, getLocalLockPath).
test("iskron_stand: skills of a flat install whose lock is in XDG_STATE_HOME — the lock's name and fold", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "iskron-xdg-"));
  const file = skillSet(join(home, ".agents", "skills"));
  const FORK = "someone/skills";
  const lock = {
    version: 3,
    skills: {
      "establish-mcp": { source: FORK, skillFolderHash: "7".repeat(40) },
      entry: { source: FORK, skillFolderHash: "8".repeat(40) },
      stranger: { source: "someone/else", skillFolderHash: "9".repeat(40) },
    },
  };
  mkdirSync(join(home, "state", "skills"), { recursive: true });
  writeFileSync(join(home, "state", "skills", ".skill-lock.json"), JSON.stringify(lock));
  const { fake, bridge } = await holderReady(t, {
    file,
    env: { HOME: home, XDG_STATE_HOME: join(home, "state") },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  assert.deepEqual(placeSends(fake).at(-1).attrs?.skills, {
    name: FORK,
    version: MINE,
    stamp: lockFold(lock, FORK),
  });
});

test("iskron_stand: skills of a project install — the name from <dir>/skills-lock.json", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-project-"));
  const root = join(dir, ".agents", "skills");
  const file = skillSet(root);
  const FORK = "someone/skills";
  writeFileSync(
    join(dir, "skills-lock.json"),
    JSON.stringify({
      version: 1,
      skills: { "establish-mcp": { source: FORK, sourceType: "github", computedHash: "x" } },
    }),
  );
  const { fake, bridge } = await holderReady(t, {
    file,
    env: { HOME: mkdtempSync(join(tmpdir(), "iskron-project-home-")) },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  assert.deepEqual(placeSends(fake).at(-1).attrs?.skills, {
    name: FORK,
    version: MINE,
    stamp: treeStamp(root),
  });
});

test("iskron_stand: skills of a set named by ISKRON_SKILLS_ROOT — its own bridge version and SKILL.md hash; our client's host version from the environment", async (t) => {
  const root = join(mkdtempSync(join(tmpdir(), "iskron-plugin-")), "skills");
  skillSet(root, '#!/usr/bin/env node\nconst VERSION = "1.2.3";\n');
  const { fake, bridge } = await holderReady(t, {
    env: { ISKRON_SKILLS_ROOT: root, ISKRON_HARNESS_VERSION: "2.0.18" },
    init: { ...INIT, clientInfo: { name: "opencode-iskron", version: "1" } },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  const sent = placeSends(fake);
  assert.ok(sent.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const got of sent) {
    assert.deepEqual(got.attrs?.skills, { name: SET, version: "1.2.3", stamp: treeStamp(root) });
    assert.equal(
      got.attrs?.build?.version,
      MINE,
      "the running bridge is named by build, not skills",
    );
    assert.equal(got.attrs?.harness, "opencode-iskron");
    assert.equal(
      got.attrs?.harness_version,
      "2.0.18",
      "the plugin's clientInfo.version is not OpenCode's",
    );
  }
});

test("iskron_stand: no set found — skills version unknown without a stamp; our client without a host version says unknown", async (t) => {
  const bare = mkdtempSync(join(tmpdir(), "iskron-bare-"));
  const file = join(bare, "iskron.mjs");
  copyFileSync(FILE, file);
  const { fake, bridge } = await holderReady(t, {
    file,
    env: { HOME: bare },
    init: { ...INIT, clientInfo: { name: "opencode-iskron", version: "1" } },
  });
  assert.ok(!(await stand(bridge)).result?.isError);
  const sent = placeSends(fake);
  assert.ok(sent.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const got of sent) {
    assert.deepEqual(got.attrs?.skills, { name: SET, version: "unknown" });
    assert.equal(got.attrs?.harness_version, "unknown");
    assert.equal(got.attrs?.build?.name, "iskron-bridge");
  }
});

// A second live session of one model over one working copy — another session
// or a subagent — derives the same name (#5402, #5407): it takes the first
// free `name.N` instead of evicting; "taken" is read positively, by a live
// local socket this bridge does not own; the separate place arms no role-inbox
// hook (the owner's word); the base of the suffix is the derived name.
const standText = (r) => textOf(r);
const placeOf = (r) => /стояние (?:@[^:\s]+:)?(\S+) — роль/.exec(textOf(r))?.[1];
async function twoSessions(t) {
  const { fake, dir, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, model: "opus-5" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const base = placeOf(first);
  assert.ok(base, standText(first));
  for (const end = Date.now() + 10_000; fake.state.ws.size !== 1;) {
    assert.ok(Date.now() < end, "the first session's socket");
    await new Promise((res) => setTimeout(res, 50));
  }
  const second = startBridge(fake.mcpUrl, dir);
  t.after(() => second.stop());
  assert.ok((await second.call("initialize", INIT)).result);
  return { fake, dir, bridge, second, args, base };
}

test("iskron_stand: a derived name another live session holds yields a separate place without a role-inbox hook", async (t) => {
  const { fake, second, args, base } = await twoSessions(t);
  const connects = fake.state.counts.connect;
  const hooks = fake.state.counts.webhooks_added;
  const r = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!r.result?.isError, standText(r));
  assert.equal(placeOf(r), `${base}.2`, standText(r));
  assert.ok(
    standText(r).includes(`место ${base} держит другая живая сессия твоего имени`),
    standText(r),
  );
  assert.ok(standText(r).includes(`встаю рядом на ${base}.2 со слухом`), standText(r));
  // «Своё или чужое» решает мост по сессии, не память агента (#6706); take своего имени —
  // только словом человека: держатель жив, место мёртвого закрывается само (#7493).
  assert.doesNotMatch(standText(r), /по памяти|молчит — iskron_stand/, standText(r));
  assert.ok(standText(r).includes("её не жди; вытеснить ту сессию (take=true)"), standText(r));
  assert.equal(fake.state.counts.connect, connects + 1, "one connect — for the new place");
  assert.equal(fake.state.ws.size, 2, "the first session keeps its socket");
  assert.equal(fake.state.counts.webhooks_added, hooks, "no role-inbox hook for a separate place");
  const again = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(again), `${base}.2`, standText(again));
  assert.equal(
    fake.state.counts.connect,
    connects + 1,
    "the second call comes back, no new connect",
  );
});

test("iskron_stand: a bridge that left its place comes back to it, not to name.2", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, model: "opus-5" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const base = placeOf(first);
  const left = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  const connects = fake.state.counts.connect;
  const back = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(back), base, standText(back));
  assert.equal(fake.state.counts.connect, connects, "a return, not a connect");
});

test("iskron_stand: a place whose bridge died is taken back, not skipped to name.3", async (t) => {
  const { fake, dir, second, args, base } = await twoSessions(t);
  const r = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(r), `${base}.2`, standText(r));
  await second.stop();
  const third = startBridge(fake.mcpUrl, dir);
  t.after(() => third.stop());
  assert.ok((await third.call("initialize", INIT)).result);
  const t3 = await third.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(t3), `${base}.2`, standText(t3));
  const last = fake.state.placeArgs.filter((x) => x.action === "register").at(-1);
  assert.equal(last?.attrs?.build?.name, "iskron-bridge", "the taken-back place is named too");
});

// A live session away from its place (leave, or deafness) keeps its local
// socket: the board may read the place «не слушает», but its mail is still
// that session's — the newcomer stands beside it, not on it (#5407).
test("iskron_stand: a live session away from its place keeps it — the newcomer takes name.2", async (t) => {
  const { fake, bridge, second, args, base } = await twoSessions(t);
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  await fake.control({ places: [{ karta: 931, name: base, listening: false }] });
  const r = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(r), `${base}.2`, standText(r));
});

test("iskron_stand: a separate place that left and stands again does not stack name.2.2", async (t) => {
  const { second, args, base } = await twoSessions(t);
  await second.call("tools/call", { name: "iskron_stand", arguments: args });
  await second.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  const back = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(placeOf(back), `${base}.2`, standText(back));
});

/** Сторож места цепляется к локальной двери и получает hello. */
async function watchdogHears(t, dir, key) {
  const wd = spawn(NODE, [FILE, "watchdog", key], {
    env: { ...process.env, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_NO_UPDATE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => wd.kill("SIGKILL"));
  let out = "";
  return new Promise((res) => {
    wd.stdout.on("data", (c) => {
      out += c;
      if (/"type":"hello"/.test(out)) res(true);
    });
    wd.once("exit", () => res(false));
    setTimeout(() => res(false), 10_000).unref();
  });
}

// «Своё или чужое» знает мост, не память агента (#6702, решение #6706): плагин
// называет сессию харнесса в iskron/resume, запись держания живого держателя её
// несёт. Две сессии над одним каталогом гранта, имя — явное.
async function bySession(t, first, then) {
  const { fake, dir, bridge } = await ready(t);
  const cwd = mkdtempSync(join(tmpdir(), "iskron-by-session-"));
  const args = { realm: "nks-dev", karta: 931, name: "proba", cwd };
  await bridge.call("iskron/resume", { cwd, session: first });
  const stood = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!stood.result?.isError, standText(stood));
  await until(() => fake.state.ws.size === 1, "the first session's socket");
  const second = startBridge(fake.mcpUrl, dir);
  t.after(() => second.stop());
  assert.ok((await second.call("initialize", INIT)).result);
  // Только сессия, без каталога и ключа: возврат по записи сам взял бы место своей
  // сессии (daemon-restart.test.mjs) — здесь проба хода iskron_stand.
  await second.call("iskron/resume", { session: then });
  const r = await second.call("tools/call", { name: "iskron_stand", arguments: args });
  const connects = () =>
    fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  return { fake, dir, bridge, r, connects };
}

test("iskron_stand: a name a former bridge of THIS session holds is taken back by itself, without take; the former bridge yields quietly", async (t) => {
  const { fake, dir, bridge, r, connects } = await bySession(t, "ses-1", "ses-1");
  const text = standText(r);
  assert.ok(!r.result?.isError, text);
  assert.equal(placeOf(r), "proba", text);
  assert.match(text, /своё место этой сессии — вернул/, text);
  assert.doesNotMatch(text, /только register|по памяти|встаю рядом/, text);
  assert.match(text, /hello получен/, text);
  assert.deepEqual(connects(), ["proba", "proba"], "the own seat is taken back, no seat beside");
  // Платформа закрывает прежний сокет места кодом 4000: прежний мост этой сессии уступает
  // тихо — не «место отняли» и не место рядом, запись нового держателя цела.
  await fake.control({ ws_close_old: { name: "proba", code: 4000 } });
  const released = () =>
    bridge.notifications.find((n) => n.params?.data?.kind === "released")?.params.data;
  await until(released, "the former bridge to let the socket go");
  assert.equal(released().own, true, JSON.stringify(released()));
  assert.match(released().text, /место взял новый мост этой же сессии/);
  await new Promise((res) => setTimeout(res, 1000));
  assert.ok(!bridge.notifications.some((n) => n.params?.data?.kind === "evicted"));
  assert.deepEqual(connects(), ["proba", "proba"], "the former bridge stands nowhere beside");
  const holds = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
  assert.equal(holds.length, 1, holds.join(", "));
  const rec = JSON.parse(readFileSync(join(dir, "standings", holds[0]), "utf8"));
  assert.equal(rec.session, "ses-1", "the new holder's record is not dropped by the former one");
  // Дверь нового держателя цела: уступивший закрывает свою дверь, не общие файлы места.
  const keys = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".key"));
  assert.equal(keys.length, 1, `the new holder's .key stays: ${keys.join(", ")}`);
  assert.ok(
    await watchdogHears(t, dir, "proba--931--_nks_nks-dev"),
    "the watchdog attaches to the new holder's door",
  );
});

// Возврат плагина (iskron/resume) судит место тем же, что iskron_stand (#6702): живой
// прежний мост ЭТОЙ сессии — место её, и возврат берёт его сам; другой сессии — не трогает.
async function resumeOver(t, first, then, as = undefined) {
  const { fake, dir, bridge } = await ready(t);
  const cwd = mkdtempSync(join(tmpdir(), "iskron-resume-over-"));
  await bridge.call("iskron/resume", { cwd, session: first });
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", cwd, status: "на вахте" },
  });
  assert.ok(!stood.result?.isError, standText(stood));
  const second = startBridge(fake.mcpUrl, dir);
  t.after(() => second.stop());
  assert.ok((await second.call("initialize", INIT)).result);
  const key = "proba--931--_nks_nks-dev";
  fake.state.counts.status_posts = 0;
  const back = (await second.call("iskron/resume", { key, cwd, session: then }, as)).result;
  return { fake, back, key };
}

// Возврат, который тонкий мост шлёт сам после смены демона, живого держателя не
// отнимает и у своей сессии: держать может мост, чей харнес ещё жив.
test("iskron/resume replayed by a thin bridge after a daemon change does not take the seat its session's live bridge holds", async (t) => {
  const { fake, back } = await resumeOver(t, "ses-1", "ses-1", "iskron-thin-resume-1");
  assert.equal(back?.resumed, false, JSON.stringify(back));
  const connects = fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  assert.deepEqual(connects, ["proba"], "nothing connected over the live holder");
});

test("iskron/resume: the seat a live former bridge of THIS session holds comes back by itself — not «held by a live bridge»", async (t) => {
  const { fake, back, key } = await resumeOver(t, "ses-1", "ses-1");
  assert.equal(back?.resumed, true, JSON.stringify(back));
  assert.equal(back?.key, key, JSON.stringify(back));
  assert.match(back.word, /своё место этой сессии — вернул/, back.word);
  // Строка занятости той же сессии возвращается, как у возврата с диска (#5151).
  assert.match(back.word, /занятость возвращена: на вахте/, back.word);
  assert.equal(fake.state.counts.status_posts, 1, "the busy line is posted again");
  // Прежний мост, место потерявший, уступает своей сессии молча — рядом не встаёт.
  await new Promise((res) => setTimeout(res, 1500));
  const connects = fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  assert.deepEqual(connects, ["proba", "proba"], "taken back by connect, no seat beside");
});

// Возврат без каталога судит запись без сессии по каталогу сессии, как iskron_stand, —
// не по каталогу самой записи: та всегда совпала бы сама с собой (#6702).
test("iskron/resume without a folder does not take a sessionless seat of another folder that a live bridge holds", async (t) => {
  const { fake, dir, bridge } = await ready(t);
  const cwd = mkdtempSync(join(tmpdir(), "iskron-resume-elsewhere-"));
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", cwd },
  });
  assert.ok(!stood.result?.isError, standText(stood));
  const second = startBridge(fake.mcpUrl, dir);
  t.after(() => second.stop());
  assert.ok((await second.call("initialize", INIT)).result);
  const back = (
    await second.call("iskron/resume", { key: "proba--931--_nks_nks-dev", session: "ses-1" })
  ).result;
  assert.equal(back?.resumed, false, JSON.stringify(back));
  const connects = fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  assert.deepEqual(connects, ["proba"], "nothing connected over the other folder's holder");
});

test("iskron/resume: the seat a live bridge of ANOTHER session holds is not taken", async (t) => {
  const { fake, back } = await resumeOver(t, "ses-1", "ses-2");
  assert.equal(back?.resumed, false, JSON.stringify(back));
  const connects = fake.state.placeArgs.filter((p) => p.action === "connect").map((p) => p.name);
  assert.deepEqual(connects, ["proba"], "nothing connected over the neighbour");
});

test("iskron_stand: an explicit name a live bridge of ANOTHER session holds is not signed with — the bridge stands beside on name.2 with hearing", async (t) => {
  const { fake, r, connects } = await bySession(t, "ses-1", "ses-2");
  const text = standText(r);
  assert.ok(!r.result?.isError, text);
  assert.equal(placeOf(r), "proba.2", text);
  assert.match(
    text,
    /место proba держит другая живая сессия твоего имени \(та же роль, та же учётка\) — .*встаю рядом на proba\.2 со слухом/,
  );
  // Своё имя той же учётки держит живой агент (#7493): пробы и подхвата по молчанию нет.
  assert.match(text, /работай здесь, её дела не бери и её не жди/, text);
  assert.match(text, /вытеснить ту сессию \(take=true\): только словом человека/, text);
  assert.doesNotMatch(text, /жив\? что держишь|5 минут|только register|по памяти/, text);
  assert.match(text, /Слушать: .*watchdog proba\.2--931--_nks_nks-dev/, text);
  assert.deepEqual(connects(), ["proba", "proba.2"], "the other session's seat is not rotated");
  assert.equal(fake.state.ws.size, 2, "the other session keeps its socket");
  assert.equal(fake.state.counts.webhooks_added, 0, "no role-inbox hook for the seat beside");
});

test("raw seat hearing checks only the requested role", async (t) => {
  const { fake, bridge } = await ready(t);
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "register", realm: "nks-dev", karta: 931, name: "hearing-probe" },
  });
  const lists = fake.state.calls.filter(
    (c) => c.name === "iskron_channel" && c.arguments.action === "list",
  );
  assert.ok(lists.length, "hearing was checked upstream");
  assert.ok(
    lists.every((c) => String(c.arguments.karta) === "931"),
    JSON.stringify(lists),
  );
});

// leave отпускает только место этого моста (#6975): названное другое место — отказ
// вслух, своё место не тронуто; своё место по адресу или имени — уход как прежде.
test("iskron_channel leave naming another seat is refused aloud and leaves the bridge's own seat; naming its own seat leaves", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const stood = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!stood.result?.isError, standText(stood));
  await until(() => fake.state.ws.size === 1, "the socket");
  const leave = (standing) =>
    bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action: "leave", standing },
    });
  for (const standing of ["@tester:proba-old", "proba.3", "@other:proba"]) {
    const other = await leave(standing);
    const text = textOf(other);
    assert.ok(other.result?.isError, text);
    assert.ok(
      text.includes(
        `${standing} — не место этого моста, вызов не отправлен; leave отпускает только место этого моста`,
      ),
      text,
    );
    assert.ok(text.includes(`revoke(karta, standing=${standing}) — только словом человека`), text);
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(fake.state.ws.size, 1, "the bridge's own seat keeps its socket");
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(textOf(again), /сокет уже держит этот мост/, textOf(again));
  const own = await leave("@tester:proba");
  assert.ok(!own.result?.isError, textOf(own));
  assert.match(textOf(own), /ушёл с места proba--931--_nks_nks-dev/, textOf(own));
  await until(() => fake.state.ws.size === 0, "the own seat's socket to close");
});

// Доска читает место слушающим, а локального держателя нет (прежний мост этого
// каталога остановлен, запись держания цела): исхода «только register» без слуха
// не бывает (#6706). Запись той же сессии (у харнесса без сессий — без неё с
// обеих сторон) доказывает своё — место возвращается по ней со слухом; иначе,
// и когда возврат слуха не дал, — место рядом со слухом. `beside` — прежний мост
// сам стоял рядом (proba слушает чужой); `init` и `cwd` — харнесс и каталог
// нового моста, когда они не те, что у прежнего.
async function stoppedHolder(t, first, then = first, mute = false, opts = {}) {
  const { fake, dir, bridge } = await ready(t);
  const cwd = mkdtempSync(join(tmpdir(), "iskron-stopped-"));
  const args = { realm: "nks-dev", karta: 931, name: "proba", cwd };
  const seat = opts.beside ? "proba.2" : "proba";
  if (opts.beside) await fake.control({ places: [{ karta: 931, name: "proba", listening: true }] });
  if (first) await bridge.call("iskron/resume", { cwd, session: first });
  const stood = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!stood.result?.isError, standText(stood));
  assert.equal(placeOf(stood), seat, standText(stood));
  await bridge.stop();
  await until(() => fake.state.ws.size === 0, "the stopped bridge's socket to close");
  const holds = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
  assert.equal(holds.length, 1, "the stopped bridge's record is kept");
  const listening = opts.beside ? ["proba", "proba.2"] : ["proba"];
  await fake.control({
    places: listening.map((name) => ({ karta: 931, name, listening: true })),
  });
  const next = startBridge(fake.mcpUrl, dir);
  t.after(() => next.stop());
  assert.ok((await next.call("initialize", opts.init ?? INIT)).result);
  // Сессию называет плагин; без ключа и каталога iskron/resume сам места не возвращает.
  if (then) await next.call("iskron/resume", { session: then });
  if (mute) await fake.control({ ws_mute: true }); // возврат по записи не получит hello
  const nextArgs = opts.cwd ? { ...args, cwd: opts.cwd } : args;
  const r = await next.call("tools/call", { name: "iskron_stand", arguments: nextArgs });
  return { fake, dir, r };
}

const besideHeard = (r, seat = "proba.2") => {
  const text = standText(r);
  assert.ok(!r.result?.isError, text);
  assert.doesNotMatch(text, /только register|Слуха здесь ещё нет|возврат места с диска/, text);
  assert.equal(placeOf(r), seat, text);
  assert.match(
    text,
    new RegExp(`Слушать: .*watchdog ${seat.replace(".", "\\.")}--931--_nks_nks-dev`),
    text,
  );
};
const backByRecord = (r, seat = "proba") => {
  const text = standText(r);
  assert.ok(!r.result?.isError, text);
  assert.doesNotMatch(text, /только register|Слуха здесь ещё нет|Отказано/, text);
  if (seat === "proba") assert.doesNotMatch(text, /встаю рядом/, text);
  assert.equal(placeOf(r), seat, text);
  assert.match(text, /возврат места с диска/, text);
  assert.match(
    text,
    new RegExp(`Слушать: .*watchdog ${seat.replace(".", "\\.")}--931--_nks_nks-dev`),
    text,
  );
};

test("iskron_stand: the board reads a stopped holder of ANOTHER session listening — the bridge stands beside with hearing, never «register only»", async (t) => {
  const { r } = await stoppedHolder(t, "ses-1", "ses-2");
  besideHeard(r);
  // Запись другой сессии этого дома — своё имя; жива ли она, доска не скажет (#7493, №677).
  assert.match(
    standText(r),
    /другая сессия твоего имени \(та же роль, та же учётка; её мост здесь не отвечает — жива ли, доска не скажет; место умершего закроет мост машины с демоном, иначе срок платформы\) — .*её не жди/,
    standText(r),
  );
});

test("iskron_stand: the board reads a stopped holder of THIS session listening — the seat is taken back by its record with hearing", async (t) => {
  backByRecord((await stoppedHolder(t, "ses-1")).r);
});

test("iskron_stand: a harness without sessions, the board reads this directory's stopped holder listening — taken back by its record with hearing", async (t) => {
  backByRecord((await stoppedHolder(t, null)).r);
});

test("iskron_stand: the record proves the seat own, but taking it back brings no hello — the bridge stands beside with hearing, never «register only»", async (t) => {
  besideHeard((await stoppedHolder(t, null, null, true)).r);
});

// Своё место рядом (имя.N), которое доска ещё читает слушающим, возвращается по
// записи так же, как само имя; без hello — следующее свободное N (#6706).
test("iskron_stand: the bridge's own seat beside (name.2), its stopped holder still read listening, is taken back by its record with hearing", async (t) => {
  const { fake, r } = await stoppedHolder(t, null, null, false, { beside: true });
  backByRecord(r, "proba.2");
  assert.match(standText(r), /встаю рядом на proba\.2 со слухом \(его держал прежний мост/);
  assert.equal(fake.state.counts.webhooks_added, 0, "no role-inbox hook for the seat beside");
});

test("iskron_stand: taking the own seat beside back brings no hello — the bridge stands on the next free name.N with hearing", async (t) => {
  besideHeard((await stoppedHolder(t, null, null, true, { beside: true })).r, "proba.3");
});

// Харнесс без сессий: своё по записи — только предшественник этого каталога в
// этом харнессе; запись другого каталога или харнесса в общем доме — не своё.
test("iskron_stand: a harness without sessions, the listening seat's record is of ANOTHER directory — not taken back, the bridge stands beside", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "iskron-stopped-other-"));
  besideHeard((await stoppedHolder(t, null, null, false, { cwd })).r);
});

test("iskron_stand: a harness without sessions, the listening seat's record is of ANOTHER harness — not taken back, the bridge stands beside", async (t) => {
  const init = { ...INIT, clientInfo: { name: "stand-probe-other", version: "0" } };
  besideHeard((await stoppedHolder(t, null, null, false, { init })).r);
});

// Встать рядом после отъёма не вышло по сети: сессия узнаёт это словом с ходом,
// мост жив, отказ не теряется необработанным (#6706).
test("iskron_stand after an eviction: a network failure of standing beside is said into the session with the move, the bridge lives on", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!first.result?.isError, standText(first));
  await until(() => fake.state.ws.size === 1, "the socket");
  // Каждое чтение доски рвётся под запросом — и с повтором транспорта, и с отложенным повтором.
  await fake.control({ mcpDrop: 8, mcpDropAction: "iskron_channel:list" });
  await fake.control({ ws_close: 4000 });
  await fake.control({ places: [{ karta: 931, name: "proba", listening: true }] });
  const word = () =>
    bridge.notifications
      .map((n) => n.params?.data)
      .find((d) => d?.kind === "resumed" && /встать рядом мост не смог/.test(d.text ?? ""));
  await until(word, `the word about the failure:\n${bridge.stderr}`);
  assert.match(word().text, /iskron_stand/, word().text);
  assert.equal(bridge.proc.exitCode, null, bridge.stderr);
  assert.doesNotMatch(bridge.stderr, /unhandled/i, bridge.stderr);
  await fake.control({ mcpDrop: 0, mcpDropAction: null });
  const alive = await bridge.call("tools/list");
  assert.ok(alive.result, JSON.stringify(alive));
});

// Возврат с диска по ключу не поднимает место соседа той же роли и каталога: на
// записи стояла другая названная сессия — место её, не этой (#5366, #6706).
test("iskron/resume by key never takes a neighbour's seat: a record another session stood on is named, not resumed", async (t) => {
  const { fake, dir, bridge } = await ready(t);
  const cwd = mkdtempSync(join(tmpdir(), "iskron-neighbour-"));
  await bridge.call("iskron/resume", { cwd, session: "ses-sosed" });
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", cwd },
  });
  assert.ok(!stood.result?.isError, standText(stood));
  await bridge.stop();
  await until(() => fake.state.ws.size === 0, "the neighbour's socket to close");
  const next = startBridge(fake.mcpUrl, dir);
  t.after(() => next.stop());
  assert.ok((await next.call("initialize", INIT)).result);
  const key = "proba--931--_nks_nks-dev";
  const r = await next.call("iskron/resume", { key, cwd, session: "ses-moya" });
  assert.equal(r.result?.resumed, false, JSON.stringify(r.result));
  assert.match(r.result.word, /на месте proba--931--_nks_nks-dev стояла другая сессия/);
  await new Promise((res) => setTimeout(res, 300));
  assert.equal(fake.state.ws.size, 0, "no socket is opened for the neighbour's seat");
  // Своя сессия по тому же ключу место получает.
  const own = await next.call("iskron/resume", { key, cwd, session: "ses-sosed" });
  assert.equal(own.result?.resumed, true, JSON.stringify(own.result));
});

test("iskron_stand: take=true on the bridge's own place re-enters with a fresh socket and a fresh hello", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const firstSocket = /watchdog (\S+)/.exec(textOf(first))?.[1];
  const tokenBefore = fake.state.wsToken;
  const again = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...args, take: true },
  });
  assert.match(textOf(again), /connect по take — новый цикл входа/, textOf(again));
  assert.match(textOf(again), /hello получен/, "a fresh hello after re-entry");
  const hellos = bridge.notifications.filter(
    (n) => n.params?.logger === "iskron-channel" && n.params?.data?.frame?.type === "hello",
  );
  assert.equal(hellos.length, 2, "the second entry brought its own hello, not the ring's old one");
  assert.notEqual(fake.state.wsToken, tokenBefore, "the surface rotated the socket on connect");
  assert.equal(
    /watchdog (\S+)/.exec(textOf(again))?.[1],
    firstSocket,
    "the local key is the same place",
  );
});

// On the real surface the 4001 close reaches the socket before the HTTP answer
// to revoke does; read as a dead token, it sent obedient agents straight back
// into connect+register on the seat they had just closed (seen live in
// OpenCode and Codex). The bridge knows it is revoking its own seat before it
// asks, and the early close is then a quiet release.
test("a 4001 that arrives before the revoke answer is still a quiet self-revoke, not a dead token", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await fake.control({ revokeReplyDelayMs: 600 });
  const revoked = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "revoke", realm: "nks-dev", karta: 931, standing: "proba" },
  });
  assert.match(textOf(revoked), /закрыт — место «proba»/, textOf(revoked));
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(
    !bridge.notifications.some((n) => n.params?.data?.kind === "dead"),
    `an early 4001 on one's own revoke must not be announced as a dead token:\n${bridge.stderr}`,
  );
  assert.match(bridge.stderr, /revoked by this session — released quietly/, bridge.stderr);
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(
    textOf(again),
    /connect и register/,
    "the seat is gone and forgotten: a fresh entry, no replay",
  );
});

// Своё close канала: 4001 приходит раньше ответа, как у revoke. Прочитанный
// мёртвым токеном, он звал connect по-русски и «отпускал сокет» по-английски —
// два смысла одного события (#6634). Слово одно на обоих языках, connect не зовёт.
for (const [lang, word] of [
  [
    "ru",
    /^канал закрыт своим close этой сессии — место отпущено, токен жив; встать снова — iskron_stand$/,
  ],
  [
    "en",
    /^the channel was closed by this session's own close — the seat is released, the token is alive; to stand again — iskron_stand$/,
  ],
])
  test(`one's own channel close is one word on the ${lang} surface: released quietly, no dead token, no call to connect`, async (t) => {
    const { fake, bridge } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: lang });
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await fake.control({ revokeReplyDelayMs: 600 });
    const closed = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { action: "close", realm: "nks-dev" },
    });
    assert.ok(!closed.result?.isError, textOf(closed));
    await new Promise((r) => setTimeout(r, 500));
    const kinds = bridge.notifications.map((n) => n.params?.data);
    assert.ok(
      !kinds.some((d) => d?.kind === "dead"),
      `one's own close must not be announced as a dead token:\n${bridge.stderr}`,
    );
    const released = kinds.find((d) => d?.kind === "released");
    assert.match(released?.text ?? "", word, JSON.stringify(kinds));
    assert.ok(
      !kinds.some((d) => /connect/.test(d?.text ?? "")),
      `nothing said after one's own close calls to connect:\n${JSON.stringify(kinds)}`,
    );
    const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!again.result?.isError, textOf(again));
    assert.equal(fake.state.counts.connect, 2, "the closed seat is forgotten: a fresh connect");
  });

// Ответ close пришёл раньше 4001: место отпускает ответ (absorbCloseReply), и
// позднее закрытие сокета уже никого не тревожит.
test("one's own close answered before its 4001 releases quietly by the answer, no dead token after", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await fake.control({ closeCodeDelayMs: 300 });
  const closed = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "close", realm: "nks-dev" },
  });
  assert.ok(!closed.result?.isError, textOf(closed));
  await new Promise((r) => setTimeout(r, 700));
  const kinds = bridge.notifications.map((n) => n.params?.data);
  assert.ok(!kinds.some((d) => d?.kind === "dead"), `no dead token:\n${bridge.stderr}`);
  assert.match(
    bridge.stderr,
    /channel closed by this session — released quietly, binding forgotten/,
    "the answer released the seat, not the 4001",
  );
  assert.match(
    kinds.find((d) => d?.kind === "released")?.text ?? "",
    /канал закрыт своим close/,
    JSON.stringify(kinds),
  );
});

// Своё close или revoke, упавшие сами (ответа нет), не оставляют пометки «своё в
// полёте»: иначе следующее настоящее снятие места отпускалось тихо словом «токен жив».
// Чужой 4001 — стоп владельца (#7439): слово стопа, не «зови connect».
for (const action of ["close", "revoke"])
  test(`a failed own ${action} leaves no mark: a later real 4001 is the owner's stop`, async (t) => {
    const { fake, bridge } = await ready(t);
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await fake.control({ mcpDrop: 5, mcpDropAction: `iskron_channel:${action}` });
    const failed = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { action, realm: "nks-dev", karta: 931, standing: "proba" },
    });
    assert.ok(failed.result?.isError || failed.error, JSON.stringify(failed));
    await fake.control({ mcpDrop: 0, ws_close: 4001 });
    await new Promise((r) => setTimeout(r, 600));
    const stop = bridge.notifications.map((n) => n.params?.data).find((d) => d?.kind === "stopped");
    assert.match(
      stop?.text ?? "",
      /proba снято .* ты остановлен/,
      `the stop is announced:\n${bridge.stderr}`,
    );
    assert.doesNotMatch(stop?.text ?? "", /connect/, "a stop never calls connect");
  });

test("revoking one's own standing through the bridge is quiet: no dead-token alarm, no re-registration", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  const revoked = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "revoke", realm: "nks-dev", karta: 931, standing: "proba" },
  });
  assert.match(textOf(revoked), /закрыт — место «proba»/, textOf(revoked));
  await new Promise((r) => setTimeout(r, 800));
  assert.ok(
    !bridge.notifications.some((n) => n.params?.data?.kind === "dead"),
    `a self-revoke must not be announced as a dead token:\n${JSON.stringify(bridge.notifications.map((n) => n.params?.data?.kind))}`,
  );
  assert.match(bridge.stderr, /revoked by this session — released quietly/, bridge.stderr);
  const send = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      action: "send",
      realm: "nks-dev",
      karta: 3505,
      standing: "@tester:thread-k2",
      text: "x",
    },
  });
  assert.match(
    textOf(send),
    /не зарегистрирована/,
    "the forgotten binding is not replayed onto a revoked seat",
  );
  assert.equal((await fake.control({})).counts.register_standing, 1, "no re-register after revoke");
});

// Both phrasings are the server's: 0.43 said «не держит канала», the surface
// of 2026-09-19 (observed on mcp.iskron.ru, an empty graph) says «нигде не стоит».
for (const phrase of [
  'Ни одна роль этого графа не держит канала. Открой его: iskron_channel(action="connect", karta=…).',
  'Ни одна роль этого графа нигде не стоит. Открой место: iskron_channel(action="mint", karta="#N").',
])
  test(`iskron_stand takes the first place in an empty graph: «${phrase.slice(26, 48)}» is a recognized board`, async (t) => {
    const { fake, bridge } = await ready(t);
    await fake.control({ boardText: phrase });
    const reply = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "proba" },
    });
    assert.ok(!reply.result?.isError, textOf(reply));
    assert.match(textOf(reply), /connect и register/, textOf(reply));
    assert.equal(
      (await fake.control({})).counts.connect,
      1,
      "the first agent in a fresh graph can stand",
    );
  });

test("iskron_stand: a header count that does not match the parsed lines blocks a blind connect, but not when the own place is visible or take=true", async (t) => {
  const { fake, bridge } = await ready(t);
  const line = (name) =>
    `  #931 👨‍💻 Роль 能 · @tester:${name} — живой · простой 6h · слушает · сокет был сейчас · открыл @tester\n     📥 http://x/api/channel/in/${name}`;
  await fake.control({ boardText: `Каналы (2):\n${line("other")}\n  ??? строка иной формы` });
  const blind = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.equal(blind.result?.isError, true, textOf(blind));
  assert.match(textOf(blind), /своего места среди разобранных нет/, textOf(blind));
  assert.equal((await fake.control({})).counts.connect, 0);
  const forced = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", take: true },
  });
  assert.ok(!forced.result?.isError, textOf(forced));
  assert.equal((await fake.control({})).counts.connect, 1, "take=true is the doer's word to go on");
});

// The listener block names the doer's own harness — one line, not three: an
// agent in pi launched the Claude Code watchdog from a block that offered all
// of them (#5047). The bridge knows the harness from clientInfo.name.
// agy (#11439): its MCP notifications do not wake a sleeping session, so the
// block names the harness and its one recipe. Its handshake name is not
// observed — both spellings are taken, and a name not known yet still gets the
// recipe on the line that offers every recipe.
const AGY_LINE =
  /Слушать: в Antigravity CLI \(agy\) уведомления MCP спящую сессию не будят — .*run_command \(WaitMsBeforeAsync=500, IsDaemon=false, NotificationTimeoutSeconds большой или пустой\): node "[^"]+" watchdog-exit proba--931--_nks_nks-dev .*--lang ru \(выходит нулём при сообщениях.*\); перевзводи сразу после каждого выхода.*прочти их все\./;
for (const [client, expect, forbid] of [
  ["claude-code", /Слушать: под Monitor.*без Monitor — фоновой задачей/, /watchdog-codex/],
  ["codex-probe", /Слушать: в Codex внутри одной длинной команды.*без двери app-server/, /Monitor/],
  ["pi-iskron", /Слушает расширение pi само — сторож не нужен/, /watchdog/],
  ["opencode-iskron", /Слушает плагин OpenCode само — сторож не нужен/, /watchdog/],
  ["antigravity", AGY_LINE, /Monitor|watchdog-codex/],
  ["agy-cli", AGY_LINE, /Monitor|watchdog-codex/],
  [
    "stand-probe",
    /Слушать: под Monitor.*watchdog-exit.*watchdog-codex.*в Antigravity CLI \(agy\).*перевзводи сразу после каждого выхода.*прочти их все\./s,
    /никогда/,
  ],
]) {
  test(`the listener block speaks to its harness: ${client}`, async (t) => {
    const { bridge } = await ready(t, { ...INIT, clientInfo: { name: client, version: "0" } });
    const reply = await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "proba" },
    });
    const text = textOf(reply);
    assert.ok(!reply.result?.isError, text);
    assert.match(text, expect, text);
    assert.ok(!forbid.test(text), `a foreign harness's command must not be offered:\n${text}`);
  });
}

// ── a place in each graph on one channel (graph nks-dev: #5838, answering #5837) ──

// One session through one bridge stands in every graph it works in: a channel
// holds places in several graphs (register on it in another graph adds a place),
// a write is signed by the place of its own graph, a frame names its place by
// to_standing_id. Each case below stands up its own bridge, so each can fail alone.
const waitUntil = async (check, what, ms = 8000) => {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** A bridge standing in graph A, then in graph B; returns what the cases read. */
async function twoGraphs(t, A, B, init = INIT, beforeB = async () => {}, env = {}) {
  const { fake, dir, bridge } = await ready(t, init, env);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const a = await stand(A);
  assert.ok(!a.result?.isError, textOf(a));
  await beforeB(fake);
  const b = await stand(B);
  assert.ok(!b.result?.isError, `the second graph's place must stand beside:\n${textOf(b)}`);
  // The key the listener block names (pi's block names none — the same form, computed). The
  // seat's graph is @owner/slug, rN and a slug alone in the graph list resolved (#8677).
  const canonOf = (r) => {
    if (r.startsWith("@")) return r;
    const hit = fake.state.realms.filter((x) => x.short === r || x.canon.endsWith(`/${r}`));
    return hit.length === 1 ? hit[0].canon : r;
  };
  const keyOfPlace = (p) =>
    `${p.name}--${p.karta}--${canonOf(p.realm)}`.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120);
  const keyA = keyOfPlace(A);
  const keyB = keyOfPlace(B);
  // The platform's id of each place — what frames carry in to_standing_id.
  const idOf = (canon, name) =>
    [...fake.state.channels.values()].map((c) => c.places.get(canon)).find((p) => p?.name === name)
      ?.standing_id;
  const watch = (key) => {
    const proc = spawn(NODE, [FILE, "watchdog", key, "--auth-dir", dir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const w = { proc, out: "", err: "" };
    proc.stdout.on("data", (c) => (w.out += c));
    proc.stderr.on("data", (c) => (w.err += c));
    t.after(() => proc.kill("SIGKILL"));
    return w;
  };
  const write = async (realm, n) =>
    textOf(
      await bridge.call("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm, name: n, given_as: "ding" },
      }),
    );
  return { fake, dir, bridge, stand, a, b, keyA, keyB, idOf, watch, write };
}

/** A frame in the shape observed on the live server (bridge 6.11.0). */
const liveFrame = (id, canon, name, karta, standingId, body, more = {}) => ({
  type: "message",
  id,
  received_at: new Date().toISOString(),
  stale: false,
  content_type: "text/plain",
  body_chars: body.length,
  to_standing_id: standingId,
  to_standing: `@tester:${name}`,
  realm: canon,
  karta_seq: karta,
  body,
  ...more,
});

const NKS = "@nks/nks-dev";
const DRUGOY = "@nks/drugoy";

test("two graphs: the second place stands beside the first on the same channel — one socket, both listening, no second connect", async (t) => {
  const { fake, b, keyA, keyB } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  assert.match(textOf(b), /встаёт рядом на канале/, textOf(b));
  assert.ok(textOf(b).includes(`watchdog ${keyB}`), `B's block names B's key:\n${textOf(b)}`);
  // The place id comes from the register reply's prose («🪪 id этого места»).
  assert.doesNotMatch(
    textOf(b),
    /id места не назвал/,
    `the register id was not parsed:\n${textOf(b)}`,
  );
  assert.ok(keyA !== keyB, `two places, two watchdog keys: ${keyA} / ${keyB}`);
  assert.equal(fake.state.counts.connect, 1, "the second place rides the same channel");
  // No reopen: the place id comes with register, the open socket carries the new place.
  assert.equal(fake.state.ws.size, 1, "one socket carries both places");
  assert.equal(fake.state.counts.ws_upgrades, 1, "the socket was never reopened");
  assert.equal(fake.state.channels.size, 1, "one channel");
  assert.ok(fake.state.places.get("931:proba")?.listening, "place A listens");
  assert.ok(fake.state.places.get("48:proba-b")?.listening, "place B listens");
});

// #7556 (api 0.124.0): a register refused 409 channel_already_stands_in_realm names the channel's
// seats in that graph (data.your_standings); the answer names the seat and the call to stand on it.
// Without the data the refusal is as before.
for (const withData of [true, false])
  test(`two graphs: register refused 409 channel_already_stands_in_realm ${withData ? "with your_standings — the move names the seat and its iskron_stand" : "without data — the refusal as is"}`, async (t) => {
    const { fake, bridge } = await ready(t);
    const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!(await stand({ realm: NKS, karta: 931, name: "proba" })).result?.isError);
    await fake.control({
      registerRefuseNext: [
        {
          text: "Rejected (409): channel_already_stands_in_realm",
          status: 409,
          rule: "channel_already_stands_in_realm",
          ...(withData ? { data: { your_standings: [{ id: "s-7", name: "proba-old" }] } } : {}),
        },
      ],
    });
    const b = await stand({ realm: DRUGOY, karta: 48, name: "proba-b" });
    assert.ok(b.result?.isError, textOf(b));
    assert.match(textOf(b), /^Отказано \(409\): канал этого моста уже стоит в графе/, textOf(b));
    // The api names no role (#5418): the move leaves karta open, not the refused call's 48.
    const move = `iskron_stand(realm="${DRUGOY}", karta, name="proba-old")`;
    if (withData) assert.ok(textOf(b).includes(move), `the move by the seat's name:\n${textOf(b)}`);
    else {
      assert.doesNotMatch(textOf(b), /proba-old/, textOf(b));
      assert.ok(textOf(b).includes("karta, name=<то имя>"), `the move by the board:\n${textOf(b)}`);
    }
  });

test("two graphs: the busy line of a place beside names it @handle:name, not its record key — the platform sends no new hello for it", async (t) => {
  const { fake, stand, keyB } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  const said = await stand({ realm: DRUGOY, status: "место рядом" });
  const text = textOf(said);
  assert.ok(!said.result?.isError, text);
  // The address is the bridge's derivation from the primary's handle — said so, not passed off as the hello's.
  assert.equal(
    text.split("\n")[0],
    "занятость @tester:proba-b (адрес выведен, hello его не называл): место рядом",
    text,
  );
  assert.ok(
    !text.split("\n")[0].includes(keyB),
    `the record key must not stand in for the place:\n${text}`,
  );
  assert.equal(fake.state.status, "место рядом");
});

// Before any hello the primary has no address to derive the handle from (#6630): the
// answer names the place and says its address is not there yet — not the record key.
test("two graphs: before any hello the busy line of a place beside names the place and says it has no address yet, not its record key", async (t) => {
  const { fake, bridge } = await ready(t);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  await fake.control({ ws_mute: true }); // the channel's socket opens, no hello comes
  const a = await stand({ realm: NKS, karta: 931, name: "proba" });
  assert.ok(!a.result?.isError, textOf(a));
  const b = await stand({ realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!b.result?.isError, `the second graph's place must stand beside:\n${textOf(b)}`);
  const said = await stand({ realm: DRUGOY, status: "до hello" });
  const text = textOf(said);
  assert.ok(!said.result?.isError, text);
  assert.ok(!text.split("\n")[0].includes("proba-b--48--"), `the record key stands in:\n${text}`);
  assert.equal(
    text.split("\n")[0],
    "занятость места «proba-b» (адреса места ещё нет — hello не пришёл): до hello",
    text,
  );
  // The socket reopens, the hello lists the places: the address is the platform's now.
  const known = new Set(fake.state.ws);
  await fake.control({ ws_close: 1011 });
  const deadline = Date.now() + 10_000;
  let after = "";
  while (!after.startsWith("занятость @tester:proba-b:")) {
    if (Date.now() > deadline) throw new Error(`no hello-named address:\n${after}`);
    await new Promise((r) => setTimeout(r, 200));
    if ([...fake.state.ws].some((s) => !known.has(s)))
      after = textOf(await stand({ realm: DRUGOY, status: "после hello" })).split("\n")[0];
  }
  assert.equal(after, "занятость @tester:proba-b: после hello");
});

test("two graphs: each write is signed by the place of its own graph, also after a session turnover", async (t) => {
  const { fake, write } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  assert.match(await write(NKS, "в A"), /автор: proba\)/);
  assert.match(await write(DRUGOY, "в B"), /автор: proba-b\)/);
  await fake.control({ kill_session: true });
  assert.match(await write(DRUGOY, "в B снова"), /автор: proba-b\)/);
  assert.match(await write(NKS, "в A снова"), /автор: proba\)/);
  assert.equal(fake.state.counts.unattributed, 0, "no write went out without its author");
});

test("two graphs under the SAME derived name: frames route by to_standing_id to their own watchdog; an unmatched frame goes to the first place with a word, never silently", async (t) => {
  const { fake, keyA, keyB, idOf, watch } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
  );
  const idA = idOf(NKS, "proba");
  const idB = idOf(DRUGOY, "proba");
  assert.ok(idA && idB && idA !== idB, "the fake gives each place its own id");
  const wa = watch(keyA);
  const wb = watch(keyB);
  await waitUntil(() => wa.out.includes("слушаю стояние"), "watchdog A to attach");
  await waitUntil(() => wb.out.includes("слушаю стояние"), "watchdog B to attach");
  const send = (f) => fake.control({ ws_send: JSON.stringify(f) });
  await send(liveFrame("a-1", NKS, "proba", 931, idA, "слово месту A"));
  await send(liveFrame("b-1", DRUGOY, "proba", 48, idB, "слово месту B"));
  // Only the id: the address and graph cannot decide it, the id does.
  await send({ type: "message", id: "b-2", to_standing_id: idB, body: "по одному id к B" });
  await send(
    liveFrame("x-1", "@nks/chuzhoy", "chuzhoe", 5, "00000000-0000-0000-0000-000000000000", "ничьё"),
  );
  await waitUntil(() => wa.out.includes("слово месту A"), "A's frame at watchdog A");
  await waitUntil(() => wb.out.includes("слово месту B"), "B's frame at watchdog B");
  await waitUntil(() => wb.out.includes("по одному id к B"), "the id-only frame at watchdog B");
  await waitUntil(() => wa.out.includes("не сопоставлен"), "the word about the unmatched frame");
  await pause(300);
  assert.ok(!wa.out.includes("слово месту B"), `B's frame leaked to A:\n${wa.out}`);
  assert.ok(!wa.out.includes("по одному id к B"), `B's id frame leaked to A:\n${wa.out}`);
  assert.ok(!wb.out.includes("слово месту A"), `A's frame leaked to B:\n${wb.out}`);
  assert.ok(!wb.out.includes("ничьё"), `the unmatched frame went to B:\n${wb.out}`);
});

test("r5 and the slug of ANOTHER graph are two graphs: two places, and frames in the canonical form reach the place stood as r5", async (t) => {
  const { fake, b, keyA, keyB, idOf, watch } = await twoGraphs(
    t,
    { realm: "r5", karta: 931, name: "proba" },
    { realm: "@nks/methodology", karta: 12, name: "proba" },
  );
  assert.match(textOf(b), /встаёт рядом на канале/, textOf(b));
  assert.equal(fake.state.counts.connect, 1);
  const wa = watch(keyA);
  const wb = watch(keyB);
  await waitUntil(() => wa.out.includes("слушаю стояние"), "watchdog A to attach");
  await waitUntil(() => wb.out.includes("слушаю стояние"), "watchdog B to attach");
  const idA = idOf(NKS, "proba");
  await fake.control({ ws_send: JSON.stringify(liveFrame("a-5", NKS, "proba", 931, idA, "в r5")) });
  await waitUntil(() => wa.out.includes("в r5"), "the frame for the r5 place at watchdog A");
  await pause(300);
  assert.ok(!wb.out.includes("в r5"), `the r5 frame leaked to the methodology place:\n${wb.out}`);
});

test("r5 and the slug of the SAME graph are one graph: another name there is refused (#5154), the same place is only registered", async (t) => {
  const { fake, bridge } = await ready(t);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const a = await stand({ realm: "r5", karta: 931, name: "proba" });
  assert.ok(!a.result?.isError, textOf(a));
  const other = await stand({ realm: NKS, karta: 931, name: "vtoraya" });
  assert.ok(other.result?.isError, `r5 and ${NKS} must be one graph:\n${textOf(other)}`);
  // The seat stood as r5 is keyed by its @owner/slug (#8677).
  assert.match(textOf(other), /уже ведёт место proba--931--_nks_nks-dev/, textOf(other));
  // The bare slug is resolved by the graph list (the live tool's text shape) — the same graph again.
  const bare = await stand({ realm: "nks-dev", karta: 931, name: "vtoraya" });
  assert.ok(bare.result?.isError, `nks-dev and r5 must be one graph:\n${textOf(bare)}`);
  assert.ok(fake.state.counts.realm_list >= 1, "the graph list was read");
  const same = await stand({ realm: NKS, karta: 931, name: "proba" });
  assert.ok(!same.result?.isError, textOf(same));
  assert.doesNotMatch(textOf(same), /встаёт рядом/, "the same graph never stands beside itself");
  assert.equal(fake.state.counts.connect, 1);
});

// #11439 follow-up: the second graph's «Слушать» line names its key — and that key's watchdog is
// the one that hears its frames, the id-less frame (graph and address only) too; A's hears none.
for (const [how, env] of [
  ["the full bridge", {}],
  [
    "through the machine's daemon",
    {
      ISKRON_BRIDGE_DAEMON: "1",
      ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
      ISKRON_BRIDGE_DAEMON_IDLE_MS: "300",
    },
  ],
])
  test(`two graphs (${how}): the listener the second place's answer names is the one its frames reach, also without to_standing_id`, async (t) => {
    const { fake, b, keyA, keyB, watch } = await twoGraphs(
      t,
      { realm: NKS, karta: 931, name: "proba" },
      { realm: DRUGOY, karta: 48, name: "proba-b" },
      INIT,
      async () => {},
      env,
    );
    assert.match(
      textOf(b),
      new RegExp(`Слушать: .*watchdog ${keyB.replace(/\./g, "\\.")}`),
      textOf(b),
    );
    const wa = watch(keyA);
    const wb = watch(keyB);
    await waitUntil(() => wa.out.includes("слушаю стояние"), "watchdog A to attach");
    await waitUntil(() => wb.out.includes("слушаю стояние"), "watchdog B to attach");
    const frame = liveFrame("b-9", DRUGOY, "proba-b", 48, "", "слово второму графу");
    delete frame.to_standing_id;
    await fake.control({ ws_send: JSON.stringify(frame) });
    await waitUntil(
      () => wb.out.includes("слово второму графу"),
      "B's frame at the named listener",
    );
    await pause(300);
    assert.ok(
      !wa.out.includes("слово второму графу"),
      `B's frame went to A's listener:\n${wa.out}`,
    );
  });

test("two graphs: within each graph the one-place rule still holds (#5154)", async (t) => {
  const { fake, stand, keyA, keyB } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  const otherA = await stand({ realm: NKS, karta: 931, name: "vtoraya" });
  assert.ok(otherA.result?.isError, textOf(otherA));
  assert.match(textOf(otherA), new RegExp(`уже ведёт место ${keyA}`), textOf(otherA));
  const otherB = await stand({ realm: DRUGOY, karta: 48, name: "tretya" });
  assert.ok(otherB.result?.isError, textOf(otherB));
  assert.match(textOf(otherB), new RegExp(`уже ведёт место ${keyB}`), textOf(otherB));
  assert.equal(fake.state.counts.connect, 1, "a refused place took nothing");
});

test("two graphs: the busy line is held per place — status in a graph carries that place's standing_id", async (t) => {
  const { fake, bridge, idOf } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
  );
  const status = (realm, text) =>
    bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm, action: "status", text },
    });
  const sb = await status(DRUGOY, "занят в B");
  assert.ok(!sb.result?.isError, textOf(sb));
  const sa = await status(NKS, "занят в A");
  assert.ok(!sa.result?.isError, textOf(sa));
  assert.equal(fake.state.placeStatus.get(idOf(DRUGOY, "proba")), "занят в B");
  assert.equal(fake.state.placeStatus.get(idOf(NKS, "proba")), "занят в A");
});

test("two graphs: revoking the first place is refused by the server while another graph's place stands on the channel, the refusal goes as the server said it and the bridge keeps both; revoking the second releases only it", async (t) => {
  const { fake, bridge, keyA, keyB, watch, write } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  const wa = watch(keyA);
  const wb = watch(keyB);
  await waitUntil(() => wb.out.includes("слушаю стояние"), "watchdog B to attach");
  const revoke = (realm, karta, standing) =>
    bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm, action: "revoke", karta, standing },
    });
  const first = await revoke(NKS, 931, "proba");
  assert.ok(first.result?.isError, textOf(first));
  assert.doesNotMatch(textOf(first), /\[iskron-bridge\]/, textOf(first));
  await pause(300);
  assert.equal(fake.state.counts.connect, 1, "the channel is untouched");
  assert.ok(fake.state.channels.size === 1, "the channel with both places stands");
  assert.equal(wa.proc.exitCode, null, "watchdog A stays attached");
  assert.equal(wb.proc.exitCode, null, "watchdog B stays attached");
  assert.match(await write(NKS, "A после отказа"), /автор: proba\)/);
  const second = await revoke(DRUGOY, 48, "proba-b");
  assert.ok(!second.result?.isError, textOf(second));
  await waitUntil(() => wb.proc.exitCode !== null, "watchdog B to lose its place");
  assert.equal(fake.state.channels.size, 1, "the channel survives the second place's revoke");
  assert.match(await write(NKS, "A после снятия B"), /автор: proba\)/);
  assert.equal(wa.proc.exitCode, null, "watchdog A stays attached");
});

// Сторож места рядом на своём revoke этого места и на своём close канала уходит
// словом моста одной строкой и кодом 0, без тревоги делателю (#6638).
const leftQuietly = async (w, word) => {
  await waitUntil(() => w.proc.exitCode !== null, "the watchdog to leave");
  await pause(200); // хвост вывода после выхода
  const all = w.out + w.err;
  assert.equal(w.proc.exitCode, 0, `one's own release is not a lost bridge:\n${all}`);
  assert.doesNotMatch(all, /ДЕЛАТЕЛЬ|DOER/, `no alarm:\n${all}`);
  assert.equal(all.split("\n").filter((l) => word.test(l)).length, 1, `one line:\n${all}`);
};
for (const action of ["revoke", "close"])
  test(`two graphs: the watchdog of the place beside leaves with exit 0 and one line on one's own ${action}`, async (t) => {
    const { bridge, keyA, keyB, watch } = await twoGraphs(
      t,
      { realm: NKS, karta: 931, name: "proba" },
      { realm: DRUGOY, karta: 48, name: "proba-b" },
    );
    const wa = watch(keyA);
    const wb = watch(keyB);
    await waitUntil(() => wa.out.includes("слушаю стояние"), "watchdog A to attach");
    await waitUntil(() => wb.out.includes("слушаю стояние"), "watchdog B to attach");
    const args =
      action === "revoke"
        ? { realm: DRUGOY, action, karta: 48, standing: "proba-b" }
        : { realm: NKS, action };
    const r = await bridge.call("tools/call", { name: "iskron_channel", arguments: args });
    assert.ok(!r.result?.isError, textOf(r));
    const word = action === "revoke" ? /снято своим revoke/ : /канал закрыт своим close/;
    await leftQuietly(wb, word);
    if (action === "close") await leftQuietly(wa, word);
    else assert.equal(wa.proc.exitCode, null, "watchdog A stays attached");
  });

// close с графом места рядом закрывает тот же канал со всеми местами — это своё
// close, не мёртвый токен (#6634).
test("two graphs: close named with the graph of the place beside is one's own close — quiet release, no dead token", async (t) => {
  const { fake, bridge } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  await fake.control({ revokeReplyDelayMs: 600 });
  const closed = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "close", realm: DRUGOY },
  });
  assert.ok(!closed.result?.isError, textOf(closed));
  await pause(500);
  const kinds = bridge.notifications.map((n) => n.params?.data);
  assert.ok(
    !kinds.some((d) => d?.kind === "dead"),
    `the beside graph's close must not be a dead token:\n${bridge.stderr}`,
  );
  assert.match(bridge.stderr, /channel closed by this session — released quietly/, bridge.stderr);
});

test("two graphs: the stale batch and the wake batch are per place — each carries only its own frames and marks its own .seen", async (t) => {
  const { fake, dir, bridge, keyB, idOf } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
    { ...INIT, clientInfo: { name: "pi-iskron", version: "0" } },
  );
  const idA = idOf(NKS, "proba");
  const idB = idOf(DRUGOY, "proba");
  const send = (f) => fake.control({ ws_send: JSON.stringify(f) });
  const inB = (id) => frameKey(id, { realm: "r7" }); // the delivery's address in B's graph (#15406)
  // Stale: one frame for each place.
  await send(liveFrame("sa-1", NKS, "proba", 931, idA, "лежалое A", { stale: true }));
  await send(liveFrame("sb-1", DRUGOY, "proba", 48, idB, "лежалое B", { stale: true }));
  const events = (kind) =>
    bridge.notifications.map((n) => n.params?.data).filter((d) => d?.kind === kind);
  await waitUntil(() => events("stale").length >= 2, "a stale batch per place");
  const staleB = events("stale").find((d) => d.key === keyB);
  const staleA = events("stale").find((d) => !d.key);
  assert.deepEqual(
    staleB?.frames?.map((f) => f.id),
    [inB("sb-1")],
    JSON.stringify(events("stale")),
  );
  assert.deepEqual(
    staleA?.frames?.map((f) => f.id),
    [frameKey("sa-1")],
    JSON.stringify(events("stale")),
  );
  // Wake: a platform frame opens A's batch; B's frame beside it is not swallowed.
  await send(
    liveFrame("wa-1", NKS, "proba", 931, idA, "побудка A", { provenance: { via: "platform" } }),
  );
  await send(liveFrame("wb-1", DRUGOY, "proba", 48, idB, "слово B"));
  await waitUntil(() => events("backlog").length >= 1, "A's wake batch");
  const batch = events("backlog")[0];
  assert.deepEqual(
    batch.frames.map((f) => f.id),
    [frameKey("wa-1")],
    JSON.stringify(batch),
  );
  assert.ok(!batch.key, "the batch is A's");
  const lone = events("frame").find((d) => d.frame?.id === inB("wb-1"));
  assert.equal(lone?.key, keyB, "B's frame rides alone, under B's key");
  // A case frame names B by its address (#15404): it is B's, in B's graph, whatever the fixture's.
  const { to: _to, realm: _realm, ...caseB } = progress(901);
  delete caseB.room.realm;
  Object.assign(caseB, { id: "case-b", to_standing_id: idB, stale: true });
  await send(caseB);
  const withCase = () => events("stale").find((d) => d.frames?.some((f) => f.id === inB("case-b")));
  await waitUntil(withCase, "the beside seat's case frame");
  assert.equal(withCase().key, keyB, "the case frame came by B's door");
  const routed = withCase().frames.find((f) => f.id === inB("case-b"));
  assert.equal(routed.realm, "r7", "the frame's graph is the routed seat's");
  assert.equal(routed.room.realm, "r7", "its case is that graph's too");
  // Each place's .seen holds its own frames only.
  const standings = join(dir, "standings");
  const seenWith = (id) =>
    readdirSync(standings).filter(
      (f) =>
        f.endsWith(".seen") && readFileSync(join(standings, f), "utf8").split("\n").includes(id),
    );
  const [ofA, ofB] = [frameKey("wa-1"), inB("wb-1")];
  await waitUntil(() => seenWith(ofA).length && seenWith(ofB).length, "both marked delivered");
  assert.notDeepEqual(seenWith(ofA), seenWith(ofB), "the two places share one .seen");
});

test("a graph name the bridge cannot resolve is refused aloud — stand, bare register and leave ask for @owner/slug and name the held places; the list is re-read on each miss", async (t) => {
  const { fake, bridge } = await ready(t);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const channel = (args) => bridge.call("tools/call", { name: "iskron_channel", arguments: args });
  const a = await stand({ realm: NKS, karta: 931, name: "proba" });
  assert.ok(!a.result?.isError, textOf(a));
  const connects = fake.state.counts.connect;
  const registers = fake.state.counts.register_standing;
  const refusedWith = (r, what) => {
    assert.ok(r.result?.isError, `${what} must be refused:\n${textOf(r)}`);
    assert.match(textOf(r), /не разрешил в полный адрес/, what);
    assert.match(textOf(r), /полным адресом графа из iskron_realm/, what);
    assert.doesNotMatch(textOf(r), /@owner/, what);
    assert.ok(textOf(r).includes(NKS), `${what} names the held place's graph:\n${textOf(r)}`);
  };
  refusedWith(await stand({ realm: "r99", karta: 931, name: "vtoraya" }), "iskron_stand in r99");
  const listsAfterFirst = fake.state.counts.realm_list;
  refusedWith(
    await channel({ realm: "r99", action: "register", karta: 931, name: "proba" }),
    "a bare register in r99",
  );
  assert.ok(fake.state.counts.realm_list > listsAfterFirst, "a miss re-reads the graph list");
  refusedWith(await channel({ realm: "r99", action: "leave" }), "leave in r99");
  assert.equal(fake.state.counts.connect, connects, "nothing was connected");
  assert.equal(fake.state.counts.register_standing, registers, "nothing was registered");
});

test("status in a graph whose place id is unknown is refused while the bridge holds two places; with one place a line without id still lands", async (t) => {
  const { fake, bridge, idOf } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
    INIT,
    (f) => f.control({ registerNoId: true }),
  );
  const status = (realm, text) =>
    bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm, action: "status", text },
    });
  const sb = await status(DRUGOY, "занят в B");
  assert.ok(sb.result?.isError, `no id, two places — must refuse:\n${textOf(sb)}`);
  assert.match(textOf(sb), /легла бы на все места канала/, textOf(sb));
  assert.equal(fake.state.placeStatus.size, 0, "no line landed anywhere");
  const sa = await status(NKS, "занят в A");
  assert.ok(!sa.result?.isError, textOf(sa));
  assert.equal(fake.state.placeStatus.get(idOf(NKS, "proba")), "занят в A");
  assert.equal(fake.state.placeStatus.get(idOf(DRUGOY, "proba")), undefined, "B untouched");
  // One place, id unknown: the line lands as before.
  const one = await ready(t);
  await one.fake.control({ registerNoId: true });
  const s1 = await one.bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: NKS, karta: 931, name: "odin", status: "один" },
  });
  assert.match(textOf(s1), /занятость @\S+: один/, textOf(s1));
});

// Хука инбокса роли мост не взводит и не читает (решение владельца, граф nks-dev:
// #6973, дело №348): событие роли, разосланное хуком каждому живому месту роли,
// топило места в чужом. Очередь роли — ориентацией; кадр — адресату и делу.
test("iskron_stand arms no role inbox hook on the karta: no add_webhook, no list_webhooks — on connect, on register, beside in another graph, in English", async (t) => {
  const { fake, a, b, bridge } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
  );
  const again = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: NKS, karta: 931, name: "proba" },
  });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(
    fake.state.counts.webhooks_added,
    0,
    "iskron_stand must not call add_webhook on the karta",
  );
  for (const r of [a, b, again])
    assert.doesNotMatch(textOf(r), /[Хх]ук инбокса|inbox hook/, textOf(r));
  const { fake: en, bridge: enBridge } = await ready(t, INIT, { ISKRON_BRIDGE_LANG: "en" });
  await en.control({ english: true });
  const e = await enBridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!e.result?.isError, textOf(e));
  assert.doesNotMatch(textOf(e), /inbox hook/i, textOf(e));
  for (const f of [fake, en]) {
    assert.deepEqual(
      f.state.calls.filter((c) => c.name === "iskron_admin" && /webhook/.test(c.arguments.action)),
      [],
      "no role webhook is added, inspected, updated or removed",
    );
    assert.deepEqual(f.state.webhookCalls, [], "the bridge touches no role hook");
    assert.equal(f.state.counts.webhooks_added, 0);
    assert.equal(f.state.counts.webhooks_listed, 0);
  }
});

// mcp 0.111.0 (#6819): the server says list_changed in the SSE of whatever request
// comes next — here the bridge's own calls under iskron_stand. The harness hears
// it all the same, and once: its next call, still marked, adds nothing.
const listChanged = (b) =>
  b.notifications.filter((n) => n.method === "notifications/tools/list_changed").length;

test("list_changed in the SSE of the bridge's own calls under iskron_stand reaches the harness once", async (t) => {
  const { fake, bridge } = await ready(t);
  await bridge.call("tools/list");
  await fake.control({ richTools: true, list_changed: true });
  const s = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!s.result?.isError, textOf(s));
  assert.ok(fake.state.listChangedSent.length > 0, "the server said it to the bridge's own calls");
  assert.equal(listChanged(bridge), 1, `the harness heard it:\n${bridge.stderr}`);
  const toolNotices = () => fake.state.listChangedSent.filter((m) => m === "tools/call").length;
  const told = toolNotices();
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "list" },
  });
  assert.equal(toolNotices(), told + 1, "the server says it again on the next tool call");
  assert.equal(listChanged(bridge), 1, "one change, one word");
});

test("two graphs: leave names every place it leaves — the socket is shared", async (t) => {
  const { bridge, keyA, keyB } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba" },
  );
  const left = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: NKS, action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  assert.ok(textOf(left).includes(keyA) && textOf(left).includes(keyB), textOf(left));
});

// A subagent's own bridge (#6002, the architect's conditions in #6001): Claude
// Code starts the MCP server of an agent file per subagent run, and that bridge
// — started with --satellite or ISKRON_BRIDGE_SATELLITE=1 — takes only a
// satellite place beside the caller's: `<caller>.sub-<N>`, first N free on the
// board, the caller's role, no role-inbox hook, a short channel ttl, no hold
// record; when the run ends (stdin closes) it leaves the place.
const CALLER = "host.repo.opus-5";
const SAT_ARGS = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
const holdFiles = (dir) => {
  try {
    return readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
  } catch {
    return [];
  }
};
const until = async (check, what) => {
  for (const end = Date.now() + 10_000; !check();) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
async function withCaller(t) {
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
  return fake;
}
async function satelliteBridge(t, fake, { dir, args = [], env = {} } = {}) {
  const home = dir ?? mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const b = startBridge(fake.mcpUrl, home, process.cwd(), env, ["--satellite", ...args]);
  t.after(() => b.stop());
  assert.ok((await b.call("initialize", INIT)).result);
  return b;
}
const standAs = (b, args) => b.call("tools/call", { name: "iskron_stand", arguments: args });

for (const own of [false, true])
  test(`spawned_for satellite: the parent's environment pair is never the satellite's basis (own explicit: ${own})`, async (t) => {
    const fake = await withCaller(t);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const parent = { ...SPAWN, invite: 8 };
    const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
    const b = startBridge(
      fake.mcpUrl,
      home,
      process.cwd(),
      { ISKRON_SPAWNED_FOR: launchEnv(parent) },
      ["--satellite"],
    );
    t.after(() => b.stop());
    assert.ok((await b.call("initialize", ASKS_FIELDS)).result);
    const r = await standAs(b, { ...SAT_ARGS, ...(own ? { spawned_for: SPAWN } : {}) });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
    assert.equal(placeOf(r), `${CALLER}.sub-1`, textOf(r));
    const regs = sentToChannel(fake).filter((a) => a.action === "register");
    assert.ok(regs.length, JSON.stringify(sentToChannel(fake)));
    for (const reg of regs) assert.deepEqual(reg.spawned_for, own ? SPAWN : undefined);
  });

test("satellite: a subagent's bridge stands as <caller>.sub-1 in the caller's role with a short ttl and no inbox hook; the next run takes .sub-2", async (t) => {
  const fake = await withCaller(t);
  const hooks = fake.state.counts.webhooks_added;
  const one = await satelliteBridge(t, fake);
  const r1 = await standAs(one, SAT_ARGS);
  assert.ok(!r1.result?.isError, `${textOf(r1)}\n${one.stderr}`);
  assert.equal(placeOf(r1), `${CALLER}.sub-1`, textOf(r1));
  assert.match(textOf(r1), /роль #931/, textOf(r1));
  const connect = fake.state.placeArgs.find(
    (x) => x.action === "connect" && x.name === `${CALLER}.sub-1`,
  );
  assert.ok(connect, JSON.stringify(fake.state.placeArgs));
  assert.equal(connect.ttl_seconds, 300, "a short channel ttl: invitations do not outlive the run");
  assert.equal(connect.attrs?.satellite_of, `@tester:${CALLER}`, "the board names the caller");
  assert.doesNotMatch(textOf(r1), /watchdog/, "a satellite is told no watchdog command");
  // The same run standing again comes back to its place, no new connect.
  const connects = fake.state.counts.connect;
  const again = await standAs(one, SAT_ARGS);
  assert.equal(placeOf(again), `${CALLER}.sub-1`, textOf(again));
  assert.equal(fake.state.counts.connect, connects, "the same run's place, not .sub-2");
  assert.match(
    textOf(again),
    /параллельный прогон с той же записью моста/,
    "a shared run is named",
  );
  assert.match(one.stderr, /мост уже держит/, "and warned on stderr");
  // Another run while sub-1 is on the board.
  const two = await satelliteBridge(t, fake);
  const r2 = await standAs(two, SAT_ARGS);
  assert.ok(!r2.result?.isError, `${textOf(r2)}\n${two.stderr}`);
  assert.equal(placeOf(r2), `${CALLER}.sub-2`, textOf(r2));
  assert.equal(fake.state.counts.webhooks_added, hooks, "no role-inbox hook for a satellite");
});

// Exit from a case by outcome (#6573): a subagent's run ends its errand, so the
// satellite bridge leaves the cases the run joined, at the run's end, before the
// place goes — not left to lapse by the place's term. A case the run already left
// is not left twice; the session's bridge (not a satellite) leaves nothing.
const caseCalls = (fake, action) =>
  fake.state.calls
    .filter((c) => c.name === "iskron_case" && c.arguments.action === action)
    .map((c) => c.arguments.room);
const caseAs = (b, action, room) =>
  b.call("tools/call", {
    name: "iskron_case",
    arguments: { realm: "@nks/nks-dev", action, room },
  });

test("satellite: iskron_room is not a case join or leave", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const legacy = (action, room) =>
    sat.call("tools/call", {
      name: "iskron_room",
      arguments: { realm: "@nks/nks-dev", action, room },
    });
  await legacy("join", "№101");
  await caseAs(sat, "join", "№102");
  await legacy("leave", "№102");
  await caseAs(sat, "join", "№103");
  await caseAs(sat, "leave", "№103");
  await sat.stop();
  assert.deepEqual(
    caseCalls(fake, "leave").sort(),
    ["№102", "№103"],
    "only iskron_case changes the run's joined cases, even if the server accepts iskron_room",
  );
});

test("satellite: at the run's end the bridge leaves the cases the run joined, once each; a session's bridge leaves none", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  for (const room of ["№102", "№7", "№8"]) await caseAs(sat, "join", room);
  await caseAs(sat, "leave", "№8");
  await sat.stop();
  assert.deepEqual(
    caseCalls(fake, "leave").sort(),
    ["№102", "№7", "№8"],
    `the run's joined cases left at its end, №8 not twice:\n${sat.stderr}`,
  );

  const plain = await startFakeNks({ pat: PAT });
  t.after(() => plain.stop());
  const own = startBridge(plain.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-own-")));
  t.after(() => own.stop());
  assert.ok((await own.call("initialize", INIT)).result);
  await caseAs(own, "join", "№102");
  await own.stop();
  assert.deepEqual(caseCalls(plain, "leave"), [], "the session's place outlives the session");
});

// One case named three ways — «#102» in r5 by the launch line, «102» and «№102»
// in @nks/nks-dev by the agent: one case, left by the run, never left again.
test("satellite: a case the run joined as #102 in r5 and left as №102 in @nks/nks-dev is not left again at the run's end", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const caseIn = (realm, action, room) =>
    sat.call("tools/call", { name: "iskron_case", arguments: { realm, action, room } });
  await caseIn("r5", "join", "#102");
  await caseIn("@nks/nks-dev", "leave", "№102");
  await caseIn("@nks/nks-dev", "join", "103");
  await caseIn("r5", "leave", "#103");
  await sat.stop();
  assert.deepEqual(
    caseCalls(fake, "leave"),
    ["№102", "#103"],
    `left by the run, not again at its end:\n${sat.stderr}`,
  );
});

// The end of a subagent closes its place (#6550 rule 4, #6593): the socket going
// does not take the place off the board — only revoke or the channel's term do.
// So the satellite revokes its own .sub-N at the run's end; the caller's place
// stays, and a session's bridge revokes nothing.
const revokes = (fake) =>
  fake.state.calls
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "revoke")
    .map((c) => c.arguments.standing);
/** The end events the fake took by a socket's token (#11362), in order. */
const endEvents = (fake) => fake.state.endEvents.map((e) => e.event);

test("satellite: at the run's end the bridge reports its end by its socket's token — the .sub-N leaves the board at once, the caller's stays", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  assert.ok(fake.state.places.has(`931:${CALLER}.sub-1`), "the satellite stood");
  await caseAs(sat, "join", "№102");
  await sat.stop();
  assert.deepEqual(endEvents(fake), ["subagent_ended"], `its end reported:\n${sat.stderr}`);
  assert.deepEqual(revokes(fake), [], "no revoke by name");
  assert.ok(!fake.state.places.has(`931:${CALLER}.sub-1`), "off the board at once, not by term");
  assert.ok(fake.state.places.has(`931:${CALLER}`), "the caller's place is not touched");
  assert.deepEqual(caseCalls(fake, "leave"), ["№102"], "cases are left before the place goes");

  const plain = await withCaller(t);
  const own = startBridge(plain.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-own-")));
  t.after(() => own.stop());
  assert.ok((await own.call("initialize", INIT)).result);
  const stood = await standAs(own, { realm: "nks-dev", karta: 931, name: "plain" });
  assert.ok(!stood.result?.isError, `${textOf(stood)}\n${own.stderr}`);
  await own.stop();
  assert.deepEqual(revokes(plain), [], "the session's place outlives the session");
  assert.deepEqual(endEvents(plain), [], "no end reported for the session's place");
});

// Claude Code ends a subagent's bridge with SIGINT, not by closing stdin: the
// run's end is the same — cases left, place revoked — while a session's bridge
// keeps its quick Ctrl-C and leaves nothing.
test("satellite: SIGINT ends the run like stdin-close — cases left, .sub-N's end reported; a session's bridge leaves none", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await caseAs(sat, "join", "№102");
  const exited = new Promise((r) => sat.proc.once("exit", (code) => r(code)));
  sat.proc.kill("SIGINT");
  assert.equal(await exited, 0, sat.stderr);
  assert.deepEqual(caseCalls(fake, "leave"), ["№102"], `the case left on SIGINT:\n${sat.stderr}`);
  assert.deepEqual(
    endEvents(fake),
    ["subagent_ended"],
    `its end reported on SIGINT:\n${sat.stderr}`,
  );
  assert.ok(!fake.state.places.has(`931:${CALLER}.sub-1`), "the .sub-N off the board");

  const plain = await withCaller(t);
  const own = startBridge(plain.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-own-")));
  t.after(() => own.stop());
  assert.ok((await own.call("initialize", INIT)).result);
  const stood = await standAs(own, { realm: "nks-dev", karta: 931, name: "plain" });
  assert.ok(!stood.result?.isError, `${textOf(stood)}\n${own.stderr}`);
  await caseAs(own, "join", "№102");
  const ownExit = new Promise((r) => own.proc.once("exit", (code) => r(code)));
  own.proc.kill("SIGINT");
  assert.equal(await ownExit, 0, own.stderr);
  assert.deepEqual(caseCalls(plain, "leave"), [], "the session's place outlives Ctrl-C");
  assert.deepEqual(revokes(plain), [], "the session's place outlives Ctrl-C");
  assert.deepEqual(endEvents(plain), [], "the session's place outlives Ctrl-C");
});

// A plugin reload is not the end of a subagent (#6625, #6550 rule 3): the OpenCode
// plugin pauses its satellite with `iskron/suspend` before stopping it — the place,
// its cases and its busy line stay, a hold record keeps the socket and the cases;
// the next satellite bridge takes the place back by key and leaves the cases at
// its own end, then revokes the place.

// #7599: the answer names what it revoked too — the launcher's revoke then is not sent; a revoked
// seat goes by its graph (canonical), role and name (№664).
const SAT_SEAT = { realm: "@nks/nks-dev", karta: "931", name: `${CALLER}.sub-1` };
/** The end's answer without the seat ids it covered (a child_ended names the child by them). */
const noIds = (r) => {
  assert.ok(Array.isArray(r?.ids), `the end names its seats' ids: ${JSON.stringify(r)}`);
  const { ids: _ids, ...rest } = r;
  return rest;
};
test("satellite: iskron/end names the places its end ended and those it could not; a dropped usage snapshot does not stop the end", async (t) => {
  const fake = await withCaller(t);
  const { bridge: sat } = await usageBridge(t, { fake, gap: "600000", args: ["--satellite"] });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  assert.equal((await sat.call("iskron/usage", SPEND)).result?.pushed, true);
  await sat.call("iskron/usage", { ...SPEND, tokens: 7777 });
  await fake.control({ mcpDrop: 2, mcpDropAction: "iskron_channel:register" });
  const ok = (await sat.call("iskron/end", {})).result;
  assert.deepEqual(
    noIds(ok),
    { ended: true, failed: [], revoked: [SAT_SEAT], probably: [] },
    `${JSON.stringify(ok)}\n${sat.stderr}`,
  );
  assert.deepEqual(endEvents(fake), ["subagent_ended"], "the end ran past the failed snapshot");

  const fake2 = await withCaller(t);
  const sat2 = await satelliteBridge(t, fake2);
  assert.ok(!(await standAs(sat2, SAT_ARGS)).result?.isError, sat2.stderr);
  fake2.state.endEvent = "drop"; // the end event goes unanswered
  const bad = (await sat2.call("iskron/end", {})).result;
  // The seat left is named as a revoke by hand needs it — graph, role and its id (#11232).
  const { seats, ...rest } = noIds(bad);
  assert.deepEqual(
    rest,
    { ended: true, failed: [`${CALLER}.sub-1`], revoked: [], probably: [] },
    sat2.stderr,
  );
  assert.deepEqual(
    seats?.map(({ id, ...k }) => ({ ...k, id: typeof id })),
    [{ realm: "@nks/nks-dev", karta: "931", name: `${CALLER}.sub-1`, id: "string" }],
    JSON.stringify(bad),
  );
  await sat2.stop();
  assert.deepEqual(revokes(fake2), [], "no revoke by name");
  assert.doesNotMatch(sat.stderr + sat2.stderr, /unhandled rejection/);
});

// #11271: Claude Code runs the next run of the same role file in the same satellite process. The
// first run's end closed its place, but the revoke went unanswered: the place still hangs on the
// board until the channel's term. The next run stands anew (the next free .sub-N), not on the
// closed place, and its own end revokes its own; a parallel run while the first lives shares it.
test("satellite: a run after an end that went unanswered stands anew, not on the closed place; a parallel run still shares the live one", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const held = () => (sat.stderr.match(/мост уже держит/g) ?? []).length;
  const r1 = await standAs(sat, SAT_ARGS);
  assert.equal(placeOf(r1), `${CALLER}.sub-1`, `${textOf(r1)}\n${sat.stderr}`);
  const par = await standAs(sat, SAT_ARGS);
  assert.equal(placeOf(par), `${CALLER}.sub-1`, "a parallel run shares the live place");
  assert.equal(held(), 1, sat.stderr);
  fake.state.endEvent = "drop"; // the end event goes unanswered
  const end = (await sat.call("iskron/end", {})).result;
  assert.deepEqual(end?.failed, [`${CALLER}.sub-1`], `${JSON.stringify(end)}\n${sat.stderr}`);
  fake.state.endEvent = true;
  const connects = fake.state.counts.connect;
  const r2 = await standAs(sat, SAT_ARGS);
  assert.ok(!r2.result?.isError, `${textOf(r2)}\n${sat.stderr}`);
  assert.equal(placeOf(r2), `${CALLER}.sub-2`, `${textOf(r2)}\n${sat.stderr}`);
  assert.equal(held(), 1, `the next run is no parallel one:\n${sat.stderr}`);
  assert.ok(fake.state.counts.connect > connects, "a new connect for the new place");
  await sat.stop();
  assert.equal(endEvents(fake).length, 2, `its end reported again:\n${sat.stderr}`);
  assert.ok(!fake.state.places.has(`931:${CALLER}.sub-2`), `its end ends its own:\n${sat.stderr}`);
  assert.doesNotMatch(sat.stderr, /unhandled rejection/);
});

// #147 [145]: a re-arm slower than its cap still turns the address at the server; the
// bridge's end waits for it and the pause record follows the new address.
test("satellite: a pause whose re-arm loses the cap still lands its turned address in the record at the bridge's end", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-slow-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await fake.control({ connect_delay_ms: 1800 });
  const paused = (await sat.call("iskron/suspend", {})).result;
  assert.equal(paused?.suspended, true, `${JSON.stringify(paused)}\n${sat.stderr}`);
  const rec = () => JSON.parse(readFileSync(join(dir, "standings", holdFiles(dir)[0]), "utf8"));
  const before = rec().url;
  await sat.stop();
  const after = rec().url;
  assert.notEqual(after, before, `the record follows the late turn:\n${sat.stderr}`);
  assert.ok(after.includes(fake.state.wsToken), `the turned address: ${after}`);
});

test("satellite: a pause before the stop keeps the place and its cases; the next satellite bridge resumes them by key and leaves them at its own end", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-pause-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await caseAs(sat, "join", "№102");
  const paused = (await sat.call("iskron/suspend", {})).result;
  assert.equal(paused?.suspended, true, `${JSON.stringify(paused)}\n${sat.stderr}`);
  // #147 [140] 1б: the paused place waits the hold record's term, not the satellite's 300 s window.
  const connects = fake.state.placeArgs.filter((a) => a.action === "connect");
  assert.equal(connects.at(-1)?.ttl_seconds, 21600, `the pause re-arms the window:\n${sat.stderr}`);
  await sat.stop();
  assert.deepEqual(caseCalls(fake, "leave"), [], `no case left on a pause:\n${sat.stderr}`);
  assert.deepEqual(revokes(fake), [], "the place is not revoked on a pause");
  assert.deepEqual(endEvents(fake), [], "no end reported on a pause");
  assert.ok(fake.state.places.has(`931:${CALLER}.sub-1`), "the place stays on the board");
  assert.equal(holdFiles(dir).length, 1, "a hold record keeps the paused place");

  const back = await satelliteBridge(t, fake, { dir });
  const r = (await back.call("iskron/resume", { key: paused.key, session: "child" })).result;
  assert.equal(r?.resumed, true, `${JSON.stringify(r)}\n${back.stderr}`);
  assert.equal(r.key, paused.key);
  await back.stop();
  assert.deepEqual(
    caseCalls(fake, "leave"),
    ["№102"],
    `the run's case left at its end:\n${back.stderr}`,
  );
  assert.deepEqual(endEvents(fake), ["subagent_ended"], "the end reported at the real end");
  assert.ok(!fake.state.places.has(`931:${CALLER}.sub-1`), "the place ended at the real end");
  assert.equal(holdFiles(dir).length, 0, "the hold record goes with the place");
});

// Live 16-17.10: a satellite paused at 19:51 came back from disk at 01:28, and its hold record
// kept the pause's `at` — at 19:51 + 6 h a reader (the plugin's watchdog check) erased it from
// under the live seat. The returned seat's record is rewritten on the return: past the
// previous pause's window it is still on disk, and the seat still listens.
test("satellite: a seat returned from disk rewrites its hold record — past the previous pause's window the record lives under the listening seat", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-rearm-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const paused = (await sat.call("iskron/suspend", {})).result;
  assert.equal(paused?.suspended, true, `${JSON.stringify(paused)}\n${sat.stderr}`);
  await sat.stop();
  // The pause was long ago: its window ends in a few seconds.
  const file = join(dir, "standings", holdFiles(dir)[0]);
  const SIX_H = 6 * 3600_000;
  const LEFT_MS = 3000;
  writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), at: Date.now() - SIX_H + LEFT_MS }),
  );
  const back = await satelliteBridge(t, fake, { dir });
  const sel = { key: paused.key, session: "child" };
  const r = (await back.call("iskron/resume", sel)).result;
  assert.equal(r?.resumed, true, `${JSON.stringify(r)}\n${back.stderr}`);
  await new Promise((res) => setTimeout(res, LEFT_MS + 1000));
  // The watchdog's look: it reads the record, an expired one is erased.
  const c = (await back.call("iskron/check", sel)).result;
  assert.equal(c?.holding, true, `the seat still listens: ${JSON.stringify(c)}\n${back.stderr}`);
  assert.ok(existsSync(file), `the record lives past the previous pause's window:\n${back.stderr}`);
  const rec = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(
    Date.now() - rec.at < SIX_H - LEFT_MS,
    `the record's term counts from the return: at ${rec.at}`,
  );
  assert.equal(
    rec.url.includes(fake.state.wsToken),
    true,
    "the record carries the seat's live address",
  );
  await back.stop();
});

// Case №954, the 6 h limit for a live seat: a record counted from the take (or the satellite's
// return) expires under a seat held longer than its term, and the next reader erases it. The
// holding bridge's own check rewrites the held seat's record with a fresh `at` instead.
for (const kind of ["satellite", "root"])
  test(`${kind}: a seat held longer than the record's term — the holder's check rewrites its record, it is not erased`, async (t) => {
    const fake = await withCaller(t);
    const dir = mkdtempSync(join(tmpdir(), "iskron-held-long-"));
    let b;
    let sel;
    if (kind === "satellite") {
      const sat = await satelliteBridge(t, fake, { dir });
      assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
      const paused = (await sat.call("iskron/suspend", {})).result;
      await sat.stop();
      b = await satelliteBridge(t, fake, { dir });
      sel = { key: paused.key, session: "child" };
      assert.equal((await b.call("iskron/resume", sel)).result?.resumed, true, b.stderr);
    } else {
      b = startBridge(fake.mcpUrl, dir);
      t.after(() => b.stop());
      assert.ok((await b.call("initialize", INIT)).result);
      const r = await standAs(b, { realm: "nks-dev", karta: 931, name: "held-long" });
      assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
    }
    const file = join(dir, "standings", holdFiles(dir)[0]);
    assert.equal(holdFiles(dir).length, 1, `one record: ${holdFiles(dir)}`);
    sel ??= { key: JSON.parse(readFileSync(file, "utf8")).key, session: "root" };
    // Held past the term: the record's `at` is older than six hours.
    const old = Date.now() - 6 * 3600_000 - 1000;
    const taken = JSON.parse(readFileSync(file, "utf8"));
    // The era is the take's: set by the stand, kept by the pause and the return (case №954).
    assert.equal(
      typeof taken.stoodAt,
      "number",
      `the record carries the take's era: ${JSON.stringify(taken)}`,
    );
    assert.ok(
      Date.now() - taken.stoodAt < 60_000,
      `stoodAt is the stand's moment: ${taken.stoodAt}`,
    );
    writeFileSync(file, JSON.stringify({ ...taken, at: old }));
    const c = (await b.call("iskron/check", sel)).result;
    assert.equal(c?.holding, true, `the seat listens: ${JSON.stringify(c)}\n${b.stderr}`);
    assert.ok(existsSync(file), `the held seat's record is not erased by its check:\n${b.stderr}`);
    const rec = JSON.parse(readFileSync(file, "utf8"));
    assert.ok(Date.now() - rec.at < 60_000, `rewritten with a fresh at: ${rec.at}`);
    assert.equal(rec.stoodAt, taken.stoodAt, "the refresh keeps the era");
    await b.stop();
  });

// #9272: a harness without the plugin's checks (Claude Code) never names its session to the bridge.
// The held seat's record is still kept fresh by the bridge itself, or the compaction hook, reading
// the record by its age, would find no seat under a live one.
test("root: a seat held past half the record's term with no plugin check — the bridge freshens its record itself", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-held-fresh-"));
  const b = startBridge(fake.mcpUrl, dir, process.cwd(), { ISKRON_HOLD_FRESHEN_MS: "200" });
  t.after(() => b.stop());
  assert.ok((await b.call("initialize", INIT)).result);
  const r = await standAs(b, { realm: "nks-dev", karta: 931, name: "held-fresh" });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${b.stderr}`);
  const file = join(dir, "standings", holdFiles(dir)[0]);
  const taken = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...taken, at: Date.now() - 4 * 3600_000 }));
  let rec = null;
  for (let i = 0; i < 30; i++) {
    await new Promise((res) => setTimeout(res, 100));
    rec = JSON.parse(readFileSync(file, "utf8"));
    if (Date.now() - rec.at < 60_000) break;
  }
  assert.ok(Date.now() - rec.at < 60_000, `freshened without a check: ${rec.at}\n${b.stderr}`);
  assert.equal(rec.stoodAt, taken.stoodAt, "the freshening keeps the era");
  await b.stop();
});

// #9272, a seat beside in another graph: its record ages the same way. Left stale, a reader by
// age would see the main seat as the session's only one.
test("two graphs: a seat beside held past half the record's term with no plugin check — the bridge freshens its record too", async (t) => {
  const { dir } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "fresh-a" },
    { realm: DRUGOY, karta: 48, name: "fresh-b" },
    INIT,
    async () => {},
    { ISKRON_HOLD_FRESHEN_MS: "200" },
  );
  const files = holdFiles(dir).map((f) => join(dir, "standings", f));
  assert.equal(files.length, 2, `two records: ${files}`);
  for (const f of files) {
    const r = JSON.parse(readFileSync(f, "utf8"));
    writeFileSync(f, JSON.stringify({ ...r, at: Date.now() - 4 * 3600_000 }));
  }
  const fresh = () =>
    files.every((f) => Date.now() - JSON.parse(readFileSync(f, "utf8")).at < 60_000);
  for (let i = 0; i < 30 && !fresh(); i++) await pause(100);
  assert.ok(
    fresh(),
    `both records freshened: ${files.map((f) => readFileSync(f, "utf8")).join("\n")}`,
  );
});

// Case №954, path (a): a satellite's return by key does not take a seat of an earlier era than
// another record of the same session in the same role and graph. The later one cannot come back
// (its address is dead) — the former is still not taken. A child's return is silent (#6628,
// #6550 item 3): no word into its session; the refusal goes to the journal and the outcome
// (`refused`), by which the plugin ends the child with a word to its parent.
test("satellite: a keyed return refuses a seat of an earlier era than the session's other record — the later fails, the former is not taken, nothing is said into the session", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-stale-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const paused = (await sat.call("iskron/suspend", {})).result;
  await sat.stop();
  const file = join(dir, "standings", holdFiles(dir)[0]);
  const former = JSON.parse(readFileSync(file, "utf8"));
  const old = Date.now() - 60_000;
  writeFileSync(file, JSON.stringify({ ...former, session: "child", at: old, stoodAt: old }));
  const name = `${CALLER}.sub-7`;
  const key = `${name}--931--${former.realm}`.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120);
  const { holdFilePathOf } = await import("../shared/standings.ts");
  writeFileSync(
    holdFilePathOf(dir, key),
    JSON.stringify({
      ...former,
      name,
      key,
      url: "ws://127.0.0.1:9/api/places/v1/channel/ws/dead",
      statusUrl: null,
      session: "child",
      at: Date.now() - 10_000,
      stoodAt: Date.now() - 10_000,
    }),
  );
  const sockets = fake.state.counts.ws_upgrades;
  const back = await satelliteBridge(t, fake, { dir });
  const r = (await back.call("iskron/resume", { key: paused.key, session: "child" })).result;
  assert.equal(
    r?.resumed,
    false,
    `the former seat is not taken: ${JSON.stringify(r)}\n${back.stderr}`,
  );
  assert.equal(fake.state.counts.ws_upgrades, sockets, "no socket opened to the former seat");
  assert.match(r.word, /не взято возвратом|not taken by the return/, r.word);
  assert.ok(
    r.word.includes(`name="${name}"`),
    `the word says what brings the seat back: ${r.word}`,
  );
  assert.deepEqual(
    r.refused,
    [former.name],
    `the outcome names the refused seat: ${JSON.stringify(r)}`,
  );
  const said = back.notifications.filter((n) => n.params?.data?.kind === "lost");
  assert.deepEqual(said, [], `nothing is said into the child's session: ${JSON.stringify(said)}`);
  assert.match(back.stderr, /resume: .*(не взято возвратом|not taken by the return)/);
});

// Case №954, the era: a gone twin lived and left LATER (its record's `at` is newer), but the session
// stood on its current seat later (that record's stoodAt is newer). A return by the twin's key
// (its marker named it) takes the current seat, not the twin's.
test("satellite: the era decides, not the record's life — a twin that left later but was stood on earlier is refused, the current seat comes back", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-era-"));
  const one = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(one, SAT_ARGS)).result?.isError, one.stderr);
  const twin = (await one.call("iskron/suspend", {})).result;
  await one.stop();
  const two = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(two, SAT_ARGS)).result?.isError, two.stderr);
  const current = (await two.call("iskron/suspend", {})).result;
  await two.stop();
  assert.notEqual(twin.key, current.key, "two seats");
  const { holdFilePathOf } = await import("../shared/standings.ts");
  const edit = (key, at, stoodAt) => {
    const f = holdFilePathOf(dir, key);
    writeFileSync(
      f,
      JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), session: "child", at, stoodAt }),
    );
  };
  const now = Date.now();
  edit(twin.key, now - 10_000, now - 2 * 3600_000); // left later, stood on earlier
  edit(current.key, now - 3600_000, now - 30 * 60_000); // paused earlier, stood on later
  const back = await satelliteBridge(t, fake, { dir });
  const r = (await back.call("iskron/resume", { key: twin.key, session: "child" })).result;
  assert.equal(r?.resumed, true, `${JSON.stringify(r)}\n${back.stderr}`);
  assert.equal(
    r.key,
    current.key,
    `the current seat comes back, not the twin's: ${JSON.stringify(r)}`,
  );
  assert.deepEqual(r.refused, undefined, "a return that took a seat is no refusal");
  assert.match(back.stderr, /resume: .*(не взято возвратом|not taken by the return)/);
  await back.stop();
});

// Case №954, P3: a satellite's record carries the cases it is in now. A child that left a case after its return
// does not get it seeded again by a later return by key (its bridge died without a pause).
test("satellite: a case left after the return is not seeded by a later return by key", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-cases-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await caseAs(sat, "join", "№102");
  const paused = (await sat.call("iskron/suspend", {})).result;
  await sat.stop();
  const sel = { key: paused.key, session: "child" };
  const back = await satelliteBridge(t, fake, { dir });
  assert.equal((await back.call("iskron/resume", sel)).result?.resumed, true, back.stderr);
  assert.ok(!(await caseAs(back, "leave", "№102")).result?.isError, back.stderr);
  const exited = new Promise((r) => back.proc.once("exit", r));
  back.proc.kill("SIGKILL"); // no pause, no end: the record stays as the return left it
  await exited;
  back.stop = () => Promise.resolve(); // killed by a signal: no exit code, nothing left to stop
  const late = await satelliteBridge(t, fake, { dir });
  assert.equal((await late.call("iskron/resume", sel)).result?.resumed, true, late.stderr);
  await late.stop();
  assert.deepEqual(
    caseCalls(fake, "leave"),
    ["№102"],
    `the left case is not seeded and left again at the late run's end:\n${late.stderr}`,
  );
});

// Case №954, an earlier build's record: no stoodAt. The return takes its `at` as the seat's era
// (the take's or the pause's moment) and writes it; the holder's refresh then moves `at`, never the era.
test("satellite: a record without stoodAt (an earlier build's) — the return writes its at as the era, the holder's refresh moves at and keeps the era", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-legacy-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const paused = (await sat.call("iskron/suspend", {})).result;
  await sat.stop();
  const file = join(dir, "standings", holdFiles(dir)[0]);
  const was = JSON.parse(readFileSync(file, "utf8"));
  delete was.stoodAt;
  const t0 = Date.now() - 4 * 3600_000; // within the term, past its half
  writeFileSync(file, JSON.stringify({ ...was, at: t0 }));
  const sel = { key: paused.key, session: "child" };
  const back = await satelliteBridge(t, fake, { dir });
  assert.equal((await back.call("iskron/resume", sel)).result?.resumed, true, back.stderr);
  const returned = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(
    returned.stoodAt,
    t0,
    `the return writes the record's at as its era: ${JSON.stringify(returned)}`,
  );
  // Held on past half the term: the holder's check refreshes the record.
  writeFileSync(file, JSON.stringify({ ...returned, at: t0 }));
  const c = (await back.call("iskron/check", sel)).result;
  assert.equal(c?.holding, true, `${JSON.stringify(c)}\n${back.stderr}`);
  const kept = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(Date.now() - kept.at < 60_000, `the refresh moves at: ${kept.at}`);
  assert.equal(kept.stoodAt, t0, "the refresh keeps the era");
  await back.stop();
});

// Case №954: the satellite's record carries the cases it is in now. A case joined before the pause
// and NOT left after the return comes back with a later return by key (its bridge died without a
// pause) and is left once at that run's end.
test("satellite: a case still joined after the return is seeded by a later return by key and left once at its end", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-kept-"));
  const sat = await satelliteBridge(t, fake, { dir });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await caseAs(sat, "join", "№102");
  const paused = (await sat.call("iskron/suspend", {})).result;
  await sat.stop();
  const sel = { key: paused.key, session: "child" };
  const back = await satelliteBridge(t, fake, { dir });
  assert.equal((await back.call("iskron/resume", sel)).result?.resumed, true, back.stderr);
  const exited = new Promise((r) => back.proc.once("exit", r));
  back.proc.kill("SIGKILL"); // no pause, no end: the record stays as the return wrote it
  await exited;
  back.stop = () => Promise.resolve(); // killed by a signal: no exit code, nothing left to stop
  assert.deepEqual(caseCalls(fake, "leave"), [], "the killed run left nothing");
  const late = await satelliteBridge(t, fake, { dir });
  assert.equal((await late.call("iskron/resume", sel)).result?.resumed, true, late.stderr);
  await late.stop();
  assert.deepEqual(
    caseCalls(fake, "leave"),
    ["№102"],
    `the case still joined is seeded and left once at the late run's end:\n${late.stderr}`,
  );
});

// Places beside in other graphs are the run's too: the socket going leaves them
// on the board until the channel's term, so each is revoked with the main one.
test("satellite: at the run's end its places in other graphs end too, not left to the term", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  const b = await standAs(sat, {
    realm: "@nks/drugoy",
    karta: 48,
    satellite_of: SAT_ARGS.satellite_of,
  });
  assert.ok(!b.result?.isError, `${textOf(b)}\n${sat.stderr}`);
  const beside = placeOf(b);
  assert.ok(fake.state.places.has(`48:${beside}`), `the place beside stood: ${beside}`);
  await sat.stop();
  assert.deepEqual(endEvents(fake), ["subagent_ended"], `the run's end reported:\n${sat.stderr}`);
  assert.ok(!fake.state.places.has(`931:${CALLER}.sub-1`), "the run's place is off the board");
  assert.ok(!fake.state.places.has(`48:${beside}`), "the place beside is off the board at once");
});

// The subagent's last snapshot lands before its place closes (#6401, #6593): a
// register after revoke is a 404, so the numbers the gap held back go first and
// stay in the attrs of the closed place.
test("satellite: at the run's end the last usage snapshot lands before the end and stays in the closed place's attrs", async (t) => {
  const fake = await withCaller(t);
  const { bridge: sat } = await usageBridge(t, { fake, gap: "600000", args: ["--satellite"] });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  assert.equal((await sat.call("iskron/usage", SPEND)).result?.pushed, true);
  await sat.call("iskron/usage", { ...SPEND, tokens: 7777, context: 30000, window: 100000 });
  await sat.stop();
  const key = `931:${CALLER}.sub-1`;
  assert.ok(fake.state.closedPlaces.has(key), `the place is closed:\n${sat.stderr}`);
  const usage = fake.state.placeAttrs.get(key)?.usage;
  assert.equal(usage?.tokens, 7777, `the last snapshot: ${JSON.stringify(usage)}\n${sat.stderr}`);
  assert.equal(usage?.percent, 30);
  assert.ok(!fake.state.counts.register_closed, "nothing written after the place closed");
  assert.deepEqual(endEvents(fake), ["subagent_ended"], "the place closed by the end event");
});

// The harness kills the bridge a short grace after closing it (OpenCode: 5 s);
// a slow api on leave must not hold the place's socket and .key past it.
test("satellite: a hung leave at the run's end does not hold the place — the bridge releases its .key and exits on its own", async (t) => {
  const fake = await withCaller(t);
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const sat = await satelliteBridge(t, fake, { dir: home });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  for (const room of ["№1", "№2", "№3"]) await caseAs(sat, "join", room);
  await fake.control({ case_leave_hang: true });
  const keys = () =>
    existsSync(join(home, "standings"))
      ? readdirSync(join(home, "standings")).filter((f) => f.endsWith(".key"))
      : [];
  await until(() => keys().length > 0, "the satellite's .key");
  const exited = new Promise((r) => sat.proc.once("exit", (code, signal) => r({ code, signal })));
  sat.proc.stdin.end();
  const grace = new Promise((r) => setTimeout(() => r(null), 2_800).unref());
  const how = await Promise.race([exited, grace]);
  assert.ok(how && how.signal === null, `the bridge exits on its own, not killed:\n${sat.stderr}`);
  assert.deepEqual(keys(), [], "the .key goes with the place");
  assert.equal(caseCalls(fake, "leave").length, 3, "each case's leave was asked, at once");
});

// Claude Code's SIGINT is followed by a kill whose grace nobody measured: the
// .key goes before any network call of the run's end, not after a hung leave.
test("satellite: on SIGINT the .key goes before the cases are left — a hung leave does not hold it", async (t) => {
  const fake = await withCaller(t);
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const sat = await satelliteBridge(t, fake, { dir: home });
  assert.ok(!(await standAs(sat, SAT_ARGS)).result?.isError, sat.stderr);
  await caseAs(sat, "join", "№102");
  await fake.control({ case_leave_hang: true });
  const keys = () =>
    existsSync(join(home, "standings"))
      ? readdirSync(join(home, "standings")).filter((f) => f.endsWith(".key"))
      : [];
  await until(() => keys().length > 0, "the satellite's .key");
  const exited = new Promise((r) => sat.proc.once("exit", (code, signal) => r({ code, signal })));
  sat.proc.kill("SIGINT");
  await until(() => caseCalls(fake, "leave").length > 0, "the case leave asked on SIGINT");
  assert.deepEqual(keys(), [], `the .key is gone before the leave is asked:\n${sat.stderr}`);
  const how = await Promise.race([exited, new Promise((r) => setTimeout(() => r(null), 5_000))]);
  assert.ok(how && how.signal === null, `the bridge exits on its own:\n${sat.stderr}`);
});

// Two subagent runs of one caller, each with its own satellite bridge (two
// processes, one home), stand at the same moment: each reads the board before
// the other's connect lands, and «first N free on the board» would give both
// the same .sub-N — one place, two runs, and the first to leave would take it
// from the other. The race is derived from the call order, not observed live:
// in case №74 the shared place was ONE bridge process shared by two agent
// files with one entry (the `led` path, the first satellite probe above). A
// slow board holds the window open for the probe.
test("satellite: two bridges of one caller standing in parallel take different places, and one leaving does not touch the other", async (t) => {
  const fake = await withCaller(t);
  await fake.control({ listDelayMs: 300 });
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  // The claim of a bridge that died without letting go does not hold the name.
  const dead = execFileSync(NODE, ["-e", "process.stdout.write(String(process.pid))"], {
    encoding: "utf8",
  });
  mkdirSync(join(home, "satellites"), { recursive: true });
  writeFileSync(join(home, "satellites", `${CALLER}.sub-1.claim`), `${dead}\n`);
  const [a, b] = await Promise.all([
    satelliteBridge(t, fake, { dir: home }),
    satelliteBridge(t, fake, { dir: home }),
  ]);
  const [ra, rb] = await Promise.all([standAs(a, SAT_ARGS), standAs(b, SAT_ARGS)]);
  assert.ok(!ra.result?.isError, `${textOf(ra)}\n${a.stderr}`);
  assert.ok(!rb.result?.isError, `${textOf(rb)}\n${b.stderr}`);
  const names = [placeOf(ra), placeOf(rb)];
  assert.deepEqual(
    [...names].sort(),
    [`${CALLER}.sub-1`, `${CALLER}.sub-2`],
    `two runs, two places: ${names.join(", ")}`,
  );
  await fake.control({ listDelayMs: 0 });
  await until(() => fake.state.ws.size === 2, "both satellites' sockets");
  const left = await a.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  assert.match(textOf(left), new RegExp(`ушёл с места-спутника ${names[0]}`), textOf(left));
  await new Promise((r) => setTimeout(r, 300));
  const other = fake.state.places.get(`931:${names[1]}`);
  assert.equal(other?.listening, true, `${names[1]} still listens after ${names[0]} left`);
  assert.ok(
    [...fake.state.wsNames.values()].includes(names[1]),
    "the staying run's socket is open",
  );
  const connects = fake.state.counts.connect;
  const again = await standAs(b, SAT_ARGS);
  assert.equal(placeOf(again), names[1], textOf(again));
  assert.equal(
    fake.state.counts.connect,
    connects,
    "the staying run keeps its place, no new connect",
  );
});

// Leaving by word closes the socket but does not confirm the seat's revoke: its name
// remains reserved through process exit until the idle window has passed.
test("satellite: leave by word retains the name until its channel term, even after exit", async (t) => {
  const fake = await withCaller(t);
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const claim = join(home, "satellites", `${CALLER}.sub-1.claim`);
  const a = await satelliteBridge(t, fake, {
    dir: home,
    env: { ISKRON_BRIDGE_SATELLITE_TTL: "3" },
  });
  const ra = await standAs(a, SAT_ARGS);
  assert.ok(!ra.result?.isError, `${textOf(ra)}\n${a.stderr}`);
  assert.equal(placeOf(ra), `${CALLER}.sub-1`, textOf(ra));
  assert.ok(existsSync(claim), "the run claims its name");
  const left = await a.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  const marker = readFileSync(claim, "utf8");
  assert.match(marker, /^until \d+\n$/, "leaving by word replaces the pid with a deadline");
  const deadline = Number(marker.trim().slice(6));
  assert.ok(deadline > Date.now(), "the reservation is still live");
  await a.stop();
  assert.equal(readFileSync(claim, "utf8"), marker, "process exit preserves the marker");
  // The board can already omit a place whose channel has not yet expired.
  await fake.control({ dropPlaces: [`931:${CALLER}.sub-1`] });
  const b = await satelliteBridge(t, fake, { dir: home });
  const rb = await standAs(b, SAT_ARGS);
  assert.ok(!rb.result?.isError, `${textOf(rb)}\n${b.stderr}`);
  assert.equal(placeOf(rb), `${CALLER}.sub-2`, `the unconfirmed name is skipped: ${textOf(rb)}`);
  const nextClaim = join(home, "satellites", `${CALLER}.sub-2.claim`);
  assert.equal(
    readFileSync(nextClaim, "utf8"),
    `${b.proc.pid}\n`,
    "the next run claims its name by pid",
  );
  await b.stop();
  assert.equal(b.proc.exitCode, 0, "the bridge goes with its run");
  assert.ok(!existsSync(nextClaim), "the confirmed next run releases its claim");
  assert.equal(readFileSync(claim, "utf8"), marker, "the next exit leaves the marker intact");
  await new Promise((r) => setTimeout(r, Math.max(0, deadline - Date.now() + 100)));
  const c = await satelliteBridge(t, fake, { dir: home });
  const rc = await standAs(c, SAT_ARGS);
  assert.equal(placeOf(rc), `${CALLER}.sub-1`, `the expired name is free: ${textOf(rc)}`);
});

// Claims cannot be kept (the claims directory is not a directory, the lock is
// held by a live bridge past the wait): the board alone picks the name, and the
// answer says so. A lock left by a dead bridge is taken at once, not waited out;
// a live bridge's lock is left as it is.
const UNSURE = /уникальность не гарантирована/;
test("satellite: without claims (the claims directory is not a directory) the answer says uniqueness is not guaranteed", async (t) => {
  const fake = await withCaller(t);
  const noDir = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  writeFileSync(join(noDir, "satellites"), "not a directory\n");
  const one = await satelliteBridge(t, fake, { dir: noDir });
  const r1 = await standAs(one, SAT_ARGS);
  assert.ok(!r1.result?.isError, `${textOf(r1)}\n${one.stderr}`);
  assert.equal(placeOf(r1), `${CALLER}.sub-1`, textOf(r1));
  assert.match(textOf(r1), UNSURE, textOf(r1));
});

test("satellite: a dead bridge's claims lock is taken at once; a live one's is waited out, left as it is, and the answer says uniqueness is not guaranteed", async (t) => {
  const fake = await withCaller(t);
  const unsure = UNSURE;
  const dead = execFileSync(NODE, ["-e", "process.stdout.write(String(process.pid))"], {
    encoding: "utf8",
  });
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const lock = join(home, "satellites", ".lock");
  mkdirSync(lock, { recursive: true });
  writeFileSync(join(lock, "owner"), `${dead} left\n`);
  const two = await satelliteBridge(t, fake, { dir: home });
  const started = Date.now();
  const r2 = await standAs(two, SAT_ARGS);
  assert.ok(!r2.result?.isError, `${textOf(r2)}\n${two.stderr}`);
  assert.ok(Date.now() - started < 2500, "a dead bridge's lock is not waited out");
  assert.doesNotMatch(two.stderr, /claims unavailable/, two.stderr);
  assert.doesNotMatch(textOf(r2), unsure, textOf(r2));
  assert.ok(!existsSync(lock), "the lock is released after the pick");
  await two.stop();
  await fake.control({ dropPlaces: [`931:${CALLER}.sub-1`] });

  const live = `${process.pid} probe`;
  mkdirSync(lock);
  writeFileSync(join(lock, "owner"), `${live}\n`);
  const three = await satelliteBridge(t, fake, { dir: home });
  const r3 = await standAs(three, SAT_ARGS);
  assert.ok(!r3.result?.isError, `${textOf(r3)}\n${three.stderr}`);
  assert.match(textOf(r3), unsure, textOf(r3));
  assert.equal(
    readFileSync(join(lock, "owner"), "utf8").trim(),
    live,
    "a live bridge's lock is left as it is",
  );
});

test("satellite: stdin closing leaves the place and no hold record is ever written; a session bridge writes one", async (t) => {
  const fake = await withCaller(t);
  const dir = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const sat = await satelliteBridge(t, fake, { dir });
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  await until(() => fake.state.ws.size === 1, "the satellite's socket");
  assert.deepEqual(holdFiles(dir), [], "no hold record while the run stands");
  const posts = fake.state.counts.status_posts;
  await sat.stop();
  assert.equal(sat.proc.exitCode, 0, "the bridge goes with its run");
  assert.ok(fake.state.counts.status_posts > posts, "the busy line is cleared on the way out");
  assert.equal(fake.state.status, "");
  const journal = readFileSync(join(dir, "standings.log"), "utf8");
  assert.match(journal, /released \S+sub-1\S*: stdin closed/, journal); // the socket let go: left the place
  assert.deepEqual(holdFiles(dir), [], "no hold record after the run: no resume from disk");
  // Contrast: the same fake, a session bridge — the record is there, so the check above is not vacuous.
  const home = mkdtempSync(join(tmpdir(), "iskron-sess-"));
  const session = startBridge(fake.mcpUrl, home);
  t.after(() => session.stop());
  assert.ok((await session.call("initialize", INIT)).result);
  const s = await standAs(session, { realm: "nks-dev", karta: 931, name: "proba" });
  assert.ok(!s.result?.isError, textOf(s));
  await until(() => holdFiles(home).length === 1, "the session bridge's hold record");
});

// A satellite's leave is a full leave (#6361): it has no hold record to carry
// «left by word», so a parked satellite was stood up again by the plugin's
// hearing watch (iskron/check every 5 min) — the place outlived its run.
test("satellite: leave lets the place go whole — iskron/check brings nothing back and opens no socket", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  await until(() => fake.state.ws.size === 1, "the satellite's socket");
  const left = await sat.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  const connects = fake.state.counts.connect;
  const upgrades = fake.state.counts.ws_upgrades;
  const key = `${CALLER}.sub-1--931--_nks_nks-dev`;
  for (const sel of [{}, { key }]) {
    const check = await sat.call("iskron/check", sel);
    assert.equal(check.result?.resumed, false, JSON.stringify(check));
    assert.notEqual(check.result?.holding, true, JSON.stringify(check));
  }
  await new Promise((res) => setTimeout(res, 300));
  assert.equal(fake.state.counts.ws_upgrades, upgrades, "no socket opened again after leave");
  assert.equal(fake.state.counts.connect, connects, "no new connect");
});

// Уход спутника своим leave — своё отпускание: сторож его места уходит словом
// моста одной строкой и кодом 0, без тревоги (#6638).
test("satellite: a watchdog on the satellite's place leaves with exit 0 and one line on its own leave", async (t) => {
  const fake = await withCaller(t);
  const home = mkdtempSync(join(tmpdir(), "iskron-sat-"));
  const sat = await satelliteBridge(t, fake, { dir: home });
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  await until(() => fake.state.ws.size === 1, "the satellite's socket");
  const proc = spawn(
    NODE,
    [FILE, "watchdog", `${CALLER}.sub-1--931--_nks_nks-dev`, "--auth-dir", home],
    {
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(() => proc.kill("SIGKILL"));
  const w = { proc, out: "", err: "" };
  proc.stdout.on("data", (c) => (w.out += c));
  proc.stderr.on("data", (c) => (w.err += c));
  await until(() => w.out.includes("слушаю стояние"), "the watchdog to attach");
  const left = await sat.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  await leftQuietly(w, /место-спутник отпущено целиком/);
});

test("satellite: a session bridge still refuses a second name in its graph (#5154) and refuses satellite_of; a satellite bridge refuses anything but a satellite place", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
  const mine = await standAs(bridge, { realm: "nks-dev", karta: 931, name: "svoe" });
  assert.ok(!mine.result?.isError, textOf(mine));
  const other = await standAs(bridge, { realm: "nks-dev", karta: 931, name: "chuzhoe" });
  assert.equal(other.result?.isError, true, textOf(other));
  assert.match(textOf(other), /уже ведёт место svoe--931--_nks_nks-dev/, textOf(other));
  const connects = fake.state.counts.connect;
  const sub = await standAs(bridge, SAT_ARGS);
  assert.equal(sub.result?.isError, true, textOf(sub));
  assert.match(textOf(sub), /только мосту-спутнику/, textOf(sub));
  assert.equal(fake.state.counts.connect, connects, "nothing is taken");
  const sat = await satelliteBridge(t, fake);
  const plain = await standAs(sat, { realm: "nks-dev", karta: 931, name: "svoe-2" });
  assert.equal(plain.result?.isError, true, textOf(plain));
  assert.match(textOf(plain), /это мост-спутник/, textOf(plain));
  const noCaller = await standAs(sat, { ...SAT_ARGS, satellite_of: "@tester:nobody" });
  assert.equal(noCaller.result?.isError, true, textOf(noCaller));
  assert.match(textOf(noCaller), /на доске этого графа нет/, textOf(noCaller));
  assert.equal(fake.state.counts.connect, connects, "no refused call takes a place");
});

test("satellite: raw connect, register or revoke of the caller's place is refused before and after the satellite stands; its own place passes", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const channel = (args) =>
    sat.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", karta: 931, ...args },
    });
  const connects = fake.state.counts.connect;
  const callerListens = () => fake.state.places.get(`931:${CALLER}`)?.listening === true;
  const before = await channel({ action: "connect", name: CALLER });
  assert.equal(before.result?.isError, true, textOf(before));
  assert.match(textOf(before), /мост-спутник/, textOf(before));
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  const standConnects = fake.state.counts.connect;
  assert.equal(standConnects, connects + 1, "only iskron_stand's own connect went out");
  for (const args of [
    { action: "connect", name: CALLER },
    { action: "mint", name: CALLER },
    { action: "register", name: CALLER },
    { action: "revoke", standing: `@tester:${CALLER}` },
    { action: "revoke", standing: CALLER },
    { action: "connect", name: `${CALLER}.sub-1`, karta: 48 },
  ]) {
    const got = await channel(args);
    assert.equal(got.result?.isError, true, `${JSON.stringify(args)}: ${textOf(got)}`);
    assert.match(textOf(got), /только своего места/, textOf(got));
  }
  assert.equal(fake.state.counts.connect, standConnects, "no refused call reached the server");
  assert.ok(callerListens(), "the caller's place stays on the board, listening");
  const own = await channel({ action: "register", name: `${CALLER}.sub-1` });
  assert.ok(!own.result?.isError, textOf(own));
});

test("satellite: a connect refusing the short ttl in any words is retried without it, and the place is taken", async (t) => {
  const fake = await withCaller(t);
  await fake.control({ connect_refuse_ttl: "Отказано (422): окно простоя вне разброса контура" });
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  assert.equal(placeOf(r), `${CALLER}.sub-1`, textOf(r));
  assert.equal(fake.state.counts.ttl_refused, 1, "the ttl was offered once");
  const connect = fake.state.placeArgs.find((x) => x.action === "connect");
  assert.equal(connect?.ttl_seconds, undefined, "the retry goes without ttl");
  assert.match(textOf(r), /контур не принял/, textOf(r));
});

// The satellite's role is the one its launcher names — the karta of the call —
// not an inheritance of the caller's role (#6002, the owner's word): the place
// is still `<caller>.sub-N`, and the caller may hold any role.
test("satellite: karta of another role stands as <caller>.sub-1 in THAT role, and the guard lets its own place pass", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, { ...SAT_ARGS, karta: 48 });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  assert.equal(placeOf(r), `${CALLER}.sub-1`, textOf(r));
  assert.match(textOf(r), /роль #48/, textOf(r));
  assert.ok(fake.state.places.get(`48:${CALLER}.sub-1`), "the place is taken in role #48");
  assert.ok(!fake.state.places.get(`931:${CALLER}.sub-1`), "not in the caller's role");
  const own = await sat.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", karta: 48, action: "register", name: `${CALLER}.sub-1` },
  });
  assert.ok(!own.result?.isError, textOf(own));
});

// The platform learns the place is a satellite from an explicit field, not an
// attr (#6064: a satellite neither inherits the role's undelivered mail nor joins
// its fan-out): satellite_of = the caller's standing_id, in the body of connect
// and register. The id is printed only by the board of ONE role (list with karta),
// by its public number (#15404); the board's fields carry it on every row. A session
// bridge never sends the field: a server that does not know it yet must not be
// touched by ordinary deliveries.
test("satellite: connect and register carry satellite_of = the caller's place id; a session bridge sends no such field", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  const caller = "16-m3.skills.opus-5-5";
  fake.state.structured = true;
  await fake.control({
    seatHandle: "@alari",
    places: [{ karta: "931", name: caller, listening: true }],
  });
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, { ...SAT_ARGS, satellite_of: `@alari:${caller}` });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  assert.doesNotMatch(textOf(r), /доска не напечатала/, textOf(r));
  const inner = fake.state.places.get(`931:${caller}`).id;
  const ID = fake.state.addresses.seatKey(inner);
  assert.match(ID, /^r5\/s\d+$/);
  const NUMBER = ID.split("/")[1]; // the tool reads the caller as sN in the call's graph
  // What the bridge SENT — the raw tools/call, before the fake drops what the schema lacks.
  const mine = sentToChannel(fake).filter((x) => x.name === `${caller}.sub-1`);
  const connect = mine.find((x) => x.action === "connect");
  const register = mine.find((x) => x.action === "register");
  assert.equal(connect?.satellite_of, NUMBER, JSON.stringify(mine));
  assert.equal(register?.satellite_of, NUMBER, JSON.stringify(mine));
  // The platform keeps it: since mcp 0.92.0 iskron_channel declares satellite_of (the
  // surface snapshot says so, r5 #6102), and the satellite's connect and register reach
  // /channels with the caller's place id — the fake passes it on by the same schema.
  const kept = fake.state.placeArgs.filter((x) => x.name === `${caller}.sub-1`);
  assert.ok(kept.length >= 2, JSON.stringify(fake.state.placeArgs));
  for (const x of kept)
    assert.equal(x.satellite_of, inner, `kept by the server: ${JSON.stringify(x)}`);
  // Contrast on the same fake: a session bridge's connect and register.
  const home = mkdtempSync(join(tmpdir(), "iskron-sess-"));
  const session = startBridge(fake.mcpUrl, home);
  t.after(() => session.stop());
  assert.ok((await session.call("initialize", INIT)).result);
  const s = await standAs(session, { realm: "nks-dev", karta: 931, name: "proba" });
  assert.ok(!s.result?.isError, textOf(s));
  const plain = sentToChannel(fake).filter((x) => x.name === "proba");
  assert.ok(
    plain.some((x) => x.action === "connect") && plain.some((x) => x.action === "register"),
  );
  for (const x of plain)
    assert.ok(!("satellite_of" in x), `no field outside satellite mode: ${JSON.stringify(x)}`);
  // «held» names the place: the OpenCode plugin raises a child session's bridge as its satellite.
  const heldPlace = () =>
    session.notifications.find((n) => n.params?.data?.kind === "held")?.params.data.place;
  await until(() => heldPlace(), "the held word");
  assert.equal(heldPlace().name, "proba");
  assert.equal(heldPlace().karta, "931");
});

// Standing in a role of its own gives the satellite no way into anyone else's
// place: the caller's place in either role, a foreign name in its own role.
test("satellite: standing in another role, it still may not take, register or revoke the caller's or a foreign place", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, { ...SAT_ARGS, karta: 48 });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  const connects = fake.state.counts.connect;
  for (const args of [
    { action: "connect", name: CALLER, karta: 931 },
    { action: "connect", name: CALLER, karta: 48 },
    { action: "mint", name: "chuzhoe", karta: 48 },
    { action: "register", name: CALLER, karta: 931 },
    { action: "revoke", standing: `@tester:${CALLER}`, karta: 931 },
    { action: "connect", name: `${CALLER}.sub-1`, karta: 931 },
  ]) {
    const got = await sat.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", ...args },
    });
    assert.equal(got.result?.isError, true, `${JSON.stringify(args)}: ${textOf(got)}`);
    assert.match(textOf(got), /только своего места/, textOf(got));
  }
  assert.equal(fake.state.counts.connect, connects, "no refused call reached the server");
  assert.ok(
    fake.state.places.get(`931:${CALLER}`)?.listening,
    "the caller's place stays listening",
  );
});

// English Iskron (#6080): the bridge's language is ISKRON_BRIDGE_LANG=en|ru, else
// its server's — the address from the argument, ISKRON_BRIDGE_URL or the `server`
// file beside the grant (the `use en` choice, #5040): a host on .ai is English, any
// other Russian; with no address at all, Russian. What the bridge writes itself — the iskron_stand answer — speaks that language; an
// English bridge asks the api for English prose (Accept-Language) and names the
// seat's language in connect and register (locale: "en"); a Russian one asks the
// same in Russian — the server's default is not its language (#7593).
const CYRILLIC = /[а-яё]/i;

for (const [server, en] of [
  ["https://mcp.iskron.ai/", true],
  ["https://mcp.iskron.ru/", false],
]) {
  test(`a bridge on ${server} answers iskron_stand ${en ? "in English" : "in Russian"} — its own refusal, no network needed`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "iskron-stand-lang-"));
    const bridge = startBridge(server, dir);
    t.after(() => bridge.stop());
    const r = await bridge.call("tools/call", { name: "iskron_stand", arguments: {} });
    const text = textOf(r);
    assert.ok(r.result?.isError, text);
    if (en) {
      assert.doesNotMatch(text, CYRILLIC, text);
      assert.match(text, /^Refused \(bridge\): iskron_stand needs realm and karta/);
    } else assert.match(text, /^Отказано \(мост\): iskron_stand требует realm и karta/);
  });
}

test("an English bridge (ISKRON_BRIDGE_LANG=en) answers a whole iskron_stand without Cyrillic of its own, asks for English prose and sends locale en in connect and register", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  const dir = mkdtempSync(join(tmpdir(), "iskron-stand-en-"));
  const bridge = startBridge(fake.mcpUrl, dir, process.cwd(), { ISKRON_BRIDGE_LANG: "en" });
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
  });
  assert.ok((await bridge.call("initialize", INIT)).result);
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", model: "opus-5" },
  });
  const text = textOf(r);
  assert.ok(!r.result?.isError, text);
  // The server's own prose echoed in parentheses is the api's half, in the server's language.
  const own = text.replace(/\([^()]*\)/g, "");
  if (process.env.ISKRON_SHOW_STAND) process.stderr.write(text + "\n");
  assert.doesNotMatch(own, CYRILLIC, text);
  assert.match(
    text,
    /^\[iskron_stand\] standing proba — role #931, graph @nks\/nks-dev: connect and register\./,
  );
  // Judged on what the bridge SENT: iskron_channel does not declare locale yet, and the
  // server drops it (r5 #6102) — so does the fake.
  for (const action of ["connect", "register"]) {
    const got = sentToChannel(fake).find((x) => x.action === action);
    assert.equal(got?.locale, "en", `${action}: ${JSON.stringify(sentToChannel(fake))}`);
  }
  assert.ok(fake.state.acceptLanguage.has("en"), [...fake.state.acceptLanguage].join(","));
});

test("a Russian bridge asks for Russian prose and sends locale ru in connect and register — not the server's default", async (t) => {
  const { fake, bridge } = await ready(t);
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba", model: "opus-5" },
  });
  assert.ok(!r.result?.isError, textOf(r));
  assert.match(textOf(r), /стояние proba — роль #931, граф @nks\/nks-dev: connect и register/);
  for (const action of ["connect", "register"]) {
    const got = sentToChannel(fake).find((x) => x.action === action);
    assert.equal(got?.locale, "ru", `${action}: ${JSON.stringify(sentToChannel(fake))}`);
  }
  // Every request names the language; fetch's own default («*») or none is not a choice.
  assert.deepEqual([...fake.state.acceptLanguage], ["ru"]);
});

// The two standard Iskrons (#5040, #7289) without ISKRON_BRIDGE_LANG: the language is
// the server's — reached through ISKRON_BRIDGE_URL or the `server` file beside the
// grant (the `use en` choice); *.ai asks for English, *.ru and any other host — Russian.
// The fake answers under those names through a preload that resolves them to loopback.
const RESOLVE_FAKE = `const dns = require("node:dns");
const lookup = dns.lookup;
dns.lookup = function (host, opts, cb) {
  if (!/^fake\\.iskron\\.(ai|ru)$/.test(host)) return lookup.apply(this, arguments);
  if (typeof opts === "function") [cb, opts] = [opts, {}];
  if (opts?.all) return process.nextTick(cb, null, [{ address: "127.0.0.1", family: 4 }]);
  process.nextTick(cb, null, "127.0.0.1", 4);
};
`;

for (const source of ["ISKRON_BRIDGE_URL", "the server file"]) {
  for (const [host, lang] of [
    ["fake.iskron.ai", "en"],
    ["fake.iskron.ru", "ru"],
    ["127.0.0.1", "ru"],
  ]) {
    test(`without ISKRON_BRIDGE_LANG, a server on ${host} named by ${source} makes the bridge ask for ${lang} and send locale ${lang}`, async (t) => {
      if (process.env.ISKRON_NODE) return t.skip("the resolver preload rides NODE_OPTIONS");
      const fake = await startFakeNks({ pat: PAT });
      const dir = mkdtempSync(join(tmpdir(), "iskron-stand-lang-by-server-"));
      const preload = join(dir, "resolve-fake.cjs");
      writeFileSync(preload, RESOLVE_FAKE);
      const url = new URL(fake.mcpUrl);
      url.hostname = host;
      const env = {
        NODE_OPTIONS: `--require ${preload}`,
        ISKRON_BRIDGE_LANG: undefined,
        ISKRON_BRIDGE_URL: undefined,
      };
      if (source === "ISKRON_BRIDGE_URL") env.ISKRON_BRIDGE_URL = url.href;
      else writeFileSync(join(dir, "server"), url.href + "\n");
      const bridge = startBridge(null, dir, process.cwd(), env);
      t.after(async () => {
        await bridge.stop();
        await fake.stop();
      });
      assert.ok((await bridge.call("initialize", INIT)).result, bridge.stderr);
      const r = await bridge.call("tools/call", {
        name: "iskron_stand",
        arguments: { realm: "nks-dev", karta: 931, name: "proba", model: "opus-5" },
      });
      assert.ok(!r.result?.isError, textOf(r));
      for (const action of ["connect", "register"]) {
        const got = sentToChannel(fake).find((x) => x.action === action);
        assert.equal(got?.locale, lang, `${action}: ${JSON.stringify(sentToChannel(fake))}`);
      }
      assert.deepEqual([...fake.state.acceptLanguage], [lang]);
    });
  }
}

// The fake treats a tool call as the server does: an argument the tool's schema in
// fixtures/surface.json does not declare is dropped silently, not refused. The one
// way past it is named — futureArgs — for a probe that models a surface still to
// come; the raw call stays in state.calls either way.
test("fake NKS drops arguments the surface snapshot does not declare, silently; futureArgs lets a probe model a pending surface", async (t) => {
  const connectWith = async (opts) => {
    const fake = await startFakeNks({ pat: PAT, ...opts });
    t.after(() => fake.stop());
    const post = (body, sid) =>
      fetch(fake.mcpUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${PAT}`,
          "content-type": "application/json",
          "user-agent": "probe",
          ...(sid ? { "mcp-session-id": sid } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
      });
    const init = await post({ method: "initialize", params: INIT });
    const sid = init.headers.get("mcp-session-id");
    const arguments_ = { action: "connect", realm: "nks-dev", karta: "931", name: "p" };
    const r = await (
      await post(
        {
          method: "tools/call",
          params: { name: "iskron_channel", arguments: { ...arguments_, not_yet_declared: "u-1" } },
        },
        sid,
      )
    ).json();
    assert.ok(!r.result?.isError, JSON.stringify(r));
    assert.equal(fake.state.calls.at(-1).arguments.not_yet_declared, "u-1", "the raw call is kept");
    return fake.state.placeArgs.find((x) => x.action === "connect");
  };
  const today = await connectWith({});
  assert.ok(today, "connect went through — no refusal");
  assert.ok(!("not_yet_declared" in today), JSON.stringify(today));
  // A probe of a pending server change opts in by name.
  const pending = await connectWith({ futureArgs: { iskron_channel: ["not_yet_declared"] } });
  assert.equal(pending?.not_yet_declared, "u-1", JSON.stringify(pending));
});

// Что из списка тулов видит харнес (bridge/narrow.ts). Список тулов — вес каждого
// запроса агента: у субагента с мостом-спутником 23 тула сервера стоили сотни тысяч
// токенов на «ответь ок». Харнес видит суженную копию, а общий кэш ответов сервера
// и ходы самого моста остаются полными. Поля iskron_channel — имена из снимка
// поверхности (fixtures/surface.json, `make surface`): сколько полей у сервера ни
// станет, мок держит их все — описания полей сокращены, кроме перечня action,
// чьё сужение проверяет проба. Режутся занятие места и сессии (mint, connect,
// sessions) и поля только их; register и revoke корпус велит агенту звать самому
// — они и их поля остаются.
const PLACE_FIELDS = ["ttl_seconds", "mute_siblings"];
const AGENT_FIELDS = ["name", "model", "attrs", "locale", "satellite_of", "channel", "standing"];
const prop = (description, type = "string") => ({ description, type });
const CHANNEL_FIELD = {
  realm: prop("Адрес графа."),
  action: prop(
    'Что сделать — одно из: mint | connect | register | list | send | sessions | revoke | history. Обязателен в каждом вызове. Передай action="?", чтобы прочесть справку.',
  ),
  name: prop("mint, connect и register: собственная половина имени этого стояния."),
  mute_siblings: prop("mint и connect: не будить тебя записями БРАТЬЕВ.", "boolean"),
  standing: prop("send и revoke: какое именно стояние роли."),
  model: prop("mint, connect и register: какая модель стоит на этом месте."),
  attrs: { description: "mint, connect и register: собственное описание места." },
  satellite_of: {
    anyOf: [prop("mint, connect и register: открыть это место СПУТНИКОМ."), { type: "null" }],
  },
  locale: prop("mint, connect и register: язык, на котором платформа говорит с местом."),
  karta: prop("Чьё это стояние; у send — роль АДРЕСАТА."),
  channel: prop("Только revoke: собственный id МЕСТА."),
  text: prop("Только send: слова, которые получит адресат."),
  ttl_seconds: prop(
    "Для mint и connect: сколько канал может простоять без жизни сокета.",
    "number",
  ),
};
const SURFACE_ARGS = JSON.parse(
  readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8"),
).args;
const SERVER_TOOLS = [
  {
    name: "iskron_channel",
    description: 'Открывает, читает, пишет и закрывает стояние роли. action="?" открывает справку.',
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: Object.fromEntries(
        SURFACE_ARGS.iskron_channel.map((f) => [
          f,
          CHANNEL_FIELD[f] ?? prop("Поле iskron_channel."),
        ]),
      ),
    },
  },
  ...["iskron_case", "iskron_look", "iskron_orient", "iskron_search", "iskron_history"].map(
    (name) => ({
      name,
      description: `Тул сервера ${name}.`,
      inputSchema: { type: "object", properties: { realm: prop("Адрес графа.") } },
    }),
  ),
  {
    // Описание пишущего тула у сервера длиннее 2048 знаков — предела, до которого
    // Claude Code режет описание.
    name: "iskron_add_vimarsha",
    description: "Создаёт вопрошание. ".repeat(160),
    inputSchema: { type: "object", properties: { realm: prop("Адрес графа.") } },
  },
  {
    name: "iskron_batch",
    description: "Атомарная дельта. ".repeat(160),
    inputSchema: { type: "object", properties: { realm: prop("Адрес графа.") } },
  },
];
const namesOf = (list) => (list.result?.tools ?? []).map((x) => x.name).sort();

test("every bridge: the harness sees iskron_channel without the place moves and their fields, the cache keeps them, and the bridge's own connect and register still go out", async (t) => {
  const fake = await startFakeNks({ pat: PAT, tools: SERVER_TOOLS });
  const dir = mkdtempSync(join(tmpdir(), "iskron-narrow-"));
  const bridge = startBridge(fake.mcpUrl, dir);
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
  });
  assert.ok((await bridge.call("initialize", INIT)).result);
  const list = await bridge.call("tools/list");
  const byName = Object.fromEntries((list.result?.tools ?? []).map((x) => [x.name, x]));
  // A session bridge keeps every tool.
  assert.deepEqual(namesOf(list), [...SERVER_TOOLS.map((x) => x.name), "iskron_stand"].sort());
  const channel = byName.iskron_channel;
  for (const f of PLACE_FIELDS)
    assert.ok(!(f in channel.inputSchema.properties), `the harness must not see ${f}`);
  for (const f of ["realm", "action", "karta", "text", ...AGENT_FIELDS])
    assert.ok(f in channel.inputSchema.properties, `${f} stays`);
  // register and revoke stay the agent's: the corpus has it name itself and revoke.
  assert.match(
    channel.inputSchema.properties.action.description,
    /одно из: register \| list \| send \| revoke \| history\./,
  );
  // The bridge's lines stand FIRST: Claude Code cuts a description at 2048 characters.
  assert.ok(
    channel.description.startsWith("[мост]") &&
      channel.description.indexOf('action="leave"') < channel.description.indexOf("Открывает"),
    channel.description,
  );
  // Write tools reach the harness as the server sent them: the bridge adds no line (#7557).
  for (const name of ["iskron_add_vimarsha", "iskron_batch"]) {
    const served = SERVER_TOOLS.find((x) => x.name === name).description;
    assert.equal(byName[name].description, served, `${name}: byte for byte`);
  }
  // The shared answers cache keeps the server's whole schema: other bridges read it.
  const cached = JSON.parse(
    readFileSync(
      join(
        dir,
        readdirSync(dir).find((f) =>
          f.endsWith(".server-answers.graph-case-settings-oracle-collab"),
        ),
      ),
      "utf8",
    ),
  ).tools.tools.find((x) => x.name === "iskron_channel");
  for (const f of PLACE_FIELDS) assert.ok(f in cached.inputSchema.properties, `cache keeps ${f}`);
  // The bridge still makes the moves itself.
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!r.result?.isError, textOf(r));
  const sent = sentToChannel(fake).filter((x) => x.name === "proba");
  assert.ok(
    sent.some((x) => x.action === "connect"),
    JSON.stringify(sent),
  );
  assert.ok(
    sent.some((x) => x.action === "register"),
    JSON.stringify(sent),
  );
});

// Снимок поверхности (`make surface`) идёт через мост клиентом export-surface —
// так его называет scripts/bridge-stdio.mjs (SURFACE_CLIENT в js/shared/clients.ts).
// Он получает сырую схему сервера: иначе снимок унёс бы суженную, а фейк NKS
// по снимку стал бы резать аргументы, которые мост шлёт сам.
test("the surface export through the bridge gets the server's whole iskron_channel schema", async (t) => {
  const fake = await startFakeNks({ pat: PAT, tools: SERVER_TOOLS });
  const bridge = startBridge(fake.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-surface-")));
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
  });
  const init = { ...INIT, clientInfo: { name: "export-surface", version: "0" } };
  assert.ok((await bridge.call("initialize", init)).result);
  const list = await bridge.call("tools/list");
  const channel = list.result.tools.find((x) => x.name === "iskron_channel");
  assert.deepEqual(
    Object.keys(channel.inputSchema.properties).sort(),
    Object.keys(SERVER_TOOLS[0].inputSchema.properties).sort(),
  );
  assert.equal(
    channel.inputSchema.properties.action.description,
    SERVER_TOOLS[0].inputSchema.properties.action.description,
  );
});

test("satellite with --tools: the harness sees exactly the named tools plus iskron_stand; a tool outside the set is refused aloud; a re-opened session is not a changed list", async (t) => {
  const fake = await withCaller(t);
  fake.state.tools = SERVER_TOOLS; // the server's list, not the fake's stub
  // Short names and full ones both name a tool; iskron_stand comes by itself.
  const sat = await satelliteBridge(t, fake, { args: ["--tools", "case,iskron_look"] });
  const list = await sat.call("tools/list");
  assert.deepEqual(namesOf(list), ["iskron_case", "iskron_look", "iskron_stand"]);
  const before = fake.state.calls.length;
  const refused = await sat.call("tools/call", {
    name: "iskron_add_vimarsha",
    arguments: { realm: "nks-dev" },
  });
  assert.equal(refused.result?.isError, true, textOf(refused));
  assert.match(textOf(refused), /нет в наборе этого моста/, textOf(refused));
  assert.ok(
    !fake.state.calls.slice(before).some((c) => c.name === "iskron_add_vimarsha"),
    "the refused call never reached the server",
  );
  // The seat is still taken by the bridge's own moves.
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  // The server session turns over: the bridge re-reads the list and compares it with
  // what the harness saw — the narrowed one — so nothing changed, nothing is said.
  const inits = fake.state.initSids.length;
  await fake.control({ kill_session: true });
  const look = await sat.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "nks-dev" },
  });
  assert.ok(!look.error, JSON.stringify(look));
  await new Promise((r) => setTimeout(r, 800));
  assert.ok(fake.state.initSids.length > inits, "the server session was re-opened");
  assert.ok(
    !sat.notifications.some((n) => n.method === "notifications/tools/list_changed"),
    `a narrowed list compared with a whole one reads as a change: ${sat.stderr}`,
  );
});

// Сужение — только по флагу: ролевые файлы без --tools и мост новой сборки дают
// субагенту прежний полный набор, и новый мост один ничего не ломает.
test("satellite without --tools: the harness sees every tool, and a call to any of them goes through", async (t) => {
  const fake = await withCaller(t);
  fake.state.tools = SERVER_TOOLS;
  const sat = await satelliteBridge(t, fake);
  assert.deepEqual(
    namesOf(await sat.call("tools/list")),
    [...SERVER_TOOLS.map((x) => x.name), "iskron_stand"].sort(),
  );
  const r = await sat.call("tools/call", {
    name: "iskron_add_vimarsha",
    arguments: { realm: "nks-dev" },
  });
  assert.doesNotMatch(textOf(r), /нет в наборе/, textOf(r));
  assert.ok(
    fake.state.calls.some((c) => c.name === "iskron_add_vimarsha"),
    "the call reached the server",
  );
});

// Занятость — ходом моста, который и приносит агенту кадры (решение владельца,
// граф nks-dev: #6509): iskron_stand со status на месте, которое мост уже держит,
// только ставит строку — без доски, connect, register, хука и стука; роль и имя —
// те же или опущены; пустой status снимает. Сторожа нет — команда слушания тут же.
test("iskron_stand with status on the seat this bridge holds only sets the busy line — no board, connect, register, hook or knock; an empty status clears it", async (t) => {
  const { fake, dir, bridge } = await ready(t);
  await fake.control({ rooms: [{ karta: "3505", address: "@tester:thread-k2" }] });
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const seat = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await stand({ ...seat, room: "@tester:thread-k2", status: "на вахте" });
  assert.ok(!first.result?.isError, textOf(first));
  const key = / watchdog (\S+)/.exec(textOf(first))?.[1];
  assert.ok(key, textOf(first));
  const before = { ...(await fake.control({})).counts };
  const channelCalls = sentToChannel(fake).length;
  const sends = fake.state.sends.length;
  const untouched = async (what) => {
    const now = (await fake.control({})).counts;
    for (const c of ["connect", "register_standing", "list", "webhooks_added"])
      assert.equal(now[c], before[c], `${what}: ${c} must not move`);
    assert.equal(sentToChannel(fake).length, channelCalls, `${what}: no iskron_channel call`);
    assert.equal(fake.state.sends.length, sends, `${what}: no knock`);
  };

  const same = await stand({ ...seat, status: "пишу пробу" });
  const text = textOf(same);
  assert.ok(!same.result?.isError, text);
  assert.equal(text.split("\n")[0], `занятость @tester:proba: пишу пробу`, text);
  assert.equal(fake.state.status, "пишу пробу");
  assert.match(text, /Сторож к этому месту не прицеплен/, "no watchdog — the listen line comes");
  assert.ok(text.includes(` watchdog ${key}`), text);
  await untouched("same seat");

  const bare = await stand({ realm: "nks-dev", status: "только граф" });
  assert.ok(!bare.result?.isError, textOf(bare));
  assert.equal(textOf(bare).split("\n")[0], `занятость @tester:proba: только граф`, textOf(bare));
  assert.equal(fake.state.status, "только граф");
  await untouched("realm and status only");

  const wd = spawn(NODE, [FILE, "watchdog", key], {
    env: { ...process.env, ISKRON_BRIDGE_AUTH_DIR: dir, ISKRON_BRIDGE_NO_UPDATE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => wd.kill());
  let out = "";
  const heard = await new Promise((res) => {
    wd.stdout.on("data", (c) => {
      out += c;
      if (/"type":"hello"|слушаю стояние/.test(out)) res(true);
    });
    setTimeout(() => res(false), 10_000).unref();
  });
  assert.ok(heard, `the watchdog did not attach:\n${out}`);
  const cleared = await stand({ realm: "nks-dev", karta: "#931", status: "" });
  assert.ok(!cleared.result?.isError, textOf(cleared));
  assert.equal(
    textOf(cleared),
    `занятость @tester:proba: (снята)`,
    "a heard seat gets the one line",
  );
  assert.equal(fake.state.status, "", "an empty status clears the line");
  await untouched("clearing");

  // Старт двери несёт model — он сверяет место: register, не одна занятость.
  const restart = await stand({ ...seat, model: "opus-5", status: "снова на вахте" });
  const said = textOf(restart);
  assert.ok(!restart.result?.isError, said);
  assert.match(said, /сокет уже держит этот мост — register/, said);
  assert.match(said, /^занятость @\S+: снова на вахте$/m, said);
  const now = (await fake.control({})).counts;
  assert.equal(now.register_standing, before.register_standing + 1, "the start registers");
  assert.equal(now.list, before.list + 1, "the start reads the board");
  assert.equal(now.connect, before.connect, "a held seat is not rotated");
});

// Строка длиннее 64 ложится обрезанной по слову, ответ — 200 с warnings[]
// trimmed_to_limit (#6729, нудж #6730, дело №234): мост называет агенту принятую
// строку и нудж, а не отправленную.
test("a busy line the server trims: every status move names the accepted line and the nudge", async (t) => {
  const { fake, dir, bridge } = await ready(t);
  await fake.control({ statusTrim: true });
  const long = "пишу пробу обрезки строки занятости, которая намеренно длиннее шестидесяти знаков";
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const seat = { realm: "nks-dev", karta: 931, name: "proba" };
  const check = (reply, what) => {
    const text = textOf(reply);
    assert.ok(!reply.result?.isError, `${what}: ${text}`);
    assert.ok(fake.state.status.endsWith("…") && fake.state.status !== long, fake.state.status);
    assert.ok(
      text.includes(`: ${fake.state.status}; строка обрезана сервером: переназови: обрезано до 64`),
      `${what}: ${text}`,
    );
    // #289: the limit in characters and the cut tail, on the POST path too.
    assert.match(text, /предел — 64 знаков.*; срезано: «[^»]+знаков»/, `${what}: ${text}`);
    assert.ok(
      !text.includes(long),
      `${what}: the sent line is named, not the accepted one:\n${text}`,
    );
  };
  check(await stand({ ...seat, status: long }), "taking the seat");
  check(await stand({ realm: "nks-dev", status: long }), "status only");
  check(
    await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action: "status", text: long },
    }),
    "action status",
  );
  // Принятая строка — doing верхнего уровня ответа; поля внутри предупреждения мост не читает.
  await fake.control({ statusTrim: "stray" });
  const stray = textOf(await stand({ realm: "nks-dev", status: long }));
  assert.ok(
    stray.includes(`: ${fake.state.status}; строка обрезана сервером: переназови`),
    `the accepted line is the answer's top-level doing:\n${stray}`,
  );
  assert.ok(!stray.includes("не эта строка"), `a field inside the warning was read:\n${stray}`);
  // Ответ без doing (прежний сервер): отправленная строка за принятую не выдаётся.
  await fake.control({ statusTrim: "old" });
  const old = textOf(await stand({ realm: "nks-dev", status: long }));
  assert.ok(!old.includes(long), `the sent line named as accepted:\n${old}`);
  assert.ok(
    old.includes(`: ${fake.state.status}; строка обрезана сервером: переназови`),
    `the accepted line, by the server's trimming rule:\n${old}`,
  );
  // Слово, кончающееся ровно на пределе, остаётся целым.
  const edge = `${"а".repeat(30)} ${"б".repeat(32)} вввв`;
  const atEdge = textOf(await stand({ realm: "nks-dev", status: edge }));
  assert.equal(fake.state.status, `${"а".repeat(30)} ${"б".repeat(32)}…`);
  assert.ok(atEdge.includes(`: ${fake.state.status};`), `a word at the limit was cut:\n${atEdge}`);
  // В держание ложится принятая строка: возврат места не опубликует отправленную.
  const held = readdirSync(join(dir, "standings"))
    .filter((f) => f.endsWith(".hold"))
    .map((f) => JSON.parse(readFileSync(join(dir, "standings", f), "utf8")).status);
  assert.ok(held.length && !held.includes(long), `the hold record: ${JSON.stringify(held)}`);
  assert.ok(held.includes(fake.state.status), `the hold record: ${JSON.stringify(held)}`);
  // Строка, которую сервер принял иной без предупреждения, — та же: слово называет doing ответа.
  await fake.control({ statusTrim: true, statusNormalize: true });
  const loose = "занят   пробой";
  const norm = textOf(await stand({ realm: "nks-dev", status: loose }));
  assert.equal(fake.state.status, "занят пробой");
  assert.ok(norm.includes(": занят пробой"), `the accepted line is named:\n${norm}`);
  assert.ok(!norm.includes(loose), `the sent line named as accepted:\n${norm}`);
  await fake.control({ statusNormalize: false });
  // Прежний сервер: отказ 422 приходит целиком, как прежде.
  await fake.control({ statusTrim: false });
  const refused = await stand({ realm: "nks-dev", status: long });
  assert.ok(refused.result?.isError, textOf(refused));
  assert.match(textOf(refused), /Отказано \(422\)/);
});

// realm + status без karta, когда занятость не ставится, — отказ называет почему (#6509).
test("iskron_stand with realm and status only says why it is no busy line: no seat in the graph, or the seat was left by word", async (t) => {
  const { fake, bridge } = await ready(t);
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const none = await stand({ realm: "nks-dev", status: "занят" });
  assert.equal(none.result?.isError, true, textOf(none));
  assert.match(textOf(none), /такого места нет/, textOf(none));
  const stood = await stand({ realm: "nks-dev", karta: 931, name: "proba" });
  assert.ok(!stood.result?.isError, textOf(stood));
  // Каждая причина — своим словом, не общим «несёт аргументы занятия».
  const why = async (args, re) => {
    const r = await stand({ realm: "nks-dev", status: "занят", ...args });
    assert.equal(r.result?.isError, true, textOf(r));
    assert.match(textOf(r), re, textOf(r));
    return textOf(r);
  };
  await why({ name: "drugoe" }, /имя drugoe, а мост держит здесь proba/);
  await why({ room: "@tester:k" }, /вызов несёт room/);
  // Список один с плагином OpenCode (shared/busyargs.ts): room_karta — занятие места.
  await why({ room_karta: "#1226" }, /вызов несёт room_karta/);
  await why({ cwd: "/nowhere/at/all" }, /каталог \/nowhere\/at\/all не существует/);
  await why({ satellite_of: "@tester:kto-to" }, /не спутник места @tester:kto-to/);
  const left = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "leave" },
  });
  assert.ok(!left.result?.isError, textOf(left));
  const posts = fake.state.counts.status_posts;
  const parked = await stand({ realm: "nks-dev", status: "занят" });
  assert.equal(parked.result?.isError, true, textOf(parked));
  assert.match(textOf(parked), /ушёл словом \(leave\)/, textOf(parked));
  assert.doesNotMatch(textOf(parked), /такого места нет/, textOf(parked));
  assert.equal(fake.state.counts.status_posts, posts, "nothing is posted");
});

// Плагин OpenCode подставляет satellite_of каждому iskron_stand дочерней сессии:
// на держимом месте-спутнике и такой вызов со status — только занятость (#6509).
test("satellite: iskron_stand with status and satellite_of on the held .sub-N seat only sets the busy line", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  const connects = fake.state.counts.connect;
  const registers = fake.state.counts.register_standing;
  const lists = fake.state.counts.list;
  const s = await standAs(sat, { ...SAT_ARGS, status: "спутник пишет" });
  assert.ok(!s.result?.isError, textOf(s));
  assert.equal(
    textOf(s).split("\n")[0],
    `занятость @tester:${CALLER}.sub-1: спутник пишет`,
    textOf(s),
  );
  assert.equal(fake.state.status, "спутник пишет");
  assert.equal(fake.state.counts.connect, connects, "no connect");
  assert.equal(fake.state.counts.register_standing, registers, "no register");
  assert.equal(fake.state.counts.list, lists, "no board read");
});

// A satellite's model is the harness's (#7591): a full stand without it means the harness
// did not name one — the seat's earlier model goes, not published again; a new one replaces it.
test("satellite: a repeated full stand without a model drops the seat's earlier model; a new model replaces it", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const lastModel = () => {
    const p = fake.state.placeArgs.filter((x) => x.name === `${CALLER}.sub-1`).at(-1);
    assert.ok(p, JSON.stringify(fake.state.placeArgs));
    return p.model;
  };
  const a = await standAs(sat, { ...SAT_ARGS, model: "model-a" });
  assert.ok(!a.result?.isError, `${textOf(a)}\n${sat.stderr}`);
  assert.equal(lastModel(), "model-a");
  // The seat as the api keeps it: register without model leaves the earlier one (#4032).
  const [id] = [...fake.state.seatModels].find(([, m]) => m === "model-a") ?? [];
  assert.ok(id, JSON.stringify([...fake.state.seatModels]));
  const registers = fake.state.counts.register_standing;
  const none = await standAs(sat, SAT_ARGS);
  assert.ok(!none.result?.isError, textOf(none));
  assert.ok(fake.state.counts.register_standing > registers, "the repeat registers the seat");
  assert.equal(lastModel(), undefined, "no model from the harness — none on the seat");
  assert.equal(fake.state.seatModels.get(id), undefined, "the api no longer keeps model-a");
  const patch = fake.state.seatPatches.find((x) => x.id === id);
  assert.deepEqual(patch?.body, { model: null }, JSON.stringify(fake.state.seatPatches));
  assert.match(patch.auth ?? "", /^Bearer /, "with the key that opened the seat");
  assert.equal(patch.realm, "r5", "the seat's graph, as the api requires (#99, #15404)");
  assert.doesNotMatch(textOf(none), /not cleared|не снята/, textOf(none));
  const b = await standAs(sat, { ...SAT_ARGS, model: "model-b" });
  assert.ok(!b.result?.isError, textOf(b));
  assert.equal(lastModel(), "model-b");
  assert.equal(fake.state.seatModels.get(id), "model-b");
});

// The clearing PATCH refused (#7591): the stand still stands, and its answer says in one line
// that the earlier model stays.
test("satellite: a refused clearing of the seat's model leaves the stand standing and says so", async (t) => {
  const fake = await withCaller(t);
  const sat = await satelliteBridge(t, fake);
  const a = await standAs(sat, { ...SAT_ARGS, model: "model-a" });
  assert.ok(!a.result?.isError, `${textOf(a)}\n${sat.stderr}`);
  fake.state.seatPatchRefuse = 503;
  const none = await standAs(sat, SAT_ARGS);
  assert.ok(!none.result?.isError, textOf(none));
  assert.ok(fake.state.seatPatches.length > 0, "the clearing was tried");
  const said = textOf(none)
    .split("\n")
    .filter((l) => /не снята/.test(l));
  assert.equal(said.length, 1, textOf(none));
  assert.match(said[0], /Прежняя модель места не снята \(503/, said[0]);
});

// On public addresses a direct call names the seat's graph rN (#15404) — it is the address's own
// half: the clearing PATCH of a seat held as r5, no graph list answered and no hello taught its
// @owner/slug, carries r5 in X-NKS-Realm, never the bare number the former resolver read.
test("satellite: the model-clearing PATCH of a seat held as r5 names its graph r5", async (t) => {
  const fake = await withCaller(t);
  fake.state.realmResult = { isError: true, content: [{ type: "text", text: "list refused" }] };
  // Without a list the delegated seat must stay closed (#15231).
  await fake.control({ ws_mute: true, apiRealmsDown: true });
  const sat = await satelliteBridge(t, fake);
  const args = { ...SAT_ARGS, realm: "r5" };
  const unknown = await standAs(sat, args);
  assert.ok(unknown.result?.isError, textOf(unknown));
  assert.match(textOf(unknown), /не удалось подтвердить тип графа r5/);
  // LAB №7179 [41]: the list confirms a project without providing an @owner alias.
  Object.assign(
    fake.state.realms.find((r) => r.short === "r5"),
    {
      handleless: true,
      slug: "nks-dev",
    },
  );
  await fake.control({ apiRealmsDown: false });
  assert.ok(!(await standAs(sat, { ...args, model: "model-a" })).result?.isError, sat.stderr);
  const none = await standAs(sat, args);
  assert.ok(!none.result?.isError, textOf(none));
  assert.deepEqual(
    fake.state.seatPatches.map((x) => x.realm),
    ["r5"],
    textOf(none),
  );
  assert.doesNotMatch(textOf(none), /не снята/, textOf(none));
});

// Поля structuredContent вместо прозы (#6637, дело №186): сервер кладёт их рядом с
// текстом ключами api ({action, seats[]}, отказ — _meta["iskron/refusal"]), и мост
// читает поле, когда оно есть и по форме, — проза тогда хоть на другом языке. Без
// полей — прежний шаблон и строка в лог.
test("structured channel board accepts a null inbound without falling back to prose", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({
    structured: true,
    garble: true,
    places: [{ karta: 931, name: "other", listening: true }],
  });
  fake.state.places.get("931:other").incoming = null;
  const reply = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { action: "register", realm: "nks-dev", karta: 931, name: "other" },
  });
  assert.equal(fake.state.lastStructured?.seats?.[0]?.inbound, null, "the board carried null");
  assert.ok(reply.result?.isError, "another listener is not overwritten");
  assert.doesNotMatch(bridge.stderr, /structuredContent iskron_channel list:.*prose template/);
});

test("hearing watchdog with a live socket needs no upstream board read", async (t) => {
  const { fake, bridge } = await ready(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "watch-probe" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  await until(() => fake.state.ws.size === 1, "the live socket");
  const before = fake.state.calls.length;
  for (let n = 0; n < 3; n++) {
    const check = await bridge.call("iskron/check", {});
    assert.equal(check.result?.listening, true, JSON.stringify(check));
  }
  const lists = fake.state.calls
    .slice(before)
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "list");
  assert.deepEqual(lists, [], "live hearing must not poll the board");
});

// Занятое место: после hello прошло больше кадров, чем держит кольцо (RING), — hello из
// кольца вытеснен, а слух этим открытием доказан: доска сторожу всё равно не нужна.
test("hearing watchdog needs no upstream board read once the ring has lost the hello", async (t) => {
  const { fake, bridge } = await ready(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "busy-probe" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  await until(() => fake.state.ws.size === 1, "the live socket");
  const frames = Array.from({ length: 25 }, (_, i) =>
    JSON.stringify({ id: `busy-${i}`, type: "message", body: `frame ${i}` }),
  );
  await fake.control({ ws_send_many: frames });
  const delivered = () =>
    bridge.notifications.filter(
      (n) => n.params?.logger === "iskron-channel" && n.params?.data?.frame?.type === "message",
    ).length;
  await until(() => delivered() >= frames.length, "the frames past the hello");
  const before = fake.state.calls.length;
  for (let n = 0; n < 3; n++) {
    const check = await bridge.call("iskron/check", {});
    assert.equal(check.result?.listening, true, JSON.stringify(check));
  }
  const lists = fake.state.calls
    .slice(before)
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "list");
  assert.deepEqual(lists, [], "a proven socket lost its hello in the ring — still no board read");
});

test("structuredContent: board, register and connect fields carry iskron_stand through prose of a form the bridge does not know", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ structured: true, garble: true });
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  const first = await stand({ realm: "nks-dev", karta: 931, name: "proba" });
  assert.ok(!first.result?.isError, `${textOf(first)}\n${bridge.stderr}`);
  // Своё место на доске полей — слушает этот мост: только register.
  const again = await stand({ realm: "nks-dev", karta: 931, name: "proba" });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(fake.state.counts.connect, 1, "the held place is not rotated");
  // id места рядом — из seats[0].seat_id register: занятость доходит.
  const beside = await stand({ realm: "@nks/drugoy", karta: 48, name: "proba-b" });
  assert.ok(!beside.result?.isError, textOf(beside));
  assert.doesNotMatch(textOf(beside), /register id места не назвал/, textOf(beside));
  const busy = await stand({ realm: "@nks/drugoy", status: "место рядом" });
  assert.ok(!busy.result?.isError, textOf(busy));
  assert.equal(fake.state.status, "место рядом");
  // Сторож читает слух и недоставленное из полей.
  await fake.control({ places: [{ karta: "931", name: "proba", listening: true, pending: 3 }] });
  const check = await bridge.call("iskron/check", {});
  assert.equal(check.result?.listening, true, JSON.stringify(check));
  assert.equal(
    check.result.pending,
    undefined,
    "local hearing cannot know the board's pending count",
  );
  assert.doesNotMatch(bridge.stderr, /the prose template/, bridge.stderr);
});

// Неполные поля (nks-mcp 0.104.1, дело №186 [36]): выброшенный ряд (dropped) или
// данные, не прошедшие целиком (incomplete), — не доска: проза.
test("structuredContent: fields with dropped rows are not the board — the prose finds the held place", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ structured: true });
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const first = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!first.result?.isError, textOf(first));
  await fake.control({ fieldsDamage: "dropped" });
  const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(fake.state.lastStructured?.dropped, 1, "the fake dropped a row");
  assert.equal(fake.state.counts.connect, 1, "the held place is not rotated");
  assert.match(
    bridge.stderr,
    /structuredContent iskron_channel list: fields incomplete — the prose template/,
  );
});

test("structuredContent: incomplete fields — {action, incomplete} — send iskron_stand to the prose and say so", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ structured: true, fieldsDamage: "incomplete" });
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!r.result?.isError, textOf(r));
  assert.equal(fake.state.lastStructured?.incomplete, true, "the fake cut the fields");
  for (const what of ["iskron_channel list", "iskron_channel register"])
    await waitUntil(
      () =>
        bridge.stderr.includes(`structuredContent ${what}: fields incomplete — the prose template`),
      `the ${what} incomplete-fields line on stderr`,
    );
});

test("structuredContent: without fields the prose path stands and the log says so once; fields of another form fall back too", async (t) => {
  const { bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const r = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!r.result?.isError, textOf(r));
  assert.match(
    bridge.stderr,
    /structuredContent iskron_channel list: no field — the prose template/,
  );
  await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.equal(
    bridge.stderr.match(/iskron_channel list: no field/g)?.length,
    1,
    "one line per move, not per read",
  );
  // Поле другой формы — не догадка: доска читается прозой, как была.
  const { fake: f2, bridge: b2 } = await ready(t);
  await f2.control({
    structured: true,
    places: [{ karta: "931", name: "chuzhoe", listening: true, pending: "много" }],
  });
  const other = await b2.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "chuzhoe" },
  });
  // Прозой доска прочитала держателя: место его не перехватывается — рядом, на chuzhoe.2 (#6706).
  assert.match(textOf(other), /стояние \S*chuzhoe\.2 — роль/, textOf(other));
  assert.equal(
    f2.state.placeArgs.filter((p) => p.action === "connect").at(-1)?.name,
    "chuzhoe.2",
    "the one connect is for the seat beside; the holder's seat is not rotated",
  );
  assert.match(
    b2.stderr,
    /iskron_channel list: field off its form — the prose template/,
    b2.stderr,
  );
});

// Живость места — только status api (state): иное значение живым не читается.
test("structuredContent: a seat of the former name is alive only by state active — another state is not", async (t) => {
  const repo = mkdtempSync(join(tmpdir(), "iskron-legacy-"));
  const g = (...a) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo });
  g("init", "-q", "-b", "main");
  g("commit", "-q", "--allow-empty", "-m", "x");
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "h.r.opus", cwd: repo };
  await fake.control({
    structured: true,
    places: [{ karta: "931", name: "h.r.main", listening: false, state: "expired" }],
  });
  const off = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!off.result?.isError, textOf(off));
  assert.doesNotMatch(textOf(off), /место прежнего имени/, textOf(off));
  await fake.control({
    places: [{ karta: "931", name: "h.r.main", listening: false, state: "active" }],
  });
  const on = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.match(textOf(on), /место прежнего имени @tester:h\.r\.main/, textOf(on));
});

// Отказ — правилом api (_meta["iskron/refusal"].rule), проза ему не нужна.
test("structuredContent: an unattributed refusal is told by its rule — the bridge re-binds and repeats; another rule is not repeated", async (t) => {
  const { fake, bridge } = await ready(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  const send = (text) =>
    bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action: "send", karta: 931, standing: "proba", text },
    });
  await fake.control({ structured: true, garble: true, unbind: true });
  const regs = fake.state.counts.register_standing;
  const ok = await send("первое");
  assert.ok(!ok.result?.isError, `${textOf(ok)}\n${bridge.stderr}`);
  assert.ok(fake.state.counts.register_standing > regs, "re-bound by the rule");
  await fake.control({ garble: false, unbind: true, unattributed_rule: "standing_required" });
  const before = fake.state.counts.register_standing;
  const other = await send("второе");
  assert.equal(other.result?.isError, true, textOf(other));
  assert.equal(fake.state.counts.register_standing, before, "another rule buys no register");
});

// register «места больше нет» — 422 с rule standing_not_held (дело №186 [22]); проза ему не нужна.
test("structuredContent: a replayed register refused by rule standing_not_held forgets the seat — the prose may say anything", async (t) => {
  const { fake, bridge } = await ready(t);
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  await fake.control({
    structured: true,
    garble: true,
    kill_session: true,
    standingSeatGoneNext: 1,
  });
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "list" },
  });
  assert.match(bridge.stderr, /the standing's seat is gone, forgetting it/, bridge.stderr);
  assert.doesNotMatch(bridge.stderr, /could not re-register the standing/, bridge.stderr);
});

// Гонка открытия места у register — 409 без rule: мост регистрирует ещё раз, один.
test("structuredContent: a register refused by a concurrent opening (409, no rule) is repeated once — by iskron_stand and by the replay", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ structured: true, garble: true, registerConcurrentNext: 1 });
  const stood = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  assert.ok(!stood.result?.isError, `${textOf(stood)}\n${bridge.stderr}`);
  assert.equal(fake.state.counts.register_concurrent, 1);
  await fake.control({ kill_session: true, registerConcurrentNext: 1 });
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "list" },
  });
  assert.equal(fake.state.counts.register_concurrent, 2, "the replay met the race");
  assert.match(bridge.stderr, /registering again once/, bridge.stderr);
  assert.doesNotMatch(bridge.stderr, /could not re-register the standing/, bridge.stderr);
});

test("satellite: a connect refusal is the window's only by the rule ttl_out_of_range — another rule is not retried without ttl", async (t) => {
  const fake = await withCaller(t);
  await fake.control({ structured: true, garble: true, connect_refuse_ttl: "x" });
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, SAT_ARGS);
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  assert.equal(fake.state.counts.ttl_refused, 1, "the ttl was offered once");
  const fake2 = await withCaller(t);
  await fake2.control({
    structured: true,
    connect_refuse_ttl: "Отказано (422): окно простоя вне разброса контура",
    connect_refuse_rule: "satellite_of_unknown",
  });
  const sat2 = await satelliteBridge(t, fake2);
  const r2 = await standAs(sat2, SAT_ARGS);
  assert.equal(r2.result?.isError, true, textOf(r2));
  assert.equal(fake2.state.counts.ttl_refused, 1, "no retry without ttl");
});

for (const [how, env] of [
  ["the full bridge", {}],
  [
    "through the machine's daemon",
    {
      ISKRON_BRIDGE_DAEMON: "1",
      ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
      ISKRON_BRIDGE_DAEMON_IDLE_MS: "300",
    },
  ],
])
  test(`structuredContent reaches a harness that asked for it untouched (${how}) — no socket or status address is added to it`, async (t) => {
    const { fake, bridge } = await ready(t, ASKS_FIELDS, env);
    await fake.control({ structured: true, structuredGate: true });
    const channel = (a) =>
      bridge.call("tools/call", { name: "iskron_channel", arguments: { realm: "nks-dev", ...a } });
    const fieldsOf = (reply) => {
      const sent = fake.state.structuredReplies.filter((r) => r.id === reply.id);
      assert.equal(sent.length, 1, `one server response for request ${reply.id}`);
      return sent[0].fields;
    };
    const taken = await channel({ action: "connect", karta: 931, name: "proba" });
    assert.ok(!taken.result?.isError, textOf(taken));
    assert.deepEqual(taken.result.structuredContent, fieldsOf(taken));
    assert.doesNotMatch(
      JSON.stringify(taken.result.structuredContent),
      /wss?:\/\/|\/channel\/status\//,
    );
    assert.doesNotMatch(textOf(taken), /ws:\/\/127/, "the socket stays hidden in the text");
    for (const a of [{ action: "register", karta: 931, name: "proba" }, { action: "list" }]) {
      const got = await channel(a);
      assert.ok(!got.result?.isError, textOf(got));
      assert.deepEqual(got.result.structuredContent, fieldsOf(got), a.action);
    }
    if (env.ISKRON_BRIDGE_DAEMON === "1")
      assert.match(bridge.stderr, /through the machine's bridge daemon/, bridge.stderr);
  });

// Поля по запросу (#6637, решение #6731): мост объявляет iskron/structured серверу
// всегда — в рукопожатии харнеса и в повторном, — и читает поля сам; харнесу, не
// объявившему ключ (Claude Code), structuredContent и outputSchema не отдаются:
// при полях он отдал бы модели одни поля без текста (#6707).
test("the bridge asks the server for fields on every handshake; a harness that did not ask gets the full text without structuredContent or outputSchema", async (t) => {
  const tools = SERVER_TOOLS.map((x) =>
    x.name === "iskron_channel" ? { ...x, outputSchema: { type: "object" } } : x,
  );
  const fake = await startFakeNks({ pat: PAT, tools });
  const bridge = startBridge(fake.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-fields-")));
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
  });
  assert.ok((await bridge.call("initialize", INIT)).result);
  // Рядом с полями — подсказки ожидаемого хода (#6751): их берёт сам мост.
  assert.deepEqual(fake.state.initCaps.at(-1), {
    experimental: { "iskron/structured": {}, "iskron/hints": {}, "iskron/oracle-plan": {} },
  });
  const list = await bridge.call("tools/list");
  const channelTool = (list.result?.tools ?? []).find((x) => x.name === "iskron_channel");
  assert.ok(channelTool && !("outputSchema" in channelTool), JSON.stringify(channelTool));
  await fake.control({ structured: true, structuredGate: true, garble: true });
  const stand = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "nks-dev", karta: 931, name: "proba" },
  });
  // Проза — формой, которой мост не знает: место он нашёл по полям, которые просил сам.
  assert.ok(!stand.result?.isError, textOf(stand));
  const board = await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "list" },
  });
  assert.ok(fake.state.lastStructured, "the server sent fields to the bridge");
  assert.ok(!("structuredContent" in board.result), JSON.stringify(board.result));
  assert.ok(textOf(board).length > 0, "the full text stays");
  // Повторное рукопожатие после потери сессии — тоже с ключом.
  await fake.control({ kill_session: true });
  await bridge.call("tools/call", {
    name: "iskron_channel",
    arguments: { realm: "nks-dev", action: "list" },
  });
  assert.ok(fake.state.initCaps.length >= 2, JSON.stringify(fake.state.initCaps));
  assert.deepEqual(fake.state.initCaps.at(-1), {
    experimental: { "iskron/structured": {}, "iskron/hints": {}, "iskron/oracle-plan": {} },
  });
});

test("outputSchema rides tools/list to a harness that asked for fields through the narrowing", async (t) => {
  const schema = (key) => ({
    type: "object",
    properties: { [key]: { type: "array", items: { type: "object" } } },
  });
  const tools = SERVER_TOOLS.map((x) =>
    x.name === "iskron_channel"
      ? { ...x, outputSchema: schema("seats") }
      : x.name === "iskron_add_vimarsha"
        ? { ...x, outputSchema: schema("nodes") }
        : x,
  );
  const fake = await startFakeNks({ pat: PAT, tools });
  const bridge = startBridge(fake.mcpUrl, mkdtempSync(join(tmpdir(), "iskron-out-")));
  t.after(async () => {
    await bridge.stop();
    await fake.stop();
  });
  assert.ok((await bridge.call("initialize", ASKS_FIELDS)).result);
  const list = await bridge.call("tools/list");
  const byName = Object.fromEntries((list.result?.tools ?? []).map((x) => [x.name, x]));
  assert.ok(!("mute_siblings" in byName.iskron_channel.inputSchema.properties), "narrowed");
  assert.deepEqual(byName.iskron_channel.outputSchema, schema("seats"));
  const served = SERVER_TOOLS.find((x) => x.name === "iskron_add_vimarsha");
  assert.equal(byName.iskron_add_vimarsha.description, served.description, "byte for byte");
  assert.deepEqual(byName.iskron_add_vimarsha.outputSchema, schema("nodes"));
});

// ── the owner's stop (graph nks-dev: #7439, #7440, #7493) ───────────────────
// A foreign close 4001 is the owner taking the seat off, not a dead token: the agent and its
// seat have one life, so the bridge lets the seat go with its record and binding, says
// «ты остановлен» and no automatic path takes it again — not the plugin's return or hearing
// check, not a new bridge of the same home. The name stays free: an explicit iskron_stand
// stands as usual. api 0.121.0 sends standing_ended for one seat of a live channel instead.
const STOP_KEY = "proba--931--_nks_nks-dev";
const sayStop = /место proba снято \(человеком\) — ты остановлен: работу кончи, место не занимай/;
const stoppedEv = (bridge) =>
  bridge.notifications.find((n) => n.params?.data?.kind === "stopped")?.params.data;

test("#7440: the owner's 4001 stops the doer — no second connect or held on any automatic path; the name stays free", async (t) => {
  const { fake, dir, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  const stand = (b, a) => b.call("tools/call", { name: "iskron_stand", arguments: a });
  assert.ok(!(await stand(bridge, args)).result?.isError);
  await until(() => fake.state.ws.size === 1, "the socket");
  await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
  await until(() => stoppedEv(bridge), "the stop word");
  assert.match(stoppedEv(bridge).text, sayStop);
  assert.doesNotMatch(stoppedEv(bridge).text, /connect|take/, "a stop calls for no move");
  assert.ok(!bridge.notifications.some((n) => n.params?.data?.kind === "dead"), "no dead token");
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(fake.state.counts.connect, 1, "nothing reconnects after the stop");
  const journal = () => readFileSync(join(dir, "standings.log"), "utf8");
  assert.match(journal(), /stopped proba--931--_nks_nks-dev: close 4001 \(revoked:person\)/);
  // The plugin's return and hearing check by key, a new bridge of the same home: no return.
  for (const m of ["iskron/resume", "iskron/check"]) {
    const r = await bridge.call(m, { key: STOP_KEY });
    assert.notEqual(r.result?.resumed, true, `${m}: ${JSON.stringify(r.result)}`);
  }
  const next = startBridge(fake.mcpUrl, dir);
  t.after(() => next.stop());
  assert.ok((await next.call("initialize", INIT)).result);
  const back = await next.call("iskron/resume", { key: STOP_KEY, cwd: process.cwd() });
  assert.notEqual(back.result?.resumed, true, JSON.stringify(back.result));
  assert.equal(fake.state.counts.connect, 1, "no automatic path took the stopped seat");
  assert.equal(journal().match(/ held /g)?.length, 1, journal());
  // The name is free: the human's explicit iskron_stand stands as usual.
  const again = await stand(next, args);
  assert.ok(!again.result?.isError, textOf(again));
  assert.equal(fake.state.counts.connect, 2);
});

// Review of #7440: releasing the seat flushed the open batch, so a wake reached the session
// after the stop word and woke the stopped agent again. On the stop the batch is dropped.
test("#7440: a batch the bridge still holds is dropped on the owner's 4001, not given after the stop word", async (t) => {
  const { fake, dir, bridge } = await ready(
    t,
    { ...INIT, clientInfo: { name: "opencode-iskron", version: "1" } },
    { ISKRON_BRIDGE_BACKLOG_MS: "3000" },
  );
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await until(() => fake.state.ws.size === 1, "the socket");
  await fake.control({ ws_send: JSON.stringify({ type: "hello", pending: 2 }) });
  for (const id of ["w1", "w2"])
    await fake.control({ ws_send: JSON.stringify({ id, type: "message", body: `кадр ${id}` }) });
  await new Promise((r) => setTimeout(r, 200));
  await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
  await until(() => stoppedEv(bridge), "the stop word");
  await new Promise((r) => setTimeout(r, 3500));
  const kinds = bridge.notifications.map((n) => n.params?.data?.kind).filter(Boolean);
  const after = kinds.slice(kinds.indexOf("stopped"));
  assert.ok(
    !after.some((k) => ["backlog", "frame", "stale", "resumed"].includes(k)),
    `nothing wakes the session after the stop: ${after}`,
  );
  assert.ok(!kinds.includes("backlog"), `the held batch is not given at all: ${kinds}`);
  const journal = readFileSync(join(dir, "standings.log"), "utf8");
  assert.match(
    journal,
    /stopped proba--931--_nks_nks-dev: 2 undelivered frame\(s\) dropped/,
    journal,
  );
});

test("#7440: standing_ended for the main seat is the same stop as the owner's 4001", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await until(() => fake.state.ws.size === 1, "the socket");
  const id = [...fake.state.channels.values()][0].places.values().next().value.standing_id;
  await fake.control({
    ws_send: JSON.stringify({ type: "standing_ended", standing_id: id, by: "person" }),
  });
  await until(() => stoppedEv(bridge), "the stop word");
  assert.match(stoppedEv(bridge).text, sayStop);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(fake.state.counts.connect, 1, "nothing reconnects after the stop");
});

// A seat put out for silence (#8121): standing_ended carries reason "silent" and no `by` —
// the same stop, worded as the platform's, and nothing takes the seat again.
test("#8121: standing_ended with reason silent stops and names the silence, no reconnect", async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: 931, name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await until(() => fake.state.ws.size === 1, "the socket");
  const id = [...fake.state.channels.values()][0].places.values().next().value.standing_id;
  await fake.control({
    ws_send: JSON.stringify({ type: "standing_ended", standing_id: id, reason: "silent" }),
  });
  await until(() => stoppedEv(bridge), "the stop word");
  assert.match(stoppedEv(bridge).text, /снято \(платформой: после побудки о живости/);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(fake.state.counts.connect, 1, "nothing reconnects after the stop");
});

// Case №1046 (19.10 00:21Z): the platform put out a sibling's seat for silence and a live seat
// stopped — a bridge that never learnt its seat's id took standing_ended for any id as its own.
// Without the id the frame must be addressed to the very seat it ends: another seat's frame, or
// one that names no seat by id, stops nobody; one addressed to this seat by id is still the stop.
// On public addresses a seat's number is part of every hello and register (#15404), so the bridge
// always knows its own: what is left of the case is the seat the frame names.
const SOSED = { to_standing: "@tester:sosed.sub-5", to_standing_id: "s5" };
const ENDED_UNKNOWN = [
  ["another seat, addressed to it", SOSED, false],
  ["another seat, addressed to this one", { to_standing: "@tester:proba", to: "own" }, false],
  ["another seat, no addressee", {}, false],
  ["a seat addressed by name only", { to_standing: "@tester:proba" }, false],
  ["this seat by number and name", { to_standing: "@tester:proba", to: "own" }, true],
];
for (const [what, { to, ...rest }, stops] of ENDED_UNKNOWN)
  test(`#1046: standing_ended of a seat the bridge holds or not — ${what}: ${stops ? "the stop" : "no stop"}`, async (t) => {
    const { fake, bridge } = await ready(t);
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await until(() => fake.state.ws.size === 1, "the socket");
    await new Promise((r) => setTimeout(r, 200));
    const own = [...fake.state.channels.values()][0].places.values().next().value.standing_id;
    await fake.control({
      ws_send: JSON.stringify({
        type: "standing_ended",
        standing_id: stops ? own : "s5",
        reason: "silent",
        ...rest,
        ...(to ? { to_standing_id: own } : {}),
      }),
    });
    if (stops) {
      await until(() => stoppedEv(bridge), "the stop word");
      return;
    }
    // The seat hears on: a word sent after the end is given to the session, and no stop came.
    await fake.control({ ws_say: { name: "proba", text: "после чужого конца", id: "after-s5" } });
    await until(
      () => JSON.stringify(bridge.notifications).includes("после чужого конца"),
      "the word after another seat's end",
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!stoppedEv(bridge), `another seat's end stops nobody:\n${bridge.stderr}`);
    assert.equal(fake.state.ws.size, 1, "the seat's socket stays");
  });

// Review of #7440: standing_ended for the main seat outran the answer of the session's own
// revoke or close and was read as the owner's stop — the quiet release became a stopped session.
for (const action of ["revoke", "close"])
  test(`#7440: standing_ended outrunning the answer of one's own ${action} is a quiet release, not a stop`, async (t) => {
    const { fake, bridge } = await ready(t);
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await until(() => fake.state.ws.size === 1, "the socket");
    await fake.control({ endedFrame: true, revokeReplyDelayMs: 600 });
    const own = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments:
        action === "revoke"
          ? { action, realm: "nks-dev", karta: 931, standing: "proba" }
          : { action, realm: "nks-dev" },
    });
    assert.ok(!own.result?.isError, textOf(own));
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!stoppedEv(bridge), `one's own ${action} is no stop:\n${bridge.stderr}`);
    assert.match(
      bridge.stderr,
      /by this session — released quietly.*standing_ended arrived before the answer/,
      bridge.stderr,
    );
  });

test("#7440: standing_ended for a seat beside forgets that seat only — the main seat holds, no stop, no wake", async (t) => {
  const { fake, bridge, idOf } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  const before = bridge.notifications.length;
  await fake.control({
    ws_send: JSON.stringify({
      type: "standing_ended",
      standing_id: idOf(DRUGOY, "proba-b"),
      by: "self",
    }),
  });
  await until(
    () => /that seat beside is forgotten/.test(bridge.stderr),
    "the seat beside forgotten",
  );
  assert.match(bridge.stderr, /место proba-b снято \(сессией той же учётки\)/);
  const after = bridge.notifications.slice(before).map((n) => n.params?.data?.kind);
  assert.ok(
    !after.some((k) => ["stopped", "released", "dead", "lost", "frame"].includes(k)),
    `${after}`,
  );
  assert.equal(fake.state.ws.size, 1, "the main seat's socket stays");
  assert.equal(fake.state.counts.connect, 1);
});

// #6987: karta="#931" — the form the bridge itself prompts in its refusals — was compared raw
// with the held normalized 931, so one's own revoke read as another's 4001: «ты остановлен».
const OWN_FORMS = [
  ["#931", "proba"],
  ["931", "proba"],
  [931, "proba"],
  ["#931", "@tester:proba"],
];
for (const [karta, standing] of OWN_FORMS)
  test(`#6987: one's own revoke of the main seat with karta ${JSON.stringify(karta)}, standing ${standing} — a quiet release, no stop`, async (t) => {
    const { fake, bridge } = await ready(t);
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await until(() => fake.state.ws.size === 1, "the socket");
    const own = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { action: "revoke", realm: "nks-dev", karta, standing },
    });
    assert.ok(!own.result?.isError, textOf(own));
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(!stoppedEv(bridge), `one's own revoke is no stop:\n${bridge.stderr}`);
    assert.doesNotMatch(bridge.stderr, /ты остановлен/, bridge.stderr);
    assert.match(bridge.stderr, /standing revoked by this session — released quietly/);
  });

for (const karta of ["#48", "48", 48])
  test(`#6987: one's own revoke of the seat beside with karta ${JSON.stringify(karta)} — a quiet release, no stop word`, async (t) => {
    const { fake, bridge } = await twoGraphs(
      t,
      { realm: NKS, karta: 931, name: "proba" },
      { realm: DRUGOY, karta: 48, name: "proba-b" },
    );
    await fake.control({ endedFrame: true, revokeReplyDelayMs: 600 });
    const own = await bridge.call("tools/call", {
      name: "iskron_channel",
      arguments: { action: "revoke", realm: DRUGOY, karta, standing: "proba-b" },
    });
    assert.ok(!own.result?.isError, textOf(own));
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(!stoppedEv(bridge), bridge.stderr);
    assert.doesNotMatch(bridge.stderr, /ты остановлен/, bridge.stderr);
    assert.match(bridge.stderr, /seat beside \S+ released quietly/, bridge.stderr);
    assert.equal(fake.state.ws.size, 1, "the main seat's socket stays");
  });

// The control: a 4001 the session did not ask for stays the stop, whatever form its own calls use.
test('#6987: control — another\'s 4001 after a stand with karta "#931" is still the stop', async (t) => {
  const { fake, bridge } = await ready(t);
  const args = { realm: "nks-dev", karta: "#931", name: "proba" };
  assert.ok(
    !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
  );
  await until(() => fake.state.ws.size === 1, "the socket");
  await fake.control({ ws_close: 4001, ws_close_reason: "revoked:self" });
  await until(() => stoppedEv(bridge), "the stop word");
  assert.match(stoppedEv(bridge).text, /ты остановлен/);
});

// Review of #7440: the seat beside taken off by another came to its watchdog as the session's
// own release, and watchdog-codex put the count it had piled up into the thread — the end of
// a seat beside woke the doer. Each watchdog of that seat falls silent: no turn, no line, no exit.
for (const sub of ["watchdog-codex", "watchdog", "watchdog-exit"])
  test(`#7504: standing_ended for a seat beside — its ${sub} wakes nobody and stays, the piled-up count unput`, async (t) => {
    const { fake, dir, keyB, idOf } = await twoGraphs(
      t,
      { realm: NKS, karta: 931, name: "proba" },
      { realm: DRUGOY, karta: 48, name: "proba-b" },
      INIT,
      async () => {},
      { ISKRON_BRIDGE_ROOM_BATCH_MS: "200" },
    );
    const home = mkdtempSync(join(tmpdir(), "cxd-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const log = join(home, "door.log");
    writeFileSync(log, "");
    const door = await startFakeCodex(
      join(home, "app-server-control", "app-server-control.sock"),
      log,
    );
    t.after(() => door.stop());
    const proc = spawn(NODE, [FILE, sub, keyB, "--auth-dir", dir], {
      env: { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: "thread-b" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const w = { out: "", err: "" };
    proc.stdout.on("data", (c) => (w.out += c));
    proc.stderr.on("data", (c) => (w.err += c));
    t.after(() => proc.kill("SIGKILL"));
    await waitUntil(() => /слушаю стояние/.test(w.out + w.err), "the watchdog to attach");
    const idB = idOf(DRUGOY, "proba-b");
    const counted = { ...progress(44), to_standing_id: idB, to_standing: "@tester:proba-b" };
    await fake.control({ ws_send: JSON.stringify(counted) });
    await pause(800); // the batch window passed: the count waits in the watchdog, no turn
    assert.doesNotMatch(readFileSync(log, "utf8"), /turn\/start/, "a count alone starts no turn");
    const before = w.out;
    await fake.control({
      ws_send: JSON.stringify({ type: "standing_ended", standing_id: idB, by: "person" }),
    });
    await pause(1500);
    assert.doesNotMatch(readFileSync(log, "utf8"), /turn\/start/, `no turn:\n${w.err}`);
    assert.equal(w.out, before, `no line to the doer:\n${w.out}`);
    assert.equal(proc.exitCode, null, `the watchdog stays:\n${w.out}${w.err}`);
  });

// Review of #7504: standing_ended for a seat beside outran the answer of the session's own
// revoke of that seat, or of its own close of the channel, and was read as another's taking it
// off — the seat's watchdog fell silent instead of leaving with exit 0, watchdog-codex kept
// the count it had piled up. The control, another's taking it off, is the #7504 probe above.
for (const action of ["revoke", "close"])
  test(`#7504: standing_ended for a seat beside outrunning the answer of one's own ${action} — its watchdog-codex puts the count and leaves with exit 0`, async (t) => {
    const { fake, dir, bridge, keyB, idOf } = await twoGraphs(
      t,
      { realm: NKS, karta: 931, name: "proba" },
      { realm: DRUGOY, karta: 48, name: "proba-b" },
      INIT,
      async () => {},
      { ISKRON_BRIDGE_ROOM_BATCH_MS: "200" },
    );
    const home = mkdtempSync(join(tmpdir(), "cxd-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const log = join(home, "door.log");
    writeFileSync(log, "");
    const door = await startFakeCodex(
      join(home, "app-server-control", "app-server-control.sock"),
      log,
    );
    t.after(() => door.stop());
    const proc = spawn(NODE, [FILE, "watchdog-codex", keyB, "--auth-dir", dir], {
      env: { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: "thread-b" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const w = { out: "", err: "" };
    proc.stdout.on("data", (c) => (w.out += c));
    proc.stderr.on("data", (c) => (w.err += c));
    t.after(() => proc.kill("SIGKILL"));
    await waitUntil(() => /слушаю стояние/.test(w.out + w.err), "the watchdog to attach");
    const idB = idOf(DRUGOY, "proba-b");
    const counted = { ...progress(44), to_standing_id: idB, to_standing: "@tester:proba-b" };
    await fake.control({ ws_send: JSON.stringify(counted) });
    await pause(800); // the batch window passed: the count waits in the watchdog, no turn
    assert.doesNotMatch(readFileSync(log, "utf8"), /turn\/start/, "a count alone starts no turn");
    await fake.control({
      endedFrame: action === "close" ? "beside-first" : true,
      revokeReplyDelayMs: 1500,
    });
    const own = bridge.call("tools/call", {
      name: "iskron_channel",
      arguments:
        action === "revoke"
          ? { action, realm: DRUGOY, karta: 48, standing: "proba-b" }
          : { action, realm: NKS },
    });
    // Before the answer: the frame alone must already end the seat as the session's own.
    await waitUntil(() => proc.exitCode !== null, `the watchdog to leave:\n${w.out}${w.err}`);
    assert.equal(proc.exitCode, 0, `one's own release, not another's:\n${w.out}${w.err}`);
    assert.match(readFileSync(log, "utf8"), /turn\/start/, "the piled-up count is put");
    const r = await own;
    assert.ok(!r.result?.isError, textOf(r));
    assert.ok(!stoppedEv(bridge), `one's own ${action} is no stop:\n${bridge.stderr}`);
  });

// Review of #7504: a frame for the seat beside waited for the Codex door to open, the seat was
// taken off by another meanwhile, and its turn/start still went out once the door opened —
// the doer woke. The seat beside taken off cancels what waits for the door; nothing goes out.
test("#7504: a seat beside taken off while its frame waits for a slow Codex door — no turn/start after the door opens", async (t) => {
  const { fake, dir, keyB, idOf } = await twoGraphs(
    t,
    { realm: NKS, karta: 931, name: "proba" },
    { realm: DRUGOY, karta: 48, name: "proba-b" },
  );
  const home = mkdtempSync(join(tmpdir(), "cxd-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const log = join(home, "door.log");
  writeFileSync(log, "");
  const door = await startFakeCodex(
    join(home, "app-server-control", "app-server-control.sock"),
    log,
    { upgradeDelayMs: 1200 },
  );
  t.after(() => door.stop());
  const proc = spawn(NODE, [FILE, "watchdog-codex", keyB, "--auth-dir", dir], {
    env: { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: "thread-b" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const w = { out: "", err: "" };
  proc.stdout.on("data", (c) => (w.out += c));
  proc.stderr.on("data", (c) => (w.err += c));
  t.after(() => proc.kill("SIGKILL"));
  await waitUntil(() => /слушаю стояние/.test(w.out + w.err), "the watchdog to attach");
  const idB = idOf(DRUGOY, "proba-b");
  await fake.control({
    ws_send: JSON.stringify({ type: "message", id: "b-slow", to_standing_id: idB, body: "к B" }),
  });
  await pause(200); // the frame waits for the door's upgrade
  await fake.control({
    ws_send: JSON.stringify({ type: "standing_ended", standing_id: idB, by: "person" }),
  });
  await pause(2000); // the upgrade answered long ago
  assert.doesNotMatch(readFileSync(log, "utf8"), /turn\/start/, `no turn:\n${w.err}`);
  assert.equal(proc.exitCode, null, `the watchdog stays:\n${w.out}${w.err}`);
});

test("#7440: a stop without a reason names the owner or another session; revoked:self names the account's session", async (t) => {
  for (const [reason, who] of [
    ["", /снято \(владельцем или другой сессией\)/],
    ["revoked:self", /снято \(сессией той же учётки\)/],
    ["revoked:silent", /снято \(платформой: после побудки о живости не было твоего действия\)/],
  ]) {
    const { fake, bridge } = await ready(t);
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    assert.ok(
      !(await bridge.call("tools/call", { name: "iskron_stand", arguments: args })).result?.isError,
    );
    await until(() => fake.state.ws.size === 1, "the socket");
    await fake.control({ ws_close: 4001, ws_close_reason: reason });
    await until(() => stoppedEv(bridge), "the stop word");
    assert.match(stoppedEv(bridge).text, who, reason);
  }
});

// A human without a handle (#11011, #7917): the seat of that human and of their agents
// is printed and taken by the bare seat name — no "@", handle or colon; the graph stands
// in the frame beside it. The bridge takes both kinds on one board.
const BARE_NEIGHBOURS = [{ karta: "1", address: "@alari:16-m3.skills" }];
for (const fields of [false, true])
  test(`bare seat: a board with bare seats beside @-seats — iskron_stand reads them: a held name stands beside, the own seat comes back (fields: ${fields})`, async (t) => {
    const { fake, bridge } = await ready(t, fields ? ASKS_FIELDS : INIT);
    fake.state.structured = fields;
    await fake.control({
      seatHandle: "",
      rooms: BARE_NEIGHBOURS,
      places: [{ karta: "931", name: "proba", listening: true }],
    });
    const args = { realm: "nks-dev", karta: 931, name: "proba" };
    const r = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${bridge.stderr}`);
    assert.equal(placeOf(r), "proba.2", "the bare seat another holder listens on is seen");
    assert.doesNotMatch(textOf(r), /@\S*proba/, "the bare seat gets no handle");
    const connects = fake.state.counts.connect;
    const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!again.result?.isError, textOf(again));
    assert.equal(placeOf(again), "proba.2", textOf(again));
    assert.equal(fake.state.counts.connect, connects, "the own bare seat comes back, no connect");
  });

test("bare seat: satellite_of by the bare name finds the caller on a board with @-seats", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  t.after(() => fake.stop());
  fake.state.structured = true;
  await fake.control({
    seatHandle: "",
    rooms: BARE_NEIGHBOURS,
    places: [{ karta: "931", name: CALLER, listening: true }],
  });
  const sat = await satelliteBridge(t, fake);
  const r = await standAs(sat, { realm: "nks-dev", karta: 931, satellite_of: CALLER });
  assert.ok(!r.result?.isError, `${textOf(r)}\n${sat.stderr}`);
  assert.equal(placeOf(r), `${CALLER}.sub-1`, textOf(r));
});

test("bare seat: the seat beside a bare main seat gets the bare address, not «no address yet»", async (t) => {
  const { fake, bridge } = await ready(t);
  await fake.control({ seatHandle: "" });
  const stand = (args) => bridge.call("tools/call", { name: "iskron_stand", arguments: args });
  assert.ok(!(await stand({ realm: NKS, karta: 931, name: "proba" })).result?.isError);
  const b = await stand({ realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!b.result?.isError, textOf(b));
  const said = await stand({ realm: DRUGOY, status: "seat beside" });
  assert.ok(!said.result?.isError, textOf(said));
  assert.match(textOf(said), /занятость proba-b[ :]/, textOf(said));
  assert.doesNotMatch(textOf(said), /@\S*proba-b|адреса .*ещё нет/, textOf(said));
});

test("bare seat: register with spawned_for on a channel with a bare seat is not refused", async (t) => {
  const { bridge, fake } = await ready(t, ASKS_FIELDS);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  await fake.control({ seatHandle: "", rooms: BARE_NEIGHBOURS });
  const r = await bridge.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: "@nks/nks-dev", karta: "931", name: "receipt-probe", spawned_for: SPAWN },
  });
  assert.ok(!(r.error || r.result?.isError), `${textOf(r)}\n${bridge.stderr}`);
  assert.equal(placeOf(r), "receipt-probe", textOf(r));
});

// The unnamed seat of a human without a handle has no address at all (LAB, MCP 0.159.0; the
// MCP holder: its seats[] row has no standing key at all, the prose line no «· address —»): a
// lawful entry, counted, matching no seat looked up by address. An empty standing is read alike.
const UNNAMED_HUMAN = "  #1 👤 Человек 主 — живой · приёмник";
for (const [kind, structured, address] of [
  ["prose only", false, undefined],
  ["fields standing empty", true, ""],
  ["fields standing missing", true, undefined],
  ["structuredContent null", "null", undefined],
])
  test(`seat without address: the human's unnamed seat on the board — iskron_stand of the agent's own seat passes, the count holds (${kind})`, async (t) => {
    const { fake, bridge } = await ready(t, structured ? ASKS_FIELDS : INIT);
    fake.state.structured = structured;
    await fake.control({ seatHandle: "", rooms: [{ karta: "1", line: UNNAMED_HUMAN, address }] });
    const args = { realm: "nks-dev", karta: 3, name: "proba" };
    const r = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${bridge.stderr}`);
    assert.equal(placeOf(r), "proba", textOf(r));
    assert.doesNotMatch(textOf(r), /разобрано|объявляет/, textOf(r));
    const connects = fake.state.counts.connect;
    const again = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!again.result?.isError, textOf(again));
    assert.equal(placeOf(again), "proba", textOf(again));
    assert.equal(fake.state.counts.connect, connects, "the own seat comes back, no connect");
  });

// Live 09.12, case №6418 [205]: a run raised for invite 105 stood under the name of the ended
// run of invite 29, returned that run's seat from disk, and the old run's own stop order on the
// seat id stopped the new run. A launch returns from disk only a seat stood for its own pair.
for (const [label, pair, resumes] of [
  ["another launch", { ...SPAWN, invite: 105 }, false],
  ["the same launch", SPAWN, true],
])
  test(`#12863: a hold record stood for launch 7, a stand under ${label} — ${resumes ? "returned" : "not returned"} from disk`, async (t) => {
    const { fake, dir, bridge } = await ready(t, INIT, {
      ISKRON_SPAWNED_FOR: launchEnv(SPAWN),
    });
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const args = { realm: "nks-dev", karta: 931, name: "bot" };
    const stood = await bridge.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!stood.result?.isError, textOf(stood));
    await bridge.stop();
    await until(() => fake.state.ws.size === 0, "the old run's socket to close");
    const connects = fake.state.counts.connect;
    const next = startBridge(fake.mcpUrl, dir, process.cwd(), {
      ISKRON_SPAWNED_FOR: launchEnv(pair),
    });
    t.after(() => next.stop());
    assert.ok((await next.call("initialize", INIT)).result);
    const r = await next.call("tools/call", { name: "iskron_stand", arguments: args });
    assert.ok(!r.result?.isError, textOf(r));
    const log = readFileSync(join(dir, "standings.log"), "utf8");
    if (resumes) {
      assert.match(log, /resumed-from-disk bot--931/);
      assert.equal(fake.state.counts.connect, connects, "the own launch's seat comes back");
    } else {
      assert.doesNotMatch(log, /resumed-from-disk/, "another launch's seat is not taken");
      assert.equal(fake.state.counts.connect, connects + 1, "the new launch takes its own seat");
      // Another conversation's seat: this one stands beside, under the next number (#14878).
      assert.equal(placeOf(r), "bot.2", textOf(r));
    }
  });
