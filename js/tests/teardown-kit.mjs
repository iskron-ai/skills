// Teardown of a probe's processes before its temp dir goes: every process the probe started —
// the daemon, the harness stand-ins, their bridge children and tool commands, a daemon a bridge
// raised on its own — is put down and awaited, so nothing writes into the dir while it is removed
// (CI on Linux: ENOTEMPTY rmdir run/, a live bridge still writing). A process is named by its
// pair (pid, birth) where the birth is known: a pid reused since by another is never killed.
// Removal retries only as a second line, never in place of the wait.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";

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

const living = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Pids of the processes whose command line names `text` — a daemon raised with --auth-dir. */
export function pidsMentioning(text) {
  let out;
  try {
    out = execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" });
  } catch {
    return [];
  }
  return out
    .split("\n")
    .filter((l) => l.includes(text))
    .map((l) => Number(l.trim().split(/\s+/)[0]))
    .filter((pid) => Number.isSafeInteger(pid) && pid > 1 && pid !== process.pid);
}

/** SIGKILL to each process — {pid, born?}: with a birth, only while the pid still has it — then
 * wait until none of them lives (reaped), at most `ms`. The pids still alive come back. */
export async function killAndWait(procs, ms = 10_000) {
  const mine = [];
  for (const { pid, born } of procs) {
    if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) continue;
    if (mine.includes(pid) || (born && bornOf(pid) !== born)) continue;
    mine.push(pid);
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* gone */
    }
  }
  for (const end = Date.now() + ms; mine.some(living) && Date.now() < end;)
    await new Promise((d) => setTimeout(d, 50));
  return mine.filter(living);
}

/** The dir removed once nothing writes into it; retries only for a straggling fs. */
export const removeDir = (dir) =>
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
