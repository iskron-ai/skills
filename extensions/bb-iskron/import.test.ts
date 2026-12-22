import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { formerBase, importFormer } from "./import.ts";
import { STORE_MIGRATIONS, wakeStore } from "./store.ts";

const BINDINGS = `CREATE TABLE bindings (
  standing_key TEXT PRIMARY KEY, thread_id TEXT NOT NULL,
  realm TEXT NOT NULL DEFAULT '', karta TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL,
  last_wake_at_ms INTEGER, wake_count INTEGER NOT NULL DEFAULT 0, last_error TEXT)`;

/** Two plugin bases as BB lays them out: <dataDir>/plugins/<id>/data.db. */
function bases(): { base: (id: string, upTo?: number) => DatabaseSync; own: string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "bb-iskron-import-"));
  const file = (id: string) => join(dir, "plugins", id, "data.db");
  const opened: DatabaseSync[] = [];
  return {
    own: file("iskron"),
    base: (id, upTo = STORE_MIGRATIONS.length) => {
      mkdirSync(join(dir, "plugins", id), { recursive: true });
      const db = new DatabaseSync(file(id));
      db.exec("PRAGMA journal_mode = WAL");
      for (const sql of [BINDINGS, ...STORE_MIGRATIONS.slice(0, upTo)]) db.exec(sql);
      opened.push(db);
      return db;
    },
    done: () => {
      for (const db of opened) db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const bind = (db: DatabaseSync, key: string, thread: string): void =>
  void db
    .prepare("INSERT INTO bindings (standing_key, thread_id, created_at_ms, updated_at_ms) VALUES (?, ?, 1, 1)")
    .run(key, thread);
const seat = (key: string, threadId: string) => ({ standingKey: key, threadId, realm: "", karta: "", name: "" });

test("the renamed plugin takes the former one's seats, hand detaches and kept frames, once", () => {
  const b = bases();
  try {
    const former = b.base("iskron-wakeup");
    bind(former, "a", "thr_a");
    const old = wakeStore(former);
    old.outbox.hold(seat("a", "thr_a"), "first");
    old.outbox.hold(seat("a", "thr_a"), "second");
    old.detach("gone");

    const db = b.base("iskron");
    assert.deepEqual(importFormer(db, formerBase(b.own)), {
      bindings: 1,
      detached: 1,
      threads: ["thr_a"],
      frames: 2,
    });
    const store = wakeStore(db);
    const kept = store.outbox.pending(seat("a", "thr_a"));
    assert.deepEqual(kept.map((p) => p.payload), ["first", "second"]);
    assert.deepEqual([...store.detachedKeys()], ["gone"]);
    assert.equal(old.outbox.pending(seat("a", "thr_a")).length, 2, "the former base is only read");

    // Delivered, detached and attached anew here: a restart brings nothing of it back.
    for (const p of kept) store.outbox.release(p.id);
    db.prepare("DELETE FROM bindings").run();
    store.undetach("gone");
    old.outbox.hold(seat("a", "thr_a"), "kept by the former one later");
    const again = importFormer(db, formerBase(b.own));
    assert.deepEqual([again?.bindings, again?.detached, again?.frames], [0, 0, 1]);
    assert.deepEqual(store.outbox.pending(seat("a", "thr_a")).map((p) => p.payload), [
      "kept by the former one later",
    ]);
  } finally {
    b.done();
  }
});

test("a seat already attached here keeps its thread and is not marked detached", () => {
  const b = bases();
  try {
    const former = b.base("iskron-wakeup");
    bind(former, "a", "thr_old");
    wakeStore(former).detach("b");
    const db = b.base("iskron");
    bind(db, "a", "thr_new");
    bind(db, "b", "thr_b");
    importFormer(db, formerBase(b.own));
    assert.deepEqual(
      db.prepare("SELECT thread_id FROM bindings ORDER BY standing_key").all().map((r) => r.thread_id),
      ["thr_new", "thr_b"],
    );
    assert.deepEqual([...wakeStore(db).detachedKeys()], []);
  } finally {
    b.done();
  }
});

test("frames of a former base that names no thread stay unclaimed; no former base is no import", () => {
  const b = bases();
  try {
    const db = b.base("iskron");
    assert.equal(importFormer(db, formerBase(b.own)), null);
    b.base("iskron-wakeup", 2)
      .prepare("INSERT INTO pending_wakes (standing_key, payload, created_at_ms) VALUES ('a', 'whose?', 1)")
      .run();
    assert.equal(importFormer(db, formerBase(b.own))?.frames, 1);
    assert.deepEqual(wakeStore(db).unclaimed().map((u) => [u.standing_key, u.frames]), [["a", 1]]);
  } finally {
    b.done();
  }
});
