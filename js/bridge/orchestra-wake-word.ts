// What wakes a sleeping run on this tact, and how the continuation is told of it (graph
// @nks/nks-dev, nodes #10995, #13573, #14753): an entry of the case, words to its parked seat, or
// background work its runtime's end cut short.
import type { NarrowBriefMode } from "../delivery/index.ts";
import { ORCHESTRA } from "../delivery/index.ts";
import { ORCHESTRA_AUTO } from "../delivery/words/orchestra-auto.ts";
import { words } from "../shared/lang.ts";
import { seatWordsOf } from "./dshparkend.ts";
import type { ChildWake } from "./orchestra-child-cases.ts";
import type { Run } from "./orchestra-run-types.ts";

/** Maximum automatic continuations for an unfinished partial turn without any wait (#15067). */
export const MAX_UNFINISHED_RETRIES = 2;

export interface Wake {
  /** The waking entry's number; null — none. */
  entry: number | null;
  /** Words the parked seat took. */
  seat: number;
  /** A word in a case the run opened under the call's (#14776). */
  child?: ChildWake;
  /** An unfinished partial turn with no ask, child case, or due timer (#15067). */
  unfinished?: { key: string; attempt: number };
  /** A local due alarm that has elapsed (#15067). */
  due?: { key: string };
}

/** `entry` — the page's waking entry; null — nothing wakes the run. */
export function wakeOf(
  r: Run,
  entry: number | null,
  child?: ChildWake | null,
  now = Date.now(),
): Wake | null {
  const seat = seatWordsOf(r);
  const u = r.dormant?.unfinished;
  const unfinished =
    !r.bb?.cut &&
    !(r.children_open && r.children_open > 0) &&
    u &&
    !u.escalated &&
    u.retries < MAX_UNFINISHED_RETRIES
      ? { key: u.key, attempt: u.retries + 1 }
      : undefined;
  const dueAt = r.dormant?.due_at ? Date.parse(r.dormant.due_at) : NaN;
  const due =
    Number.isFinite(dueAt) && now >= dueAt ? { key: r.dormant?.due_key ?? "" } : undefined;
  return entry !== null || seat > 0 || r.bb?.cut || child || unfinished || due
    ? {
        entry,
        seat,
        ...(child ? { child } : {}),
        ...(unfinished ? { unfinished } : {}),
        ...(due ? { due } : {}),
      }
    : null;
}

/** The wake as the tact's row names it. */
export const wakeName = (k: Wake): string =>
  k.entry !== null
    ? String(k.entry)
    : k.seat > 0
      ? `seat_${k.seat}`
      : k.child
        ? `child_${k.child.entry}`
        : k.unfinished
          ? `unfinished_${k.unfinished.attempt}`
          : k.due
            ? "due"
            : "background_cut";

export function wakeBrief(k: Wake, room: string, narrow?: NarrowBriefMode): string {
  const w = words(ORCHESTRA);
  if (k.entry !== null) return w.dshContinue(room, k.entry, narrow);
  if (k.child && !k.seat) return w.childContinue(room, k.child.room, k.child.entry, narrow);
  if (k.seat > 0) return w.dshContinueSeat(room, k.seat, narrow);
  if (k.unfinished)
    return words(ORCHESTRA_AUTO).unfinishedContinue(
      room,
      k.unfinished.key,
      k.unfinished.attempt,
      narrow,
    );
  if (k.due) return words(ORCHESTRA_AUTO).dueContinue(room, k.due.key, narrow);
  return w.bbContinueCut(room, narrow);
}
