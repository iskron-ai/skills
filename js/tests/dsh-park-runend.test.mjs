// The end of an orchestrator's own dsh session parks its seat (graph @nks/nks-dev, #13573, #7493
// v9): when the park cannot take the seat after all — its holder or its id gone between the check
// and the park — the seat falls to the ordinary death window, never to nobody (PR #1096 review:
// runend.ts set mortal=false on the check alone, and a failed park left the seat unheld and
// unclosed). The race is laid by a seat id that is there for the check and gone for the park.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const ROOM = "725414c2-7078-4dfa-a5b9-140adb3b3422";
const SEAT = "11111111-1111-4111-8111-111111111111";
const REALM = "@nks/test";

test("dsh park: a park that fails after the check leaves the seat to the death window", async (t) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-park-runend-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  process.env.ISKRON_SPAWNED_FOR = JSON.stringify({ invite: 7, room: ROOM });
  const { readArgs, setConfig } = await import("../bridge/config.ts");
  setConfig(readArgs(["http://127.0.0.1:9/mcp", "--auth-dir", dir, "--no-browser"]));
  const { writeRuns } = await import("../bridge/orchestra-runs.ts");
  const { H } = await import("../bridge/holdstate.ts");
  const { state } = await import("../bridge/transport.ts");
  const { closeRun, deathPending } = await import("../bridge/runend.ts");
  writeRuns(dir, {
    k: {
      realm: REALM,
      room: ROOM,
      invite: 7,
      karta: 931,
      harness: "dsh",
      state: "raised",
      at: "2026-12-20T00:00:00Z",
      dsh: { pid: 1, events: "/e" },
    },
  });
  state.standing = { realm: REALM, karta: 931, name: "probe" };
  let reads = 0;
  const door = {
    // The seat's id: present for the check, gone by the park (the race the review named).
    get standingId() {
      return reads++ === 0 ? SEAT : null;
    },
    close() {},
    flushBatches() {},
    dropBatches() {},
    broadcast() {},
    ring: [],
  };
  Object.assign(H, {
    currentKey: "probe--931--_nks_test",
    currentUrl: "ws://127.0.0.1:9/channel/ws/probe-token",
    door,
    holder: {
      alive: true,
      heardAt: 0,
      close() {},
      handOff() {
        throw new Error("not parked");
      },
      send: () => false,
    },
  });
  await closeRun("probe end", false);
  assert.ok(reads >= 2, `the park was attempted after the check (reads ${reads})`);
  assert.equal(deathPending(), true, "the unparked seat falls to the death window");
});
