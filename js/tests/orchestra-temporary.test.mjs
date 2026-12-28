// No project checkout (#8576): exercise the shipped daemon with a stand-in harness.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { ORCHESTRA_WORKTREE_RE } from "../shared/orchestra-folder.ts";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite, leadingDsh, REALM } from "./dsh-kit.mjs";

async function retry(t) {
  const o = await bb(t);
  o.set({ spawn: "refuse" });
  await o.queue([{ ...invite(1, CALL), payload: {} }]);
  const first = await o.step();
  assert.match(first.out, /bb_spawn_failed_1, retry/, first.out);
  const path = o.run(1).worktree;
  assert.equal(dirname(path), realpathSync("/tmp"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  await o.queue([]);
  return { o, path };
}

test("temporary BB: retries keep the folder, final refusal removes it with scratch files", async (t) => {
  const { o, path } = await retry(t);
  assert.equal(statSync(path).mode & 0o777, 0o700);
  assert.ok(ORCHESTRA_WORKTREE_RE.test(`${path}/child`));
  assert.ok(!ORCHESTRA_WORKTREE_RE.test("/tmp/iskron-project/child"));
  assert.ok(readFileSync(`${path}/.iskron.yaml`, "utf8").includes(REALM));
  writeFileSync(`${path}/scratch`, "temporary");
  await o.step();
  await o.step();
  assert.equal(o.calls("project create").length, 1);
  await o.step(); // settle the last uncertain BB attempt against its thread list
  assert.equal(o.run(1).tree.state, "removed");
  assert.deepEqual(
    o.spawns().map((s) => [s.project, s.environment]),
    Array(3).fill(["proj_empty", path]),
  );
  assert.equal(existsSync(path), false);
});

test("temporary: a replacement at the same path cannot be admitted or removed", async (t) => {
  const { o, path } = await retry(t);
  renameSync(path, `${path}-old`);
  mkdirSync(path);
  t.after(() => rmSync(`${path}-old`, { recursive: true, force: true }));
  writeFileSync(`${path}/other`, "keep");
  await o.step();
  assert.equal(o.spawns().length, 1);
  assert.equal(readFileSync(`${path}/other`, "utf8"), "keep");
  assert.equal(o.run(1).tree.state, "retained");
});

test("temporary: absent holon and null repository each get a private folder until exit", async (t) => {
  const o = await leadingDsh(t, { env: { FAKE_DSH_MODE: "fail" }, mapped: false });
  const paths = new Set();
  for (const [n, payload] of [
    [11, {}],
    [12, { holon: { seq: 42, repository: null } }],
  ]) {
    await o.queue([{ ...invite(n), payload }]);
    const r = await o.step();
    assert.match(r.out, /dsh_exit_3/, r.out);
    await o.until(n, (row) => row.tree?.state === "removed");
    const path = o.run(n).worktree;
    assert.equal(dirname(path), realpathSync("/tmp"));
    assert.equal(existsSync(path), false);
    paths.add(path);
  }
  assert.equal(paths.size, 2);
  assert.equal(o.dshCalls().length, 2);
});
