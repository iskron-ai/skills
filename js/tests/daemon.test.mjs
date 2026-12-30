// Пробы демона машины (bridge/daemon.ts) — шаг 2 шва «тонкий мост ↔ демон»:
// много сессий в одном демоне, каждая в своей области (shared/scope.ts); смерть
// демона посреди вызова; обновление демона при живых сессиях; окно простоя.
// Демон настоящий — `iskron.mjs daemon`; тонкие мосты поднимают его своей
// копией (умолчание; флаг ISKRON_BRIDGE_DAEMON=1 стоит ради копий, где демон
// был за флагом) либо проба поднимает его сама.
//
// ISKRON_BRIDGE_PATH наводит пробы на другую копию: у моста шага 1 подкоманда
// daemon отказывает — тонкие мосты идут полными каждый в своём процессе, и
// каждая проба здесь краснеет на том, что через один демон не идёт ничего.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { buckets, configure } from "../bridge/place-journal-store.ts";
import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { socketPathOf } from "../shared/standings.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { frameKey, launchEnv } from "./fake-addresses.mjs";
import { pastRelease, startFakeNks } from "./fake-nks.mjs";
import { delivery, ME_ID } from "./room-frames.mjs";
import { published, publishedBytes, releaseSource, VERSION } from "./skill-release.mjs";
import { status } from "./status-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const HERE = dirname(fileURLToPath(import.meta.url));
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PAT = "nks_pat_daemon";
const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "daemon-probe", version: "0" },
};
// Клиент уведомлений: кадр места доходит харнесу уведомлением MCP, а не сторожем.
const INIT_PI = { ...INIT, clientInfo: { name: "pi-iskron", version: "0" } };
const REAL_ENV = {
  ISKRON_BRIDGE_DAEMON: "1",
  ISKRON_BRIDGE_DAEMON_WAIT_MS: "10000",
  ISKRON_BRIDGE_DAEMON_TRACE: "1",
};

function startBridge(serverUrl, authDir, env = {}, args = [], path = BRIDGE) {
  const proc = spawn(NODE, [path, serverUrl, "--no-browser", "--auth-dir", authDir, ...args], {
    env: {
      ...process.env,
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ...REAL_ENV,
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  const all = [];
  const notifications = [];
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
      all.push(msg);
      if (msg.id === undefined && msg.method) notifications.push(msg);
      const w = waiters.get(msg.id);
      if (w) {
        waiters.delete(msg.id);
        w(msg);
      }
    }
  });
  proc.stderr.on("data", (c) => (stderr += c));
  let seq = 0;
  return {
    proc,
    all,
    notifications,
    get stderr() {
      return stderr;
    },
    send: (msg) => proc.stdin.write(JSON.stringify(msg) + "\n"),
    request(method, params = {}, id = ++seq) {
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`no answer for ${method} (id ${id})`)), 30_000).unref();
      });
      this.send({ jsonrpc: "2.0", id, method, params });
      return p;
    },
    stop: () =>
      proc.exitCode !== null || proc.signalCode !== null
        ? Promise.resolve()
        : new Promise((r) => {
            proc.once("exit", r);
            proc.kill("SIGKILL");
          }),
  };
}

const journalOf = (dir) => {
  try {
    return readFileSync(join(dir, "run", "daemon.log"), "utf8");
  } catch {
    return "";
  }
};
const daemonPids = (dir) =>
  [...journalOf(dir).matchAll(/ pid=(\d+) \S+ listening /g)].map((m) => +m[1]);
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const textOf = (r) => (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
const placeOf = (r) => /стояние (?:@[^:\s]+:)?(\S+) — роль/.exec(textOf(r))?.[1];
const daemonPidIn = (stderr) =>
  [...stderr.matchAll(/through the machine's bridge daemon \S+ \(pid (\d+)\)/g)].map((m) => +m[1]);

async function waitFor(what, fn, ms = 15_000) {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function withFake(fn) {
  // Смена демона: преемник открывает сокет места тем же адресом — контур вытесняет прежний.
  const fake = await startFakeNks({ pat: PAT, evictSameAddress: true });
  const dir = mkdtempSync(join(tmpdir(), "iskron-daemon-"));
  const procs = [];
  const bridge = (env, args, init = INIT) => {
    const b = startBridge(fake.mcpUrl, dir, env, args);
    procs.push(b);
    b.init = init;
    return b;
  };
  try {
    await fn({ fake, dir, bridge, procs });
  } finally {
    await Promise.all(procs.map((b) => b.stop()));
    // Сигнал доходит не сразу: живой ещё демон пишет в каталог, пока его сносят (ENOTEMPTY);
    // а преемник, поднятый передачей, встаёт в журнал и после первого залпа — бьём каждого.
    let quiet = 0;
    await waitFor(
      "the daemons gone",
      () => {
        const live = daemonPids(dir).filter(alive);
        for (const pid of live) {
          try {
            process.kill(pid, "SIGKILL");
          } catch {}
        }
        quiet = live.length ? 0 : quiet + 1;
        return quiet >= 4; // тихо несколько опросов подряд: и поздний преемник не встал
      },
      10_000,
    ).catch(() => {});
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function handshake(b, init = b.init ?? INIT) {
  const r = await b.request("initialize", init);
  assert.ok(r.result, `initialize: ${JSON.stringify(r)}\n${b.stderr}`);
  b.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  return r;
}
const stand = (b, args) => b.request("tools/call", { name: "iskron_stand", arguments: args });

for (const early of [false, true]) {
  test(`pre-initialize queue: ${early ? "requests arrive first" : "initialize arrives first"}`, async () => {
    await withFake(async ({ fake, bridge }) => {
      await fake.control({ init_hold: true });
      const b = bridge();
      await waitFor("daemon attachment", () => daemonPidIn(b.stderr).length);
      let init;
      if (!early) init = b.request("initialize", INIT, 2);
      const list = b.request("tools/list", {}, 1);
      b.send({ jsonrpc: "2.0", method: "notifications/roots/list_changed" });
      if (early) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        init = b.request("initialize", INIT, 2);
      }
      await waitFor("upstream initialize", () =>
        fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(
        fake.state.mcpRequests.filter((r) =>
          ["tools/list", "notifications/roots/list_changed"].includes(r.msg.method),
        ).length,
        0,
      );
      await fake.control({ init_hold: false });
      assert.ok((await init).result);
      assert.ok((await list).result?.tools);
      await waitFor("roots notification", () =>
        fake.state.mcpRequests.some((r) => r.msg.method === "notifications/roots/list_changed"),
      );
      const rows = fake.state.mcpRequests.filter((r) =>
        ["tools/list", "notifications/roots/list_changed"].includes(r.msg.method),
      );
      assert.equal(rows.length, 2);
      assert.ok(rows[0].sid);
      assert.equal(rows[1].sid, rows[0].sid);
    });
  });
}

test("pre-initialize queue times out with a local error", async () => {
  await withFake(async ({ fake, bridge }) => {
    const b = bridge({ ISKRON_BRIDGE_PRE_INIT_WAIT_MS: "150" });
    const answer = await b.request("tools/list", {}, 1);
    assert.ok(answer.error, JSON.stringify(answer));
    assert.ok((await b.request("tools/list", {}, 2)).error);
    assert.equal(fake.state.mcpRequests.filter((r) => r.msg.method === "tools/list").length, 0);
  });
});

test("an arrived initialize may take longer than the arrival deadline", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ init_hold: true });
    const b = bridge({ ISKRON_BRIDGE_PRE_INIT_WAIT_MS: "150" });
    const init = b.request("initialize", INIT, 2);
    const list = b.request("tools/list", {}, 3);
    try {
      await waitFor("upstream initialize", () =>
        fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
      );
      await new Promise((resolve) => setTimeout(resolve, 450));
    } finally {
      await fake.control({ init_hold: false });
    }
    assert.ok((await init).result);
    const result = await list;
    assert.ok(result.result?.tools, JSON.stringify(result));
  });
});

test("initialize arrival cancels a deadline already started by a waiting call", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ init_hold: true });
    const b = bridge({ ISKRON_BRIDGE_PRE_INIT_WAIT_MS: "300" });
    await waitFor("daemon attachment", () => daemonPidIn(b.stderr).length);
    const list = b.request("tools/list", {}, 3);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const init = b.request("initialize", INIT, 2);
    try {
      await waitFor("upstream initialize", () =>
        fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
    } finally {
      await fake.control({ init_hold: false });
    }
    assert.ok((await init).result);
    assert.ok((await list).result?.tools);
  });
});

test("a repeated initialize gates later calls without a concurrent reopen", async () => {
  await withFake(async ({ fake, bridge }) => {
    const b = bridge();
    await handshake(b);
    await fake.control({ init_hold: true });
    const offset = fake.state.mcpRequests.length;
    const init = b.request("initialize", INIT, 2);
    await waitFor("second initialize", () =>
      fake.state.mcpRequests.slice(offset).some((r) => r.msg.method === "initialize"),
    );
    const list = b.request("tools/list", {}, 3);
    try {
      await new Promise((resolve) => setTimeout(resolve, 350));
    } finally {
      await fake.control({ init_hold: false });
    }
    assert.ok((await init).result);
    assert.ok((await list).result?.tools);
    const ids = fake.state.mcpRequests
      .slice(offset)
      .filter((r) => r.msg.method === "initialize")
      .map((r) => r.msg.id);
    assert.deepEqual(ids, [2]);
  });
});

test("local refusal is immediate while initialize and an upstream call are held", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ init_hold: true });
    const b = bridge();
    const init = b.request("initialize", INIT, 2);
    await waitFor("upstream initialize", () =>
      fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
    );
    const list = b.request("tools/list", {}, 1);
    const local = await b.request("tools/call", { name: "iskron_stand", arguments: {} }, 3);
    assert.ok(local.result?.isError, JSON.stringify(local));
    assert.equal(fake.state.mcpRequests.filter((r) => r.msg.method === "tools/list").length, 0);
    await fake.control({ init_hold: false });
    assert.ok((await init).result);
    assert.ok((await list).result?.tools);
  });
});

test("local refusal is not held behind a pre-initialize stand", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ init_hold: true });
    const b = bridge();
    const init = b.request("initialize", INIT, 2);
    await waitFor("upstream initialize", () =>
      fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
    );
    const earlier = b.request(
      "tools/call",
      {
        name: "iskron_stand",
        arguments: { realm: "@nks/nks-dev", karta: 931, name: "probe" },
      },
      4,
    );
    const local = b.request("tools/call", { name: "iskron_stand", arguments: {} }, 3);
    try {
      const answer = await Promise.race([
        local,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("local refusal blocked")), 1000),
        ),
      ]);
      assert.ok(answer.result?.isError);
    } finally {
      await fake.control({ init_hold: false });
      await Promise.allSettled([init, earlier, local]);
    }
  });
});

test("pre-initialize queue fails locally when initialize is refused", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ initRefuse: { status: 400 } });
    const b = bridge();
    const list = b.request("tools/list", {}, 1);
    const init = b.request("initialize", INIT, 2);
    await init;
    assert.ok((await list).error);
    assert.equal(fake.state.mcpRequests.filter((r) => r.msg.method === "tools/list").length, 0);
  });
});

test("pre-initialize queue preserves cached initialize and tools list while upstream is down", async () => {
  await withFake(async ({ fake, bridge }) => {
    const warm = bridge();
    await handshake(warm);
    assert.ok((await warm.request("tools/list", {}, 4)).result?.tools);
    await warm.stop();
    await fake.control({ mcpStatus: 503 });
    const b = bridge();
    const list = b.request("tools/list", {}, 1);
    const init = b.request("initialize", INIT, 2);
    assert.ok((await init).result);
    const result = await list;
    assert.ok(result.result?.tools, JSON.stringify(result));
  });
});

test("a slow queued request does not block the next queued notification", async () => {
  await withFake(async ({ fake, bridge }) => {
    await fake.control({ init_hold: true });
    fake.state.tools = [];
    fake.state.listDelays = [1500];
    const b = bridge();
    const first = b.request("tools/list", {}, 1);
    b.send({ jsonrpc: "2.0", method: "notifications/roots/list_changed" });
    const init = b.request("initialize", INIT, 2);
    await waitFor("upstream initialize", () =>
      fake.state.mcpRequests.some((r) => r.msg.method === "initialize"),
    );
    await fake.control({ init_hold: false });
    await init;
    await waitFor(
      "notification before the list answer",
      () => fake.state.mcpRequests.some((r) => r.msg.method === "notifications/roots/list_changed"),
      900,
    );
    assert.ok(!b.all.some((r) => r.id === 1), "the first request is still in flight");
    await first;
  });
});

test("context gate: help schemas belong to each session in the same daemon", async () => {
  await withFake(async ({ fake, bridge }) => {
    const init = { ...INIT, clientInfo: { name: "opencode-iskron", version: "2.0.4" } };
    const a = bridge({}, [], init);
    const b = bridge({}, [], init);
    await handshake(a);
    await handshake(b);
    for (const [client, name] of [
      [a, "schema-a"],
      [b, "schema-b"],
    ]) {
      await stand(client, { realm: "nks-dev", karta: "931", name });
      await client.request("iskron/usage", { context: 100000, window: 200000, model: "p/m" });
      await client.request("iskron/usage", { context: 10000, window: 200000, model: "p/m" });
    }
    fake.state.tools = [
      {
        name: "iskron_arrow",
        inputSchema: { type: "object", properties: { action: { type: "string" } } },
      },
    ];
    await a.request("tools/list");
    const help = (client) =>
      client.request("tools/call", {
        name: "iskron_arrow",
        arguments: { action: "?" },
      });
    assert.doesNotMatch(textOf(await help(a)), /контекст сжат|context.*compact/i);
    assert.match(
      textOf(await help(b)),
      /контекст сжат|context.*compact/i,
      "another session's observed schema is not help authority",
    );
    fake.state.tools = [];
    await b.request("tools/list");
    assert.doesNotMatch(
      textOf(await help(a)),
      /контекст сжат|context.*compact/i,
      "another session's replacement list cannot erase this session's schema",
    );
    assert.equal(daemonPidIn(a.stderr)[0], daemonPidIn(b.stderr)[0]);
    assert.ok(daemonPidIn(a.stderr)[0], "both clients used an actual common daemon");
  });
});

test("spawned_for daemon reads each session environment, never the first thin process for all sessions", async () => {
  await withFake(async ({ fake, bridge }) => {
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const pair = { invite: 7, room: 1317 };
    const a = bridge({ ISKRON_SPAWNED_FOR: launchEnv(pair) });
    await handshake(a);
    const ra = await stand(a, { realm: "@nks/nks-dev", karta: "931", name: "launch-a" });
    assert.ok(!ra.error && !ra.result?.isError, textOf(ra));
    const b = bridge({ ISKRON_SPAWNED_FOR: undefined });
    await handshake(b);
    const rb = await stand(b, { realm: "@nks/nks-dev", karta: "932", name: "manual-b" });
    assert.ok(!rb.error && !rb.result?.isError, textOf(rb));
    assert.equal(daemonPidIn(a.stderr)[0], daemonPidIn(b.stderr)[0]);
    const regs = fake.state.calls.filter(
      (c) => c.name === "iskron_channel" && c.arguments.action === "register",
    );
    assert.deepEqual(regs.find((c) => c.arguments.name === "launch-a").arguments.spawned_for, pair);
    assert.equal(
      regs.find((c) => c.arguments.name === "manual-b").arguments.spawned_for,
      undefined,
    );
  });
});

test("spawned_for thin satellite: the parent's environment pair is never its basis", async () => {
  await withFake(async ({ fake, bridge }) => {
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const parent = { invite: 8, room: 1317 };
    const s = bridge({ ISKRON_SPAWNED_FOR: launchEnv(parent) }, ["--satellite"]);
    await handshake(s);
    const r = await stand(s, { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` });
    assert.ok(!r.error && !r.result?.isError, `${textOf(r)}\n${s.stderr}`);
    assert.equal(placeOf(r), `${CALLER}.sub-1`, textOf(r));
    assert.ok(daemonPidIn(s.stderr).length, `through the daemon:\n${s.stderr}`);
    const regs = fake.state.calls.filter(
      (c) => c.name === "iskron_channel" && c.arguments.action === "register",
    );
    assert.ok(regs.length, JSON.stringify(fake.state.calls));
    for (const reg of regs) assert.equal(reg.arguments.spawned_for, undefined);
  });
});

test("three daemon seats with live hearing do not poll the board", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const seats = Array.from({ length: 3 }, () => bridge({}, [], INIT_PI));
    await Promise.all(seats.map(handshake));
    for (const [i, seat] of seats.entries()) {
      const result = await stand(seat, { realm: "nks-dev", karta: 931 + i, name: `watch-${i}` });
      assert.ok(!result.result?.isError, textOf(result));
    }
    await waitFor("three live sockets", () => fake.state.ws.size === 3);
    const pids = seats.map((s) => daemonPidIn(s.stderr)[0]);
    assert.equal(new Set(pids).size, 1);
    assert.equal(daemonPids(dir).length, 1);
    const before = fake.state.calls.length;
    for (let turn = 0; turn < 10; turn++) {
      const checks = await Promise.all(seats.map((s) => s.request("iskron/check")));
      for (const check of checks)
        assert.equal(check.result?.listening, true, JSON.stringify(check));
    }
    const lists = fake.state.calls
      .slice(before)
      .filter((c) => c.name === "iskron_channel" && c.arguments.action === "list");
    assert.deepEqual(lists, [], "live hearing does not read the board");
  });
});

test("two sessions of one daemon at once keep their places, output, writes and satellite claims apart", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({}, [], INIT_PI);
    const b = bridge({}, [], INIT_PI);
    await Promise.all([handshake(a), handshake(b)]);
    // Одни и те же id у обоих харнесов: ответ идёт своему, не соседу.
    const [ra, rb] = await Promise.all([
      stand(a, { realm: "nks-dev", karta: 931, name: "place-a" }),
      stand(b, { realm: "nks-dev", karta: 932, name: "place-b" }),
    ]);
    assert.ok(!ra.result?.isError, `${textOf(ra)}\n${a.stderr}`);
    assert.ok(!rb.result?.isError, `${textOf(rb)}\n${b.stderr}`);
    assert.equal(placeOf(ra), "place-a", textOf(ra));
    assert.equal(placeOf(rb), "place-b", textOf(rb));
    const [pa] = daemonPidIn(a.stderr);
    const [pb] = daemonPidIn(b.stderr);
    assert.ok(pa && pa === pb, `one daemon for both: ${pa} / ${pb}\n${a.stderr}\n${b.stderr}`);
    assert.equal(daemonPids(dir).length, 1, "one daemon raised");
    // Место: у каждой сессии свой сокет канала.
    await waitFor("both places' sockets", () => fake.state.ws.size === 2);
    assert.deepEqual([...fake.state.wsNames.values()].sort(), ["place-a", "place-b"]);
    // Вывод: кадр места A — только харнесу A.
    await fake.control({ ws_say: { name: "place-a", text: "слово для A" } });
    const heard = (x) =>
      x.notifications.some((n) => JSON.stringify(n.params?.data ?? {}).includes("слово для A"));
    await waitFor("A to hear its frame", () => heard(a)).catch((e) => {
      throw new Error(
        `${e.message}\n${textOf(ra)}\n${JSON.stringify(fake.state.webhookCalls)}\n${JSON.stringify(a.notifications)}\n${a.stderr}`,
      );
    });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(heard(b), false, "B does not hear A's frame");
    // Токен и привязка: запись каждого харнеса подписана его местом.
    const write = (x, name) =>
      x.request("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "nks-dev", name },
      });
    const [wa, wb] = await Promise.all([write(a, "от A"), write(b, "от B")]);
    assert.ok(wa.result && wb.result, `${JSON.stringify(wa)}\n${JSON.stringify(wb)}`);
    const authors = fake.state.writes.map((w) => w.author);
    assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    assert.equal(new Set(authors).size, 2, `two authors: ${JSON.stringify(authors)}`);

    // Заявки спутника: два спутника одного позвавшего в одном демоне — разные
    // .sub-N, и заявка пишется pid своего тонкого моста, не демона.
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    await fake.control({ listDelayMs: 300 });
    const s1 = bridge({}, ["--satellite"]);
    const s2 = bridge({}, ["--satellite"]);
    await Promise.all([handshake(s1), handshake(s2)]);
    const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
    const [r1, r2] = await Promise.all([stand(s1, sat), stand(s2, sat)]);
    assert.ok(!r1.result?.isError, `${textOf(r1)}\n${s1.stderr}`);
    assert.ok(!r2.result?.isError, `${textOf(r2)}\n${s2.stderr}`);
    assert.deepEqual(
      [placeOf(r1), placeOf(r2)].sort(),
      [`${CALLER}.sub-1`, `${CALLER}.sub-2`],
      `two runs, two places:\n${textOf(r1)}\n${textOf(r2)}`,
    );
    assert.deepEqual(
      [...daemonPidIn(s1.stderr), ...daemonPidIn(s2.stderr)],
      [pa, pa],
      "the satellites go through the same daemon",
    );
    const claims = readdirSync(join(dir, "satellites"))
      .filter((f) => f.endsWith(".claim"))
      .map((f) => Number(readFileSync(join(dir, "satellites", f), "utf8").trim()))
      .sort();
    assert.deepEqual(
      claims,
      [s1.proc.pid, s2.proc.pid].sort(),
      "each claim carries its thin bridge's pid, not the daemon's",
    );
    // Ни одно слово сессии не потеряло своей области (демон пишет такое в журнал).
    assert.doesNotMatch(journalOf(dir), /emit outside of a session/, journalOf(dir));
  });
});

// list_changed in the SSE of a session's own answers (#6819) crosses the seam
// to that session's harness — the one whose request carried it, not its neighbour.
test("list_changed carried by one session's answers reaches its own harness through the daemon", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({}, []);
    const b = bridge({}, []);
    await Promise.all([handshake(a), handshake(b)]);
    await Promise.all([a.request("tools/list"), b.request("tools/list")]);
    const heard = (x) =>
      x.notifications.filter((n) => n.method === "notifications/tools/list_changed").length;
    await fake.control({ richTools: true, list_changed: true });
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "place-a" });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${a.stderr}`);
    await waitFor("A to hear list_changed", () => heard(a) === 1);
    assert.equal(heard(b), 0, "B's request carried nothing yet");
    await b.request("tools/call", {
      name: "iskron_channel",
      arguments: { realm: "nks-dev", action: "list" },
    });
    await waitFor("B to hear list_changed", () => heard(b) === 1);
    assert.equal(heard(a), 1, "A heard its change once");
    assert.doesNotMatch(journalOf(dir), /emit outside of a session/);
  });
});

// Exit from a case by outcome (#6573) is the session's: two satellites in one
// daemon each leave only the cases their own run joined.
test("two satellites of one daemon: the end of one run leaves its own cases, not the neighbour's", async () => {
  await withFake(async ({ fake, bridge }) => {
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const s1 = bridge({}, ["--satellite"]);
    const s2 = bridge({}, ["--satellite"]);
    await Promise.all([handshake(s1), handshake(s2)]);
    const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
    for (const s of [s1, s2]) assert.ok(!(await stand(s, sat)).result?.isError, s.stderr);
    const join = (s, room) =>
      s.request("tools/call", {
        name: "iskron_case",
        arguments: { realm: "nks-dev", action: "join", room },
      });
    await join(s1, "№11");
    await join(s2, "№22");
    const leaves = () =>
      fake.state.calls
        .filter((c) => c.name === "iskron_case" && c.arguments.action === "leave")
        .map((c) => c.arguments.room);
    const end = (s) =>
      new Promise((r) => {
        s.proc.once("exit", r);
        s.proc.stdin.end();
      });
    await end(s1);
    assert.deepEqual(leaves(), ["№11"], `the first run leaves its own case only:\n${s1.stderr}`);
    await end(s2);
    assert.deepEqual(leaves(), ["№11", "№22"], `the second run leaves its own:\n${s2.stderr}`);
  });
});

test("the daemon dies mid-call: the taken call gets a verdict, the call it never took goes again — no error", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const b = bridge({});
    await handshake(b);
    const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    await fake.control({ listDelayMs: 3000 });
    const slow = b.request(
      "tools/call",
      { name: "iskron_channel", arguments: { action: "list", realm: "@tester/probe" } },
      10,
    );
    await waitFor("the slow call at the daemon", () =>
      /\] rpc tools\/call 10$/m.test(journalOf(dir)),
    );
    // Демон замер: запрос 11 лёг в сокет, но его приёма демон не подтвердил.
    process.kill(first, "SIGSTOP");
    const pending = b.request("tools/call", { name: "iskron_orient", arguments: {} }, 11);
    await new Promise((r) => setTimeout(r, 300));
    process.kill(first, "SIGKILL");
    const verdict = await slow;
    assert.match(verdict.error?.message ?? "", /OUTCOME IS UNKNOWN/, JSON.stringify(verdict));
    await fake.control({ listDelayMs: 0 });
    const again = await pending;
    assert.ok(
      again.result && !again.error,
      `the untaken call is answered: ${JSON.stringify(again)}`,
    );
    assert.equal(b.all.filter((m) => m.id === 11).length, 1, "one answer for id 11");
    const [, second] = daemonPids(dir);
    assert.ok(second && second !== first, "a new daemon took over");
    const after = journalOf(dir)
      .split("\n")
      .filter((l) => l.includes(` pid=${second} `));
    assert.ok(
      after.some((l) => /\] rpc tools\/call 11$/.test(l)),
      `call 11 went to the new daemon:\n${after.join("\n")}`,
    );
    assert.match(b.stderr, /1 not taken by the daemon go again after the reattach/);
  });
});

/** Тот же мост сборкой выпуска (#6650): только она кладёт себя в дом — демон этих проб бежит ею. */
function releaseBridge(home) {
  const path = join(home, "release", "iskron.mjs");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, RELEASE_TEXT);
  return path;
}
const RELEASE_TEXT = readFileSync(BRIDGE, "utf8").replaceAll(
  '"iskron-build:dev"',
  '"iskron-build:release"',
);

test("the daemon updates under live sessions: the places stay, the thin bridges stay the same processes", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const home = mkdtempSync(join(tmpdir(), "iskron-daemon-home-"));
    const env = { ...process.env, HOME: home, USERPROFILE: home, ISKRON_BRIDGE_TOKEN: PAT };
    delete env.ISKRON_BRIDGE_NO_UPDATE; // обновления — дело демона; дом — временный
    env.ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS = "200";
    env.ISKRON_BRIDGE_DAEMON_TRACE = "1";
    const source = await publishedBytes(VERSION, RELEASE_TEXT);
    Object.assign(env, source.env);
    const d = spawn(NODE, [releaseBridge(home), "daemon", "--auth-dir", dir], {
      env,
      stdio: "ignore",
    });
    d.unref();
    let watchdog = null;
    try {
      const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
      const homeCopy = join(home, ".iskron-bridge", "iskron-bridge.mjs");
      await waitFor("the daemon to put itself home", () => existsSync(homeCopy));
      const a = bridge({});
      const b = bridge({});
      await Promise.all([handshake(a), handshake(b)]);
      const [ra, rb] = await Promise.all([
        stand(a, { realm: "nks-dev", karta: 931, name: "upd-a" }),
        stand(b, { realm: "nks-dev", karta: 932, name: "upd-b" }),
      ]);
      assert.ok(!ra.result?.isError && !rb.result?.isError, `${textOf(ra)}\n${textOf(rb)}`);
      await waitFor("both sockets", () => fake.state.ws.size === 2);
      // Сторож места A — под монитором харнеса: смену демона он переживает.
      const keyA = "upd-a--931--_nks_nks-dev";
      let wdOut = "";
      watchdog = spawn(NODE, [BRIDGE, "watchdog", keyA, "--auth-dir", dir], {
        env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      watchdog.stdout.on("data", (c) => (wdOut += c));
      await waitFor("the watchdog to attach", () => /слушаю стояние/.test(wdOut));
      const connects = fake.state.counts.connect;
      const before = new Set(fake.state.ws);
      const pids = [a.proc.pid, b.proc.pid];

      // Новая сборка в доме — демон передаёт места преемнику из неё.
      const newer = readFileSync(BRIDGE, "utf8").replace(
        /^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m,
        '$1"99.0.0"',
      );
      mkdirSync(dirname(homeCopy), { recursive: true });
      writeFileSync(homeCopy, newer);
      await waitFor("the successor", () => daemonPids(dir).length >= 2, 30_000);
      await waitFor("the old daemon to leave", () => !alive(first), 30_000);
      const second = daemonPids(dir).at(-1);
      await waitFor(
        "both thin bridges through the successor",
        () =>
          [a, b].every((x) =>
            /through the machine's bridge daemon v99\.0\.0\+\S+ \(pid \d+\)/.test(x.stderr),
          ),
        30_000,
      );
      assert.deepEqual([a.proc.pid, b.proc.pid], pids, "the thin bridges are the same processes");
      assert.ok(
        [a, b].every((x) => x.proc.exitCode === null),
        "and alive",
      );
      // Места вернулись по записи держания — сокеты заново тем же адресом, без нового connect.
      // (Фейк сокет умершего держателя не отпускает — считаются только открытые после смены.)
      const reopened = () =>
        [...fake.state.ws]
          .filter((s) => !before.has(s))
          .map((s) => fake.state.wsNames.get(s))
          .sort();
      await waitFor(
        "both places back on their sockets",
        () => reopened().join() === "upd-a,upd-b",
        20_000,
      ).catch((e) => {
        throw new Error(
          `${e.message}: ${JSON.stringify(reopened())}\nA:\n${a.stderr}\nB:\n${b.stderr}\n${journalOf(dir)}`,
        );
      });
      assert.equal(fake.state.counts.connect, connects, "no new connect: the places came back");
      const again = await stand(a, { realm: "nks-dev", karta: 931, name: "upd-a" });
      assert.match(textOf(again), /сокет уже держит этот мост/, textOf(again));
      const call = await b.request("tools/call", { name: "iskron_orient", arguments: {} });
      assert.ok(call.result && !call.error, JSON.stringify(call));
      assert.match(journalOf(dir), new RegExp(` pid=${second} v99\\.0\\.0\\+\\S+ listening `));
      // Сторож пережил смену демона и слышит место дальше.
      assert.equal(watchdog.exitCode, null, `the watchdog is still up:\n${wdOut}`);
      await fake.control({ ws_say: { name: "upd-a", text: "после смены" } });
      await waitFor("the watchdog to print the frame", () => /после смены/.test(wdOut), 10_000);
      assert.doesNotMatch(journalOf(dir), /emit outside of a session/, journalOf(dir));
    } finally {
      await source.stop();
      watchdog?.kill("SIGKILL");
      for (const pid of daemonPids(dir)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});

// Демон, обновляемый из временного дома: bump() кладёт в дом сборку v99.0.0 — демон
// передаёт места преемнику.
async function updatableDaemon(dir, extra = {}) {
  const home = mkdtempSync(join(tmpdir(), "iskron-daemon-home-"));
  const env = { ...process.env, HOME: home, USERPROFILE: home, ISKRON_BRIDGE_TOKEN: PAT, ...extra };
  delete env.ISKRON_BRIDGE_NO_UPDATE;
  env.ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS = "200";
  env.ISKRON_BRIDGE_DAEMON_TRACE = "1";
  const source = await publishedBytes(VERSION, RELEASE_TEXT);
  Object.assign(env, source.env);
  spawn(NODE, [releaseBridge(home), "daemon", "--auth-dir", dir], { env, stdio: "ignore" }).unref();
  const homeCopy = join(home, ".iskron-bridge", "iskron-bridge.mjs");
  await waitFor("the daemon", () => daemonPids(dir)[0]);
  await waitFor("the daemon to put itself home", () => existsSync(homeCopy));
  await source.stop();
  return {
    homeCopy,
    // rise — через сколько мс преемник встанет: окно смены, в котором места ни у кого.
    bump(rise = 0) {
      const v99 = readFileSync(BRIDGE, "utf8").replace(
        /^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m,
        '$1"99.0.0"',
      );
      const slow = (m) => `${m}await new Promise((r) => setTimeout(r, ${rise}));\n`;
      writeFileSync(homeCopy, rise ? v99.replace(/^#!.*\n/, slow) : v99);
    },
    cleanup() {
      for (const pid of daemonPids(dir)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
      rmSync(home, { recursive: true, force: true });
    },
  };
}
test("daemon adopts a recorded equal-version release over a candidate", async () => {
  await withFake(async ({ dir }) => {
    const d = await updatableDaemon(dir);
    try {
      const release = `${RELEASE_TEXT}\n// final\n`;
      const home = dirname(dirname(d.homeCopy));
      const source = await releaseSource([published(VERSION, release)]);
      try {
        const updater = spawn(NODE, [BRIDGE, "update", "--auth-dir", dir], {
          env: {
            ...process.env,
            HOME: home,
            USERPROFILE: home,
            ...source.env,
            ISKRON_BRIDGE_NO_UPDATE: "",
          },
          stdio: "ignore",
        });
        assert.equal(await new Promise((resolve) => updater.once("exit", resolve)), 0);
        assert.ok(readFileSync(d.homeCopy, "utf8") === release);
        await waitFor("successor of the same version", () => daemonPids(dir).length === 2, 10_000);
      } finally {
        await source.stop();
      }
    } finally {
      d.cleanup();
    }
  });
});
const write = (x, name) =>
  x.request("tools/call", { name: "iskron_add_phenomenon", arguments: { realm: "nks-dev", name } });
// Место рядом возвращается с основным: канал возвращается целиком (#15447 — previous называет все
// его места), затем рядом стоящее регистрируется снова (#7602). Отказ этой регистрации — потеря
// его одного; прежде пробы теряли его, стирая его запись, — теперь это отказ всему каналу.
const loseBeside = (fake, realm) =>
  fake.control({
    registerRefuseNext: [
      { realm, status: 403, rule: "not_a_member", text: "Forbidden (403): not_a_member" },
    ],
  });

// Ревью #280, п.1: записи, посланные в окне смены демона, уходят в новую сессию
// только после возврата места — иначе они ложатся без автора.
test("writes sent while the daemon hands over land signed — the place comes back before them", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "race-a" });
      assert.ok(!r.result?.isError, textOf(r));
      await write(a, "before");
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      const sent = [];
      for (let i = 0; i < 5; i++) {
        sent.push(write(a, `during-${i}`));
        await new Promise((res) => setTimeout(res, 30));
      }
      const answers = await Promise.all(sent);
      assert.ok(
        answers.every((x) => x.result && !x.error),
        JSON.stringify(answers.map((x) => x.error?.message ?? textOf(x).slice(0, 80))),
      );
      assert.equal(
        fake.state.counts.unattributed,
        0,
        `every write signed: ${JSON.stringify(fake.state.writes)}\n${a.stderr}`,
      );
    } finally {
      d.cleanup();
    }
  });
});

// Ушедшая с местом сессия держит свою сессию MCP до конца окна смерти (runend.ts): демон,
// передающий дела преемнику внутри окна, закрывает и её, а не уходит молча (#9306).
test("a daemon handing over within a death window closes that session's upstream session", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DEATH_MS: "60000" });
    try {
      const a = bridge({});
      const before = new Set(fake.state.sessions);
      await handshake(a);
      const [sid] = [...fake.state.sessions].filter((s) => !before.has(s));
      assert.ok(sid, "the handshake opened a session");
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "window-h" });
      assert.ok(!r.result?.isError, textOf(r));
      a.proc.stdin.end();
      await waitFor("the session's end", () => / session \S+ ended: /.test(journalOf(dir)));
      assert.ok(!fake.state.deletes.some((x) => x.sid === sid), "the window keeps it open");
      d.bump();
      await waitFor("the handover", () => /handed over — leaving/.test(journalOf(dir)), 15_000);
      await waitFor("its DELETE", () => fake.state.deletes.some((x) => x.sid === sid), 5_000).catch(
        (e) => {
          throw new Error(`${e.message}\n${journalOf(dir)}`);
        },
      );
    } finally {
      d.cleanup();
    }
  });
});

// Дело №151: место субагента кончается только явным актом, смена демона — пауза.
// Передача преемнику при живом мосте спутника ставит паузу сама (bridge/suspend.ts):
// место, дела и занятость ждут, мост возвращает место у преемника по записи паузы.
const SAT_CALLER = "host.repo.opus-5";
const SAT_SEAT = `931:${SAT_CALLER}.sub-1`;
const satStand = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${SAT_CALLER}` };
const caseJoin = (s, room) =>
  s.request("tools/call", {
    name: "iskron_case",
    arguments: { realm: "nks-dev", action: "join", room },
  });
const caseLeaves = (fake) =>
  fake.state.calls
    .filter((c) => c.name === "iskron_case" && c.arguments.action === "leave")
    .map((c) => c.arguments.room);
const placeRevokes = (fake) =>
  fake.state.calls
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "revoke")
    .map((c) => c.arguments.standing);
/** The end events the fake took by a socket's token (#11362), in order. */
const endEventsOf = (fake) => fake.state.endEvents.map((e) => e.event);
const endBridge = (b) =>
  new Promise((r) => {
    if (b.proc.exitCode !== null) return r();
    b.proc.once("exit", r);
    b.proc.stdin.end();
  });

test("SIGTERM pauses a satellite whose thin bridge lives", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
    const s = bridge({}, ["--satellite"]);
    await handshake(s);
    const r = await stand(s, { ...satStand, realm: "@nks/nks-dev" });
    assert.ok(!r.result?.isError, textOf(r));
    await caseJoin(s, "№44");
    const first = daemonPids(dir)[0];
    process.kill(first, "SIGTERM");
    await waitFor("old daemon gone", () => !alive(first), 30_000);
    assert.deepEqual(endEventsOf(fake), []);
    assert.deepEqual(caseLeaves(fake), []);
    const w = await write(s, "after-term");
    assert.ok(w.result && !w.result.isError, JSON.stringify(w));
    assert.equal(fake.state.counts.unattributed, 0);
    assert.ok(fake.state.places.has(SAT_SEAT));
    await endBridge(s);
    await waitFor("the satellite ends", () => endEventsOf(fake).length > 0, 10_000);
    assert.deepEqual(endEventsOf(fake), ["subagent_ended"]);
    assert.deepEqual(caseLeaves(fake), ["№44"]);
  });
});

test("a planned daemon change pauses a satellite whose bridge lives: its place and case stay and come back on the successor", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
      const s = bridge({}, ["--satellite"]);
      await handshake(s);
      const r = await stand(s, { ...satStand, realm: "@nks/nks-dev" });
      assert.ok(!r.result?.isError, textOf(r));
      const seat = () => JSON.parse(status(dir, ["--json"]).stdout).sessions[0].places[0];
      const before = seat();
      assert.ok(before.standing_id);
      assert.equal(before.satellite_of, satStand.satellite_of);
      configure(dir, { observer: satStand.satellite_of, server: fake.mcpUrl, role: "931" });
      await caseJoin(s, "№44");
      assert.deepEqual(buckets(dir), []);
      const start = fake.state.calls.length;
      d.bump();
      await waitFor(
        "the satellite through the successor",
        () => /through the machine's bridge daemon v99/.test(s.stderr),
        30_000,
      );
      const after = await write(s, "after the change");
      assert.ok(
        after.result && !after.result.isError,
        `the seat came back: ${JSON.stringify(after)}\n${s.stderr}\n${journalOf(dir)}`,
      );
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
      assert.deepEqual(caseLeaves(fake), [], `no case left on the change:\n${journalOf(dir)}`);
      assert.deepEqual(placeRevokes(fake), [], "the place is not revoked on the change");
      assert.ok(fake.state.places.has(SAT_SEAT), "the place stays on the board");
      const resumed = seat();
      assert.equal(resumed.standing_id, before.standing_id);
      assert.deepEqual(buckets(dir), [], "no skipped row for the observer's satellite");
      assert.equal(resumed.satellite_of, before.satellite_of);
      const registration = fake.state.calls
        .slice(start)
        .find((c) => c.name === "iskron_channel" && c.arguments.action === "register");
      assert.equal(registration?.arguments.attrs?.satellite_of, before.satellite_of);
      assert.ok(
        !s.notifications.some((n) => n.params?.data?.kind === "lost"),
        "no lost word to the harness",
      );
      // Настоящий конец прогона — у преемника: дело, принятое по записи паузы, покидается.
      await endBridge(s);
      await waitFor("the run's case left", () => caseLeaves(fake).length > 0, 10_000);
      assert.deepEqual(caseLeaves(fake), ["№44"], journalOf(dir));
      await waitFor("the place ended", () => !fake.state.places.has(SAT_SEAT), 10_000);
      assert.deepEqual(endEventsOf(fake), ["subagent_ended"], journalOf(dir));
      assert.deepEqual(placeRevokes(fake), [], `no revoke by name:\n${journalOf(dir)}`);
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #355, п.3: пауза, принятая в окне передачи, держит то же, что обычный
// iskron/suspend, — окно паузы перевзведено, занятость не снимается пределом передачи.
test("a pause asked while the daemon hands over is taken: the place, case, idle window and busy line wait on the pause record, not taken on the successor", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
    try {
      await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
      const s = bridge({}, ["--satellite"]);
      await handshake(s);
      const r = await stand(s, satStand);
      assert.ok(!r.result?.isError, textOf(r));
      const busy = await stand(s, { ...satStand, status: "спутник пишет" });
      assert.ok(!busy.result?.isError, textOf(busy));
      await caseJoin(s, "№55");
      // Вызов в полёте держит сессию уходящего демона: пауза приходит в окно передачи.
      await fake.control({ listDelayMs: 4000 });
      const lists = fake.state.counts.list;
      s.request("tools/call", {
        name: "iskron_channel",
        arguments: { action: "list", realm: "nks-dev" },
      }).catch(() => {});
      await waitFor("the slow call at the server", () => fake.state.counts.list > lists);
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await fake.control({ listDelayMs: 0 });
      const paused = (await s.request("iskron/suspend", {})).result;
      assert.equal(
        paused?.suspended,
        true,
        `${JSON.stringify(paused)}\n${s.stderr}\n${journalOf(dir)}`,
      );
      assert.equal(paused.cases, 1, JSON.stringify(paused));
      assert.doesNotMatch(journalOf(dir), /not taken: the daemon is handing over/);
      const connects = fake.state.placeArgs.filter((a) => a.action === "connect");
      assert.equal(
        connects.at(-1)?.ttl_seconds,
        21600,
        `the pause re-arms the window:\n${journalOf(dir)}`,
      );
      await waitFor(
        "the satellite through the successor",
        () => /through the machine's bridge daemon v99/.test(s.stderr),
        30_000,
      );
      // Обе строки пишутся одним ходом, но приходят из трубы порознь: ждём вторую саму.
      await waitFor(
        "the pause word",
        () => /is paused and waits on its pause record|bringing its place .* back/.test(s.stderr),
        5_000,
      );
      assert.match(s.stderr, /is paused and waits on its pause record/);
      await endBridge(s);
      await new Promise((res) => setTimeout(res, 2500)); // за предел передачи
      assert.equal(fake.state.status, "спутник пишет", `the busy line stays:\n${journalOf(dir)}`);
      assert.deepEqual(caseLeaves(fake), [], `no case left on a pause:\n${journalOf(dir)}`);
      assert.deepEqual(placeRevokes(fake), [], "the place is not revoked on a pause");
      assert.ok(fake.state.places.has(SAT_SEAT), "the place stays on the board");
      const holds = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
      assert.equal(holds.length, 1, "a pause record keeps the place");
      const rec = JSON.parse(readFileSync(join(dir, "standings", holds[0]), "utf8"));
      assert.deepEqual(
        rec.cases.map((c) => c.room),
        ["№55"],
      );
    } finally {
      d.cleanup();
    }
  });
});

// Перепроверка #355: перевзвод паузы в окне передачи, проигравший потолок ответа, сервер
// всё равно исполнит — уходящий демон ждёт его, и запись паузы идёт за повёрнутым адресом.
test("a pause asked in the handover window whose re-arm loses the cap still lands its turned address in the pause record", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    // Предел передачи короче ответа connect: ничто, кроме самого перевзвода, демона не держит.
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "500" });
    try {
      await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
      const s = bridge({}, ["--satellite"]);
      await handshake(s);
      const r = await stand(s, satStand);
      assert.ok(!r.result?.isError, textOf(r));
      // Вызов в полёте другой сессии держит уходящий демон на связи после конца сессии
      // спутника, но отпускает его раньше ответа connect.
      const other = bridge({});
      await handshake(other);
      await fake.control({ listDelayMs: 1500 });
      const lists = fake.state.counts.list;
      other
        .request("tools/call", {
          name: "iskron_channel",
          arguments: { action: "list", realm: "nks-dev" },
        })
        .catch(() => {});
      await waitFor("the slow call at the server", () => fake.state.counts.list > lists);
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await fake.control({ listDelayMs: 0, connect_delay_ms: 3000 });
      const connects = fake.state.counts.connect;
      const paused = (await s.request("iskron/suspend", {})).result;
      assert.equal(paused?.suspended, true, `${JSON.stringify(paused)}\n${journalOf(dir)}`);
      await waitFor(
        "the outgoing daemon gone",
        () => /handed over — leaving/.test(journalOf(dir)),
        30_000,
      );
      await endBridge(s);
      await waitFor("the re-arm at the server", () => fake.state.counts.connect > connects);
      await new Promise((res) => setTimeout(res, 300)); // запись за ответом — если демон её дождался
      const holds = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
      assert.equal(holds.length, 1, "a pause record keeps the place");
      const rec = JSON.parse(readFileSync(join(dir, "standings", holds[0]), "utf8"));
      assert.ok(
        rec.url.includes(fake.state.wsToken),
        `the record follows the turned address: ${rec.url} vs ${fake.state.wsToken}\n${journalOf(dir)}`,
      );
    } finally {
      d.cleanup();
    }
  });
});

test("a satellite whose bridge is gone when the daemon hands over ends as before: case left, its end reported", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DAEMON_GRACE_MS: "60000" });
    try {
      await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
      const s = bridge({}, ["--satellite"]);
      await handshake(s);
      const r = await stand(s, satStand);
      assert.ok(!r.result?.isError, textOf(r));
      await caseJoin(s, "№66");
      await s.stop(); // SIGKILL: шов оборван без bye, сессия в окне переподхвата
      await waitFor("the seam closed", () => /closed without bye/.test(journalOf(dir)));
      d.bump();
      await waitFor("the run's case left", () => caseLeaves(fake).length > 0, 30_000);
      assert.deepEqual(caseLeaves(fake), ["№66"], journalOf(dir));
      await waitFor("the place ended", () => !fake.state.places.has(SAT_SEAT), 10_000);
      assert.deepEqual(endEventsOf(fake), ["subagent_ended"], journalOf(dir));
      assert.deepEqual(placeRevokes(fake), [], `no revoke by name:\n${journalOf(dir)}`);
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #355, п.1: пауза передачи — не пауза iskron/suspend. Ребёнок, закрывший stdin
// или умерший в окне передачи, к преемнику не вернётся: его прогон кончается, как на main.
for (const [how, gone] of [
  ["closes stdin", (s) => endBridge(s)],
  ["dies", (s) => s.stop()],
]) {
  test(`a satellite whose child ${how} in the handover window ends its run: case left, place revoked`, async () => {
    await withFake(async ({ fake, dir, bridge }) => {
      const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
      try {
        await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
        const s = bridge({}, ["--satellite"]);
        await handshake(s);
        const r = await stand(s, satStand);
        assert.ok(!r.result?.isError, textOf(r));
        await caseJoin(s, "№71");
        d.bump(3000); // преемник встаёт не сразу — окно, в котором места ни у кого
        // Событие окна — сама пауза, а не «handing over»: между ними демон ждёт вызовов в полёте,
        // и мост, ушедший там, кончает прогон обычным концом — событием, без отзыва по имени.
        await waitFor(
          "the handover pause",
          () => /satellite paused for the daemon handover/.test(journalOf(dir)),
          10_000,
        );
        await gone(s);
        await waitFor("the run's case left", () => caseLeaves(fake).length > 0, 20_000).catch(
          (e) => {
            throw new Error(`${e.message}\n${journalOf(dir)}`);
          },
        );
        assert.deepEqual(caseLeaves(fake), ["№71"], journalOf(dir));
        await waitFor("the place revoked", () => !fake.state.places.has(SAT_SEAT), 10_000);
        assert.deepEqual(placeRevokes(fake), [`${SAT_CALLER}.sub-1`], journalOf(dir));
        const holds = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
        assert.deepEqual(holds, [], "no pause record outlives the run");
      } finally {
        d.cleanup();
      }
    });
  });
}

// Ревью #355, п.2: вход в дело, ответивший, пока уходящий демон ждёт вызовов в
// полёте, ложится в запись паузы — преемник принимает и его, и выходит из него на конце.
test("a case joined while the daemon waits for calls in flight lands in the pause record and is left at the run's end", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      await fake.control({ places: [{ karta: "931", name: SAT_CALLER, listening: true }] });
      const s = bridge({}, ["--satellite"]);
      await handshake(s);
      const r = await stand(s, satStand);
      assert.ok(!r.result?.isError, textOf(r));
      await fake.control({ case_join_delay_ms: 2500 });
      const joined = caseJoin(s, "№72");
      await waitFor("the join at the server", () =>
        fake.state.calls.some((c) => c.name === "iskron_case" && c.arguments.room === "№72"),
      );
      d.bump();
      const j = await joined;
      assert.ok(j.result && !j.result.isError, `the join answered: ${JSON.stringify(j)}`);
      await fake.control({ case_join_delay_ms: 0 });
      await waitFor(
        "the satellite through the successor",
        () => /through the machine's bridge daemon v99/.test(s.stderr),
        30_000,
      );
      const after = await write(s, "after the change");
      assert.ok(after.result && !after.result.isError, JSON.stringify(after));
      await endBridge(s);
      await waitFor("the run's case left", () => caseLeaves(fake).length > 0, 10_000).catch((e) => {
        throw new Error(`${e.message}\n${s.stderr}\n${journalOf(dir)}`);
      });
      assert.deepEqual(caseLeaves(fake), ["№72"], journalOf(dir));
    } finally {
      d.cleanup();
    }
  });
});

// Приёмка #280, п.3: вызов, отменённый харнесом в окне смены демона, пока его
// приём не подтверждён, не уходит новой сессии и не получает ответа.
test("a call cancelled while the daemon hands over is not sent again and gets no answer", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "cancel-a" });
      assert.ok(!r.result?.isError, textOf(r));
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      const before = fake.state.writes.length;
      a.send({
        jsonrpc: "2.0",
        id: 50,
        method: "tools/call",
        params: {
          name: "iskron_add_phenomenon",
          arguments: { realm: "nks-dev", name: "cancelled" },
        },
      });
      a.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 50 } });
      await waitFor(
        "the successor",
        () => /through the machine's bridge daemon v99/.test(a.stderr),
        30_000,
      );
      const after = await write(a, "after");
      assert.ok(after.result && !after.result.isError, JSON.stringify(after));
      await new Promise((res) => setTimeout(res, 500));
      assert.equal(a.all.filter((m) => m.id === 50).length, 0, "no answer to the cancelled call");
      assert.equal(fake.state.writes.length, before + 1, "only the later write went out");
    } finally {
      d.cleanup();
    }
  });
});

// Приёмка #280, п.1: обычное место, чья запись держания пропала, после смены
// демона не вернулось — отказ вслух на каждом вызове до iskron_stand.
test("a place that did not come back after the daemon change refuses every call until iskron_stand", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const args = { realm: "nks-dev", karta: 931, name: "gone-a" };
      const r = await stand(a, args);
      assert.ok(!r.result?.isError, textOf(r));
      // Записи держания нет — возвращать нечем.
      for (const f of readdirSync(join(dir, "standings")).filter((x) => x.endsWith(".hold")))
        rmSync(join(dir, "standings", f));
      d.bump();
      await waitFor(
        "the word to the harness",
        () =>
          a.notifications.some((n) =>
            /не вернулось после смены демона/.test(JSON.stringify(n.params?.data ?? {})),
          ),
        30_000,
      );
      const before = fake.state.writes.length;
      for (const name of ["x-1", "x-2"]) {
        const refused = await write(a, name);
        assert.equal(refused.result?.isError, true, `${name}: ${JSON.stringify(refused)}`);
        assert.match(textOf(refused), /не вернулось после смены демона машины/);
      }
      assert.equal(fake.state.writes.length, before, "no refused write went out");
      // Ревью #280, круг 3: место в другом графе отказа потерянного не снимает.
      const other = await stand(a, { realm: "drugoy", karta: 48, name: "other-b" });
      assert.ok(!other.result?.isError, textOf(other));
      const still = await write(a, "x-3");
      assert.equal(
        still.result?.isError,
        true,
        `after a stand elsewhere: ${JSON.stringify(still)}`,
      );
      assert.match(textOf(still), /не вернулось после смены демона машины/);
      const there = await a.request("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "drugoy", name: "в другом графе" },
      });
      assert.ok(
        there.result && !there.result.isError,
        `the other graph is free: ${JSON.stringify(there)}`,
      );
      assert.equal(fake.state.writes.length, before + 1, "only the other graph's write went out");
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    } finally {
      d.cleanup();
    }
  });
});

// Место рядом в другом графе переживает смену демона вместе с основным (#7602):
// преемник возвращает его по записи держания на том же канале — без lost, без
// iskron_stand там, без нового места на доске; запись в его граф проходит сразу.
test("a beside seat comes back with the main one in the daemon change: no lost, its graph writes at once, no second seat", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "main-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "main-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      const besides = () => a.notifications.filter((n) => n.params?.data?.kind === "beside");
      await waitFor("the beside word", () => besides().length === 1);
      const connects = fake.state.counts.connect;
      d.bump();
      const standings = () => {
        try {
          return readFileSync(join(dir, "standings.log"), "utf8");
        } catch {
          return "";
        }
      };
      const kinds = () =>
        a.notifications.map((n) => `${n.params?.data?.kind}:${n.params?.data?.key ?? ""}`);
      const why = () => `${JSON.stringify(kinds())}\n${a.stderr}\n${standings()}`;
      await waitFor(
        "the beside seat back on the successor",
        () => besides().length === 2 && /through the machine's bridge daemon v99/.test(a.stderr),
        30_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${why()}`);
      });
      // The successor's registers carry what a stop order does (№851): beside — the seat alone.
      const registerIn = (realm) =>
        fake.state.calls
          .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
          .map((c) => c.arguments)
          .filter((x) => String(x.realm).endsWith(realm))
          .at(-1);
      assert.deepEqual(registerIn("drugoy")?.attrs?.stop, { effect: "seat", ack: "word" }, why());
      assert.deepEqual(registerIn("nks-dev")?.attrs?.stop, { effect: "agent", ack: "word" }, why());
      const before = fake.state.writes.length;
      const there = await a.request("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "drugoy", name: "сразу после смены" },
      });
      assert.ok(there.result && !there.result.isError, `${JSON.stringify(there)}\n${why()}`);
      const main = await write(a, "main");
      assert.ok(main.result && !main.result.isError, JSON.stringify(main));
      assert.equal(fake.state.writes.length, before + 2, why());
      assert.deepEqual(
        fake.state.writes.slice(before).map((w) => w.author),
        ["main-a", "main-a"],
        `both writes signed: ${JSON.stringify(fake.state.writes)}`,
      );
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
      assert.ok(!kinds().some((k) => k.startsWith("lost:")), `no lost word: ${why()}`);
      assert.equal(fake.state.counts.connect, connects, "no new connect: both seats came back");
      const drugoySeats = [...fake.state.channels.values()].filter((c) =>
        c.places.has("@nks/drugoy"),
      );
      assert.equal(drugoySeats.length, 1, `one seat in drugoy on the board: ${why()}`);
      assert.ok(
        !fake.state.placeArgs.some((p) => /^main-a\.\d+$/.test(p.name ?? "")),
        `no seat beside under name.N: ${JSON.stringify(fake.state.placeArgs)}`,
      );
    } finally {
      d.cleanup();
    }
  });
});

// Переходной прогон RC v8.30.1 (stand-run-upgrade T5a) упал раз из десяти: после смены
// демона место рядом не вернулось (строки besideBack не было вовсе), а первый вызов
// сессии не получил ответа 90 с. Подозрение — порядок у преемника: тонкий мост
// переигрывает сохранённый initialize, и пока его ответ не пришёл, возврат из записи
// не должен ни терять места рядом (besideRecords зовёт harnessName() из clientInfo,
// который появляется только с initialize), ни оставлять вызов без ответа. Ответ
// переигранного рукопожатия держим на фейке через всю смену (init_hold).
test("a beside seat comes back through a slow replayed initialize, and the session's first call is answered", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "slow-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "slow-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      const besides = () => a.notifications.filter((n) => n.params?.data?.kind === "beside");
      await waitFor("the beside word", () => besides().length === 1);
      const connects = fake.state.counts.connect;
      // The handover with every initialize answer held: the successor's replayed
      // handshake — and the return behind it — is as slow as a live transition.
      await fake.control({ init_hold: true });
      d.bump();
      await waitFor(
        "the successor",
        () => /through the machine's bridge daemon v99/.test(a.stderr),
        30_000,
      );
      // The session's first call after the handover: it may queue behind the return,
      // but once the initialize answer comes it must be answered, not left hanging.
      const first = stand(a, { realm: "nks-dev", status: "the first word after the change" });
      await fake.control({ init_hold: false });
      const answer = await first; // the kit's own no-answer timeout is the failure
      assert.ok(
        answer.result && !answer.result.isError,
        `the first call must succeed from the returned seat: ${JSON.stringify(answer)}`,
      );
      const kinds = () =>
        a.notifications.map((n) => `${n.params?.data?.kind}:${n.params?.data?.key ?? ""}`);
      const why = () => `${JSON.stringify(kinds())}\n${a.stderr}\n${journalOf(dir)}`;
      await waitFor(
        "the beside seat back on the successor",
        () => besides().length === 2,
        30_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${why()}`);
      });
      assert.ok(!kinds().some((k) => k.startsWith("lost:")), `no lost word: ${why()}`);
      assert.equal(fake.state.counts.connect, connects, `no new connect: both seats came back`);
      const before = fake.state.writes.length;
      const there = await a.request("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "drugoy", name: "после медленной смены" },
      });
      assert.ok(there.result && !there.result.isError, `${JSON.stringify(there)}\n${why()}`);
      assert.equal(fake.state.writes.length, before + 1, why());
      assert.equal(fake.state.writes.at(-1).author, "slow-a", JSON.stringify(fake.state.writes));
    } finally {
      d.cleanup();
    }
  });
});

// Тот же переход, но харнесс переждёт смену демона и переиграет рукопожатие сам
// (как живые харнессы делают при переподключении): initialize встаёт в очередь
// тонкого моста, replay() не шлёт свой (в очереди уже есть initialize) — и
// resume уходит на преемника ПЕРВЫм, а initialize очереди снова встаёт за
// воротами тонкого моста, закрытыми на resume. Тогда регистр возврата ждёт в
// post ворот initialize, который ещё не пришёл: место рядом не возвращается,
// а первый вызов ждёт дедлайна прибытия. Порядок должен быть initialize вперёд.
test("a beside seat comes back when the harness re-handshakes in the break, and the first call is answered", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "rehand-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "rehand-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      const besides = () => a.notifications.filter((n) => n.params?.data?.kind === "beside");
      await waitFor("the beside word", () => besides().length === 1);
      const connects = fake.state.counts.connect;
      // The daemon dies hard, and the harness — as live ones do on a reconnect —
      // shakes hands again while no link exists: the initialize queues in the thin
      // bridge instead of being replayed by it.
      await fake.control({ init_hold: true });
      const [first] = daemonPids(dir);
      process.kill(first, "SIGKILL");
      await waitFor(
        "the break",
        () => /link to the machine's bridge daemon broke/.test(a.stderr),
        10_000,
      );
      const rehand = a.request("initialize", INIT);
      const firstCall = stand(a, { realm: "nks-dev", status: "the first word after the break" });
      await fake.control({ init_hold: false });
      const answer = await firstCall; // the kit's own no-answer timeout is the failure
      assert.ok(
        answer.result && !answer.result.isError,
        `the first call must succeed from the returned seat: ${JSON.stringify(answer)}`,
      );
      assert.ok((await rehand).result, JSON.stringify(rehand));
      const kinds = () =>
        a.notifications.map((n) => `${n.params?.data?.kind}:${n.params?.data?.key ?? ""}`);
      const why = () => `${JSON.stringify(kinds())}\n${a.stderr}\n${journalOf(dir)}`;
      await waitFor(
        "the beside seat back on the raised daemon",
        () => besides().length === 2,
        20_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${why()}`);
      });
      assert.ok(!kinds().some((k) => k.startsWith("lost:")), `no lost word: ${why()}`);
      assert.match(journalOf(dir), /seat beside \S+ with the main one: back/, why());
      assert.equal(fake.state.counts.connect, connects, `no new connect: both seats came back`);
    } finally {
      d.cleanup();
    }
  });
});

// Тонкий мост ВЫПУЩЕННЫХ байтов (сессия, ещё не перезапущенная после обновления
// демона) против преемника этой сборки: порядок может исправить только демон —
// старый тонкий мост всё ещё шлёт resume раньше initialize очереди. Хандовер
// с медленным подъёмом преемника (bump(1800)), initialize в окне разрыва.
test("an old thin bridge re-handshaking in the break keeps its seats on the new daemon", async () => {
  await withFake(async ({ fake, dir, procs }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = startBridge(fake.mcpUrl, dir, {}, [], OLD_BRIDGE);
      procs.push(a);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "old-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "old-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      const besides = () => a.notifications.filter((n) => n.params?.data?.kind === "beside");
      await waitFor("the beside word", () => besides().length === 1);
      const connects = fake.state.counts.connect;
      // The successor rises slowly: the break window is wide enough for a live
      // harness to re-handshake into the old thin bridge's queue.
      await fake.control({ init_hold: true });
      d.bump(1800);
      await waitFor(
        "the break",
        () => /link to the machine's bridge daemon broke/.test(a.stderr),
        30_000,
      );
      const rehand = a.request("initialize", INIT);
      const firstCall = stand(a, {
        realm: "nks-dev",
        status: "the first word after the slow rise",
      });
      await fake.control({ init_hold: false });
      const answer = await firstCall; // the kit's own no-answer timeout is the failure
      assert.ok(
        answer.result && !answer.result.isError,
        `the first call must succeed from the returned seat: ${JSON.stringify(answer)}`,
      );
      assert.ok((await rehand).result, JSON.stringify(rehand));
      const kinds = () =>
        a.notifications.map((n) => `${n.params?.data?.kind}:${n.params?.data?.key ?? ""}`);
      const why = () => `${JSON.stringify(kinds())}\n${a.stderr}\n${journalOf(dir)}`;
      await waitFor(
        "the beside seat back on the successor",
        () => besides().length === 2,
        20_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${why()}`);
      });
      assert.ok(!kinds().some((k) => k.startsWith("lost:")), `no lost word: ${why()}`);
      assert.equal(fake.state.counts.connect, connects, `no new connect: both seats came back`);
    } finally {
      d.cleanup();
    }
  });
});

// №673, ревью: одно имя и одна роль в двух графах — hello не различает места по
// роли и имени; граф записи рядом, названный коротким именем, разрешается каноном
// по списку графов (#5838), и место рядом возвращается, а не теряется.
test("a beside seat of the same role and name, its graph named short, comes back with the main one", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "twin" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "r7", karta: 931, name: "twin" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      const besides = () => a.notifications.filter((n) => n.params?.data?.kind === "beside");
      await waitFor("the beside word", () => besides().length === 1);
      d.bump();
      const kinds = () =>
        a.notifications.map((n) => `${n.params?.data?.kind}:${n.params?.data?.key ?? ""}`);
      const why = () => `${JSON.stringify(kinds())}\n${a.stderr}`;
      await waitFor(
        "the beside seat back on the successor",
        () =>
          (besides().length === 2 || kinds().some((k) => k.startsWith("lost:"))) &&
          /through the machine's bridge daemon v99/.test(a.stderr),
        30_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${why()}`);
      });
      assert.ok(!kinds().some((k) => k.startsWith("lost:")), `no lost word: ${why()}`);
      assert.equal(besides().length, 2, why());
      const before = fake.state.writes.length;
      const there = await a.request("tools/call", {
        name: "iskron_add_phenomenon",
        arguments: { realm: "r7", name: "в граф рядом" },
      });
      assert.ok(there.result && !there.result.isError, `${JSON.stringify(there)}\n${why()}`);
      assert.deepEqual(
        fake.state.writes.slice(before).map((w) => [w.realm, w.author]),
        [["r7", "twin"]],
        JSON.stringify(fake.state.writes),
      );
      const drugoySeats = [...fake.state.channels.values()].filter((c) =>
        c.places.has("@nks/drugoy"),
      );
      assert.equal(drugoySeats.length, 1, `one seat in drugoy on the board: ${why()}`);
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280, круг 3: отмена помнится только до ack или ответа — повторный id после
// отменённого не глотается при следующем обрыве.
test("a cancelled id reused later is sent again after a break, not swallowed", async () => {
  await withFake(async ({ dir, bridge }) => {
    const b = bridge({});
    await handshake(b);
    const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    const orient = { name: "iskron_orient", arguments: {} };
    // Отмена, пока приём не подтверждён; демон оживает — вызов принят и отвечен.
    process.kill(first, "SIGSTOP");
    const answered = b.request("tools/call", orient, 70);
    b.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 70 } });
    await new Promise((r) => setTimeout(r, 200));
    process.kill(first, "SIGCONT");
    await answered;
    // Тот же id снова — и обрыв до ack: вызов уходит новому демону.
    process.kill(first, "SIGSTOP");
    const again = b.request("tools/call", orient, 70);
    await new Promise((r) => setTimeout(r, 300));
    process.kill(first, "SIGKILL");
    const reply = await again;
    assert.ok(reply.result && !reply.error, `the reused id is answered: ${JSON.stringify(reply)}`);
  });
});

// Решение шага 2: тонкий мост новее демона (по версии) — демон принимает его
// сессию и тут же передаёт места преемнику его сборкой; равная версия с другим
// хешем — живут вместе, старшинства по хешу нет.
test("a thin bridge newer than the daemon moves the daemon to its build", async () => {
  await withFake(async ({ dir, bridge }) => {
    const home = mkdtempSync(join(tmpdir(), "iskron-daemon-home-"));
    const env = { ...process.env, HOME: home, USERPROFILE: home, ISKRON_BRIDGE_TOKEN: PAT };
    delete env.ISKRON_BRIDGE_NO_UPDATE;
    const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", dir], { env, stdio: "ignore" });
    d.unref();
    const newerFile = join(home, "newer", "iskron.mjs");
    try {
      const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
      const same = bridge({});
      await handshake(same);
      assert.equal(alive(first), true, "a bridge of the daemon's own version moves nothing");
      mkdirSync(dirname(newerFile), { recursive: true });
      writeFileSync(
        newerFile,
        readFileSync(BRIDGE, "utf8").replace(
          /^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m,
          '$1"99.0.0"',
        ),
      );
      const proc = spawn(NODE, [newerFile, "http://127.0.0.1:1/mcp", "--auth-dir", dir], {
        env: {
          ...process.env,
          ...REAL_ENV,
          ISKRON_BRIDGE_NO_UPDATE: "1",
          ISKRON_BRIDGE_TOKEN: PAT,
        },
        stdio: ["pipe", "ignore", "ignore"],
      });
      try {
        await waitFor("the daemon to leave for the newer build", () => !alive(first), 20_000);
        await waitFor(
          "the successor of the newer build",
          () => /pid=\d+ v99\.0\.0\+\S+ listening .*\(successor\)/.test(journalOf(dir)),
          20_000,
        );
        assert.match(journalOf(dir), /a thin bridge v99\.0\.0\+\S+ is newer than this daemon/);
        await waitFor(
          "the older thin bridge through the newer daemon",
          () => /through the machine's bridge daemon v99\.0\.0/.test(same.stderr),
          20_000,
        );
        assert.equal(same.proc.exitCode, null, "the older thin bridge lives on");
      } finally {
        proc.kill("SIGKILL");
      }
    } finally {
      for (const pid of daemonPids(dir)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});

// The last release on the other side of the seam (graph @nks/nks-dev, nodes #6815, #6702):
// an update must not drop a thin bridge to the full one. The last release is the committed
// bridge of main (or ISKRON_OLD_BRIDGE_PATH); its hello names no product.
const OLD_BRIDGE =
  process.env.ISKRON_OLD_BRIDGE_PATH ||
  join(HERE, "..", "..", "skills", "establish-mcp", "scripts", "iskron.mjs");
const FULL = /as the full bridge/;

for (const [label, first, second] of [
  ["a thin bridge of the last release through this daemon", BRIDGE, OLD_BRIDGE],
  ["this thin bridge through the daemon of the last release", OLD_BRIDGE, BRIDGE],
]) {
  test(`${label}: it stays thin and its seat stands`, async () => {
    await withFake(async ({ dir, procs, fake }) => {
      const home = mkdtempSync(join(tmpdir(), "iskron-daemon-home-"));
      // The last release names no sender (#9972): its copy marks its own requests.
      const past = pastRelease(fake, OLD_BRIDGE, join(home, "release", "iskron.mjs"));
      const env = { HOME: home, USERPROFILE: home };
      const at = (path) => {
        const b = startBridge(fake.mcpUrl, dir, env, [], path === OLD_BRIDGE ? past : path);
        procs.push(b);
        return b;
      };
      try {
        const raiser = at(first);
        await handshake(raiser);
        const [daemon] = await waitFor(
          "the daemon",
          () => daemonPidIn(raiser.stderr)[0] && daemonPidIn(raiser.stderr),
        );
        const other = at(second);
        await handshake(other);
        const r = await stand(other, { realm: "nks-dev", karta: 931, name: "cross" });
        assert.ok(!r.result?.isError, `${textOf(r)}\n${other.stderr}`);
        assert.equal(placeOf(r), "cross", textOf(r));
        assert.doesNotMatch(other.stderr, FULL, other.stderr);
        assert.deepEqual(daemonPidIn(other.stderr), [daemon], other.stderr);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    });
  });
}

test("a hello of another delivery's thin bridge is refused by this daemon", async () => {
  await withFake(async ({ dir, bridge }) => {
    const b = bridge({});
    await handshake(b);
    await waitFor("the daemon", () => daemonPidIn(b.stderr)[0]);
    const hello = {
      ...helloFrame({ build: "v0.0.0+probe", path: BRIDGE, argv: [] }),
      product: "other",
    };
    await assert.rejects(connectSeam(seamSocketPath(dir), hello, 10_000), /other/);
  });
});

test("doctor names the daemon: the mode, the socket, the pid, the build and the sessions", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const doctor = (env) =>
      new Promise((resolve) => {
        const p = spawn(NODE, [BRIDGE, "doctor", fake.mcpUrl, "--auth-dir", dir], {
          env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_TOKEN: PAT, ...env },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let out = "";
        p.stdout.on("data", (c) => (out += c));
        p.on("exit", () => resolve(out));
      });
    const before = await doctor({ ISKRON_BRIDGE_DAEMON: "0" });
    assert.match(before, /демон машины: выключен — мост идёт полным/, before);
    assert.match(before, /не поднимался: каталога шва .* нет/, before);
    const b = bridge({});
    await handshake(b);
    const [pid] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    const out = await doctor({}); // без флага: демон — умолчание
    assert.match(out, /демон машины: тонкий мост включён — умолчание/, out);
    assert.match(
      out,
      new RegExp(`сокет: ${join(dir, "run", "daemon.sock").replaceAll("/", "\\/")}`),
      out,
    );
    assert.match(
      out,
      new RegExp(`отвечает: pid ${pid}, сборка v\\d+\\.\\d+\\.\\d+\\+[0-9a-f]{8}, сессий 1, файл `),
      out,
    );
  });
});

test("the idle window: the daemon outlives its last session by the window, a session within it keeps the daemon", async () => {
  await withFake(async ({ dir, bridge }) => {
    const env = { ISKRON_BRIDGE_DAEMON_IDLE_MS: "1500" };
    const one = bridge(env);
    await handshake(one);
    const [pid] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    one.proc.stdin.end();
    await new Promise((r) => one.proc.once("exit", r));
    await new Promise((r) => setTimeout(r, 700));
    assert.ok(alive(pid), "the daemon stays within its idle window");
    const two = bridge(env);
    await handshake(two);
    assert.deepEqual(daemonPidIn(two.stderr), [pid], "the second session goes to the same daemon");
    await new Promise((r) => setTimeout(r, 2000));
    assert.ok(alive(pid), "a live session keeps the daemon past the window");
    two.proc.stdin.end();
    await new Promise((r) => two.proc.once("exit", r));
    await waitFor("the daemon to leave after the window", () => !alive(pid), 10_000);
    assert.match(journalOf(dir), /no session for 2s — the daemon leaves/);
    assert.equal(daemonPids(dir).length, 1, "no second daemon was raised");
  });
});

// Ревью #280 (Opus, п.1): отказ потерянного места касается только вызовов в
// потерянный граф. Вызов без графа и вызов rN в держимый граф свободны — раньше
// оба отказывались текстом чужой потери (сравнение по слагу без разрешения rN).
test("a lost seat refuses only its own graph: no-realm calls and rN into a held graph go through", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "free-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "free-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the beside word", () =>
        a.notifications.some((n) => n.params?.data?.kind === "beside"),
      );
      await loseBeside(fake, "@nks/drugoy");
      d.bump();
      await waitFor(
        "the lost word for the beside seat",
        () =>
          a.notifications.some(
            (n) => n.params?.data?.kind === "lost" && /drugoy/.test(n.params?.data?.key ?? ""),
          ),
        30_000,
      );
      // Вызов без графа — не в потерянный граф: не отказывается.
      const orient = await a.request("tools/call", { name: "iskron_orient", arguments: {} });
      assert.ok(
        orient.result && !orient.result.isError,
        `a no-realm call is free: ${JSON.stringify(orient)}`,
      );
      // rN в держимый граф — держимый, не потерянный: запись подписана. Ответ
      // собственного вызова списка мог ещё не свернуться в алиасы — короткий ретрай.
      await waitFor("the bridge's own realm list", () =>
        /rpc tools\/call "iskron-thin-realms-\d+"/.test(journalOf(dir)),
      );
      const before = fake.state.writes.length;
      let w = null;
      for (let i = 0; i < 30 && !w; i++) {
        const r = await a.request("tools/call", {
          name: "iskron_add_phenomenon",
          arguments: { realm: "r5", name: "r5-write" },
        });
        if (r.result && !r.result.isError) w = r;
        else await new Promise((res) => setTimeout(res, 200));
      }
      assert.ok(w, `rN into the held graph must go through:\n${a.stderr}`);
      assert.equal(fake.state.writes.length, before + 1, "the write went out");
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280 (круг 2, Sol): служебный вызов списка графов (iskron_realm list) —
// то, чем тонкий мост после потери места разрешает rN и слаг вызовов, — идёт
// обычным tools/call через сессию демона. Сужение --tools без iskron_realm в
// наборе отвергало его (narrow.ts outsideSetRefusal), и мост молча принимал
// отказ за ответ списка: rN держимого графа получал unresolved-отказ, потеря
// спутника не снималась возвратом с иным написанием того же графа.
test("the bridge's own realm list is past --tools: rN into the held graph goes through, and a satellite's regain under another spelling lifts the loss", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      // Держимое место и место рядом: рядом без записи теряется при смене демона, и без
      // списка графов r5 и nks-dev для отказа потерянного места неразличимы.
      const a = bridge({}, ["--tools", "case"]);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "narrow-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "narrow-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the beside word", () =>
        a.notifications.some((n) => n.params?.data?.kind === "beside"),
      );
      const listsForA = fake.state.counts.realm_list ?? 0;
      await loseBeside(fake, "@nks/drugoy");
      d.bump();
      await waitFor(
        "the lost word for the beside seat",
        () =>
          a.notifications.some(
            (n) => n.params?.data?.kind === "lost" && /drugoy/.test(n.params?.data?.key ?? ""),
          ),
        30_000,
      );
      // Служебный вызов списка дошёл до сервера — сужение его не срезало.
      await waitFor(
        "the bridge's own realm list at the server",
        () => (fake.state.counts.realm_list ?? 0) > listsForA,
        10_000,
      );
      // rN в держимый граф — держимый, не потерянный: вызов проходит. Ответ
      // списка мог ещё не свериться в алиасы — короткий ретрай.
      let passedA = null;
      for (let i = 0; i < 30 && !passedA; i++) {
        const r = await a.request("tools/call", {
          name: "iskron_case",
          arguments: { action: "mine", realm: "r5" },
        });
        if (r.result && !r.result.isError) passedA = r;
        else await new Promise((res) => setTimeout(res, 200));
      }
      assert.ok(passedA, `rN into the held graph must go through:\n${a.stderr}`);
      assert.ok(
        fake.state.calls.some((c) => c.name === "iskron_case" && c.arguments?.realm === "r5"),
        "the call reached the server",
      );
      // Спутник: место теряется (записи держания нет), возврат — новым
      // iskron_stand. Потеря записана написанием «nks-dev», возврат — «r5»:
      // тот же граф, и потеря должна сняться.
      const CALLER = "host.repo.gpt-astra";
      await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
      const s = bridge({}, ["--satellite", "--tools", "case"]);
      await handshake(s);
      const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
      const rs = await stand(s, sat);
      assert.ok(!rs.result?.isError, textOf(rs));
      process.kill(daemonPids(dir).at(-1), "SIGKILL"); // no handover pause
      await waitFor(
        "the satellite's lost word",
        () =>
          s.notifications.some((n) =>
            /потеряно при смене демона/.test(JSON.stringify(n.params?.data ?? {})),
          ),
        30_000,
      );
      // Дождаться, пока список сверился в алиасы: отказ каноническому написанию
      // станет текстом потери спутника, а не «мост не разрешил».
      let named = null;
      for (let i = 0; i < 30 && !named; i++) {
        const r = await s.request("tools/call", {
          name: "iskron_case",
          arguments: { action: "mine", realm: "@nks/nks-dev" },
        });
        if (/место спутника потеряно/.test(textOf(r))) named = r;
        else await new Promise((res) => setTimeout(res, 200));
      }
      assert.ok(
        named,
        `the satellite's loss must be named for the canonical spelling:\n${s.stderr}`,
      );
      // Возврат иным написанием того же графа — потеря снята: вызов прежним
      // написанием проходит, а не отказывается текстом снятой потери.
      const back = await stand(s, { ...sat, realm: "r5" });
      assert.ok(!back.result?.isError, textOf(back));
      let passedB = null;
      for (let i = 0; i < 30 && !passedB; i++) {
        const r = await s.request("tools/call", {
          name: "iskron_case",
          arguments: { action: "mine", realm: "nks-dev" },
        });
        if (r.result && !r.result.isError) passedB = r;
        else await new Promise((res) => setTimeout(res, 200));
      }
      assert.ok(passedB, `the regained satellite's graph must be free:\n${s.stderr}`);
      assert.ok(
        fake.state.calls.some((c) => c.name === "iskron_case" && c.arguments?.realm === "nks-dev"),
        "the call reached the server",
      );
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280 (круг 3, Opus п.1): исключение своего вызова в сужении --tools было
// префиксом id `iskron-*` (narrow.ts) — а префикс выбирает и харнес, и его вызов
// вне набора шёл к серверу. Признак своего вызова — вызов целиком: тул
// iskron_realm, ход list, id из служебного диапазона `iskron-thin-realms-*`
// (lostplaces.ts); прочие id, какого бы вида они ни были, сужению подчиняются.
test("a harness id iskron-* is not the bridge's own call: an outside tool is refused whatever the id, the realm-list shape alone passes", async () => {
  await withFake(async ({ fake, bridge }) => {
    const a = bridge({}, ["--tools", "case"]);
    await handshake(a);
    // Харнес с id вида iskron-* зовёт тул вне набора — отказ вслух, на сервер не ушло.
    const forged = await a.request(
      "tools/call",
      { name: "iskron_look", arguments: {} },
      "iskron-harness-1",
    );
    assert.equal(forged.result?.isError, true, JSON.stringify(forged));
    assert.match(textOf(forged), /нет в наборе этого моста/, textOf(forged));
    assert.equal(
      fake.state.calls.some((c) => c.name === "iskron_look"),
      false,
      "the forged id must not carry an outside tool to the server",
    );
    // Служебная форма — тот же тул и ход с id служебного диапазона: сужение её
    // пропускает, это и есть исключение.
    const service = await a.request(
      "tools/call",
      { name: "iskron_realm", arguments: { action: "list" } },
      "iskron-thin-realms-1",
    );
    assert.ok(service.result && !service.result.isError, JSON.stringify(service));
    assert.match(textOf(service), /Доступные графы/, textOf(service));
  });
});

// Ревью #280 (круг 3, Opus п.2): ворота после переподхвата открывались ответами
// replay/resume — раньше ответа служебного списка графов, и вызов с rN получал
// unresolved-отказ там, где летящий к серверу список разрешил бы имя. Ворота
// держатся и на ответе списка (askRealms закрывает, ответ открывает); проба —
// один вызов в окне медленного списка, без ретраев.
test("the gate holds harness calls until the bridge's own realm list answers: rN into the held graph goes through on the first call, no retries", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "gate-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "gate-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the beside word", () =>
        a.notifications.some((n) => n.params?.data?.kind === "beside"),
      );
      // Список графов отвечает медленно: окно, в котором вызов харнеса стоит до
      // алиасов из него, — приговорённый до ответа получил бы unresolved-отказ.
      await fake.control({ realmDelayMs: 1200 });
      const listsBefore = fake.state.counts.realm_list ?? 0;
      await loseBeside(fake, "@nks/drugoy");
      d.bump();
      await waitFor(
        "the lost word for the beside seat",
        () =>
          a.notifications.some(
            (n) => n.params?.data?.kind === "lost" && /drugoy/.test(n.params?.data?.key ?? ""),
          ),
        30_000,
      );
      // Служебный список дошёл до сервера и держится открытым — один вызов, без ретраев.
      await waitFor(
        "the bridge's own realm list at the server",
        () => (fake.state.counts.realm_list ?? 0) > listsBefore,
        10_000,
      );
      const only = await a.request("tools/call", {
        name: "iskron_case",
        arguments: { action: "mine", realm: "r5" },
      });
      assert.ok(
        only.result && !only.result.isError,
        `rN into the held graph must pass on the first call:\n${JSON.stringify(only)}\n${a.stderr}`,
      );
      assert.ok(
        fake.state.calls.some((c) => c.name === "iskron_case" && c.arguments?.realm === "r5"),
        "the call reached the server",
      );
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280 (Opus п.1 / GLM п.3): при нескольких потерянных графах отказ
// подписан графом вызова, а не текстом первой потери.
test("with two seats lost the refusal names the graph of the call, not the first lost one", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "two-a" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "two-a" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the beside word", () =>
        a.notifications.some((n) => n.params?.data?.kind === "beside"),
      );
      // Записи держания прочь: не вернётся и основное место.
      for (const f of readdirSync(join(dir, "standings")).filter((x) => x.endsWith(".hold")))
        rmSync(join(dir, "standings", f));
      d.bump();
      await waitFor(
        "the lost word for the main seat",
        () =>
          a.notifications.some(
            (n) => n.params?.data?.kind === "lost" && /nks-dev/.test(n.params?.data?.key ?? ""),
          ),
        30_000,
      );
      const call = (realm) =>
        a.request("tools/call", {
          name: "iskron_add_phenomenon",
          arguments: { realm, name: "naming" },
        });
      const first = await call("r5");
      assert.equal(first.result?.isError, true, JSON.stringify(first));
      assert.doesNotMatch(
        textOf(first),
        /drugoy/,
        `the refusal must not be signed by the first lost graph: ${textOf(first)}`,
      );
      await waitFor("the bridge's own realm list", () =>
        /rpc tools\/call "iskron-thin-realms-\d+"/.test(journalOf(dir)),
      );
      // Ответ списка мог ещё не свернуться в алиасы — ждём, пока отказ станет
      // называть граф вызова, коротким ретраем.
      let named = null;
      for (let i = 0; i < 30 && !named; i++) {
        const r = await call("r5");
        const t = textOf(r);
        if (/nks-dev/.test(t) && !/граф drugoy/.test(t)) named = r;
        else await new Promise((res) => setTimeout(res, 200));
      }
      assert.ok(named, `the refusal must name the called graph:\n${a.stderr}`);
      assert.equal(named.result?.isError, true, JSON.stringify(named));
      assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280 (Opus, п.1): @a/x и @b/x — для отказа потерянного места разные
// графы; раньше совпадение по слагу отказывало вызов в чужой граф.
test("another owner's same slug is a different graph: a lost seat does not refuse its calls", async () => {
  await withFake(async ({ dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({});
      await handshake(a);
      const r = await stand(a, { realm: "@nks/nks-dev", karta: 931, name: "owner-a" });
      assert.ok(!r.result?.isError, textOf(r));
      for (const f of readdirSync(join(dir, "standings")).filter((x) => x.endsWith(".hold")))
        rmSync(join(dir, "standings", f));
      d.bump();
      await waitFor(
        "the lost word",
        () =>
          a.notifications.some(
            (n) => n.params?.data?.kind === "lost" && /nks-dev/.test(n.params?.data?.key ?? ""),
          ),
        30_000,
      );
      const list = await a.request("tools/call", {
        name: "iskron_channel",
        arguments: { action: "list", realm: "@outsider/nks-dev" },
      });
      assert.ok(
        list.result && !list.result.isError,
        `another graph is free: ${JSON.stringify(list)}`,
      );
      assert.doesNotMatch(
        textOf(list),
        /не вернулось после смены демона/,
        "the refusal must not reach another owner's graph",
      );
    } finally {
      d.cleanup();
    }
  });
});

// Ревью #280 (Opus, п.4): SIGTERM демона — не передача преемнику и не уход
// агента: тонкий мост помнит место, переподхват возвращает его по записи
// держания (iskron/resume) — записи подписаны; раньше место терялось молча и
// записи ложились без автора.
test("SIGTERM of the daemon is not the agent leaving: the seat comes back and writes stay signed", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({});
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "term-a" });
    assert.ok(!r.result?.isError, textOf(r));
    const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    process.kill(first, "SIGTERM");
    // Сигнал доходит не сразу: запись, ушедшая раньше, принята бы ещё старой сессией
    // и ответила бы до обрыва — воротами она стала бы лишь случаем.
    await waitFor("the old daemon gone", () => !alive(first), 30_000);
    const w = await write(a, "after-term"); // ворота: ждёт возврата места в новой сессии
    assert.ok(w.result && !w.result.isError, JSON.stringify(w));
    assert.equal(
      fake.state.counts.unattributed,
      0,
      `every write signed: ${JSON.stringify(fake.state.writes)}\n${a.stderr}`,
    );
    assert.match(a.stderr, /bringing its place .* back from the hold record/);
    assert.equal(daemonPids(dir).length, 2, "a new daemon was raised");
  });
});

// #6702, обновление 7.4.1 → 7.5.0 на 16-m3: новый демон вернул место по записи держания
// без сессии харнеса — запись легла без session, и та же сессия OpenCode, вставая
// заново, сочла своё место чужим и встала рядом на .2.
test("the daemon's successor brings the seat back and the hold record still names the harness session", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({});
    await handshake(a);
    await a.request("iskron/resume", { session: "ses-d" }); // плагин называет сессию мосту
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "term-s" });
    assert.ok(!r.result?.isError, textOf(r));
    const standings = join(dir, "standings");
    const record = () => {
      const f = readdirSync(standings).find((x) => x.endsWith(".hold"));
      return f ? JSON.parse(readFileSync(join(standings, f), "utf8")) : null;
    };
    assert.equal(record()?.session, "ses-d", "the record names the session that stood");
    const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    process.kill(first, "SIGTERM");
    await waitFor("the old daemon gone", () => !alive(first), 30_000);
    const w = await write(a, "after-term"); // ворота: ждёт возврата места в новой сессии
    assert.ok(w.result && !w.result.isError, JSON.stringify(w));
    assert.match(a.stderr, /bringing its place .* back from the hold record/);
    assert.equal(fake.state.counts.unattributed, 0, a.stderr);
    assert.equal(record()?.session, "ses-d", `the session survives the handover:\n${a.stderr}`);
  });
});

// Сторож места под Monitor харнеса: вывод копится, код выхода — у proc.
function startWatchdog(dir, key, env = {}) {
  const proc = spawn(NODE, [BRIDGE, "watchdog", key, "--auth-dir", dir], {
    env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const wd = { proc, out: "" };
  proc.stdout.on("data", (c) => (wd.out += c));
  return wd;
}

// #6485: SIGTERM демона при тонком мосте на связи — смена держателя, не уход
// делателя: тонкий мост поднимает новый демон и возвращает место, сторож
// переслушивает дверь и показывает слово, посланное после SIGTERM. Прежняя
// сборка отпускала место словом released — сторож выходил кодом 1.
test("SIGTERM of the daemon: the watchdog hears the place again and prints a word sent after it", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({});
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "term-w" });
    assert.ok(!r.result?.isError, textOf(r));
    await waitFor("the place's socket", () => fake.state.ws.size === 1);
    const before = new Set(fake.state.ws);
    const wd = startWatchdog(dir, "term-w--931--_nks_nks-dev");
    try {
      await waitFor("the watchdog to attach", () => /слушаю стояние/.test(wd.out));
      const [first] = daemonPids(dir);
      process.kill(first, "SIGTERM");
      // Слово окна — в сокет уходящего: доходит до сторожа ровно раз (спул, #6586).
      await waitFor("the SIGTERM taken", () => /SIGTERM — ending/.test(journalOf(dir)));
      await fake.control({ ws_say: { name: "term-w", text: "в окне SIGTERM", id: "term-w-0" } });
      await waitFor(
        "the place back at the new daemon",
        () =>
          [...fake.state.ws].some((s) => !before.has(s) && fake.state.wsNames.get(s) === "term-w"),
        30_000,
      ).catch((e) => {
        throw new Error(`${e.message}\n${wd.out}\n${a.stderr}\n${journalOf(dir)}`);
      });
      await waitFor("the old daemon gone", () => !alive(first), 30_000);
      await fake.control({ ws_say: { name: "term-w", text: "после SIGTERM", id: "term-w-1" } });
      // Кадр спула встаёт в кольцо преемника и после более нового живого (spool.ts), а
      // сторож печатает прямые слова с паузой между ними: ждём оба слова, не одно.
      await waitFor(
        "the watchdog to print both words",
        () => /после SIGTERM/.test(wd.out) && /в окне SIGTERM/.test(wd.out),
        10_000,
      ).catch((e) => {
        throw new Error(`${e.message}\nexit ${wd.proc.exitCode}\n${wd.out}\n${journalOf(dir)}`);
      });
      assert.equal(wd.proc.exitCode, null, `the watchdog is still up:\n${wd.out}`);
      assert.doesNotMatch(wd.out, /мост отпустил/, wd.out);
      assert.equal(wd.out.match(/после SIGTERM/g).length, 1, `the word once:\n${wd.out}`);
      assert.equal(
        wd.out.match(/в окне SIGTERM/g)?.length,
        1,
        `the window's word once:\n${wd.out}`,
      );
    } finally {
      wd.proc.kill("SIGKILL");
    }
  });
});

// #6485, обратная сторона: харнес закрыл вход — делатель ушёл, место отпущено,
// сторож выходит громко, а не ждёт возврата.
test("the harness closes stdin: the place is released and the watchdog leaves loudly", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({});
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "term-x" });
    assert.ok(!r.result?.isError, textOf(r));
    await waitFor("the place's socket", () => fake.state.ws.size === 1);
    const wd = startWatchdog(dir, "term-x--931--_nks_nks-dev");
    try {
      await waitFor("the watchdog to attach", () => /слушаю стояние/.test(wd.out));
      a.proc.stdin.end();
      await waitFor("the watchdog to leave", () => wd.proc.exitCode !== null, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${wd.out}\n${journalOf(dir)}`);
      });
      assert.equal(wd.proc.exitCode, 1, wd.out);
      assert.match(wd.out, /мост отпустил сокет/, wd.out);
    } finally {
      wd.proc.kill("SIGKILL");
    }
  });
});

// #6485, предел: SIGTERM, а место не вернулось (записи держания нет) — сторож не
// висит: выходит громко за своё окно; демон не держит сокет дольше предела.
test("SIGTERM of the daemon and the place does not come back: the watchdog leaves at its window", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({ ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "term-y" });
    assert.ok(!r.result?.isError, textOf(r));
    await waitFor("the place's socket", () => fake.state.ws.size === 1);
    const wd = startWatchdog(dir, "term-y--931--_nks_nks-dev", {
      ISKRON_WATCHDOG_ATTACH_MS: "3000",
    });
    try {
      await waitFor("the watchdog to attach", () => /слушаю стояние/.test(wd.out));
      const standings = join(dir, "standings");
      for (const f of readdirSync(standings)) if (f.endsWith(".hold")) rmSync(join(standings, f));
      const [first] = daemonPids(dir);
      process.kill(first, "SIGTERM");
      await waitFor("the watchdog to leave", () => wd.proc.exitCode !== null, 20_000).catch((e) => {
        throw new Error(`${e.message}\n${wd.out}\n${journalOf(dir)}`);
      });
      assert.equal(wd.proc.exitCode, 1, wd.out);
      assert.match(wd.out, /место не вернулось за 3s после смены демона/, wd.out);
      await waitFor("the old daemon gone", () => !alive(first), 10_000);
    } finally {
      wd.proc.kill("SIGKILL");
    }
  });
});

// Ревью #291, п.1: демон решает «передача» один раз — по тонкому мосту на связи в
// миг SIGTERM. Мост умер следом (или SIGTERM обоим разом) — место не возвращает
// никто: преемник не берёт сокет до предела, и занятость снимается там, а не
// висит на доске (#5059). Сборка b000bde оставляла «работаю».
for (const [label, after] of [
  ["SIGKILL of the thin bridge right after", (a) => a.proc.kill("SIGKILL")],
  ["SIGTERM to both at once", (a) => a.proc.kill("SIGTERM")],
]) {
  test(`SIGTERM of the daemon, ${label}: the busy line is cleared at the hand-off limit`, async () => {
    await withFake(async ({ fake, dir, bridge }) => {
      const a = bridge({ ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
      await handshake(a);
      const seat = { realm: "nks-dev", karta: 931, name: "term-k" };
      const r = await stand(a, seat);
      assert.ok(!r.result?.isError, textOf(r));
      const s = await stand(a, { ...seat, status: "работаю" });
      assert.ok(!s.result?.isError, textOf(s));
      assert.equal(fake.state.status, "работаю");
      const [first] = daemonPids(dir);
      process.kill(first, "SIGTERM");
      if (label.startsWith("SIGKILL"))
        await waitFor("the SIGTERM taken", () => /SIGTERM — ending/.test(journalOf(dir)));
      after(a);
      await waitFor("the old daemon gone", () => !alive(first), 30_000);
      assert.equal(fake.state.status, "", `the busy line is cleared:\n${journalOf(dir)}`);
      // SIGTERM обоим разом: тонкий мост может умереть раньше, чем демон решит
      // «передача», — тогда сессия уходит обычным отпуском и снимает строку сама.
      // Передача была (после SIGKILL моста — всегда) — строку снимает предел, и журнал это называет.
      if (
        label.startsWith("SIGKILL") ||
        /place term-k--931--_nks_nks-dev handed over/.test(journalOf(dir))
      )
        assert.match(journalOf(dir), /place term-k--931--_nks_nks-dev: busy line cleared/);
    });
  });
}

// Ревью #291, гонка: пустой POST уходящего демона без standing_id ложится на все
// места канала — и на строку преемника, вставшего в последний миг. Дверь места у
// предела слушает — место преемника, строка его. Дверь здесь — сама проба.
test("SIGTERM of the daemon, the place's door up again at the limit: the busy line is left to its holder", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({ ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
    await handshake(a);
    const seat = { realm: "nks-dev", karta: 931, name: "term-r" };
    const r = await stand(a, seat);
    assert.ok(!r.result?.isError, textOf(r));
    const s = await stand(a, { ...seat, status: "преемник работает" });
    assert.ok(!s.result?.isError, textOf(s));
    const [first] = daemonPids(dir);
    process.kill(first, "SIGTERM");
    await waitFor("the SIGTERM taken", () => /SIGTERM — ending/.test(journalOf(dir)));
    a.proc.kill("SIGKILL");
    const path = socketPathOf(dir, "term-r--931--_nks_nks-dev");
    await waitFor("the outgoing door closed", () => !existsSync(path), 10_000);
    const door = createServer().listen(path);
    try {
      await waitFor("the old daemon gone", () => !alive(first), 30_000);
      assert.equal(fake.state.status, "преемник работает", journalOf(dir));
      assert.match(journalOf(dir), /busy line left — the successor's door is up/);
    } finally {
      door.close();
    }
  });
});

test("SIGTERM of the daemon under a satellite: busy line and seat last until EOF", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const s = bridge({}, ["--satellite"]);
    await handshake(s);
    const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
    const r = await stand(s, sat);
    assert.ok(!r.result?.isError, `${textOf(r)}\n${s.stderr}`);
    const busy = await stand(s, { ...sat, status: "спутник пишет" });
    assert.ok(!busy.result?.isError, textOf(busy));
    assert.equal(fake.state.status, "спутник пишет");
    const [first] = daemonPids(dir);
    assert.ok(fake.state.places.has(`931:${CALLER}.sub-1`), "the satellite stood");
    await s.request("tools/call", {
      name: "iskron_case",
      arguments: { realm: "nks-dev", action: "join", room: "№33" },
    });
    process.kill(first, "SIGTERM");
    await waitFor("the old daemon gone", () => !alive(first), 30_000);
    assert.equal(fake.state.status, "спутник пишет");
    assert.ok(fake.state.places.has(`931:${CALLER}.sub-1`));
    assert.deepEqual(caseLeaves(fake), []);
    await endBridge(s);
    await waitFor("seat released", () => !fake.state.places.has(`931:${CALLER}.sub-1`));
    await waitFor("busy line cleared", () => fake.state.status === "");
    assert.equal(fake.state.status, "", `the satellite's line is cleared:\n${journalOf(dir)}`);
    assert.ok(
      !fake.state.places.has(`931:${CALLER}.sub-1`),
      `the lost satellite seat is off the board:\n${journalOf(dir)}`,
    );
    const left = fake.state.calls.filter(
      (c) => c.name === "iskron_case" && c.arguments.action === "leave",
    );
    assert.deepEqual(
      left.map((c) => c.arguments.room),
      ["№33"],
      `its case is left:\n${journalOf(dir)}`,
    );
  });
});

// The harness may go while the successor still brings the satellite back: the seat is on the board,
// its register on the way. The run ends then, and its case is left all the same (#6573).
test("SIGTERM of the daemon, then EOF while the satellite is still returning: its case is left", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const s = bridge({}, ["--satellite"]);
    await handshake(s);
    const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
    const r = await stand(s, sat);
    assert.ok(!r.result?.isError, `${textOf(r)}\n${s.stderr}`);
    await s.request("tools/call", {
      name: "iskron_case",
      arguments: { realm: "nks-dev", action: "join", room: "№33" },
    });
    await fake.control({ registerToolDelayMs: 2000 });
    process.kill(daemonPids(dir)[0], "SIGTERM");
    await waitFor("the seat back", () => /standing resumed from disk/.test(journalOf(dir)), 30_000);
    await endBridge(s);
    await waitFor("the case left", () => caseLeaves(fake).length, 5000).catch((e) => {
      throw new Error(`${e.message}\n${journalOf(dir)}`);
    });
    assert.ok(!fake.state.places.has(`931:${CALLER}.sub-1`), "the seat is off the board");
  });
});

// The leaving daemon flushes even the last throttled snapshot (#6401).
test("SIGTERM of the daemon under a satellite: the held-back usage snapshot lands on handover", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const s = bridge({ ISKRON_USAGE_GAP_MS: "600000" }, ["--satellite"], INIT_PI);
    await handshake(s);
    const r = await stand(s, { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` });
    assert.ok(!r.result?.isError, `${textOf(r)}\n${s.stderr}`);
    const seat = `931:${CALLER}.sub-1`;
    const first = await s.request("iskron/usage", { tokens: 1000, model: "m1" });
    assert.equal(first.result?.pushed, true, JSON.stringify(first));
    const held = await s.request("iskron/usage", { tokens: 9000, model: "m2" });
    assert.equal(held.result?.pushed, false, "the gap holds the second snapshot back");
    const before = fake.state.placeArgs.length;
    const [pid] = daemonPids(dir);
    process.kill(pid, "SIGTERM");
    await waitFor("the old daemon gone", () => !alive(pid), 30_000);
    assert.ok(fake.state.places.has(seat), `the seat survives:\n${journalOf(dir)}`);
    // The successor registers again with its own attrs. Inspect the outgoing flush itself.
    const usage = fake.state.placeArgs
      .slice(before)
      .find((a) => a.action === "register" && a.name === `${CALLER}.sub-1` && a.attrs?.usage)
      ?.attrs.usage;
    assert.equal(usage?.tokens, 9000, `${JSON.stringify(usage)}\n${journalOf(dir)}`);
    assert.equal(usage?.model, "m2");
  });
});

// Ревью #291, п.3: шов тонкого моста оборван, а сам мост жив — он в окне
// переподхвата и вернётся к новому демону. SIGTERM демона в этот миг — передача,
// не отпуск: сторож ждёт возврата места, а не уходит словом «мост отпустил».
// Мост здесь — сама проба: её pid жив, шов она рвёт без bye.
test("SIGTERM of the daemon while a live thin bridge is between seams: the place is handed over", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({ ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
    await handshake(a); // поднимает демон
    const hello = helloFrame({
      build: "v0.0.0+probe",
      path: BRIDGE,
      argv: [fake.mcpUrl, "--no-browser", "--auth-dir", dir],
      patSha: patShaOf(PAT),
    });
    const link = await connectSeam(seamSocketPath(dir), hello, 10_000);
    const waiting = new Map();
    link.onFrame((f) => {
      if (f.t === "rpc" && waiting.has(f.msg.id)) waiting.get(f.msg.id)(f.msg);
    });
    let seq = 100;
    const ask = (method, params) => {
      const id = ++seq;
      const p = new Promise((res) => waiting.set(id, res));
      link.send({ t: "rpc", msg: { jsonrpc: "2.0", id, method, params } });
      return p;
    };
    assert.ok((await ask("initialize", INIT)).result);
    link.send({ t: "rpc", msg: { jsonrpc: "2.0", method: "notifications/initialized" } });
    const r = await ask("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "term-z" },
    });
    assert.ok(!r.result?.isError, JSON.stringify(r));
    await waitFor("the place's socket", () => [...fake.state.wsNames.values()].includes("term-z"));
    const wd = startWatchdog(dir, "term-z--931--_nks_nks-dev", {
      ISKRON_WATCHDOG_ATTACH_MS: "3000",
    });
    try {
      await waitFor("the watchdog to attach", () => /слушаю стояние/.test(wd.out));
      link.close(); // шов оборван без bye: окно переподхвата
      await waitFor("the seam gone", () => /closed without bye/.test(journalOf(dir)));
      const [first] = daemonPids(dir);
      process.kill(first, "SIGTERM");
      await waitFor("the old daemon gone", () => !alive(first), 30_000);
      assert.doesNotMatch(wd.out, /мост отпустил/, `${wd.out}\n${journalOf(dir)}`);
      await waitFor("the watchdog to leave", () => wd.proc.exitCode !== null, 15_000);
      assert.match(wd.out, /место не вернулось за 3s после смены демона/, wd.out);
    } finally {
      wd.proc.kill("SIGKILL");
    }
  });
});

// #6586: кадр, который служба записала в сокет места уходящего демона после
// начала передачи и до того, как узнала о закрытии, считается доставленным
// (delivered_at — по записи в сокет) и в hello преемника не вернётся. Фейк
// держит сокет уходящего открытым, пока тот не умер, — как контур до чтения
// кадра закрытия; слово пишется только в этот сокет, нового ещё нет.
test("a frame the service wrote into the outgoing daemon's socket reaches the harness after the change", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-a" });
      assert.ok(!r.result?.isError, textOf(r));
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const before = new Set(fake.state.ws);
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      const open = [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === "win-a");
      assert.ok(
        open.length === 1 && before.has(open[0]),
        "the word goes only into the outgoing daemon's socket — the successor's is not open yet",
      );
      await fake.control({ ws_say: { name: "win-a", text: "в окне смены", id: "win-1" } });
      await waitFor(
        "the place back at the successor",
        () =>
          [...fake.state.ws].some((s) => !before.has(s) && fake.state.wsNames.get(s) === "win-a"),
        30_000,
      );
      const heard = () =>
        a.notifications.some((n) => JSON.stringify(n.params?.data ?? {}).includes("в окне смены"));
      await waitFor("the harness to hear the word sent in the window", heard, 10_000).catch((e) => {
        throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
      });
    } finally {
      d.cleanup();
    }
  });
});

// #6586, обратная сторона: спул не дублирует. Слово окна, которое служба отдала бы
// и преемнику (тот же id), и слово после смены доходят по одному разу; уходящий
// демон отпускает сокет по вытеснению 4000, не дожидаясь предела.
test("after the change nothing comes twice: the window's word sent again and a new word reach the harness once", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-b" });
      assert.ok(!r.result?.isError, textOf(r));
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const before = new Set(fake.state.ws);
      const [first] = daemonPids(dir);
      d.bump(1500);
      // Сессия уходящего кончилась, преемник ещё не встал: слово — только в спул.
      await waitFor(
        "the outgoing session's end",
        () => /session \S+ ended: daemon handover/.test(journalOf(dir)),
        10_000,
      );
      await fake.control({ ws_say: { name: "win-b", text: "в окне смены", id: "win-2" } });
      await waitFor(
        "the place back at the successor",
        () =>
          [...fake.state.ws].some((s) => !before.has(s) && fake.state.wsNames.get(s) === "win-b"),
        30_000,
      );
      const times = (text) =>
        a.notifications.filter((n) => JSON.stringify(n.params?.data ?? {}).includes(text)).length;
      await waitFor("the window's word", () => times("в окне смены") > 0, 10_000);
      await waitFor("the outgoing daemon to leave", () => !alive(first), 8_000).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
      assert.match(journalOf(dir), /handover spool: 1 frame\(s\) of the outgoing daemon/);
      assert.match(journalOf(dir), /handed over: the successor took the socket \(close 4000\)/);
      await fake.control({ ws_say: { name: "win-b", text: "в окне смены", id: "win-2" } });
      await fake.control({ ws_say: { name: "win-b", text: "после смены", id: "after-2" } });
      await waitFor("the word after the change", () => times("после смены") > 0, 10_000);
      await new Promise((res) => setTimeout(res, 500));
      assert.equal(times("в окне смены"), 1, "the window's word once, the spool and the service");
      assert.equal(times("после смены"), 1, "the word after the change once");
    } finally {
      d.cleanup();
    }
  });
});

// #6586, предел: место никто не вернул — уходящий демон держит сокет не дольше
// предела, затем закрывает его и уходит; ничего не висит. Слово, посланное в
// окне предела, не потеряно: сокет ещё держится, кадр лёг в спул и доходит, когда
// агент встаёт на место снова, — сборка, закрывающая сокет сразу, его теряет.
test("no successor takes the place: the outgoing daemon closes the socket at the limit and leaves", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_DAEMON_HANDOFF_MS: "1500" });
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-c" });
      assert.ok(!r.result?.isError, textOf(r));
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const [old] = fake.state.ws;
      old.resume(); // фейк не читает сокет — без этого закрытия со стороны моста он не видит
      const [first] = daemonPids(dir);
      // Записи держания нет — преемнику нечем вернуть место.
      const standings = join(dir, "standings");
      for (const f of readdirSync(standings)) if (f.endsWith(".hold")) rmSync(join(standings, f));
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await waitFor(
        "the outgoing session's end",
        () => /session \S+ ended: daemon handover/.test(journalOf(dir)),
        10_000,
      );
      await fake.control({ ws_say: { name: "win-c", text: "в окне предела", id: "limit-1" } });
      await waitFor("the outgoing daemon to leave", () => !alive(first), 10_000).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
      assert.match(journalOf(dir), /handed over: no successor took the socket in 1\.5s — closed/);
      await waitFor("the outgoing daemon's socket closed", () => old.destroyed, 5_000);
      assert.equal(fake.state.ws.size, 0, "no socket of the place is open");
      const again = await stand(a, { realm: "nks-dev", karta: 931, name: "win-c" });
      assert.ok(!again.result?.isError, textOf(again));
      const heard = () =>
        a.notifications.some((n) =>
          JSON.stringify(n.params?.data ?? {}).includes("в окне предела"),
        );
      await waitFor("the word sent within the limit", heard, 10_000).catch((e) => {
        throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
      });
    } finally {
      d.cleanup();
    }
  });
});

// #7519: кадр, который держат ворота уходящего демона (чтение открытых приказов после hello
// ещё идёт), при смене демона уходит в спул первым — преемник отдаёт его после своего чтения;
// сборка, державшая его лишь в памяти, теряет слово.
test("a word the gate holds during the orders read survives a daemon handover: the successor gives it", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-g" });
      assert.ok(!r.result?.isError, textOf(r));
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      let reads = 0;
      fake.state.requestHook = (req, res, u) => {
        if (u.pathname !== "/api/places/v1/me/orders" || req.method !== "GET") return false;
        const since = Number(u.searchParams.get("since") || 0);
        const late = reads++ === 0 ? 4000 : 0; // the outgoing daemon's read holds its gate
        setTimeout(() => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ items: [], next_since: since }));
        }, late).unref();
        return true;
      };
      await fake.control({ ws_close: 1012 });
      await waitFor("the read on the new hello", () => reads > 0, 10_000);
      await fake.control({ ws_say: { name: "win-g", text: "держанное воротами", id: "gate-g" } });
      const heard = () =>
        a.notifications.some((n) =>
          JSON.stringify(n.params?.data ?? {}).includes("держанное воротами"),
        );
      await new Promise((res) => setTimeout(res, 300));
      assert.ok(!heard(), "held by the gate while the read is open");
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await waitFor("the held word given by the successor", heard, 30_000).catch((e) => {
        throw new Error(`${e.message}\n${journalOf(dir)}`);
      });
    } finally {
      d.cleanup();
    }
  });
});

// #7519: пачка побудки, чей таймер сработал при закрытых воротах, при смене демона уходит в
// спул вся — показанные кадры и посчитанные: преемник собирает ту же пачку, ни один не потерян.
test("a wake batch of 21 held by the gate survives a daemon handover whole: the successor gives all 21", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir, { ISKRON_BRIDGE_BACKLOG_MS: "1000" });
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-k" });
      assert.ok(!r.result?.isError, textOf(r));
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      let reads = 0;
      fake.state.requestHook = (req, res, u) => {
        if (u.pathname !== "/api/places/v1/me/orders" || req.method !== "GET") return false;
        const since = Number(u.searchParams.get("since") || 0);
        const late = reads++ === 0 ? 4000 : 0; // the outgoing daemon's read holds its gate
        setTimeout(() => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ items: [], next_since: since }));
        }, late).unref();
        return true;
      };
      const ids = Array.from({ length: 21 }, (_, i) => `wake-k-${i}`);
      const at = Date.now();
      await fake.control({
        ws_send_many: ids.map((id, i) =>
          JSON.stringify({
            type: "message",
            id,
            received_at: new Date(at + i).toISOString(),
            provenance: { via: "platform" },
            body: `побудка ${i}`,
          }),
        ),
      });
      await fake.control({ ws_close: 1012 }); // the batch's timer fires while the gate is closed
      await waitFor("the read on the new hello", () => reads > 0, 10_000);
      await new Promise((res) => setTimeout(res, 1500));
      const given = (id) =>
        a.notifications.some((n) =>
          JSON.stringify(n.params?.data ?? {}).includes(`"${frameKey(id)}"`),
        );
      assert.ok(!ids.some(given), "held by the gate while the read is open");
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await waitFor("all 21 given by the successor", () => ids.every(given), 30_000).catch((e) => {
        throw new Error(`${e.message}: ${ids.filter((id) => !given(id))}\n${journalOf(dir)}`);
      });
    } finally {
      d.cleanup();
    }
  });
});

// #7519: кадр места рядом, которое сессия отпустила, пока ворота его держали, при смене демона
// в спул не уходит — иначе преемник показал бы его основному месту словом о чужом кадре.
test("a held frame of a seat beside released meanwhile is not spooled on a daemon handover", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "main-r" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "side-r" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const [realm, side] = [...fake.state.channels.values()]
        .flatMap((c) => [...c.places])
        .find(([, p]) => p.name === "side-r");
      let reads = 0;
      fake.state.requestHook = (req, res, u) => {
        if (u.pathname !== "/api/places/v1/me/orders" || req.method !== "GET") return false;
        const since = Number(u.searchParams.get("since") || 0);
        const late = reads++ === 0 ? 6000 : 0; // the outgoing daemon's read holds its gate
        setTimeout(() => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ items: [], next_since: since }));
        }, late).unref();
        return true;
      };
      await fake.control({ ws_close: 1012 });
      await waitFor("the read on the new hello", () => reads > 0, 10_000);
      await fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: "side-r-1",
          received_at: new Date().toISOString(),
          to_standing_id: side.standing_id,
          to_standing: "@tester:side-r",
          realm,
          karta_seq: 48,
          body: "отпущенному месту рядом",
        }),
      });
      const carrying = () =>
        a.notifications.filter((n) =>
          JSON.stringify(n.params?.data ?? {}).includes("отпущенному месту рядом"),
        );
      await new Promise((res) => setTimeout(res, 300));
      assert.deepEqual(carrying(), [], "held by the gate while the read is open");
      const rev = await a.request("tools/call", {
        name: "iskron_channel",
        arguments: { action: "revoke", realm: "drugoy", karta: 48, standing: "side-r" },
      });
      assert.ok(!rev.result?.isError, `revoke: ${textOf(rev)}`);
      const [first] = daemonPids(dir);
      d.bump();
      await waitFor("the handover", () => /handing over to/.test(journalOf(dir)), 10_000);
      await waitFor("the outgoing daemon to leave", () => !alive(first), 20_000);
      await new Promise((res) => setTimeout(res, 1000));
      assert.deepEqual(
        carrying().map((n) => n.params.data.kind),
        [],
        "the released seat's frame came back through the spool",
      );
    } finally {
      d.cleanup();
    }
  });
});

// #6586, лежалый спул: место не вернулось часами (спутник, сокет без стояния), спул
// лежит; новый hello того же места досылает его не живым — пометкой stale, пачкой лежалых.
test("a spool left for hours is not delivered as live: the next hello of the place gives it as stale", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({}, [], INIT_PI);
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "win-s" });
    assert.ok(!r.result?.isError, textOf(r));
    await waitFor("the place's socket", () => fake.state.ws.size === 1);
    const standings = join(dir, "standings");
    const hold = readdirSync(standings).find((f) => f.endsWith(".hold"));
    const then = Date.now() - 7 * 3600_000;
    // The spool keeps a frame as the holder gives it on: its address and the bridge's names of both.
    const frame = {
      type: "message",
      ...delivery("old-spool-1"),
      id: frameKey("old-spool-1"),
      to_standing_id: ME_ID,
      received_at: new Date(then).toISOString(),
      stale: false,
      content_type: "text/plain",
      to_standing: "@tester:win-s",
      body: "лежалое из спула",
    };
    writeFileSync(
      join(standings, hold.replace(/\.hold$/, ".spool")),
      [{ open: then }, { frame: JSON.stringify(frame), at: then }, { done: then }]
        .map((e) => JSON.stringify(e) + "\n")
        .join(""),
    );
    await fake.control({ ws_close: 1011 }); // переоткрытие — новый hello места
    const carrying = () =>
      a.notifications.filter((n) =>
        JSON.stringify(n.params?.data ?? {}).includes("лежалое из спула"),
      );
    await waitFor("the spooled frame", () => carrying().length > 0, 15_000).catch((e) => {
      throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
    });
    await new Promise((res) => setTimeout(res, 500));
    assert.deepEqual(
      carrying().map((n) => n.params.data.kind),
      ["stale"],
      "the hours-old spool comes in the stale batch, not as a live frame",
    );
  });
});

// #6586, место рядом: кадр места другого графа, пришедший в окне смены, лежит в спуле
// основного места; место рядом смену не пережило — кадр не отдаётся основному месту
// его кадром и не метится в его .seen, а идёт словом с адресатом.
// #7602: место рядом вернулось с основным — кадр ему из спула окна смены идёт его
// двери кадром, а не словом «не вернувшемуся»: спул ждёт возврата мест рядом.
test("a spooled frame of a beside seat that came back reaches that seat as its frame", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "main-t" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "side-t" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const [realm, side] = [...fake.state.channels.values()]
        .flatMap((c) => [...c.places])
        .find(([, p]) => p.name === "side-t");
      const [first] = daemonPids(dir);
      d.bump(1500);
      await waitFor(
        "the outgoing session's end",
        () => /session \S+ ended: daemon handover/.test(journalOf(dir)),
        10_000,
      );
      await fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: "side-2",
          received_at: new Date().toISOString(),
          stale: false,
          content_type: "text/plain",
          to_standing_id: side.standing_id,
          to_standing: "@tester:side-t",
          realm,
          karta_seq: 48,
          body: "вернувшемуся месту рядом",
        }),
      });
      await waitFor("the outgoing daemon to leave", () => !alive(first), 30_000);
      const carrying = () =>
        a.notifications.filter((n) =>
          JSON.stringify(n.params?.data ?? {}).includes("вернувшемуся месту рядом"),
        );
      await waitFor("the beside seat's frame", () => carrying().length > 0, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
      });
      await new Promise((res) => setTimeout(res, 500));
      assert.deepEqual(
        carrying().map((n) => `${n.params.data.kind}:${n.params.data.key ?? ""}`),
        ["frame:side-t--48--_nks_drugoy"],
        `the frame of the seat beside, at its door: ${a.stderr}`,
      );
    } finally {
      d.cleanup();
    }
  });
});

// №673, ревью: живой кадр месту рядом на новом сокете преемника, между hello и
// концом его register, ждёт возврата места рядом, как спул, — и идёт его двери,
// а не основной и не в её .seen.
test("a live frame of a beside seat between the successor's hello and its register reaches that seat", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "main-w" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "side-w" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const [realm, side] = [...fake.state.channels.values()]
        .flatMap((c) => [...c.places])
        .find(([, p]) => p.name === "side-w");
      const before = new Set(fake.state.ws);
      await fake.control({ registerToolDelayMs: 2500 });
      d.bump();
      await waitFor(
        "the successor's socket alone",
        () => fake.state.ws.size === 1 && ![...fake.state.ws].some((s) => before.has(s)),
        30_000,
      );
      await new Promise((res) => setTimeout(res, 300)); // hello is in, the registers are not
      await fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: "side-live",
          received_at: new Date().toISOString(),
          stale: false,
          content_type: "text/plain",
          to_standing_id: side.standing_id,
          to_standing: "@tester:side-w",
          realm,
          karta_seq: 48,
          body: "живое месту рядом",
        }),
      });
      const carrying = () =>
        a.notifications.filter((n) =>
          JSON.stringify(n.params?.data ?? {}).includes("живое месту рядом"),
        );
      await waitFor("the beside seat's frame", () => carrying().length > 0, 20_000).catch((e) => {
        throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
      });
      await new Promise((res) => setTimeout(res, 500));
      assert.deepEqual(
        carrying().map((n) => `${n.params.data.kind}:${n.params.data.key ?? ""}`),
        ["frame:side-w--48--_nks_drugoy"],
        `the frame of the seat beside, at its door: ${a.stderr}`,
      );
      const standings = join(dir, "standings");
      const keyOfFile = (f) => {
        const k = join(standings, `${f.split(".")[0]}.key`);
        return existsSync(k) ? readFileSync(k, "utf8") : "";
      };
      const marking = readdirSync(standings).filter(
        (f) =>
          f.endsWith(".seen") &&
          readFileSync(join(standings, f), "utf8").includes(frameKey("side-live", { realm: "r7" })),
      );
      assert.ok(marking.length > 0, "the seat beside marks its frame");
      for (const f of marking)
        assert.match(keyOfFile(f), /side-w/, `${f} is not the beside seat's`);
    } finally {
      d.cleanup();
    }
  });
});

test("a spooled frame of a beside seat that did not come back is not given to the main place as its own", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const d = await updatableDaemon(dir);
    try {
      const a = bridge({}, [], INIT_PI);
      await handshake(a);
      const ra = await stand(a, { realm: "nks-dev", karta: 931, name: "main-s" });
      assert.ok(!ra.result?.isError, textOf(ra));
      const rb = await stand(a, { realm: "drugoy", karta: 48, name: "side-s" });
      assert.ok(!rb.result?.isError, `beside: ${textOf(rb)}`);
      await waitFor("the place's socket", () => fake.state.ws.size === 1);
      const [realm, side] = [...fake.state.channels.values()]
        .flatMap((c) => [...c.places])
        .find(([, p]) => p.name === "side-s");
      const before = new Set(fake.state.ws);
      const [first] = daemonPids(dir);
      await loseBeside(fake, "@nks/drugoy"); // отказанное в регистрации место рядом не вернётся (#7602)
      d.bump(1500);
      await waitFor(
        "the outgoing session's end",
        () => /session \S+ ended: daemon handover/.test(journalOf(dir)),
        10_000,
      );
      await fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: "side-1",
          received_at: new Date().toISOString(),
          stale: false,
          content_type: "text/plain",
          to_standing_id: side.standing_id,
          to_standing: "@tester:side-s",
          realm,
          karta_seq: 48,
          body: "месту рядом",
        }),
      });
      await waitFor(
        "the place back at the successor",
        () =>
          [...fake.state.ws].some((s) => !before.has(s) && fake.state.wsNames.get(s) === "main-s"),
        30_000,
      );
      await waitFor("the outgoing daemon to leave", () => !alive(first), 20_000);
      const carrying = () =>
        a.notifications.filter((n) => JSON.stringify(n.params?.data ?? {}).includes("месту рядом"));
      await waitFor("the beside seat's frame", () => carrying().length > 0, 10_000).catch((e) => {
        throw new Error(`${e.message}\n${a.stderr}\n${journalOf(dir)}`);
      });
      await new Promise((res) => setTimeout(res, 500));
      const kinds = carrying().map((n) => n.params.data.kind);
      assert.deepEqual(
        kinds,
        ["note"],
        "said with its addressee, not raised as the main place's frame",
      );
      assert.match(carrying()[0].params.data.text, /side-s.*не вернувшемуся/);
      const standings = join(dir, "standings");
      for (const f of readdirSync(standings).filter((x) => x.endsWith(".seen")))
        assert.ok(
          !readFileSync(join(standings, f), "utf8").includes(frameKey("side-1", { realm: "r7" })),
          `${f} marks side-1`,
        );
    } finally {
      d.cleanup();
    }
  });
});

// A crash leaves no handover record for the satellite.
test("SIGKILL of the daemon with a satellite: the lost seat is said and the next call refused", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const CALLER = "host.repo.opus-5";
    await fake.control({ places: [{ karta: "931", name: CALLER, listening: true }] });
    const s = bridge({}, ["--satellite"]);
    await handshake(s);
    const sat = { realm: "nks-dev", karta: 931, satellite_of: `@tester:${CALLER}` };
    const r = await stand(s, sat);
    assert.ok(!r.result?.isError, textOf(r));
    const [first] = await waitFor("the daemon", () => daemonPids(dir)[0] && daemonPids(dir));
    process.kill(first, "SIGKILL");
    await waitFor("the successor daemon", () => daemonPids(dir).length === 2, 30_000);
    await waitFor(
      "the word to the harness",
      () =>
        s.notifications.some((n) =>
          /потеряно при смене демона/.test(JSON.stringify(n.params?.data ?? {})),
        ),
      10_000,
    );
    // Отказ держится на каждом вызове до нового iskron_stand, не на одном первом.
    const before = fake.state.writes.length;
    for (const name of ["sat-term-1", "sat-term-2"]) {
      const refused = await write(s, name);
      assert.equal(
        refused.result?.isError,
        true,
        `the lost satellite seat refuses ${name}: ${JSON.stringify(refused)}`,
      );
      assert.match(textOf(refused), /место спутника потеряно при смене демона/);
      assert.match(textOf(refused), /iskron_stand с satellite_of/);
    }
    assert.equal(fake.state.writes.length, before, "no refused write went out");
    assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
    const again = await stand(s, sat);
    assert.ok(!again.result?.isError, textOf(again));
    const signed = await write(s, "signed-after-term");
    assert.ok(signed.result && !signed.result.isError, JSON.stringify(signed));
    assert.equal(fake.state.counts.unattributed, 0, JSON.stringify(fake.state.writes));
  });
});

// Ревью #280 (Opus, п.3): обрыв чистит и таймер ворот — унаследованный открыл бы
// ворота новой сессии раньше её GATE_MS, до ответа iskron/resume. Обёртка
// slow-daemon.mjs делает миг второго рукопожатия предсказуемым: унаследованный
// таймер сработал бы заметно раньше полной задержки новой сессии.
test("the gate timer does not survive the break: the second wait is a full one", async () => {
  await withFake(async ({ fake, dir, bridge }) => {
    const a = bridge({
      ISKRON_BRIDGE_DAEMON_ENTRY: join(HERE, "slow-daemon.mjs"),
      ISKRON_TEST_DAEMON_DELAY_MS: "3000",
    });
    await handshake(a);
    const r = await stand(a, { realm: "nks-dev", karta: 931, name: "gate-t" });
    assert.ok(!r.result?.isError, textOf(r));
    await fake.control({ registerToolDelayMs: 21_000 }); // возврат места не отвечает раньше ворот
    const killLatest = () => {
      const pids = daemonPids(dir);
      process.kill(pids[pids.length - 1], "SIGKILL");
    };
    killLatest(); // первый обрыв: реплей шлёт initialize и iskron/resume, ворота закрыты
    await waitFor("the resume in flight", () =>
      /bringing its place .* back from the hold record/.test(a.stderr),
    );
    await new Promise((res) => setTimeout(res, 300));
    killLatest(); // второй обрыв — ворота ещё закрыты, таймер первой очереди жив
    await waitFor("the third daemon", () => daemonPidIn(a.stderr).length === 3, 30_000);
    const arm2 = Date.now();
    await waitFor(
      "the gate to time out",
      () =>
        /did not answer the bridge's own calls in 20000ms — letting calls through/.test(a.stderr),
      30_000,
    );
    const opened = Date.now();
    await fake.control({ registerToolDelayMs: 0 });
    assert.ok(
      opened - arm2 >= 20_000 - 1500,
      `the gate opened ${opened - arm2}ms after the second attach — earlier than its own GATE_MS`,
    );
  });
});
