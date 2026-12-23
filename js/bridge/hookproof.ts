// Proof that a harness's hooks reach this daemon (graph @nks/nks-dev, node #14597): the start of a
// session fires one before the seat is taken, so the start leaves the rules of a call to the call
// only where a hook will tell it. A harness that has shown none gets them with the start.
import type { SeamLifecycleHookRequest } from "../shared/seam.ts";

const KEPT = 512;
const seen = new Map<string, string | null>();

/** Antigravity names no process: its one plugin on the machine speaks for all its sessions. */
const keyOf = (harness: string, pid: number): string =>
  harness === "antigravity" ? harness : `${harness}:${pid}`;

export function noteHook(req: SeamLifecycleHookRequest): void {
  if (!req.stages) return;
  const pids = req.harness === "antigravity" ? [0] : (req.ancestors ?? []);
  for (const pid of pids.filter(Number.isSafeInteger)) {
    const key = keyOf(req.harness, pid);
    seen.delete(key);
    seen.set(key, req.cwd ?? null);
  }
  for (const old of seen.keys()) if (seen.size > KEPT) seen.delete(old);
}

/** Has a hook of this harness process come? */
export const hasHook = (harness: string, pid: number): boolean => seen.has(keyOf(harness, pid));

/** The folder its last hook named; Antigravity's conversations share one key, so theirs is not told. */
export const hookFolder = (harness: string, pid: number): string | null =>
  harness === "antigravity" ? null : (seen.get(keyOf(harness, pid)) ?? null);
