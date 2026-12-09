// The leading kit's teardown leaves nothing of the probe (graph @nks/nks-dev, #12752; CI on
// 67b947dd: ENOTEMPTY rmdir iskron-or-… under orchestra-raise-tact's own timer): a tact's `orca`
// still running when the daemon is killed — here a launch held open — is put down by the pair it
// logged and awaited before the dir goes; afterwards no process names the dir, and the dir is gone.
// The command-line match below only looks; it never kills.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { GOOD, invite, leading } from "./orchestra-raise-kit.mjs";

const naming = (text) =>
  execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" })
    .split("\n")
    .filter((l) => l.includes(text) && !l.includes("ps -A"));

test("raise teardown: a tact's orca held open at the end is put down before the dir goes", async (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-hold-"));
  const hold = join(box, "hold");
  writeFileSync(hold, "");
  t.after(() => rmSync(box, { recursive: true, force: true })); // the hold goes last: a survivor
  let dir;
  await t.test("the probe", async (t2) => {
    const o = await leading(t2, { env: { ISKRON_ORCHESTRA_TACT_MS: "200", FAKE_ORCA_HOLD: hold } });
    dir = o.dir;
    await o.queue([invite(9, GOOD)]);
    const until = Date.now() + 15_000;
    while (!o.launches().length && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    assert.equal(o.launches().length, 1, "the timer's tact is held in its orca launch");
  });
  assert.deepEqual(naming(dir), [], "no process of the probe outlives its teardown");
  assert.equal(existsSync(dir), false, "the dir is gone");
});
