// One read-merge-write of the launch registry at a time across processes (graph @nks/nks-dev,
// node #14533): a daemon leaving for its successor and a full bridge past the daemon write it too.
// The lock is held for milliseconds. A dead holder's is taken over at once, a live one's after
// LOCK_STALE_MS — a stopped process must not keep every run from being recorded; so a holder asks
// `owned` right before its file replaces the registry, and one that lost the lock reads and merges
// anew. A lock the filesystem refuses does not hold the write either.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { type FileLock, takeFileLock } from "../shared/seam-entrance.ts";

const LOCK_STALE_MS = 5_000;
const LOCK_PAUSE = new Int32Array(new SharedArrayBuffer(4));

/** Thrown by a write whose lock went to another writer: nothing was replaced. */
export class LockLost extends Error {}

function take(path: string): FileLock {
  const until = Date.now() + 2 * LOCK_STALE_MS;
  for (;;) {
    const lock = takeFileLock(path, LOCK_STALE_MS);
    if (lock.held || lock.fault || Date.now() >= until) return lock;
    Atomics.wait(LOCK_PAUSE, 0, 0, 5);
  }
}

/** `act` reads and writes the registry; it runs again when its lock was lost before the write. */
export function locked<T>(registry: string, act: (owned: () => boolean) => T): T {
  mkdirSync(dirname(registry), { recursive: true, mode: 0o700 });
  for (;;) {
    const lock = take(`${registry}.lock`);
    try {
      return act(() => !lock.held || lock.owned());
    } catch (e) {
      if (!(e instanceof LockLost)) throw e;
    } finally {
      if (lock.held) lock.release();
    }
  }
}
