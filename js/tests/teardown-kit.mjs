// Teardown of a probe's processes before its temp dir goes: every process the probe started —
// the daemon, the harness stand-ins, their bridge children and tool commands, a daemon a bridge
// raised on its own — is put down and awaited, so nothing writes into the dir while it is removed
// (CI on Linux: ENOTEMPTY rmdir run/, a live bridge still writing). A process is killed only by
// its pair (pid, birth) as the probe recorded it, or as the raised daemon's own lock tells it —
// never by a pid alone, never by a substring of its command line. Removal retries only as a
// second line, never in place of the wait.
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

/** The birth of a pid as ps tells it; null — no such process (or no answer). */
export function bornOf(pid) {
  try {
    return (
      execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8" }).trim() || null
    );
  } catch {
    return null;
  }
}

/** The daemon that holds the dir's lock now, as a pair: the lock names its pid and when it took
 * the lock, and the process on that pid counts only when it was born just before then (a daemon
 * takes its lock within a minute of its start) — a stale lock's pid since reused is no one's.
 * null — no lock, or no such pair.
 * An approximation, not a recorded pair: the lock holds no birth, only the moment of taking it, so
 * the window stands in for one — a process born on the same pid within that minute before the
 * lock's moment would pass. The kit's own daemon is killed by its handle; this path takes only a
 * daemon a bridge raised itself, which records nothing the probe could read. */
export function lockedDaemon(dir) {
  let lock;
  try {
    lock = JSON.parse(readFileSync(join(dir, "run", "daemon.lock"), "utf8"));
  } catch {
    return null;
  }
  const born = Number.isSafeInteger(lock?.pid) ? bornOf(lock.pid) : null;
  const at = born ? Date.parse(born) : NaN;
  const took = Number(lock?.started_at);
  if (!born || Number.isNaN(at) || !(at <= took + 1_000 && took - at < 60_000)) return null;
  return { pid: lock.pid, born };
}

/** SIGKILL to each process {pid, born} still born so — an entry without its birth is no pair and
 * is never killed — then wait until none of them lives as that pair, at most `ms`. The pairs
 * still alive come back. */
export async function killAndWait(procs, ms = 10_000) {
  const mine = [];
  for (const { pid, born } of procs) {
    if (!born || !Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) continue;
    if (mine.some((p) => p.pid === pid) || bornOf(pid) !== born) continue;
    mine.push({ pid, born });
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* gone */
    }
  }
  const living = (p) => bornOf(p.pid) === p.born;
  for (const end = Date.now() + ms; mine.some(living) && Date.now() < end;)
    await new Promise((d) => setTimeout(d, 50));
  return mine.filter(living);
}

/** The pairs a stand-in recorded, one JSON line each, in `file` ([] — none yet). */
export function procsIn(file) {
  try {
    return readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/** Every pair `list` names put down and awaited, in rounds until one finds nothing new — what a
 * dying stand-in started meanwhile is caught by the next round. */
export async function putDownLogged(list, rounds = 5) {
  for (let i = 0, seen = -1; i < rounds; i++) {
    const now = list();
    if (now.length === seen) return;
    seen = now.length;
    await killAndWait(now);
    await new Promise((d) => setTimeout(d, 100));
  }
}

/** A daemon a bridge raised on the dir, put down by the pair its own lock gives, until none. */
export async function putDownRaised(dir) {
  for (let raised = lockedDaemon(dir), i = 0; raised && i < 3; raised = lockedDaemon(dir), i++)
    await killAndWait([raised]);
}

/** The dir removed once nothing writes into it; retries only for a straggling fs. */
export const removeDir = (dir) =>
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
