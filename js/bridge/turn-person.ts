// The human's word attesting one turn (graph @nks/nks-dev #13312, #12638): person only when a
// person-said mark lies inside the window of the turn being written — after the end of the
// previous turn (answered or closed) and not after this turn's end — and is not in the future
// beyond a small clock skew. Marks are kept per harness session on disk, so a detached
// memory-sync process sees the mark the bridge took; a stale turn uses only the mark bound to it.
import * as fs from "node:fs";
import { join } from "node:path";

import { H } from "./holdstate.ts";
import {
  peekPendingTurnForOracle,
  type PendingTurnWatermark,
  withFileLock,
} from "./memory-turn-ledger.ts";

export const PERSON_SKEW_MS = 5_000;
const MAX_MARKS = 16;
const MAX_SESSIONS = 256;

const dirOf = (authDir: string): string => join(authDir, "oracle-sessions");
const marksPath = (authDir: string): string => join(dirOf(authDir), "person-marks.json");

function loadMarks(authDir: string): Record<string, number[]> {
  try {
    const raw = (JSON.parse(fs.readFileSync(marksPath(authDir), "utf8")) as { marks?: unknown })
      ?.marks;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw)
        .filter((e): e is [string, unknown[]] => Array.isArray(e[1]))
        .map(([k, v]) => [k, v.filter((n): n is number => Number.isFinite(n))]),
    );
  } catch {
    return {};
  }
}

/** Keep the bridge's person-said mark for this harness session (person-said.ts). */
export function recordPersonMark(authDir: string, sid: string | null | undefined, iso: string) {
  const at = Date.parse(iso);
  const key = sid?.trim();
  if (!authDir || !key || !Number.isFinite(at)) return;
  try {
    withFileLock(dirOf(authDir), `${marksPath(authDir)}.lock`, () => {
      const marks = loadMarks(authDir);
      marks[key] = [...new Set([...(marks[key] ?? []), at])].sort((a, b) => a - b);
      marks[key] = marks[key].slice(-MAX_MARKS);
      const kept = Object.entries(marks)
        .sort((a, b) => (b[1].at(-1) ?? 0) - (a[1].at(-1) ?? 0))
        .slice(0, MAX_SESSIONS);
      const dest = marksPath(authDir);
      const tmp = `${dest}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
      fs.writeFileSync(tmp, `${JSON.stringify({ marks: Object.fromEntries(kept) })}\n`, {
        mode: 0o600,
      });
      fs.renameSync(tmp, dest);
    });
  } catch {}
}

const inWindow = (m: number, openedAfter: number | undefined, now: number): boolean =>
  m > (openedAfter ?? -Infinity) && m <= now + PERSON_SKEW_MS;

/** The latest kept mark of the session inside an open turn's window — bound to the turn when it is recorded. */
export function latestPersonMark(
  authDir: string,
  sid: string | null | undefined,
  openedAfter: number | undefined,
  now = Date.now(),
): number | undefined {
  const key = sid?.trim();
  if (!authDir || !key) return undefined;
  const hits = (loadMarks(authDir)[key] ?? []).filter((m) => inWindow(m, openedAfter, now));
  return hits.length ? Math.max(...hits) : undefined;
}

/** A recorded turn is attested only by the mark bound to it — never by a later turn's mark. */
export const turnPersonAttested = (
  turn: Pick<PendingTurnWatermark, "personAt" | "openedAfter"> | null | undefined,
  now = Date.now(),
): boolean => turn?.personAt !== undefined && inWindow(turn.personAt, turn.openedAfter, now);

/** The open turn of a live tool call: its bound mark, or a mark of this session inside its window. */
export function livePersonAttested(
  authDir: string,
  cwd: string,
  sid: string | null | undefined,
  now = Date.now(),
): boolean {
  const turn = peekPendingTurnForOracle(authDir, cwd, sid);
  if (!turn) return false;
  if (turnPersonAttested(turn, now)) return true;
  const own = H.personSaidAt ? Date.parse(H.personSaidAt) : NaN;
  const kept = latestPersonMark(authDir, sid, turn.openedAfter, now);
  return (Number.isFinite(own) && inWindow(own, turn.openedAfter, now)) || kept !== undefined;
}
