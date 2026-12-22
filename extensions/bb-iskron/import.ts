import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SqlDb } from "./store.ts";

/** This plugin's id before 8.39.0: BB keeps another id's data apart and `bb plugin remove` deletes it. */
const FORMER_ID = "iskron-wakeup";

/** The former plugin's database beside this one's (<dataDir>/plugins/<id>/data.db). */
export const formerBase = (ownFile: string): string =>
  join(dirname(dirname(ownFile)), FORMER_ID, "data.db");

export interface Imported {
  bindings: number;
  detached: number;
  /** Threads that got kept frames; '' — frames of an older base that name no thread. */
  threads: string[];
  frames: number;
}

/**
 * Copies the former plugin's state (graph @nks/nks-dev, #14504): its kept frames are already marked
 * delivered at the bridge's door, so nobody else can bring them back. The former base is only read.
 * Seats and hand detaches come once; frames each time, past the last one taken — the former plugin
 * may still have been running. No former base — null.
 */
export function importFormer(db: SqlDb, file: string): Imported | null {
  if (!existsSync(file)) return null;
  db.prepare("ATTACH DATABASE ? AS former").run(file);
  try {
    const columns = (table: string): string[] =>
      (db.prepare(`PRAGMA former.table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);
    const seats = columns("bindings").length > 0;
    const hands = columns("detached").length > 0;
    const wakes = columns("pending_wakes");
    const count = (sql: string): number => (db.prepare(sql).all() as Array<{ n: number }>)[0].n;

    db.prepare("BEGIN IMMEDIATE").run();
    try {
      const [seen] = db.prepare("SELECT last_wake_id FROM imports WHERE source = ?").all(FORMER_ID) as Array<{
        last_wake_id: number;
      }>;
      const done: Imported = { bindings: 0, detached: 0, threads: [], frames: 0 };
      if (!seen) {
        if (seats) {
          const before = count("SELECT COUNT(*) AS n FROM main.bindings");
          const cols =
            "standing_key, thread_id, realm, karta, name, created_at_ms, updated_at_ms, last_wake_at_ms, wake_count";
          db.prepare(`INSERT OR IGNORE INTO main.bindings (${cols}) SELECT ${cols} FROM former.bindings`).run();
          done.bindings = count("SELECT COUNT(*) AS n FROM main.bindings") - before;
        }
        if (hands) {
          const before = count("SELECT COUNT(*) AS n FROM main.detached");
          db.prepare(
            `INSERT OR IGNORE INTO main.detached (standing_key, detached_at_ms)
             SELECT standing_key, detached_at_ms FROM former.detached
             WHERE standing_key NOT IN (SELECT standing_key FROM main.bindings)`,
          ).run();
          done.detached = count("SELECT COUNT(*) AS n FROM main.detached") - before;
        }
      }
      let last = seen?.last_wake_id ?? 0;
      if (wakes.length) {
        const thread = wakes.includes("thread_id") ? "thread_id" : "''";
        const rows = db
          .prepare(
            `SELECT id, standing_key, ${thread} AS thread_id, payload, created_at_ms
             FROM former.pending_wakes WHERE id > ? ORDER BY id`,
          )
          .all(last) as Array<{
          id: number;
          standing_key: string;
          thread_id: string;
          payload: string;
          created_at_ms: number;
        }>;
        const put = db.prepare(
          "INSERT INTO main.pending_wakes (standing_key, thread_id, payload, created_at_ms) VALUES (?, ?, ?, ?)",
        );
        for (const r of rows) {
          put.run(r.standing_key, r.thread_id, r.payload, r.created_at_ms);
          last = r.id;
        }
        done.frames = rows.length;
        done.threads = [...new Set(rows.map((r) => r.thread_id))];
      }
      if (!seen || last !== seen.last_wake_id)
        db.prepare(
          `INSERT INTO imports (source, last_wake_id) VALUES (?, ?)
           ON CONFLICT(source) DO UPDATE SET last_wake_id = excluded.last_wake_id`,
        ).run(FORMER_ID, last);
      db.prepare("COMMIT").run();
      return done;
    } catch (err) {
      db.prepare("ROLLBACK").run();
      throw err;
    }
  } finally {
    db.prepare("DETACH DATABASE former").run();
  }
}
