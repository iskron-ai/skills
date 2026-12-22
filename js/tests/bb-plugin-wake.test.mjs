// Probes for the BB plugin beside the bridge's own BB wake (graph @nks/nks-dev, #4057,
// #13626, #13681): the plugin `extensions/bb-iskron-wakeup` holds the seat's door with its
// own watchdog-exit loop; while it does, the bridge's `bb thread tell` stays silent and
// each frame wakes the thread once, through the plugin — also a frame that lands in the gap
// between one watchdog's exit and the next one's arm. The plugin gone, the bridge wakes.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { WatcherManager } from "../../extensions/bb-iskron-wakeup/watcher.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { sleep, waitFor, withMux } from "./mux-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const REALM = "nks-dev";
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KEY = "bb-plug--931--_nks_nks-dev";
/** The bridge's take-over grace after a watchdog leaves (js/bridge/bbconsumer.ts), and a margin. */
const PAST_REGAIN_MS = 3_000;

/** A stand-in bb CLI: records each `bb thread tell` message, answers queued, exits 0. */
function tellRecorder(box) {
  const path = join(box, "bb");
  const log = join(box, "tells.log");
  writeFileSync(
    path,
    `#!${process.execPath}
const { appendFileSync } = require("node:fs");
let msg = "";
process.stdin.on("data", (c) => (msg += c));
process.stdin.on("end", () => {
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), msg }) + "\\n");
  process.stdout.write(JSON.stringify({ threadId: process.argv[4], delivery: "queued" }) + "\\n");
});
`,
    { mode: 0o755 },
  );
  const tells = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l).msg)
      : [];
  return { path, tells };
}

const count = (texts, needle) => texts.filter((t) => t.includes(needle)).length;

test("BB plugin: its watcher at the door wakes each frame once, the bridge tells nothing; gone, the bridge wakes", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-plugin-"));
  const bb = tellRecorder(box);
  const authBefore = process.env.ISKRON_BRIDGE_AUTH_DIR;
  try {
    await withMux(async ({ dir, mux, session }) => {
      const c = await session(
        [],
        {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "claude-code", version: "0" },
        },
        {
          BB_THREAD_ID: "thr_plug",
          BB_CLI: bb.path,
          BB_SERVER_URL: "http://127.0.0.1:4111",
          BB_HOST_DAEMON_PORT: "4111",
        },
      );
      const stood = await c.stand({ realm: REALM, karta: 931, name: "bb-plug" });
      assert.ok(stood.result && !stood.result.isError, "stands");

      // The plugin's watchers inherit the BB server's environment; here it names the probe's home.
      process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
      const wakes = [];
      const plugin = new WatcherManager(
        { nodeBin: process.execPath, bridgePath: BRIDGE, lang: "en" },
        { onWake: async (_b, payload) => void wakes.push(payload) },
      );
      try {
        plugin.sync([
          {
            standingKey: KEY,
            threadId: "thr_plug",
            realm: "@nks/nks-dev",
            karta: "931",
            name: "bb-plug",
          },
        ]);
        await waitFor(
          "the plugin listens",
          () => plugin.getState(KEY)?.status === "listening",
          10_000,
        );

        mux.say("bb-plug", "first frame", "frame-plug-1");
        await waitFor("the plugin's first wake", () => count(wakes, "first frame") > 0, 10_000);
        // Its watchdog has just exited: the next frame lands before the re-arm.
        mux.say("bb-plug", "second frame", "frame-plug-2");
        await waitFor("the plugin's second wake", () => count(wakes, "second frame") > 0, 10_000);

        await sleep(PAST_REGAIN_MS);
        assert.equal(count(bb.tells(), "first frame"), 0, "the bridge told the first frame too");
        assert.equal(count(bb.tells(), "second frame"), 0, "the bridge told the gap frame too");
        assert.equal(count(wakes, "first frame"), 1, "the plugin woke the first frame once");
        assert.equal(count(wakes, "second frame"), 1, "the plugin woke the gap frame once");
      } finally {
        await plugin.stopAll();
      }

      mux.say("bb-plug", "third frame", "frame-plug-3");
      await waitFor("the bridge's own tell", () => count(bb.tells(), "third frame") > 0, 10_000);
      await sleep(PAST_REGAIN_MS);
      assert.equal(count(bb.tells(), "third frame"), 1, "the bridge woke the thread once");
      assert.equal(count(wakes, "third frame"), 0, "a stopped plugin woke nothing");
    });
  } finally {
    if (authBefore === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = authBefore;
    removeDir(box);
  }
});
