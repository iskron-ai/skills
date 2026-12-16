// Reproducible caches go; work and paths outside the depth bound stay (#11189). Real Git.
import "./built.mjs";

import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { cleanupEndedTrees, cleanupTree } from "../bridge/orchestra-tree-clean.ts";
import { command, fixture, stopped } from "./tree-fixture.mjs";

const ID = ["-c", "user.name=probe", "-c", "user.email=probe@example.invalid"];
const T0 = Date.parse("2026-11-19T10:00:00Z"),
  RECHECK_MS = 10 * 60_000;
const put = (root, path, text = "keep\n") => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const commit = (root) => {
  command(root, "add", ".");
  command(root, ...ID, "commit", "-qm", "fixture");
};
async function setup(t, ignores = "target/\nnode_modules/\n.next/\nlocal.env\n", tracked = false) {
  const f = fixture(t);
  if (tracked) {
    put(f.source, "dist/app.js");
    commit(f.source);
  }
  // fixture ignores only .worktrees/ and ignored: commit additions before preparing the tree.
  put(f.source, ".gitignore", `.worktrees/\nignored\n${ignores}`);
  commit(f.source);
  command(f.source, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(await prepareTree(f.auth, f.runs, "own", f.source), null);
  stopped(f);
  return { ...f, tree: f.row.worktree };
}
const cleanup = async (f) => {
  await cleanupTree(f.auth, readRuns(f.auth), "own");
  return readRuns(f.auth).own.tree;
};
const caches = (f) => {
  put(f.tree, "target/debug/bin");
  put(f.tree, "apps/.next/cache");
};
const evicted = (f) => {
  assert.equal(existsSync(join(f.tree, "target")), false);
  assert.equal(existsSync(join(f.tree, "apps/.next")), false);
};

test("cache eviction removes an otherwise clean ended worktree", async (t) => {
  const f = await setup(t);
  put(f.tree, "target/debug/bin");
  put(f.tree, "js/node_modules/pkg/index.js");
  assert.equal((await cleanup(f)).state, "removed");
  assert.equal(existsSync(f.tree), false);
});

for (const why of ["tree_commits_retained", "tree_not_detached", "tree_dirty_retained"])
  test(`cache eviction preserves ${why}`, async (t) => {
    const f = await setup(t);
    if (why === "tree_commits_retained") {
      put(f.tree, "work.txt");
      commit(f.tree);
    }
    if (why === "tree_not_detached") command(f.tree, "switch", "-qc", "kept");
    if (why === "tree_dirty_retained") put(f.tree, "local.env");
    const head = command(f.tree, "rev-parse", "HEAD");
    caches(f);
    const result = await cleanup(f);
    assert.equal(result.state, "retained");
    assert.equal(result.why, why);
    assert.equal(command(f.tree, "rev-parse", "HEAD"), head);
    if (why === "tree_not_detached")
      assert.equal(command(f.tree, "branch", "--show-current"), "kept");
    if (why === "tree_dirty_retained")
      assert.equal(readFileSync(join(f.tree, "local.env"), "utf8"), "keep\n");
    evicted(f);
  });

test("a pre-retained branch is rechecked, then removed once detached", async (t) => {
  const f = await setup(t);
  command(f.tree, "switch", "-qc", "kept");
  Object.assign(f.row.tree, {
    state: "retained",
    why: "tree_not_detached",
    checked: new Date(T0).toISOString(),
  });
  writeRuns(f.auth, f.runs);
  caches(f);
  await cleanupEndedTrees(f.auth, readRuns(f.auth), T0 + RECHECK_MS - 1);
  assert.equal(existsSync(join(f.tree, "target/debug/bin")), true);
  await cleanupEndedTrees(f.auth, readRuns(f.auth), T0 + RECHECK_MS);
  assert.equal(readRuns(f.auth).own.tree.why, "tree_not_detached");
  assert.equal(command(f.tree, "branch", "--show-current"), "kept");
  evicted(f);
  command(f.tree, "switch", "-q", "--detach");
  await cleanupEndedTrees(f.auth, readRuns(f.auth), T0 + 2 * RECHECK_MS);
  assert.equal(readRuns(f.auth).own.tree.state, "removed");
  assert.equal(existsSync(f.tree), false);
  assert.ok(command(f.source, "rev-parse", "refs/heads/kept"));
});

test("tracked dist, unignored target, symlink targets and depth three stay", async (t) => {
  await t.test("tracked dist files survive", async (t) => {
    const f = await setup(t, "dist/\n", true);
    put(f.tree, "local.env");
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.equal(readFileSync(join(f.tree, "dist/app.js"), "utf8"), "keep\n");
    assert.equal(command(f.tree, "ls-files", "--", "dist/app.js"), "dist/app.js");
  });
  await t.test("unignored target survives", async (t) => {
    const f = await setup(t, "local.env\n");
    put(f.tree, "target/untracked.rs");
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.equal(readFileSync(join(f.tree, "target/untracked.rs"), "utf8"), "keep\n");
  });
  await t.test("symlink target is neither traversed nor unlinked", async (t) => {
    const f = await setup(t);
    const outside = join(f.root, "outside");
    put(outside, "precious.txt");
    symlinkSync(outside, join(f.tree, "target"));
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.ok(lstatSync(join(f.tree, "target")).isSymbolicLink());
    assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "keep\n");
  });
  await t.test("negated untracked file inside ignored target survives", async (t) => {
    const f = await setup(t, "target/*\n!target/keep.txt\n");
    put(f.tree, "target/keep.txt");
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.equal(readFileSync(join(f.tree, "target/keep.txt"), "utf8"), "keep\n");
  });
  await t.test("apps/web/.next exceeds the depth two bound", async (t) => {
    const f = await setup(t);
    caches(f);
    put(f.tree, "apps/web/.next/cache");
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    evicted(f);
    assert.equal(readFileSync(join(f.tree, "apps/web/.next/cache"), "utf8"), "keep\n");
  });
});
