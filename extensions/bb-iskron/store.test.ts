import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { STORE_MIGRATIONS, wakeStore } from "./store.ts";
import type { WatchBinding } from "./watcher.ts";

const seat = (name: string): WatchBinding => ({
  standingKey: `${name}--931--_nks_nks-dev`,
  threadId: `thr_${name}`,
  realm: "@nks/nks-dev",
  karta: "931",
  name,
});

/** A plugin database on disk, opened anew per life as BB does after a restart. */
function lives(): { open: (upTo?: number) => DatabaseSync; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-store-"));
  const file = join(dir, "plugin.db");
  const opened: DatabaseSync[] = [];
  return {
    open: (upTo = STORE_MIGRATIONS.length) => {
      const db = new DatabaseSync(file);
      // Each migration once per base, as bb.storage.migrate runs them.
      const { user_version: done } = db.prepare("PRAGMA user_version").get() as { user_version: number };
      for (const sql of STORE_MIGRATIONS.slice(done, upTo)) db.exec(sql);
      db.exec(`PRAGMA user_version = ${Math.min(upTo, STORE_MIGRATIONS.length)}`);
      opened.push(db);
      return db;
    },
    done: () => {
      for (const db of opened) db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("kept frames come back oldest first and leave once accepted", () => {
  const l = lives();
  try {
    const { outbox } = wakeStore(l.open());
    const a = outbox.hold(seat("a"), "first");
    outbox.hold(seat("b"), "other seat");
    outbox.hold(seat("a"), "second");
    assert.deepEqual(outbox.pending(seat("a")).map((p) => p.payload), ["first", "second"]);
    outbox.release(a);
    assert.deepEqual(outbox.pending(seat("a")).map((p) => p.payload), ["second"]);
  } finally {
    l.done();
  }
});

test("a hand detach drops the seat's kept frames and outlives a BB restart; attaching again clears it", () => {
  const l = lives();
  try {
    const first = wakeStore(l.open());
    first.outbox.hold(seat("a"), "for the old thread");
    first.outbox.hold(seat("b"), "stays");
    first.detach(seat("a").standingKey);
    assert.deepEqual(first.outbox.pending(seat("a")), [], "no old frame for a later thread");
    assert.equal(first.outbox.pending(seat("b")).length, 1);

    const restarted = wakeStore(l.open());
    assert.deepEqual([...restarted.detachedKeys()], [seat("a").standingKey]);
    restarted.undetach(seat("a").standingKey);
    assert.deepEqual([...wakeStore(l.open()).detachedKeys()], []);
  } finally {
    l.done();
  }
});

test("a seat let go drops the repeats kept for its thread, no other's, and is not remembered as detached by hand", () => {
  const l = lives();
  try {
    const store = wakeStore(l.open());
    store.outbox.hold(seat("a"), "taken by the harness already");
    store.outbox.hold(seat("a"), "this one too");
    store.outbox.hold(seat("b"), "stays");
    const elsewhere = { ...seat("a"), threadId: "thr_before" };
    store.outbox.hold(elsewhere, "printed for the thread before");
    assert.equal(store.dropRepeats(seat("a").standingKey, seat("a").threadId), 2);
    assert.deepEqual(store.outbox.pending(seat("a")), []);
    assert.equal(store.outbox.pending(elsewhere).length, 1);
    assert.equal(store.outbox.pending(seat("b")).length, 1);
    assert.deepEqual([...store.detachedKeys()], []);
  } finally {
    l.done();
  }
});

test("a rebound seat's kept frames stay with the thread they were printed for, across a restart and a late old watcher", () => {
  const l = lives();
  try {
    const old = seat("a");
    const moved = { ...old, threadId: "thr_new" };
    const first = wakeStore(l.open());
    first.outbox.hold(old, "for the old thread");
    assert.deepEqual(first.outbox.pending(moved), []);

    const restarted = wakeStore(l.open());
    restarted.outbox.hold(old, "printed late by the old watcher");
    restarted.outbox.hold(moved, "for the new thread");
    assert.deepEqual(restarted.outbox.pending(moved).map((p) => p.payload), ["for the new thread"]);
    assert.equal(restarted.outbox.pending(old).length, 2);

    restarted.dropThread(old.threadId);
    assert.deepEqual(restarted.outbox.pending(old), []);
    assert.equal(restarted.outbox.pending(moved).length, 1);
  } finally {
    l.done();
  }
});

test("a base from before threads were kept: its frames are neither lost nor sent to a guessed thread", () => {
  const l = lives();
  try {
    const keep = l
      .open(2)
      .prepare("INSERT INTO pending_wakes (standing_key, payload, created_at_ms) VALUES (?, ?, ?)");
    keep.run(seat("a").standingKey, "whose?", 200);
    const store = wakeStore(l.open());
    assert.deepEqual(store.outbox.pending(seat("a")), []);
    assert.deepEqual(
      store.unclaimed().map((u) => [u.standing_key, u.frames]),
      [[seat("a").standingKey, 1]],
    );
  } finally {
    l.done();
  }
});
