// One writer of the flat set on the machine (#14570, @nks/nks-dev): a lock file with the pid and
// the time beside the record; a dead owner's lock is carried away by the next run. Nothing slow
// happens under it — downloads are over before it is taken — so a live owner is waited for.
import { lstatSync, mkdirSync, rmdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";

import { takeFileLock } from "../shared/seam-entrance.ts";
import { skillLedgerPath } from "../shared/skillledger.ts";

const STALE_MS = 5 * 60_000;
const WAIT_MS = 20_000;
/** Bridges before this one ran a third-party installer behind this gate, for at most 40 s. */
const EARLIER_GATE = ".skill-catchup.lock";
const EARLIER_GATE_MS = 120_000;

export const skillWriterLock = (): string => `${skillLedgerPath()}.lock`;

export async function asWriter<T>(root: string, fn: () => T): Promise<T> {
  mkdirSync(dirname(skillWriterLock()), { recursive: true, mode: 0o700 });
  const until = Date.now() + WAIT_MS;
  for (;;) {
    const lock = takeFileLock(skillWriterLock(), STALE_MS);
    if (lock.held) {
      try {
        passEarlierGate(root);
        return fn();
      } finally {
        lock.release();
      }
    }
    if (lock.fault) throw new Error(lock.fault);
    if (Date.now() > until) throw new Error(`writer_busy: pid ${lock.holder?.pid ?? "?"}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** An earlier bridge's gate: a fresh one is a live installer, an old one was left for good. */
function passEarlierGate(root: string): void {
  const gate = join(dirname(root), EARLIER_GATE);
  const stat = lstatSync(gate, { throwIfNoEntry: false });
  if (!stat) return;
  if (Date.now() - stat.mtimeMs < EARLIER_GATE_MS) throw new Error(`writer_busy: ${gate}`);
  try {
    rmdirSync(gate);
  } catch {
    /* not that gate: it is nobody's lock now */
  }
}

/** Every standing component of root below the home is a real directory; a link is refused. */
export function realPlace(root: string): void {
  let at = homedir();
  for (const part of root.slice(at.length + 1).split(sep)) {
    at = join(at, part);
    const stat = lstatSync(at, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isDirectory()) throw new Error(`destination_not_a_directory: ${at}`);
  }
}
