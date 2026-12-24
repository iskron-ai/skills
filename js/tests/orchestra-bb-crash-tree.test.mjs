// The tree of a bb run whose thread was cut, not ended (graph @nks/nks-dev, node #14888): the
// runtime the restart left alive still works in the run's worktree, so the cleanup waits for its
// live session — the row's seat or thread — and removes the tree only after that session is gone.
import "./built.mjs";

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { setSeatHolders } from "../bridge/orchestra-holders.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { prepareTree } from "../bridge/orchestra-tree.ts";
import { cleanupTree } from "../bridge/orchestra-tree-clean.ts";
import { fixture, stopped } from "./tree-fixture.mjs";

/** An ended bb row whose thread was cut: its runtime may still be alive elsewhere. */
async function cutRow(t) {
  const f = fixture(t);
  assert.equal(await prepareTree(f.auth, f.runs, "own", f.source), null);
  stopped(f);
  f.row.standing_id = "seat";
  f.row.bb = {
    thread: "thread",
    bin: "/usr/bin/false",
    dispatched_at: "2020-01-01T00:00:00Z",
    final: "interrupted",
    exit: "interrupted",
  };
  writeRuns(f.auth, f.runs);
  return f;
}

test("bb crash tree: a live session of the run holds the tree; its end frees it", async (t) => {
  const f = await cutRow(t);
  const holder = { pid: 123, seats: ["agent.run-1"], ids: ["seat"], thread: "thread" };
  setSeatHolders(() => [holder]);
  t.after(() => setSeatHolders(() => []));
  assert.equal(await cleanupTree(f.auth, f.runs, "own"), "tree_seat_live");
  assert.equal(f.row.tree.state, "ready", "deferred, not retained");
  assert.equal(existsSync(f.row.worktree), true);
  // The session's end — the same daemon no longer lists it — frees the tree.
  setSeatHolders(() => []);
  assert.equal(await cleanupTree(f.auth, f.runs, "own"), null);
  assert.equal(f.row.tree.state, "removed");
  assert.equal(existsSync(f.row.worktree), false);
});

test("bb crash tree: a session of another seat or thread holds nothing here", async (t) => {
  const f = await cutRow(t);
  setSeatHolders(() => [
    { pid: 1, seats: ["other"], ids: ["other-seat"], thread: "other-thread" },
    { pid: 2, seats: ["agent.run-1.sub-1"], ids: [null], thread: null },
  ]);
  t.after(() => setSeatHolders(() => []));
  assert.equal(await cleanupTree(f.auth, f.runs, "own"), null);
  assert.equal(f.row.tree.state, "removed");
});
