// Probes for the BB plugin beside a harness that takes its seat's frames itself (graph
// @nks/nks-dev, #14531, #14373): the bridge notifies the OpenCode plugin and the pi extension,
// so a watcher of the BB plugin at the same door wakes the thread a second time. The plugin
// refuses such a seat by its key too, and lets go of one bound before.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as attach from "../../extensions/bb-iskron/attach.ts";
import { listBridgePlaces } from "../../extensions/bb-iskron/bridge.ts";
import { WatcherManager } from "../../extensions/bb-iskron/watcher.ts";
import { bbEnv, CLAUDE_INIT, count } from "./bb-tell-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { sleep, waitFor, withMux } from "./mux-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
/** A second wake would land well within this after the first. */
const SETTLE_MS = 3_000;
const init = (name) => ({ ...CLAUDE_INIT, clientInfo: { name, version: "1" } });

/** A seat of harness `client` in a BB thread, its place as the plugin reads it, and a watcher. */
async function seatOf(client, name, fn) {
  const before = process.env.ISKRON_BRIDGE_AUTH_DIR;
  await withMux(async ({ dir, mux, session }) => {
    process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
    const wakes = [];
    const plugin = new WatcherManager(
      { nodeBin: process.execPath, bridgePath: BRIDGE, lang: "en" },
      { onWake: async (_b, payload) => void wakes.push(payload) },
    );
    try {
      const c = await session([], init(client), bbEnv(`thr_${name}`, "/nonexistent/bb", 4114));
      const stood = await c.stand({ realm: "nks-dev", karta: 931, name });
      assert.ok(stood.result && !stood.result.isError, "stands");
      const places = await listBridgePlaces(process.execPath, BRIDGE);
      const place = places.find((p) => p.name === name);
      assert.equal(place?.harness, client, JSON.stringify(places));
      const watch = async () => {
        plugin.sync([
          {
            standingKey: place.standingKey,
            threadId: `thr_${name}`,
            realm: place.realm,
            karta: "931",
            name,
          },
        ]);
        await waitFor(
          "the plugin listens",
          () => plugin.getState(place.standingKey)?.status === "listening",
          10_000,
        );
      };
      await fn({ c, mux, place, places, plugin, wakes, watch });
    } finally {
      await plugin.stopAll();
      if (before === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = before;
    }
  });
}

for (const client of ["opencode-iskron", "pi-iskron"]) {
  test(`${client}: a seat attached by its key gets each frame once`, async () => {
    const name = client.replace("-iskron", "-once");
    await seatOf(client, name, async ({ c, mux, place, wakes, watch }) => {
      const refusal = attach.refuseAttach(place.standingKey, place);
      if (!refusal) await watch(); // as `bb iskron attach <key>` does
      mux.say(name, "a word for the seat", `frame-${name}`);
      await waitFor("the harness's own notice", () => c.heard("a word for the seat") > 0, 10_000);
      await sleep(SETTLE_MS);
      const seen = c.heard("a word for the seat") + count(wakes, "a word for the seat");
      assert.equal(seen, 1, "the frame reached the thread by one door");
      assert.equal(refusal?.code, "hears_itself");
      assert.match(refusal.message, new RegExp(client, "u"));
    });
  });
}

test("a seat bound before its harness was known to hear itself is let go, and wakes once after", async () => {
  await seatOf(
    "opencode-iskron",
    "oc-old",
    async ({ c, mux, place, places, plugin, wakes, watch }) => {
      await watch();
      const drop = attach.selfHeardKeys(places, [place.standingKey, "other--931--_nks_nks-dev"]);
      assert.deepEqual(drop, [place.standingKey]);
      plugin.stopKey(place.standingKey);
      mux.say("oc-old", "after the release", "frame-oc-old");
      await waitFor("the harness's own notice", () => c.heard("after the release") > 0, 10_000);
      await sleep(SETTLE_MS);
      assert.equal(count(wakes, "after the release"), 0);
      assert.equal(c.heard("after the release"), 1);
    },
  );
});

test("an OpenCode with a plain MCP entry is not notified by the bridge: its seat still attaches", async () => {
  await seatOf("opencode", "oc-plain", async ({ mux, place, wakes, watch }) => {
    assert.equal(attach.refuseAttach(place.standingKey, place), null);
    await watch();
    mux.say("oc-plain", "a word for the deaf", "frame-oc-plain");
    await waitFor("the plugin's wake", () => count(wakes, "a word for the deaf") > 0, 10_000);
  });
});
