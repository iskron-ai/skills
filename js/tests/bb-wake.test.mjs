// Probes for the bridge's own wake of a BB thread (graph @nks/nks-dev, #4057):
//   - inside BB a harness without notifications gets `bb thread tell` from the bridge,
//     not a blocking `watchdog-exit` background command;
//   - each daemon session wakes its OWN thread with its OWN bb CLI, from its own
//     BB_THREAD_ID / BB_CLI / BB_SERVER_URL / BB_HOST_DAEMON_PORT, never the daemon's;
//   - the bb child never inherits BB_THREAD_ID or BB_THREAD_TOKEN;
//   - hello, a life check, an already-seen frame and an unaddressed-only batch wake nobody;
//   - a mark is written only after the tell exits 0 (also when BB says "queued");
//   - a gone/archived thread detaches instead of looping, and the seat says so again.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bbWakePossible } from "../bridge/bbwake.ts";
import { socketPathOf } from "../shared/standings.ts";
import { WakeFeed } from "../shared/wake.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { nameOf } from "./fake-addresses.mjs";
import { daemonPids, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { graphPosed, roomFrame } from "./room-frames.mjs";
import { states } from "./stoporder-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const REALM = "nks-dev";
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${textOf(r)}`);

const INIT = (name) => ({
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name, version: "0" },
});
const BB_INIT = INIT("claude-code");
const AGY_INIT = INIT("antigravity");

const readLines = (f) =>
  existsSync(f)
    ? readFileSync(f, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

/**
 * Observed on bb 0.52.0: `bb thread tell --help` lists `--mode queue` and
 * `--message-file -`; `bb thread tell thr_missing --mode queue --message-file - --json`
 * exits 1 with this body. The success body ({threadId, delivery}) is not observed here:
 * the bridge reads only the exit code of a tell.
 */
const GONE_JSON =
  '{"ok":false,"error":{"code":"thread_not_found","message":"HTTP 404: Thread not found"}}';

/**
 * A stand-in bb CLI (surface observed above): it records argv, the message from stdin and the BB_* environment
 * it got, then answers with the configured delivery and exit code.
 */
function fakeCli(box, name, { exit = 0, delivery = "sent", err = "", block, logPath } = {}) {
  const path = join(box, name);
  const script = `#!${process.execPath}
const { appendFileSync, existsSync } = require("node:fs");
const { setTimeout: sleep } = require("node:timers/promises");
const log = ${JSON.stringify(logPath ?? "")} || process.env.FAKE_BB_LOG;
// \`show\` and \`wait\` (bb 0.52.0: {thread: {status}}; wait ends when the status is reached):
// the thread is busy while the probe keeps <log>.busy.
const busy = () => existsSync(log + ".busy");
if (process.argv[3] === "show") {
  process.stdout.write(JSON.stringify({ thread: { id: process.argv[4], status: busy() ? "active" : "idle" } }));
  process.exit(0);
}
if (process.argv[3] === "wait") {
  const timer = setInterval(() => { if (!busy()) { clearInterval(timer); process.exit(0); } }, 20);
  return;
}
let msg = "";
process.stdin.on("data", (c) => (msg += c));
process.stdin.on("end", async () => {
  const block = ${JSON.stringify(block ?? "")};
  if (block && msg.includes(block)) {
    appendFileSync(log + ".started", msg + "\\n");
    while (!existsSync(log + ".release")) await sleep(10);
  }
  const argv = process.argv.slice(2);
  appendFileSync(
    log,
    JSON.stringify({
      cli: process.argv[1],
      argv,
      thread: argv[2],
      mode: argv[4],
      msg,
      exit: ${exit},
      daemon: process.ppid,
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("BB_"))),
    }) + "\\n",
  );
  process.stdout.write(JSON.stringify({ threadId: argv[2], delivery: ${JSON.stringify(delivery)} }) + "\\n");
  ${err ? `process.stderr.write(${JSON.stringify(err)} + "\\n");` : ""}
  process.exit(${exit});
});
`;
  writeFileSync(path, script, { mode: 0o755 });
  return path;
}

const seenText = (dir) => {
  const at = join(dir, "standings");
  if (!existsSync(at)) return "";
  return readdirSync(at)
    .filter((f) => f.endsWith(".seen"))
    .map((f) => readFileSync(join(at, f), "utf8"))
    .join("\n")
    .replace(/r\d+\/c\d+\/f\d+/g, nameOf); // as the probe calls the delivery
};

test("WakeFeed: hello, a life check, an already-seen frame and an unaddressed-only batch wake nobody", () => {
  const box = mkdtempSync(join(tmpdir(), "bb-feed-"));
  try {
    const seen = new Set(["old"]);
    const wakes = [];
    const feed = new WakeFeed({
      seenPath: () => join(box, "seat.seen"),
      seen,
      windowMs: 1000,
      sink: {
        deliver: (lines, ids) => {
          wakes.push({ lines, ids });
          return true;
        },
        quiet: (ids) => ids.forEach((k) => seen.add(k)),
        note: () => {},
      },
    });
    feed.frame({ kind: "frame", frame: { type: "hello", id: "hello-1", standings: [] } });
    feed.frame({ kind: "frame", frame: { type: "life_check" } });
    feed.frame({ kind: "frame", frame: { type: "message", id: "old", body: "delivered before" } });
    // A case record not addressed to the seat: count-only, no wake of its own.
    feed.frame({
      kind: "frame",
      frame: {
        type: "message",
        id: "unaddressed-1",
        room: { seq: 7, id: "room-7", realm: "nks-dev", zachin: "stand" },
        event_kind: "room.progress",
        line: { entry_id: 1, kind: "progress", fields: {} },
        provenance: {},
      },
      batch: { at: 1, of: 1 },
    });
    feed.flush();
    assert.deepEqual(wakes, [], "none of these is a wake");
  } finally {
    removeDir(box);
  }
});

test("WakeFeed: an addressed frame wakes once; its mark keeps the replay quiet", () => {
  const box = mkdtempSync(join(tmpdir(), "bb-feed-"));
  try {
    const seenPath = join(box, "seat.seen");
    const seen = new Set();
    const wakes = [];
    const feed = new WakeFeed({
      seenPath: () => seenPath,
      seen,
      windowMs: 1000,
      sink: {
        deliver: (lines) => {
          wakes.push(lines.join("\n"));
          return true;
        },
        quiet: (ids) => ids.forEach((k) => seen.add(k)),
        note: () => {},
      },
    });
    const ev = {
      kind: "frame",
      raw: JSON.stringify({ type: "message", id: "m1", body: "wake me" }),
      frame: { type: "message", id: "m1", body: "wake me" },
    };
    feed.frame(ev);
    feed.flush();
    assert.equal(wakes.length, 1);
    assert.match(wakes[0], /wake me/);
    assert.ok(seen.has("m1"), "the mark is written after the delivery");
    assert.match(readFileSync(seenPath, "utf8"), /m1/);
    // The ring replays the frame a re-armed listener met before: no second wake.
    feed.frame(ev);
    feed.flush();
    assert.equal(wakes.length, 1, "already-seen is not a wake");
  } finally {
    removeDir(box);
  }
});

test("BB wake: two sessions on one daemon wake their own threads through their own bb CLI, and a queued tell marks the frame", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cliA = fakeCli(box, "bb-a", { delivery: "queued" });
    const cliB = fakeCli(box, "bb-b");
    await withMux(
      async ({ dir, mux, session }) => {
        const a = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_a",
          BB_CLI: cliA,
          BB_SERVER_URL: "http://127.0.0.1:4101",
          BB_HOST_DAEMON_PORT: "4101",
        });
        const b = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_b",
          BB_CLI: cliB,
          BB_SERVER_URL: "http://127.0.0.1:4102",
          BB_HOST_DAEMON_PORT: "4102",
        });
        const stoodA = await a.stand({ realm: REALM, karta: 931, name: "bb-a" });
        const stoodB = await b.stand({ realm: REALM, karta: 931, name: "bb-b" });
        ok(stoodA, "A stands");
        ok(stoodB, "B stands");
        for (const [name, text] of [
          ["A", textOf(stoodA)],
          ["B", textOf(stoodB)],
        ]) {
          assert.match(text, /bb thread tell/, `${name} is told the bridge wakes it`);
          assert.doesNotMatch(text, /No watchdog is attached|Сторож к этому месту не прицеплен/);
        }
        // The hello of the subscription alone wakes nobody.
        await new Promise((r) => setTimeout(r, 400));
        assert.deepEqual(readLines(log), [], "hello is no wake");

        mux.say("bb-a", "first A", "frame-a-1");
        mux.say("bb-b", "first B", "frame-b-1");
        const got = await waitFor(
          "both tells",
          () => {
            const lines = readLines(log);
            return lines.length >= 2 && lines;
          },
          15_000,
        );
        const aTell = got.find((x) => x.thread === "thr_a");
        const bTell = got.find((x) => x.thread === "thr_b");
        assert.equal(aTell.cli, cliA, "A wakes with its own bb CLI");
        assert.equal(bTell.cli, cliB, "B wakes with its own bb CLI");
        for (const [tell, url, port, msg] of [
          [aTell, "http://127.0.0.1:4101", "4101", "first A"],
          [bTell, "http://127.0.0.1:4102", "4102", "first B"],
        ]) {
          assert.equal(tell.mode, "queue", "a bridge wake never steers a running turn");
          assert.match(tell.msg, new RegExp(msg));
          assert.equal(
            tell.env.BB_THREAD_ID,
            undefined,
            "the thread id is not handed to the child",
          );
          assert.equal(tell.env.BB_THREAD_TOKEN, undefined, "the thread token is never handed on");
          assert.equal(tell.env.BB_SERVER_URL, url, "the session's own server");
          assert.equal(tell.env.BB_HOST_DAEMON_PORT, port, "the session's own port");
        }
        // A queued tell is a delivery: the marks are written, each on its own seat.
        await waitFor(
          "both marks",
          () => seenText(dir).includes("frame-a-1") && seenText(dir).includes("frame-b-1"),
          10_000,
        );
      },
      {
        daemonEnv: {
          FAKE_BB_LOG: log,
          // Deliberately in the daemon's env: neither may reach a bb child.
          BB_THREAD_ID: "thr_daemon",
          BB_THREAD_TOKEN: "tok_daemon",
        },
      },
    );
  } finally {
    removeDir(box);
  }
});

test("BB wake: a gone or archived thread detaches (no loop) and its frames stay unmarked; the seat needs a watchdog again", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const seats = [
      { name: "bb-gone", thread: "thr_gone", err: GONE_JSON },
      { name: "bb-arch", thread: "thr_arch", err: "Thread thr_arch is already archived" },
    ];
    await withMux(
      async ({ dir, journal, mux, session }) => {
        const clients = [];
        for (const [i, s] of seats.entries()) {
          const cli = fakeCli(box, `bb-${i}`, { exit: 1, err: s.err });
          const client = await session([], BB_INIT, {
            BB_THREAD_ID: s.thread,
            BB_CLI: cli,
            BB_SERVER_URL: `http://127.0.0.1:410${i + 3}`,
            BB_HOST_DAEMON_PORT: `410${i + 3}`,
          });
          ok(await client.stand({ realm: REALM, karta: 931, name: s.name }), `${s.name} stands`);
          clients.push(client);
        }
        for (const s of seats) mux.say(s.name, `lost wake ${s.name}`, `frame-${s.name}-1`);
        await waitFor("the failed tells", () => readLines(log).length === 2, 15_000);
        await waitFor(
          "the detach words",
          () => (journal().match(/gone or archived/g) ?? []).length === 2,
          10_000,
        );
        // Detached: the status answer carries the unheard watchdog block again.
        for (const client of clients) {
          const status = await client.stand({ realm: REALM, status: "busy" });
          assert.match(
            textOf(status),
            /No watchdog is attached|Сторож к этому месту не прицеплен/,
            textOf(status),
          );
        }
        for (const s of seats) mux.say(s.name, `after ${s.name}`, `frame-${s.name}-2`);
        await new Promise((r) => setTimeout(r, 500));
        assert.equal(readLines(log).length, 2, "no tell loops on a gone thread");
        for (const s of seats)
          assert.doesNotMatch(seenText(dir), new RegExp(`frame-${s.name}-1`), "no mark on failure");
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

/** A runnable watchdog command or agy's recipe for one: inside BB it locks the thread (#14391). */
const RECIPE = /watchdog(?:-exit|-codex)? \S+--\d+--|IsDaemon|run_command|Monitor/;

test("BB stand: agy with a bb CLI is told of the thread's queue and given no watchdog command", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cli = fakeCli(box, "bb-agy", { delivery: "queued" });
    await withMux(
      async ({ mux, session }) => {
        const c = await session([], AGY_INIT, { BB_THREAD_ID: "thr_agy", BB_CLI: cli });
        const stood = await c.stand({ realm: REALM, karta: 931, name: "bb-agy" });
        ok(stood, "agy stands");
        assert.doesNotMatch(textOf(stood), RECIPE);
        assert.match(textOf(stood), /очередь треда|thread's queue/);
        assert.match(textOf(stood), /не запускай|[Dd]o not start/);
        // The wake goes on after a wake: a second frame is told too, with nothing re-armed.
        for (const n of [1, 2]) {
          mux.say("bb-agy", `word ${n}`, `frame-agy-${n}`);
          await waitFor(`tell ${n}`, () => readLines(log).length === n, 10_000);
          assert.equal(readLines(log)[n - 1].mode, "queue");
          assert.match(readLines(log)[n - 1].msg, new RegExp(`word ${n}`));
        }
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

for (const [who, init] of [
  ["agy", AGY_INIT],
  ["claude-code", BB_INIT],
  ["codex", INIT("codex-mcp-client")],
  ["an unknown harness", INIT("some-harness")],
]) {
  test(`BB stand: no runnable bb CLI — ${who} is sent to the BB plugin, never to a watchdog command`, async () => {
    const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
    try {
      await withMux(async ({ session }) => {
        const c = await session([], init, {
          BB_THREAD_ID: "thr_c",
          BB_CLI: join(box, "no-such-bb"),
        });
        const stood = await c.stand({ realm: REALM, karta: 931, name: "bb-c" });
        ok(stood, "C stands");
        const status = await c.stand({ realm: REALM, status: "busy" });
        assert.match(
          textOf(status),
          /No watchdog is attached|Сторож к этому месту не прицеплен/,
          "unheard: the seat is told nobody listens",
        );
        for (const text of [textOf(stood), textOf(status)]) {
          assert.doesNotMatch(text, /bb thread tell/, "no native wake without a bb CLI");
          assert.doesNotMatch(text, RECIPE);
          assert.match(text, /bb iskron attach bb-c--931--_nks_nks-dev/);
        }
      });
    } finally {
      removeDir(box);
    }
  });
}

test("outside BB agy keeps its watchdog recipe", async () => {
  await withMux(async ({ session }) => {
    const c = await session([], AGY_INIT, {});
    const stood = await c.stand({ realm: REALM, karta: 931, name: "no-bb" });
    ok(stood, "stands");
    assert.match(textOf(stood), /IsDaemon=false/);
    assert.match(textOf(stood), /watchdog-exit no-bb--931--/);
  });
});

test("BB wake: a transient failure that only says «not found» does not detach the thread", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cli = fakeCli(box, "bb-flaky", { exit: 1, err: "Error: HTTP 404: Not Found (host)" });
    await withMux(
      async ({ mux, session }) => {
        const c = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_flaky",
          BB_CLI: cli,
          BB_SERVER_URL: "http://127.0.0.1:4107",
          BB_HOST_DAEMON_PORT: "4107",
        });
        ok(await c.stand({ realm: REALM, karta: 931, name: "bb-flaky" }), "stands");
        mux.say("bb-flaky", "first try", "frame-flaky-1");
        await waitFor("the failed tell", () => readLines(log).length === 1, 10_000);
        mux.say("bb-flaky", "second try", "frame-flaky-2");
        await waitFor("still telling", () => readLines(log).length >= 2, 10_000);
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

test("BB wake: a watchdog on the door (a BB plugin's) wakes the thread alone — no second tell", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cli = fakeCli(box, "bb-wd");
    await withMux(
      async ({ dir, mux, session }) => {
        const c = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_wd",
          BB_CLI: cli,
          BB_SERVER_URL: "http://127.0.0.1:4105",
          BB_HOST_DAEMON_PORT: "4105",
        });
        ok(await c.stand({ realm: REALM, karta: 931, name: "bb-wd" }), "stands");
        const out = { text: "", code: undefined };
        const wd = spawn(
          process.execPath,
          [BRIDGE, "watchdog-exit", "bb-wd--931--_nks_nks-dev", "--auth-dir", dir],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        wd.stdout.on("data", (b) => (out.text += b));
        wd.stderr.on("data", (b) => (out.text += b));
        wd.on("exit", (code) => (out.code = code));
        try {
          await waitFor(
            "the watchdog listens",
            () => /слушаю|listening/i.test(out.text),
            10_000,
          ).catch((e) => {
            throw new Error(`${e.message}:\n${out.text}`);
          });
          mux.say("bb-wd", "one wake only", "frame-wd-1");
          await waitFor("the watchdog's wake", () => out.code === 0, 10_000);
          assert.match(out.text, /one wake only/);
          await sleep(800);
          assert.deepEqual(
            readLines(log).filter((t) => t.msg.includes("one wake only")),
            [],
            "the bridge told the thread a second time",
          );
        } finally {
          wd.kill();
        }
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

test("BB wake: a client that left without delivering hands its frame back to the bridge", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cli = fakeCli(box, "bb-gone-client");
    await withMux(
      async ({ dir, mux, session }) => {
        const c = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_gc",
          BB_CLI: cli,
          BB_SERVER_URL: "http://127.0.0.1:4106",
          BB_HOST_DAEMON_PORT: "4106",
        });
        ok(await c.stand({ realm: REALM, karta: 931, name: "bb-gc" }), "stands");
        const sock = createConnection(socketPathOf(dir, "bb-gc--931--_nks_nks-dev"));
        await new Promise((r) => sock.once("connect", r));
        await sleep(300);
        mux.say("bb-gc", "taken back", "frame-gc-1");
        await sleep(800);
        assert.equal(readLines(log).length, 0, "the bridge stands down while a client is here");
        sock.destroy();
        await waitFor("the bridge's own tell", () => readLines(log).length > 0, 8_000);
        assert.match(readLines(log)[0].msg, /taken back/);
        await sleep(800);
        assert.equal(readLines(log).length, 1, "taken back once");
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

test("bbWakePossible: an orchestrator launch is not woken by the bridge", () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  const saved = {
    BB_THREAD_ID: process.env.BB_THREAD_ID,
    BB_CLI: process.env.BB_CLI,
    ISKRON_SPAWNED_FOR: process.env.ISKRON_SPAWNED_FOR,
  };
  try {
    process.env.BB_THREAD_ID = "thr_x";
    process.env.BB_CLI = fakeCli(box, "bb-x");
    delete process.env.ISKRON_SPAWNED_FOR;
    assert.equal(bbWakePossible("probe--931--realm"), true);
    process.env.ISKRON_SPAWNED_FOR = JSON.stringify({
      invite: 1,
      room: "00000000-0000-0000-0000-000000000000",
    });
    assert.equal(bbWakePossible("probe--931--realm"), false);
  } finally {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    removeDir(box);
  }
});

test("BB wake: leaving detaches and standing again attaches anew", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    const cli = fakeCli(box, "bb-again");
    await withMux(
      async ({ mux, session }) => {
        const a = await session([], BB_INIT, {
          BB_THREAD_ID: "thr_again",
          BB_CLI: cli,
          BB_SERVER_URL: "http://127.0.0.1:4106",
          BB_HOST_DAEMON_PORT: "4106",
        });
        ok(await a.stand({ realm: REALM, karta: 931, name: "bb-again" }), "stands");
        mux.say("bb-again", "before leave", "frame-before");
        await waitFor("the first tell", () => readLines(log).length === 1, 15_000);
        const left = await a.rpc("tools/call", {
          name: "iskron_channel",
          arguments: { action: "leave", realm: REALM },
        });
        assert.ok(left.result && !left.result.isError, textOf(left));
        ok(await a.stand({ realm: REALM, karta: 931, name: "bb-again" }), "returns");
        mux.say("bb-again", "after return", "frame-after");
        await waitFor("the tell after the return", () => readLines(log).length === 2, 15_000);
        assert.match(readLines(log)[1].msg, /after return/);
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
});

const MAIN = { realm: REALM, karta: 931, name: "bb-main" };
const BESIDE = { realm: "@nks/drugoy", karta: 48, name: "bb-beside" };
const channelCall = (client, args) =>
  client.rpc("tools/call", { name: "iskron_channel", arguments: args });

async function withBb(fn, cliOptions) {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const cli = fakeCli(box, "bb-probe", cliOptions);
    const log = join(box, "bb.log");
    await withMux(
      async (ctx) => {
        const { session, mux, fake } = ctx;
        const client = await session([], BB_INIT, { BB_THREAD_ID: "thr_probe", BB_CLI: cli });
        ok(await client.stand(MAIN), "main stands");
        const channel = [...fake.state.channels.keys()][0];
        await waitFor("main subscription", () => mux.subOf(channel));
        await waitFor("initial order read", () => fake.state.orders.reads > 0);
        const seat = (name) =>
          [...fake.state.channels.get(channel).places.values()].find((p) => p.name === name)
            .standing_id;
        const roundTrip = async () => {
          ok(await channelCall(client, { action: "leave", realm: REALM }), "leaves");
          ok(await client.stand(MAIN), "returns");
        };
        await fn({
          ...ctx,
          client,
          channel,
          seat,
          roundTrip,
          tells: () => readLines(log),
          started: () => existsSync(`${log}.started`),
          unblock: () => writeFileSync(`${log}.release`, ""),
          busy: (on) => (on ? writeFileSync(`${log}.busy`, "") : removeDir(`${log}.busy`)),
          enableCli: () => fakeCli(box, "bb-probe"),
        });
      },
      { daemonEnv: { FAKE_BB_LOG: log } },
    );
  } finally {
    removeDir(box);
  }
}

test("BB wake: words for a busy thread wait at the bridge and leave as one message, once", async () => {
  await withBb(async ({ busy, mux, tells, dir }) => {
    busy(true);
    for (let i = 1; i <= 4; i++) {
      mux.say(MAIN.name, `gathered ${i}`, `bb-busy-${i}`);
      await sleep(350); // each its own burst
    }
    await sleep(600);
    assert.deepEqual(tells(), [], "nothing stands in BB's queue ahead of the human's word");
    assert.doesNotMatch(seenText(dir), /bb-busy-/, "not told, not marked");
    busy(false);
    await waitFor("the marks", () => seenText(dir).includes("bb-busy-4"), 10_000);
    await sleep(400);
    assert.equal(tells().length, 1);
    for (let i = 1; i <= 4; i++) assert.match(tells()[0].msg, new RegExp(`gathered ${i}`));
  });
});

test("BB wake: a stop's terminal word does not wait for the running turn", async () => {
  await withBb(async ({ busy, fake, mux, channel, seat, tells }) => {
    busy(true);
    mux.say(MAIN.name, "ordinary word", "bb-busy-cut");
    await sleep(600);
    const id = seat(MAIN.name);
    await fake.control({ stop_order: { id: "bb-busy-stop", standing_id: id, frame: false } });
    mux.inject(channel, {
      type: "stop",
      order_id: "bb-busy-stop",
      standing_id: id,
      by: "person",
      ack_window_seconds: 60,
    });
    await waitFor("terminal tell", () => tells().length > 0, 10_000);
    assert.equal(tells().length, 1);
    assert.match(tells()[0].msg, /end the work|работу кончи/);
  });
});

test("BB wake: only one terminal tell survives a stop with a slow accepted ACK", async () => {
  await withBb(async ({ client, fake, mux, channel, seat, tells, dir }) => {
    ok(await client.stand(BESIDE), "secondary stands");
    const id = seat(MAIN.name);
    const order = "bb-stop";
    await fake.control({
      orders_ack_delay: { accepted: 500 },
      stop_order: { id: order, standing_id: id, frame: false },
    });
    mux.say(MAIN.name, "ordinary work before stop", "bb-cut-frame");
    mux.inject(channel, {
      type: "stop",
      order_id: order,
      standing_id: id,
      by: "person",
      ack_window_seconds: 60,
    });
    await waitFor("stop outcome", () => states(fake, order).includes("stopped"));
    await waitFor("terminal tell", () => tells().length > 0);
    await sleep(350);
    assert.equal(tells().length, 1, "both doors together produce only one tell");
    assert.match(tells()[0].msg, /end the work|работу кончи/);
    assert.doesNotMatch(tells()[0].msg, /ordinary work/);
    assert.doesNotMatch(seenText(dir), /bb-cut-frame/);
  });
});

test("BB wake: stop cancels an ordinary CLI child blocked before submission", async () => {
  await withBb(
    async ({ fake, mux, channel, seat, started, unblock, tells, dir }) => {
      const id = seat(MAIN.name);
      const order = "bb-running-stop";
      await fake.control({
        orders_ack_delay: { accepted: 500 },
        stop_order: { id: order, standing_id: id, frame: false },
      });
      mux.say(MAIN.name, "blocked ordinary work", "bb-running-cut");
      await waitFor("ordinary CLI blocked", started);
      fake.state.orders.onAck = (orderId, ack) => {
        if (orderId === order && ack.state === "accepted") unblock();
      };
      mux.inject(channel, {
        type: "stop",
        order_id: order,
        standing_id: id,
        by: "person",
        ack_window_seconds: 60,
      });
      await waitFor("stop outcome", () => states(fake, order).includes("stopped"));
      await waitFor("terminal tell", () =>
        tells().some((t) => /end the work|работу кончи/.test(t.msg)),
      );
      assert.equal(tells().length, 1, "only the terminal submission makes it to BB");
      assert.doesNotMatch(seenText(dir), /bb-running-cut/);
    },
    { block: "blocked ordinary work" },
  );
});

test("BB wake: a transient tell failure replays exactly once on leave and return", async () => {
  await withBb(
    async ({ dir, enableCli, journal, mux, roundTrip, tells }) => {
      const channel = mux.say(MAIN.name, "recover this wake", "bb-retry-frame");
      await waitFor("failed tell", () => journal().includes("frames left unmarked"));
      assert.deepEqual(mux.queues.get(channel), [], "server already acknowledged the frame");
      assert.doesNotMatch(seenText(dir), /bb-retry-frame/);
      enableCli();
      await roundTrip();
      await waitFor("replayed delivery mark", () => seenText(dir).includes("bb-retry-frame"), 2000);
      await roundTrip();
      await sleep(350);
      assert.equal(tells().length, 2, "one failed attempt and one successful replay");
      assert.match(tells()[1].msg, /recover this wake/);
    },
    { exit: 1, err: "temporary failure" },
  );
});

test("BB wake: a soft graph question waits for the next arm", async () => {
  await withBb(async ({ mux, channel, roundTrip, tells, dir }) => {
    mux.inject(channel, graphPosed("bb-soft-graph"));
    await sleep(350);
    assert.deepEqual(tells(), [], "a soft question does not interrupt");
    await roundTrip();
    await waitFor("graph delivery mark", () => seenText(dir).includes("bb-soft-graph"), 2000);
    assert.equal(tells().length, 1);
    assert.match(tells()[0].msg, /❔ (вимарша|vimarsha) #5829 /);
    assert.doesNotMatch(tells()[0].msg, /"vimarsha_seq"/, "one readable line, not raw JSON");
    assert.equal(tells()[0].mode, "queue");
  });
});

test("BB wake: rotating the primary socket keeps the secondary tap", async () => {
  await withBb(async ({ client, fake, mux, channel, tells }) => {
    ok(await client.stand(BESIDE), "secondary stands");
    const sub = mux.subOf(channel);
    const connects = fake.state.counts.connect;
    ok(await channelCall(client, { action: "connect", ...MAIN }), "primary rotates");
    assert.equal(fake.state.counts.connect, connects + 1);
    await waitFor("rotated subscription", () => {
      const current = mux.subOf(channel);
      return current && current !== sub;
    });
    assert.equal(mux.say(BESIDE.name, "secondary after rotation"), channel);
    await waitFor("secondary tell", () => tells().length > 0, 2000);
    assert.equal(tells().length, 1);
    assert.match(tells()[0].msg, /secondary after rotation/);
  });
});

for (const timing of ["burst", "failed tell", "in-flight success"]) {
  test(`BB wake: primary rotation delivers exactly once (${timing})`, async () => {
    const failing = timing === "failed tell";
    await withBb(
      async ({ client, dir, enableCli, journal, mux, started, unblock, tells }) => {
        const id = "bb-rotate-frame";
        const word = "work across primary rotation";
        const chan = mux.say(MAIN.name, word, id);
        await waitFor(
          "acknowledged frame",
          () => client.heard(id) && !mux.queues.get(chan)?.length,
        );
        if (failing) {
          await waitFor("failed tell", () => journal().includes("frames left unmarked"));
          enableCli();
        }
        if (timing === "in-flight success") await waitFor("CLI blocked", started);
        assert.doesNotMatch(seenText(dir), new RegExp(id));
        if (timing === "burst") assert.equal(tells().length, 0, "still in the burst window");
        ok(await channelCall(client, { action: "connect", ...MAIN }), "primary rotates");
        if (timing === "in-flight success") unblock();
        await waitFor("one delivery mark after rotation", () => seenText(dir).includes(id), 2000);
        await sleep(350);
        const successes = tells().filter((t) => t.exit === 0);
        assert.equal(successes.length, 1);
        assert.match(successes[0].msg, new RegExp(word));
      },
      failing ? { exit: 1 } : { block: timing === "in-flight success" ? "work across" : undefined },
    );
  });
}

test("BB wake: reconnect after leave rearms both retained seats", async () => {
  await withBb(async ({ client, dir, mux, channel, tells }) => {
    ok(await client.stand(BESIDE), "secondary stands");
    ok(await channelCall(client, { action: "leave", realm: REALM }), "leaves");
    ok(await channelCall(client, { action: "connect", ...MAIN }), "primary reconnects");
    assert.equal(mux.say(MAIN.name, "primary after reconnect", "bb-return-main"), channel);
    assert.equal(mux.say(BESIDE.name, "secondary after reconnect", "bb-return-beside"), channel);
    await waitFor("both seats marked", () =>
      ["bb-return-main", "bb-return-beside"].every((id) => seenText(dir).includes(id)),
    );
    await sleep(350);
    assert.equal(tells().length, 2);
    for (const seat of ["primary", "secondary"])
      assert.equal(tells().filter((t) => t.msg.includes(`${seat} after reconnect`)).length, 1);
  });
});

test("BB wake: daemon handover inside the burst window delivers once on the successor", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-wake-"));
  try {
    const log = join(box, "bb.log");
    await withMux(
      async ({ dir, fake, journal, mux, thin }) => {
        const client = await thin("1", BB_INIT);
        ok(await client.stand(MAIN), "main stands");
        const [old] = await waitFor("first daemon", () => daemonPids(dir)[0] && daemonPids(dir));
        const id = "bb-handover-frame";
        const word = "work across daemon handover";
        const chan = [...fake.state.channels.keys()][0];
        await waitFor(
          "main subscription and orders",
          () => mux.subOf(chan) && fake.state.orders.reads,
        );
        assert.equal(mux.say(MAIN.name, word, id), chan);
        await waitFor(
          "acknowledged frame at the outgoing bridge",
          () =>
            client.all.some((m) => nameOf(m.params?.data?.frame?.id) === id) &&
            !mux.queues.get(chan)?.length,
        );
        assert.deepEqual(readLines(log), [], "the outgoing burst has not fired");
        process.kill(old, "SIGTERM");
        await waitFor("successor daemon", () => daemonPids(dir).find((pid) => pid !== old), 20_000);
        await waitFor("successor delivery mark", () => seenText(dir).includes(id), 6000).catch(
          (e) => {
            throw new Error(`${e.message}\n${journal()}\n${client.stderr}`, { cause: e });
          },
        );
        await sleep(350);
        const tells = readLines(log);
        assert.equal(tells.length, 1);
        assert.notEqual(tells[0].daemon, old);
        assert.match(tells[0].msg, new RegExp(word));
      },
      {
        own: false,
        daemonEnv: {
          BB_THREAD_ID: "thr_handover",
          BB_CLI: fakeCli(box, "bb-handover", { logPath: log }),
        },
      },
    );
  } finally {
    removeDir(box);
  }
});

for (const own of [true, false]) {
  test(`BB wake: ${own ? "own revoke flushes" : "forced removal drops"} the secondary room batch`, async () => {
    await withBb(async ({ client, mux, channel, seat, tells, dir }) => {
      ok(await client.stand(BESIDE), "secondary stands");
      const id = seat(BESIDE.name);
      const frame = {
        ...roomFrame("progress", {
          line: { done: "last secondary word", verdict: "ok" },
          envelope: { addressee: `@tester:${BESIDE.name}` },
        }),
        to_standing_id: id,
        to_standing: `@tester:${BESIDE.name}`,
      };
      mux.inject(channel, frame);
      await sleep(350);
      assert.deepEqual(tells(), [], "the room batch is still waiting");
      if (own) {
        ok(
          await channelCall(client, {
            action: "revoke",
            realm: BESIDE.realm,
            karta: BESIDE.karta,
            standing: BESIDE.name,
          }),
          "secondary revokes itself",
        );
        await waitFor("final tell", () => seenText(dir).includes(frame.id), 2000);
      } else {
        mux.inject(channel, { type: "standing_ended", standing_id: id, by: "person" });
        await waitFor("secondary released", () => client.heard("beside-gone") > 0);
      }
      await sleep(350);
      assert.equal(tells().length, own ? 1 : 0);
      // One line for the person's timeline: the case and the call that reads its records (#14772).
      if (own) assert.match(tells()[0].msg, /^[^\n]*№7[^\n]*iskron_case\([^\n]*history[^\n]*$/);
      else assert.ok(!seenText(dir).includes(frame.id));
    });
  });
}
