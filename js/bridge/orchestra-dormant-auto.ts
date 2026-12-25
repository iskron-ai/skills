// Unfinished-turn auto-continuation and local due-alarm state for dormant runs (#15067).
import { seatLives } from "./orchestra-bb-idle.ts";
import type { CaseEntry } from "./orchestra-case-read.ts";
import {
  otherCases,
  pageConsumed,
  readErrorWhy,
  rejudgeDormantShare,
} from "./orchestra-dormant-share.ts";
import { caseLed } from "./orchestra-dsh-cases.ts";
import { heldShare } from "./orchestra-held-share.ts";
import type { Run } from "./orchestra-run-types.ts";
import { MAX_UNFINISHED_RETRIES, type Wake } from "./orchestra-wake-word.ts";

export async function rejudgeUnfinished(p: {
  authDir: string;
  base: string;
  token: string;
  key: string;
  r: Run;
  entries: CaseEntry[];
  cursor: number;
  prevCursor: number;
  gone?: { gone: boolean };
}): Promise<{ stop: boolean; line?: string }> {
  if (
    caseLed(p.r) ||
    otherCases(p.r) ||
    seatLives(p.r) ||
    !p.r.dormant?.unfinished ||
    p.cursor <= p.prevCursor ||
    !pageConsumed(p.entries, p.cursor)
  )
    return { stop: false };
  try {
    const share = await rejudgeDormantShare(p.authDir, p.base, p.token, p.key, p.r, p.gone);
    if (share === "ended") return { stop: true, line: p.r.why ?? "" };
    return { stop: share === "superseded" };
  } catch (e) {
    p.r.why = readErrorWhy(e);
    return { stop: true, line: `${p.r.why} (${(e as Error).message})` };
  }
}

export function dormantAutoFields(
  r: Run,
  entries: CaseEntry[],
  seats: readonly string[],
): Pick<NonNullable<Run["dormant"]>, "unfinished" | "due_at" | "due_key"> {
  if (caseLed(r)) return {};
  const held = heldShare(entries, seats);
  const prev = r.dormant?.unfinished;
  if (held.key && !held.waits && !(r.children_open && r.children_open > 0)) {
    return {
      unfinished: {
        key: held.key,
        retries: prev?.key === held.key ? prev.retries : 0,
        ...(prev?.key === held.key && prev.escalated ? { escalated: true } : {}),
      },
    };
  }
  if (held.until) {
    return {
      due_at: new Date(held.until).toISOString(),
      ...(held.key ? { due_key: held.key } : {}),
    };
  }
  return {};
}

export function escalateUnfinished(r: Run): boolean {
  const u = r.dormant?.unfinished;
  if (!r.dormant || !u || u.escalated || u.retries < MAX_UNFINISHED_RETRIES) return false;
  r.dormant = { ...r.dormant, unfinished: { ...u, escalated: true } };
  r.why = "unfinished_turn_stalled";
  return true;
}

export function applyAutoWake(
  base: NonNullable<Run["dormant"]>,
  wake: Wake,
  wakeN: number | null,
): NonNullable<Run["dormant"]> {
  const { seat_words: _taken, due_at: _due, due_key: _dk, ...rest } = base;
  const nextUnfinished = wake.unfinished
    ? { key: wake.unfinished.key, retries: wake.unfinished.attempt }
    : rest.unfinished;
  return {
    ...rest,
    ...(wakeN !== null ? { cursor: wakeN } : {}),
    ...(nextUnfinished ? { unfinished: nextUnfinished } : {}),
    ...(!wake.due && _due ? { due_at: _due, ...(_dk ? { due_key: _dk } : {}) } : {}),
  };
}
