// A stop order on a headless run's own seat that nobody carried out goes the daemon's force-stop
// path (graph @nks/nks-dev, #7522, #12904; LAB, Claude Code after a wake: the order expired, the row
// stuck at stopping / stop_ordered_elsewhere, the tree lived 15 minutes with no signal). The
// observer's passes take the tree by pairs, SIGTERM it, SIGKILL what survives past the grace, and
// confirm the stop once every captured pair is gone.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { alive, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "1";
const { observeExec } = await import("../bridge/exec-exit.ts");
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");

test("unserved: an expired order on the run's own seat — the daemon stops the tree itself", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-unserved-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mark = `orchestra-${randomUUID()}`;
  const p = await harness(t, ["-p", "--name", mark], { stubborn: true });
  proc.exits.clear();
  writeRuns(dir, {
    k: {
      realm: "r5",
      room: "room",
      invite: 1,
      at: "start",
      harness: "pi",
      state: "stopping",
      standing_id: "seat-run",
      order_id: "o-1",
      stop_outcome: "expired",
      why: "stop_ordered_elsewhere",
      dsh: { pid: p.root, born: p.born, events: join(dir, "events"), mark },
    },
  });
  const pass = () => observeExec(dir, "", null, [], () => []);
  await pass();
  let d = readRuns(dir).k.dsh;
  assert.equal(d.signalled?.why, "order_expired", JSON.stringify(d));
  await settle();
  assert.equal(alive(p.root), false, "the harness got the stop");
  for (let i = 0; i < 5 && !d.terminated; i++) {
    await pass();
    await settle(200);
    d = readRuns(dir).k.dsh;
  }
  assert.equal(alive(p.child), false, "the survivor got SIGKILL past the grace");
  assert.equal(d.terminated, "order_expired", JSON.stringify(d));
});
