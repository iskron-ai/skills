// Probes for the BB plugin's delivery against the built bridge (graph @nks/nks-dev, #4057,
// #13626, #13681, #5428, #13431):
//   - the plugin's watchdog-exit marks a frame delivered when it prints it, before BB accepted
//     it; a refused send keeps the frame and retries it — duplicate, never loss — with or
//     without the bridge's own BB wake beside it, and the frame still wakes once;
//   - `status --json` marks an orchestrator launch's seat `orchestra`, and the plugin's reading
//     of it carries the mark: such a seat is the orchestrator's to wake, not the plugin's — the
//     plugin refuses it on an older bridge too, by the launch's seat name.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { pickSeat, refuseAttach } from "../../extensions/bb-iskron-wakeup/attach.ts";
import { listBridgePlaces } from "../../extensions/bb-iskron-wakeup/bridge.ts";
import { WatcherManager } from "../../extensions/bb-iskron-wakeup/watcher.ts";
import { bbEnv, CLAUDE_INIT, count, tellRecorder } from "./bb-tell-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { sleep, waitFor, withMux } from "./mux-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const REALM = "nks-dev";
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
/** Past the bridge's take-over grace (js/bridge/bbconsumer.ts), and a margin. */
const PAST_REGAIN_MS = 3_000;
const PAIR = { invite: 4, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" };

/** Run `fn` with the plugin's watchers pointed at the probe's bridge home. */
async function inHome(dir, fn) {
  const before = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = before;
  }
}

/** The plugin's watcher whose first BB send fails (a 503, a BB restart), the next ones land. */
function failingOnce(name) {
  const r = { calls: 0, wakes: [] };
  r.plugin = new WatcherManager(
    { nodeBin: process.execPath, bridgePath: BRIDGE, lang: "en", backoffMs: [200] },
    {
      onWake: async (_b, payload) => {
        r.calls += 1;
        if (r.calls === 1) throw new Error("bb send 503");
        r.wakes.push(payload);
      },
    },
  );
  r.key = `${name}--931--_nks_nks-dev`;
  r.binding = {
    standingKey: r.key,
    threadId: `thr_${name}`,
    realm: "@nks/nks-dev",
    karta: "931",
    name,
  };
  return r;
}

for (const beside of [false, true]) {
  test(`BB plugin: a send BB refused is retried, the frame wakes once (${beside ? "the bridge's BB wake beside" : "the plugin alone"})`, async () => {
    const box = mkdtempSync(join(tmpdir(), "bb-loss-"));
    const bb = tellRecorder(box);
    const name = beside ? "lossb" : "lossa";
    try {
      await withMux(async ({ dir, mux, session }) => {
        const env = beside ? bbEnv(`thr_${name}`, bb.path, 4112) : {};
        const c = await session([], CLAUDE_INIT, env);
        const stood = await c.stand({ realm: REALM, karta: 931, name });
        assert.ok(stood.result && !stood.result.isError, "stands");
        await inHome(dir, async () => {
          const w = failingOnce(name);
          try {
            w.plugin.sync([w.binding]);
            await waitFor(
              "the plugin listens",
              () => w.plugin.getState(w.key)?.status === "listening",
              10_000,
            );
            mux.say(name, "the human's answer", `frame-${name}-1`);
            await waitFor(
              "the retried wake",
              () => count(w.wakes, "the human's answer") > 0,
              10_000,
            );
            await sleep(PAST_REGAIN_MS);
            assert.equal(count(w.wakes, "the human's answer"), 1, "woken once by the plugin");
            assert.equal(
              count(bb.tells(), "the human's answer"),
              0,
              "and not told again by the bridge",
            );
          } finally {
            await w.plugin.stopAll();
          }
        });
      });
    } finally {
      removeDir(box);
    }
  });
}

/** A plain seat and an orchestrator launch's seat on one daemon, as the plugin reads them. */
async function plainAndLaunch(fn) {
  await withMux(async ({ fake, dir, session }) => {
    fake.state.structured = true; // register echoes the pair it confirmed (stand-launch-held.test.mjs)
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const plain = await session([], CLAUDE_INIT, {});
    assert.ok(
      !(await plain.stand({ realm: REALM, karta: 931, name: "plainseat" })).result?.isError,
    );
    const launch = await session([], CLAUDE_INIT, { ISKRON_SPAWNED_FOR: JSON.stringify(PAIR) });
    const stood = await launch.stand({ realm: REALM, karta: 931, model: "opus-4-6" });
    assert.ok(stood.result && !stood.result.isError, `the launch stands: ${JSON.stringify(stood)}`);
    const places = await inHome(dir, () => listBridgePlaces(process.execPath, BRIDGE));
    const one = (re) => {
      const found = places.filter((p) => re.test(p.name));
      assert.equal(found.length, 1, JSON.stringify(places));
      return found[0];
    };
    await fn({ plain: one(/^plainseat$/), launch: one(/\.run-[0-9a-f]{12}$/) });
  });
}

test("status --json: an orchestrator launch's seat carries `orchestra`, a plain seat does not", async () => {
  await plainAndLaunch(({ plain, launch }) => {
    assert.equal(plain.orchestra, false);
    assert.equal(launch.orchestra, true);
  });
});

// #14383: several live seats on the machine, two of them BB threads in one folder.
test("status --json names each seat's BB thread, and a keyless attach takes its own thread's seat", async () => {
  const box = mkdtempSync(join(tmpdir(), "bb-pick-"));
  const bb = tellRecorder(box);
  try {
    await withMux(async ({ dir, session }) => {
      for (const [name, env] of [
        ["pick-a", bbEnv("thr_a", bb.path, 4113)],
        ["pick-b", bbEnv("thr_b", bb.path, 4113)],
        ["pick-term", {}],
      ]) {
        const c = await session([], CLAUDE_INIT, env);
        const stood = await c.stand({ realm: REALM, karta: 931, name });
        assert.ok(stood.result && !stood.result.isError, `${name} stands`);
      }
      const places = await inHome(dir, () => listBridgePlaces(process.execPath, BRIDGE));
      assert.deepEqual(Object.fromEntries(places.map((p) => [p.name, p.bbThread])), {
        "pick-a": "thr_a",
        "pick-b": "thr_b",
        "pick-term": null,
      });
      const pick = (threadId) =>
        pickSeat(places, { threadId, threadPath: places[0].cwd }, () => undefined);
      assert.equal(pick("thr_a").name, "pick-a");
      assert.equal(pick("thr_b").name, "pick-b");
      assert.equal(pick("thr_none").code, "standing_ambiguous");
    });
  } finally {
    removeDir(box);
  }
});

// Holds on the released bridge too (ISKRON_BRIDGE_PATH=<committed v8.38.1 iskron.mjs>): there
// status says nothing about launches and the plugin goes by the launch's seat name.
test("the plugin refuses to attach an orchestrator launch's seat, on this bridge and an older one", async () => {
  await plainAndLaunch(({ plain, launch }) => {
    assert.equal(refuseAttach(plain.standingKey, plain), null);
    assert.equal(refuseAttach(launch.standingKey, launch)?.code, "orchestra_run");
  });
});
