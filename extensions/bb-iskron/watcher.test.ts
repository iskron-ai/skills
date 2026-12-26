import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildStandingKey,
  extractThreadIdFromCwd,
  isValidStandingKey,
  parseStandingKey,
  readSeats,
  type SeatState,
} from "./bridge.ts";
import { WatcherManager, type WakeOutbox, type WatchBinding } from "./watcher.ts";

test("standing key building, parsing, and validation", () => {
  const key = buildStandingKey(
    "dev-host.thr_demo1.root-0123456789ab",
    "#4632",
    "@owner/project",
  );
  assert.equal(key, "dev-host.thr_demo1.root-0123456789ab--4632--_owner_project");
  assert.equal(isValidStandingKey(key), true);
  assert.deepEqual(parseStandingKey(key), {
    name: "dev-host.thr_demo1.root-0123456789ab",
    karta: "4632",
    realmSlug: "_owner_project",
  });

  assert.equal(isValidStandingKey("bad key with spaces--1--r1"), false);
  assert.equal(isValidStandingKey("../evil--1--r1"), false);
  assert.equal(isValidStandingKey("missing-parts"), false);

  assert.equal(
    extractThreadIdFromCwd(
      "/home/dev/.bb/plugins/environment-personal-workspace/host-data/workspaces/thr_abc123def",
    ),
    "thr_abc123def",
  );
  assert.equal(extractThreadIdFromCwd("/home/dev/workspace/project"), null);
});

test("WatcherManager delivers wakeups on stdout exit 0 and cleanly stops children", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const counterFile = join(dir, "count.txt");
  const mockBridge = join(dir, "mock-bridge.mjs");

  writeFileSync(
    mockBridge,
    `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const counterPath = ${JSON.stringify(counterFile)};
const count = existsSync(counterPath) ? Number(readFileSync(counterPath, "utf8")) : 0;
writeFileSync(counterPath, String(count + 1));
process.stderr.write("слушаю стояние mock\\n");
if (count === 0) {
  setTimeout(() => {
    process.stdout.write("Дело №2541: ответ yes\\n");
    process.exit(0);
  }, 40);
} else {
  // Stay alive until terminated by stopAll()
  setInterval(() => {}, 1000);
}
`,
  );

  const wakes: Array<{ key: string; threadId: string; payload: string }> = [];
  const binding: WatchBinding = {
    standingKey: "host.repo.model--4632--_owner_project",
    threadId: "thr_test123",
    realm: "@owner/project",
    karta: "4632",
    name: "host.repo.model",
  };

  let resolveWake: () => void = () => {};
  const wakeDone = new Promise<void>((r) => {
    resolveWake = r;
  });

  const manager = new WatcherManager(
    {
      nodeBin: process.execPath,
      bridgePath: mockBridge,
      lang: "ru",
      respawnDelayMs: 30,
      backoffMs: [50, 100],
      killGraceMs: 200,
    },
    {
      async onWake(b, payload) {
        wakes.push({ key: b.standingKey, threadId: b.threadId, payload });
        resolveWake();
      },
    },
  );

  try {
    manager.sync([binding]);
    await Promise.race([
      wakeDone,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timed out waiting for wake")), 3000)),
    ]);

    assert.equal(wakes.length, 1);
    assert.equal(wakes[0]?.threadId, "thr_test123");
    assert.equal(wakes[0]?.payload, "Дело №2541: ответ yes");

    // Run #2 comes up listening: awaited by its state, a loaded machine starts node slowly.
    for (const end = Date.now() + 5_000; Date.now() < end; await new Promise((r) => setTimeout(r, 20)))
      if (manager.getState(binding.standingKey)?.status === "listening") break;
    const st = manager.getState(binding.standingKey);
    assert.ok(st);
    assert.equal(st.status, "listening");
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * A stand-in watchdog-exit: life i prints outs[i] (JS expressions) and exits 0 — or, with
 * `hang`, prints and waits to be killed; later lives listen until stopped.
 */
function livesBridge(dir: string, outs: string[], hang = false): string {
  const path = join(dir, "mock-bridge.mjs");
  const counter = join(dir, "count.txt");
  writeFileSync(
    path,
    `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const outs = [${outs.join(", ")}];
const count = existsSync(${JSON.stringify(counter)}) ? Number(readFileSync(${JSON.stringify(counter)}, "utf8")) : 0;
writeFileSync(${JSON.stringify(counter)}, String(count + 1));
process.stderr.write("listening on mock\\n");
setInterval(() => {}, 1000);
if (count < outs.length) setTimeout(() => {
  process.stdout.write(outs[count] + "\\n");
  if (!${hang}) process.exit(0);
}, 40);
`,
  );
  return path;
}
const onceBridge = (dir: string, firstOut: string): string => livesBridge(dir, [firstOut]);

const BINDING: WatchBinding = {
  standingKey: "host.repo.model--4632--_owner_project",
  threadId: "thr_test123",
  realm: "@owner/project",
  karta: "4632",
  name: "host.repo.model",
};
const FAST = {
  nodeBin: process.execPath,
  lang: "ru" as const,
  respawnDelayMs: 30,
  backoffMs: [50, 100],
  retryMs: [50, 100],
  killGraceMs: 200,
};

async function until(what: string, cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

test("a frame BB refused is kept and retried until accepted — the door will not give it again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  let calls = 0;
  const wakes: string[] = [];
  const manager = new WatcherManager(
    { ...FAST, bridgePath: onceBridge(dir, JSON.stringify("ответ на карточку")) },
    {
      async onWake(_b, payload) {
        calls += 1;
        if (calls === 1) throw new Error("bb send 503");
        wakes.push(payload);
      },
    },
  );
  try {
    manager.sync([BINDING]);
    await until("the retried delivery", () => wakes.length > 0);
    assert.deepEqual(wakes, ["ответ на карточку"]);
    assert.equal(calls, 2);
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a frame not yet accepted when the plugin stops goes first in its next life (the outbox)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const kept = new Map<number, { key: string; payload: string }>();
  let next = 1;
  const outbox = {
    hold: (b: WatchBinding, payload: string) => {
      kept.set(next, { key: b.standingKey, payload });
      return next++;
    },
    release: (id: number) => void kept.delete(id),
    pending: (b: WatchBinding) =>
      [...kept].filter(([, h]) => h.key === b.standingKey).map(([id, h]) => ({ id, payload: h.payload })),
  };
  const bridgePath = onceBridge(dir, JSON.stringify("слово человека"));
  let attempts = 0;
  const first = new WatcherManager(
    { ...FAST, bridgePath },
    {
      outbox,
      async onWake() {
        attempts += 1;
        throw new Error("BB server restarting");
      },
    },
  );
  try {
    first.sync([BINDING]);
    await until("the first life tried", () => attempts > 0);
  } finally {
    await first.stopAll();
  }
  assert.equal(kept.size, 1, "the printed frame is kept across the stop");

  const wakes: string[] = [];
  const second = new WatcherManager(
    { ...FAST, bridgePath },
    { outbox, onWake: async (_b, payload) => void wakes.push(payload) },
  );
  try {
    second.sync([BINDING]);
    await until("the next life delivered", () => wakes.length > 0);
    assert.deepEqual(wakes, ["слово человека"]);
    assert.equal(kept.size, 0, "accepted, the frame leaves the outbox");
  } finally {
    await second.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the watchdog child's environment carries ELECTRON_RUN_AS_NODE=1 (seen from a node child; Electron itself is the live REALITY row)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const saved = process.env.ELECTRON_RUN_AS_NODE;
  delete process.env.ELECTRON_RUN_AS_NODE;
  const wakes: string[] = [];
  const manager = new WatcherManager(
    { ...FAST, bridgePath: onceBridge(dir, `"ELECTRON_RUN_AS_NODE=" + process.env.ELECTRON_RUN_AS_NODE`) },
    { onWake: async (_b, payload) => void wakes.push(payload) },
  );
  try {
    manager.sync([BINDING]);
    await until("the wake", () => wakes.length > 0);
    assert.deepEqual(wakes, ["ELECTRON_RUN_AS_NODE=1"]);
  } finally {
    await manager.stopAll();
    if (saved !== undefined) process.env.ELECTRON_RUN_AS_NODE = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

/** An outbox the test can look into (and share between plugin lives). */
function testOutbox(): WakeOutbox & { kept: Map<number, { key: string; payload: string }> } {
  const kept = new Map<number, { key: string; payload: string }>();
  let next = 1;
  return {
    kept,
    hold: (b, payload) => {
      kept.set(next, { key: b.standingKey, payload });
      return next++;
    },
    release: (id) => void kept.delete(id),
    pending: (b) => [...kept].filter(([, h]) => h.key === b.standingKey).map(([id, h]) => ({ id, payload: h.payload })),
  };
}

test("a frame BB keeps refusing stays kept, the watcher re-arms, and later frames are delivered past it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const outbox = testOutbox();
  const tries = new Map<string, number>();
  const wakes: string[] = [];
  const manager = new WatcherManager(
    { ...FAST, bridgePath: livesBridge(dir, [`"poison"`, `"next word"`]) },
    {
      outbox,
      async onWake(_b, payload) {
        tries.set(payload, (tries.get(payload) ?? 0) + 1);
        if (payload.includes("poison")) throw new Error("HTTP 409: thread refuses sends");
        wakes.push(payload);
      },
    },
  );
  try {
    manager.sync([BINDING]);
    await until("the later frame", () => wakes.includes("next word"));
    await until("the refused frame retried", () => (tries.get("poison") ?? 0) >= 3);
    assert.deepEqual(wakes, ["next word"]);
    assert.deepEqual([...outbox.kept.values()].map((h) => h.payload), ["poison"], "kept, not dropped");
    await until("the watcher armed again", () => manager.getState(BINDING.standingKey)?.status === "listening");
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a frame printed by a watchdog killed before it exited (SIGTERM on stop) is kept", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const outbox = testOutbox();
  const manager = new WatcherManager(
    { ...FAST, bridgePath: livesBridge(dir, [`"printed, then killed"`], true) },
    {
      outbox,
      onWake: async () => {
        throw new Error("BB is unloading the plugin");
      },
    },
  );
  try {
    manager.sync([BINDING]);
    await new Promise((r) => setTimeout(r, 1_500)); // printed, still alive
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual([...outbox.kept.values()].map((h) => h.payload), ["printed, then killed"]);
});

test("the bridge's status tells a sleeping seat from one that is over, and never guesses (#14957)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const bridgePath = join(dir, "status.mjs");
  const at = (name: string, realm = "@nks/nks-dev") => ({ name, realm, karta: "931" });
  const states = async (status: unknown): Promise<Record<string, SeatState>> => {
    writeFileSync(bridgePath, `process.stdout.write(${JSON.stringify(JSON.stringify(status))});`);
    const { stateOf } = await readSeats(process.execPath, bridgePath);
    return Object.fromEntries(
      ["live", "parked", "leaving", "record", "short", "none"].map((n) => [n, stateOf(`${n}--931--_nks_nks-dev`)]),
    );
  };
  const sessions = [
    { attached: true, harness: "antigravity-client", places: [at("live")] },
    { attached: false, harness: "antigravity-client", places: [at("leaving")] },
    { attached: false, harness: "parked", places: [at("parked"), at("live")] },
  ];
  const disk_only = [at("record"), { ...at("short", "nks-dev"), karta: 931 }];
  const listed = { live: "live", parked: "asleep", leaving: "waiting" };
  try {
    const whole = { snapshot_available: true, fallback: [], sessions, disk_only };
    assert.deepEqual(await states(whole), { ...listed, record: "waiting", short: "waiting", none: "gone" });
    const unsure = { ...listed, record: "unknown", short: "unknown", none: "unknown" };
    assert.deepEqual(await states({ ...whole, fallback: [{ pid: 1 }] }), unsure, "a bridge past the daemon");
    assert.deepEqual(await states({ ...whole, snapshot_available: false }), unsure, "no snapshot");
    assert.deepEqual(await states({ sessions }), unsure, "an older bridge");
    const none = async (over: object): Promise<SeatState | undefined> =>
      (await states({ ...whole, sessions: [], disk_only: [], ...over })).none;
    const other = { attached: true, harness: "x", places: [at("none", "@other/project")] };
    assert.equal(await none({ sessions: [other] }), "gone", "the same name in another graph");
    assert.equal(await none({ disk_only: [at("none", "other")] }), "gone", "another graph's bare slug");
    assert.equal(await none({ disk_only: [at("none", "r5")] }), "waiting", "rN may be this graph");
    // A binding under a key of an earlier build, its seat since written by the full graph.
    await states(whole);
    const { stateOf } = await readSeats(process.execPath, bridgePath);
    assert.deepEqual(
      ["_nks_nks-dev", "nks-dev", "r5", "dev", "_other_nks-dev"].map((g) => stateOf(`live--931--${g}`)),
      ["live", "live", "live", "gone", "gone"],
    );
    const record = at("none");
    assert.equal(await none({ disk_only: [{ ...record, expired: false }] }), "waiting");
    assert.equal(await none({ disk_only: [{ ...record, expired: true }] }), "gone", "nobody returns by it");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("temporary unknown seat states do not interrupt sleep", async () => {
  const states: string[] = [];
  const warnings: string[] = [];
  let looks = 0;
  const manager = new WatcherManager(
    { ...FAST, bridgePath: "/nonexistent/bridge.mjs", restMs: 20 },
    {
      onWake: async () => {},
      seatState: async () => {
        looks++;
        return looks === 2 || looks === 3 ? "unknown" : "asleep";
      },
      onStateChange: (state) => states.push(state.status),
      log: { info: () => {}, warn: (msg) => warnings.push(msg), error: () => {} },
    },
  );
  try {
    manager.sync([BINDING]);
    await until("four seat looks", () => looks >= 4);
    assert.deepEqual(states, ["starting", "asleep"]);
    assert.equal(manager.getState(BINDING.standingKey)?.status, "asleep");
    assert.deepEqual(warnings, []);
  } finally {
    await manager.stopAll();
  }
});

test("three consecutive unknown seat states during sleep retry the door", async () => {
  let looks = 0;
  const doorLooks: number[] = [];
  const manager = new WatcherManager(
    { ...FAST, bridgePath: "/nonexistent/bridge.mjs", restMs: 20 },
    {
      onWake: async () => {},
      seatState: async () => (++looks === 1 ? "asleep" : "unknown"),
      onStateChange: (state) => {
        if (state.status === "starting" && state.pid !== null) doorLooks.push(looks);
      },
    },
  );
  try {
    manager.sync([BINDING]);
    await until("door attempt", () => doorLooks.length > 0);
    assert.equal(doorLooks[0], 4);
  } finally {
    await manager.stopAll();
  }
});

test("a seat that is over keeps its binding while a printed frame is still owed (#14957)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-test-"));
  const outbox = testOutbox();
  outbox.hold(BINDING, "owed");
  let accepts = false;
  const gone: string[] = [];
  const manager: WatcherManager = new WatcherManager(
    { ...FAST, bridgePath: join(dir, "never-run.mjs"), restMs: 20 },
    {
      outbox,
      onWake: async () => {
        if (!accepts) throw new Error("bb send 503");
      },
      seatState: async () => "gone",
      onGone: (b) => {
        gone.push(b.standingKey);
        manager.stopKey(b.standingKey);
      },
    },
  );
  try {
    manager.sync([BINDING]);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(gone, []);
    accepts = true;
    await until("the binding gone", () => gone.length > 0);
    assert.equal(outbox.kept.size, 0);
    assert.deepEqual(manager.getStates(), []);
  } finally {
    await manager.stopAll();
    rmSync(dir, { recursive: true, force: true });
  }
});
