// Probe for the BB plugin's binding over its thread's sleep (graph @nks/nks-dev, #14957, #14894,
// #14879): BB unloads the idle runtime of an agy thread, the seat's door closes and the bridge's
// daemon holds the seat. The binding must rest — no retries, no alarm, no second wake — take the
// door again when a new process of the thread returns to the same seat, and go once the seat is
// over. Real thin bridges and daemon, the plugin's own watcher. ISKRON_BRIDGE_PATH points it at
// another build.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as bridge from "../../extensions/bb-iskron/bridge.ts";
import { WatcherManager } from "../../extensions/bb-iskron/watcher.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { count } from "./bb-tell-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { delay, waitFor } from "./lifeend-kit.mjs";
import { converse } from "./seat-conversation-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const AGY = { client: "antigravity-client" };
/** Two wakes of one word would both land well within this. */
const SETTLE_MS = 3_000;

test("Codex without BB_THREAD_ID parks by its confirmed launch pair", async () => {
  await converse(async (c) => {
    const pair = { room: 1317, invite: 7 };
    c.fake.state.structured = true;
    c.fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const first = await c.open({ client: "codex", env: { BB_THREAD_ID: "" } });
    const stood = await c.standIn(first, { spawned_for: pair });
    assert.ok(!stood.result?.isError, JSON.stringify(stood));
    const at = new Date().toISOString();
    writeRuns(c.dir, {
      codex: {
        room: String(pair.room),
        invite: pair.invite,
        realm: "r5",
        karta: 931,
        harness: "codex",
        state: "raised",
        standing_id: c.fake.state.addresses.seatKey(c.seatId()),
        at,
        bb: { thread: "thr_main", provider: "codex", project: "p", dispatched_at: at },
      },
    });
    await c.unload(first);
    await c.park();
    assert.equal(c.held().length, 1);
  });
});

test("a seat revoked during BB sleep leaves no waiting hold", async () => {
  await converse(async (c) => {
    const first = await c.open(AGY);
    await c.standIn(first);
    await c.unload(first);
    await c.park();
    assert.ok(c.record());
    await c.fake.control({ ws_close_name: { name: c.name, code: 4001, reason: "revoked:person" } });
    await waitFor("the parked hold forgotten", () => !c.record(), 5000);
    assert.deepEqual(c.bb.tells(), []);
  });
});

test("agy: the plugin's binding rests while the thread is unloaded, hears again on the same seat, and goes with it", async () => {
  const before = { ...process.env };
  await converse(async (c) => {
    process.env.ISKRON_BRIDGE_AUTH_DIR = c.dir;
    process.env.ISKRON_WATCHDOG_ATTACH_MS = "1000";
    const warns = [];
    const wakes = [];
    const seen = [];
    const gone = [];
    const plugin = new WatcherManager(
      { nodeBin: process.execPath, bridgePath: BRIDGE, lang: "en", backoffMs: [200], restMs: 300 },
      {
        onWake: async (_b, payload) => void wakes.push(payload),
        seatState: async (b, signal) =>
          (await bridge.readSeats(process.execPath, BRIDGE, signal)).stateOf(b.standingKey),
        onGone: (b) => {
          gone.push(b.standingKey);
          plugin.stopKey(b.standingKey);
        },
        onStateChange: (s) => seen.push(s.status),
        log: { info: () => {}, warn: (m) => warns.push(m), error: (m) => warns.push(m) },
      },
    );
    const status = (want) =>
      waitFor(`the binding ${want}`, () => plugin.getState(c.key)?.status === want, 15_000).catch(
        (e) => {
          throw new Error(`${e.message}; went ${seen.join(" ")}; said ${warns.join(" | ")}`);
        },
      );
    try {
      const first = await c.open(AGY);
      const stood = await c.standIn(first);
      assert.ok(!stood.result?.isError, JSON.stringify(stood));
      plugin.sync([
        {
          standingKey: c.key,
          threadId: "thr_main",
          realm: "@nks/nks-dev",
          karta: "931",
          name: c.name,
        },
      ]);
      await status("listening");

      await c.unload(first);
      await c.park();
      await status("asleep");
      seen.length = 0;
      await delay(SETTLE_MS);
      assert.deepEqual(seen, [], "asleep, the binding tries nothing");
      assert.deepEqual(warns, [], "and alarms nobody");
      assert.equal(c.held().length, 1, "the seat's socket is the daemon's");

      await c.say("a word while asleep", "sleep-1");
      await c.told(1);
      const again = await c.open(AGY);
      await c.firstTurn(again);
      await status("listening");
      await c.say("a word after the return", "back-1");
      await waitFor(
        "the later word",
        () => count([...c.bb.tells(), ...wakes], "a word after the return") > 0,
        15_000,
      );
      await delay(SETTLE_MS);
      // By the plugin or, before its watcher is back at the door, by the bridge's own wake.
      const told = [...c.bb.tells(), ...wakes];
      const whence = `the bridge told ${JSON.stringify(c.bb.tells())}, the plugin ${JSON.stringify(wakes)}`;
      assert.equal(count(told, "a word while asleep"), 1, `the slept word came in once: ${whence}`);
      assert.equal(count(told, "a word after the return"), 1);
      const asleep = c.bb.tells().filter((t) => !t.includes("a word"));
      assert.equal(asleep.length, 1, "the unloaded thread was woken once");
      assert.equal(c.held().length, 1, "one seat, the same name");
      assert.deepEqual(gone, []);
      assert.deepEqual(warns, []);

      const end = await again.request("tools/call", {
        name: "iskron_channel",
        arguments: { action: "revoke", realm: "nks-dev", karta: 931, standing: c.name },
      });
      assert.ok(!end.result?.isError, JSON.stringify(end));
      await waitFor("the binding of the ended seat gone", () => gone.length > 0, 15_000);
      assert.deepEqual(gone, [c.key]);
    } finally {
      await plugin.stopAll();
      for (const k of ["ISKRON_BRIDGE_AUTH_DIR", "ISKRON_WATCHDOG_ATTACH_MS"])
        if (before[k] === undefined) delete process.env[k];
        else process.env[k] = before[k];
    }
  });
});
