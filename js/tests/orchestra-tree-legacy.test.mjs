// The tree an earlier build laid for its launch (graph @nks/nks-dev, nodes #15408, #15497, #7517):
// named by a random uuid, where this build names `op_…`. Once the row is proven and has ended, its
// clean tree goes by the same proofs as any other; what holds work, stands elsewhere or belongs to
// a row without a public address stays. Real local Git in a directory of the probe's own.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { runKey, writeRuns } from "../bridge/orchestra-runs.ts";
import { inspectTree, readyTree } from "../bridge/orchestra-tree-check.ts";
import { cleanupEndedTrees, cleanupTree } from "../bridge/orchestra-tree-clean.ts";
import { command, fixture, stopped } from "./tree-fixture.mjs";

const identified = (path) =>
  command(
    path,
    "-c",
    "user.name=probe",
    "-c",
    "user.email=p@example.invalid",
    "commit",
    "-am",
    "x",
  );

/** The tree as v8.49.0 laid it, under the row's address; `folder` — its name, the operation's. */
async function laid(t, { folder, realm = "r5", room = "42" } = {}) {
  const f = fixture(t);
  const operation = randomUUID();
  const path = join(f.source, ".worktrees", folder ?? `orchestra-${operation}`);
  mkdirSync(join(f.source, ".worktrees"), { recursive: true });
  command(f.source, "worktree", "add", "--lock", "--detach", path, f.base);
  const commonDir = realpathSync.native(join(f.source, ".git"));
  const tree = { operation, source: f.source, path, commonDir, baseOID: f.base, state: "ready" };
  Object.assign(f.row, { realm, room, worktree: path, tree: { ...tree, realm, room, invite: 1 } });
  f.row.tree.identity = await inspectTree(f.row.tree);
  writeRuns(f.auth, f.runs);
  return f;
}

test("former tree: clean, of a proven ended launch — it goes", async (t) => {
  const f = await laid(t);
  stopped(f);
  assert.equal(await cleanupTree(f.auth, f.runs, "own"), null, f.row.tree.why);
  assert.equal(f.row.tree.state, "removed");
  assert.equal(existsSync(f.row.tree.path), false);
});

for (const [what, why, touch] of [
  [
    "an uncommitted change",
    "tree_dirty_retained",
    (p) => writeFileSync(join(p, "AGENTS.md"), "mine"),
  ],
  [
    "an ignored file kept nowhere else",
    "tree_dirty_retained",
    (p) => writeFileSync(join(p, "ignored"), "mine"),
  ],
  [
    "a commit no trunk has",
    "tree_commits_retained",
    (p) => (writeFileSync(join(p, "AGENTS.md"), "mine"), identified(p)),
  ],
])
  test(`former tree: ${what} keeps it`, async (t) => {
    const f = await laid(t);
    touch(f.row.tree.path);
    stopped(f);
    assert.equal(await cleanupTree(f.auth, f.runs, "own"), why);
    assert.equal(f.row.tree.state, "retained");
    assert.equal(existsSync(f.row.tree.path), true);
  });

test("former tree: a folder that is not its operation's, or an operation of no known form, stays", async (t) => {
  for (const [folder, over] of [
    [`orchestra-${randomUUID()}`, {}],
    ["mine", { operation: "mine" }],
    ["orchestra-mine", { operation: "mine" }],
  ]) {
    const f = await laid(t, { folder });
    Object.assign(f.row.tree, over);
    stopped(f);
    assert.equal(await cleanupTree(f.auth, f.runs, "own"), "tree_identity_unverified", folder);
    assert.equal(existsSync(f.row.tree.path), true);
  }
});

test("former tree: the ended row whose address is not proven is left as it lies", async (t) => {
  const f = await laid(t, { realm: "@nks/nks-dev", room: randomUUID() });
  stopped(f);
  const before = structuredClone(f.row);
  await cleanupEndedTrees(f.auth, f.runs);
  assert.notEqual(await cleanupTree(f.auth, f.runs, "own"), null);
  assert.equal(existsSync(f.row.tree.path), true);
  assert.deepEqual(f.row, before);
});

test("former tree: a taken call that never began is launched in it", async (t) => {
  const f = await laid(t);
  const key = runKey("r5", "42", 1);
  const runs = { [key]: f.row };
  writeRuns(f.auth, runs);
  assert.equal(await readyTree(f.auth, key, f.row, f.source), true);
});
