// Reproducible caches go; work, case-mismatched tracked files, and ignored user dirs stay (#11189).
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
  evicted(f);
  command(f.tree, "switch", "-q", "--detach");
  await cleanupEndedTrees(f.auth, readRuns(f.auth), T0 + 2 * RECHECK_MS);
  assert.equal(readRuns(f.auth).own.tree.state, "removed");
  assert.equal(existsSync(f.tree), false);
});

test("safety guards preserve tracked, case-mismatched, staged-removed, ignored-parent and symlink paths", async (t) => {
  await t.test(
    "staged git rm --cached inside ignored dist survives via status guard",
    async (t) => {
      const f = await setup(t, "dist/\n", true);
      command(f.tree, "rm", "-q", "--cached", "dist/app.js");
      assert.equal((await cleanup(f)).why, "tree_dirty_retained");
      assert.equal(readFileSync(join(f.tree, "dist/app.js"), "utf8"), "keep\n");
    },
  );
  await t.test("case-mismatched tracked Dist/app.js over lowercase dist/ survives", async (t) => {
    const f = await setup(t, "dist/\n");
    command(f.source, "switch", "-qc", "feat");
    put(f.source, "Dist/app.js");
    command(f.source, "add", "-f", "Dist/app.js");
    command(f.source, ...ID, "commit", "-qm", "tracked-upper");
    command(f.source, "switch", "-q", "main");
    put(f.tree, "dist/cache.js");
    command(f.tree, "switch", "-q", "feat");
    assert.notEqual((await cleanup(f)).state, "removed");
    assert.equal(readFileSync(join(f.tree, "Dist/app.js"), "utf8"), "keep\n");
  });
  await t.test("cache-named subdir inside ignored depth-1 user dir survives", async (t) => {
    const f = await setup(t, "backups/\n");
    put(f.tree, "backups/target/dump.sql");
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.equal(readFileSync(join(f.tree, "backups/target/dump.sql"), "utf8"), "keep\n");
  });
  await t.test("unignored target, symlink target and depth-3 cache survive", async (t) => {
    const f = await setup(t, "local.env\n.next/\n");
    put(f.tree, "target/untracked.rs");
    put(f.tree, "apps/web/.next/cache");
    const outside = join(f.root, "outside");
    put(outside, "precious.txt");
    symlinkSync(outside, join(f.tree, "node_modules"));
    assert.equal((await cleanup(f)).why, "tree_dirty_retained");
    assert.equal(readFileSync(join(f.tree, "target/untracked.rs"), "utf8"), "keep\n");
    assert.equal(readFileSync(join(f.tree, "apps/web/.next/cache"), "utf8"), "keep\n");
    assert.ok(lstatSync(join(f.tree, "node_modules")).isSymbolicLink());
    assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "keep\n");
  });
  await t.test(
    "nested git repository inside ignored dist or depth-1 vendor survives, and check-ignore error fails closed",
    async (t) => {
      const f = await setup(t, "dist/\n");
      const nested = join(f.tree, "dist");
      mkdirSync(nested, { recursive: true });
      command(nested, "init", "-q");
      put(nested, "gh-pages.html");
      const vendor = join(f.tree, "vendor");
      mkdirSync(vendor, { recursive: true });
      command(vendor, "init", "-q");
      put(vendor, "dist/bundle.js");
      assert.equal((await cleanup(f)).why, "tree_dirty_retained");
      assert.equal(readFileSync(join(nested, "gh-pages.html"), "utf8"), "keep\n");
      assert.equal(readFileSync(join(vendor, "dist/bundle.js"), "utf8"), "keep\n");

      const fErr = await setup(t, "dist/\n");
      put(fErr.tree, "packages/dist/out.js");
      const { evictReproducibleBuildCaches } = await import("../bridge/orchestra-tree-caches.ts");
      await evictReproducibleBuildCaches(
        { path: fErr.tree, kind: "worktree" },
        () => true,
        async (_cwd, args) =>
          args[0] === "check-ignore" && args[3] === "packages"
            ? { code: 128, out: "", err: "git error" }
            : { code: 0, out: "", err: "" },
      );
      assert.equal(readFileSync(join(fErr.tree, "packages/dist/out.js"), "utf8"), "keep\n");
    },
  );
});
