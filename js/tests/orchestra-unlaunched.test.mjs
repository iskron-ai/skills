// A taken call never comes back through the queue; an unstarted launch is led by its row.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { invite as dshInvite, leadingDsh } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";
import { GOOD, invite, leading, REALM, ROOM } from "./orchestra-raise-kit.mjs";

test("unlaunched: unseen Orca tree three times refuses the taken call once", async (t) => {
  const hide = join(mkdtempSync(join(tmpdir(), "iskron-unseen-")), "hide");
  writeFileSync(hide, "");
  t.after(() => rmSync(dirname(hide), { recursive: true, force: true }));
  const o = await leading(t, {
    env: { FAKE_ORCA_TREE_HIDE: hide, ISKRON_ORCA_TREE_WAIT_MS: "500" },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([]);
  o.fake.state.refuseAnswer = { status: 201 };
  await o.step();
  await o.step();
  const row = o.runs()[`${REALM}|${ROOM}|9`];
  assert.equal(row.state, "refused");
  assert.equal(row.why, "orca_tree_unseen");
  assert.equal(row.case_refused, "orca_tree_unseen");
  assert.equal(existsSync(row.worktree), false);
  assert.deepEqual(
    o.fake.state.refuses.map((r) => r.body.reason),
    ["orca_tree_unseen"],
  );
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  assert.equal(o.launches().length, 0);
});

for (const harness of ["dsh", "pi"])
  test(`unlaunched: ${harness} disappears after take and is retried then refused`, async (t) => {
    const box = mkdtempSync(join(tmpdir(), "iskron-unstarted-"));
    t.after(() => rmSync(box, { recursive: true, force: true }));
    const named = join(box, "dsh");
    writeFileSync(named, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const o =
      harness === "dsh"
        ? await leadingDsh(t, { offer: { bin: named } })
        : await leadingHeadless(t, "pi");
    const bin = harness === "dsh" ? named : o.bin;
    o.fake.state.onTake = () => rmSync(bin, { force: true });
    await o.queue([harness === "dsh" ? dshInvite(1) : headlessInvite("pi", 1)]);
    await o.step();
    assert.equal(o.run(1).state, "preparing");
    assert.equal(o.run(1).relaunch.fails, 1);
    await o.queue([]);
    o.fake.state.refuseAnswer = { status: 201 };
    await o.step();
    assert.equal(o.run(1).relaunch.fails, 2);
    await o.step();
    const row = o.run(1);
    assert.equal(row.state, "refused");
    assert.equal(row.why, `${harness}_missing`);
    assert.equal(row.case_refused, `${harness}_missing`);
    assert.equal(existsSync(row.worktree), false);
    assert.deepEqual(
      o.fake.state.refuses.map((r) => r.body.reason),
      [`${harness}_missing`],
    );
    await o.step();
    assert.equal(o.fake.state.refuses.length, 1);
  });
