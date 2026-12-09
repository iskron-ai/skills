// The probe kit's teardown kills only by pair (graph @nks/nks-dev, #12752): a process that merely
// names the probe's dir in its command line, or whose pid a stale daemon lock names though it was
// born after that lock was taken, is no process of the probe — it lives through the teardown.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { leadingDsh } from "./dsh-kit.mjs";
import { alive, settle } from "./headless-proc-kit.mjs";
import { lockedDaemon } from "./teardown-kit.mjs";

test("teardown: a bystander naming the dir, and a stale lock naming it, are never killed", async (t) => {
  let bystander;
  await t.test("the probe", async (t2) => {
    const o = await leadingDsh(t2);
    const daemon = lockedDaemon(o.dir);
    assert.ok(daemon && alive(daemon.pid), "the live daemon's own lock reads as its pair");
    const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", o.dir], {
      stdio: "ignore",
    });
    await new Promise((done) => p.once("spawn", done));
    bystander = p.pid;
    t.after(() => p.kill("SIGKILL"));
    await settle(1_100); // born a clear second after the lock below was "taken"
    writeFileSync(
      join(o.dir, "run", "daemon.lock"),
      JSON.stringify({ pid: p.pid, token: "stale", started_at: Date.now() - 300_000 }),
    );
  });
  await settle();
  assert.equal(alive(bystander), true, "the teardown killed a process that is not the probe's");
});
