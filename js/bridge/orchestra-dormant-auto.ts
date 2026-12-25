// Unfinished-turn auto-continuation and local due-alarm state for dormant runs (#15067).
import { createHash } from "node:crypto";

import { caseRealm } from "../delivery/case-label.ts";
import { ORCHESTRA_AUTO } from "../delivery/words/orchestra-auto.ts";
import { caseSay } from "../shared/api/cases.ts";
import { channelTokenOf } from "../shared/api/channel.ts";
import { words } from "../shared/lang.ts";
import { hasLiveDoor, sendWakeToSeat } from "./door-wake.ts";
import type { HoldRecord } from "./holdrecord.ts";
import { seatLives } from "./orchestra-bb-idle.ts";
import { type CaseEntry, readCaseHistory, readCaseStatus } from "./orchestra-case-read.ts";
import {
  otherCases,
  pageConsumed,
  readErrorWhy,
  rejudgeDormantShare,
} from "./orchestra-dormant-share.ts";
import { caseLed } from "./orchestra-dsh-cases.ts";
import { holdOf } from "./orchestra-hold-end.ts";
import { refuseCall } from "./orchestra-refuse-post.ts";
import { runBriefMode } from "./orchestra-run-mode.ts";
import type { Run } from "./orchestra-run-types.ts";
import { readRuns } from "./orchestra-runs.ts";
import { runIdentity } from "./orchestra-runs-delta.ts";
import {
  MAX_UNFINISHED_RETRIES,
  type Wake,
  wakeBrief,
  wakeName,
  wakeOf,
} from "./orchestra-wake-word.ts";

export function refreshAutoExpectations(r: Run, entries: CaseEntry[], now = Date.now()): void {
  const d = r.dormant;
  if (!d) return;
  const seats = [...new Set([...(d.seats ?? []), ...(r.standing_id ? [r.standing_id] : [])])];
  if (!seats.length) return;
  const own = new Set(seats);
  const asks: Record<string, string> = { ...(d.asks ?? {}) };
  for (const e of entries)
    if (e.kind === "ask" && e.author_standing_id && own.has(e.author_standing_id))
      asks[e.n] = e.author_standing_id;
  const fresh = dormantAutoFields(r, entries, seats, now);
  // Preserve an already-elapsed due alarm even when another open key has a later future due;
  // keep subsequent future due alarms in due_more so delivering A promotes B (#15067).
  let dueAt = fresh.due_at;
  let dueKey = fresh.due_key;
  let dueMore = fresh.due_more;
  if (d.due_at && d.due_key) {
    const last = [...entries].reverse().find((e) => e.kind === "progress" && e.key === d.due_key);
    if (
      last &&
      last.author_standing_id &&
      own.has(last.author_standing_id) &&
      last.verdict === "partial" &&
      last.due &&
      Number.isFinite(Date.parse(last.due)) &&
      Date.parse(last.due) <= now
    ) {
      const queued = [
        ...(fresh.due_at && fresh.due_key && fresh.due_key !== d.due_key
          ? [{ at: fresh.due_at, key: fresh.due_key }]
          : []),
        ...(fresh.due_more ?? []).filter((x) => x.key !== d.due_key),
      ];
      dueAt = last.due;
      dueKey = d.due_key;
      dueMore = queued.length ? queued : undefined;
    }
  }
  const { unfinished: _u, due_at: _da, due_key: _dk, due_more: _dm, ...rest } = d;
  r.dormant = {
    ...rest,
    asks,
    ...(fresh.unfinished ? { unfinished: fresh.unfinished } : {}),
    ...(dueAt ? { due_at: dueAt, ...(dueKey ? { due_key: dueKey } : {}) } : {}),
    ...(dueMore?.length ? { due_more: dueMore } : {}),
  };
}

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
  now?: number;
}): Promise<{ stop: boolean; line?: string }> {
  const hasAuto = !!(p.r.dormant?.unfinished || p.r.dormant?.due_at);
  if (!hasAuto || p.cursor <= p.prevCursor || !pageConsumed(p.entries, p.cursor))
    return { stop: false };
  try {
    if (!caseLed(p.r) && !otherCases(p.r) && !seatLives(p.r)) {
      const share = await rejudgeDormantShare(p.authDir, p.base, p.token, p.key, p.r, p.gone);
      if (share === "ended") return { stop: true, line: p.r.why ?? "" };
      if (share === "superseded") return { stop: true };
    }
    const history = await readCaseHistory(p.base, p.token, p.r.room);
    refreshAutoExpectations(p.r, history.entries, p.now);
    return { stop: false };
  } catch (e) {
    p.r.why = readErrorWhy(e);
    return { stop: true, line: `${p.r.why} (${(e as Error).message})` };
  }
}

export function dormantAutoFields(
  r: Run,
  entries: CaseEntry[],
  seats: readonly string[],
  now = Date.now(),
): Pick<NonNullable<Run["dormant"]>, "unfinished" | "due_at" | "due_key" | "due_more"> {
  const own = new Set(seats);
  const ours = (e: CaseEntry): boolean => !!e.author_standing_id && own.has(e.author_standing_id);
  const last = new Map<string, CaseEntry>();
  for (const e of entries) if (e.kind === "progress" && e.key) last.set(e.key, e);
  const open = [...last.values()].filter((e) => ours(e) && e.verdict === "partial");
  if (!open.length) return {};

  // Collect all future due alarms in chronological order so delivering the earliest promotes the next.
  const futureDues: { key: string; at: number }[] = [];
  for (const e of open) {
    if (!e.due || !e.key) continue;
    const at = Date.parse(e.due);
    if (Number.isFinite(at) && at > now) futureDues.push({ key: e.key, at });
  }
  futureDues.sort((a, b) => a.at - b.at);
  const earliestDue = futureDues[0];
  const moreDues = futureDues
    .slice(1)
    .map((d) => ({ at: new Date(d.at).toISOString(), key: d.key }));

  const answered = new Set(entries.filter((e) => e.kind === "answer").map((e) => e.in_reply_to));
  const asked = entries.some((e) => e.kind === "ask" && ours(e) && !answered.has(e.n));
  const noChildren = !(r.children_open && r.children_open > 0);
  const unwaited =
    !asked && noChildren
      ? open.filter((e) => !e.due || !(Date.parse(e.due) > now)).at(-1)
      : undefined;

  const prev = r.dormant?.unfinished;
  const unfinished = unwaited?.key
    ? {
        key: unwaited.key,
        retries: prev?.key === unwaited.key ? prev.retries : 0,
        ...(prev?.key === unwaited.key && prev.escalated ? { escalated: true } : {}),
      }
    : undefined;

  return {
    ...(unfinished ? { unfinished } : {}),
    ...(earliestDue
      ? { due_at: new Date(earliestDue.at).toISOString(), due_key: earliestDue.key }
      : {}),
    ...(moreDues.length ? { due_more: moreDues } : {}),
  };
}

function stalledClientId(r: Run, key: string): string {
  const h = createHash("sha256")
    .update(`${runIdentity(r)}|unfinished_turn_stalled|${key}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function escalateUnfinished(
  base: string,
  token: string,
  r: Run,
  records?: () => HoldRecord[],
): Promise<boolean> {
  const u = r.dormant?.unfinished;
  if (!r.dormant || !u || u.escalated || u.retries < MAX_UNFINISHED_RETRIES) return false;
  if (!base || !token) return false;
  if (r.standing_id) {
    // Post-join stall signal attested by the seat's channel secret, idempotent by client_id (#15067).
    const rec = holdOf(r, records);
    const secret = rec ? channelTokenOf(rec.url) : null;
    if (!secret) return false;
    try {
      const res = await caseSay(
        base,
        r.room,
        {
          kind: "said",
          standing_secret: secret,
          from_standing_id: r.standing_id,
          client_id: stalledClientId(r, u.key),
          body: words(ORCHESTRA_AUTO).stalledSignal(u.key, MAX_UNFINISHED_RETRIES).slice(0, 600),
        },
        {
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!res.ok) return false;
    } catch {
      return false;
    }
  } else {
    const got = await refuseCall(base, token)(r.realm, r.room, r.invite, "unfinished_turn_stalled");
    if (got.fate !== "told") return false;
  }
  r.dormant = { ...r.dormant, unfinished: { ...u, escalated: true } };
  r.why = "unfinished_turn_stalled";
  return true;
}

export function applyAutoWake(
  base: NonNullable<Run["dormant"]>,
  wake: Wake,
  wakeN: number | null,
): NonNullable<Run["dormant"]> {
  const {
    seat_words: _taken,
    due_at: _due,
    due_key: _dk,
    due_more: _dm,
    raised_auto: _ra,
    ...rest
  } = base;
  const nextUnfinished = wake.unfinished
    ? { key: wake.unfinished.key, retries: wake.unfinished.attempt }
    : rest.unfinished;
  const [promoted, ...restMore] = wake.due ? (_dm ?? []) : [];
  const nextDue = wake.due ? promoted?.at : _due;
  const nextDueKey = wake.due ? promoted?.key : _dk;
  const nextMore = wake.due ? restMore : (_dm ?? []);
  return {
    ...rest,
    ...(wakeN !== null ? { cursor: wakeN } : {}),
    ...(nextUnfinished ? { unfinished: nextUnfinished } : {}),
    ...(nextDue ? { due_at: nextDue, ...(nextDueKey ? { due_key: nextDueKey } : {}) } : {}),
    ...(nextMore.length ? { due_more: nextMore } : {}),
  };
}

export function markContinuedAuto(
  r: Run,
  sleep: NonNullable<Run["dormant"]>,
  wake: Wake,
  wakeN: number | null,
): void {
  if (wakeN !== null) r.dormant = { ...(r.dormant ?? sleep), cursor: wakeN };
  else if (wake.due || wake.unfinished) r.dormant = { ...(r.dormant ?? sleep), raised_auto: true };
}

/** Delivers a synthetic unfinished/due wake through a live seat door when OpenCode server_alive (#15067). */
export function deliverAliveWake(
  authDir: string,
  r: Run,
  sleep: NonNullable<Run["dormant"]>,
  wake: Wake,
  wakeN: number | null,
  deliver: (standingId: string, text: string) => boolean = sendWakeToSeat,
): boolean {
  if ((!wake.unfinished && !wake.due) || !r.standing_id) return false;
  const room = caseRealm(`№${r.room}`, r.realm);
  const text = wakeBrief(wake, room, runBriefMode(r, authDir));
  if (!deliver(r.standing_id, text)) return false;
  r.dormant = applyAutoWake(r.dormant ?? sleep, wake, wakeN);
  return true;
}

/** Delivers a pending synthetic due/unfinished wake once a raised OpenCode server's door connects,
 * after re-verifying case status, current share expectations, and registry row freshness (#15067). */
export async function deliverRaisedAuto(p: {
  authDir: string;
  base: string;
  token: string;
  key: string;
  r: Run;
  gone?: { gone: boolean };
  now?: number;
}): Promise<string | null> {
  const { authDir, base, token, key, r, gone, now = Date.now() } = p;
  if (
    r.state !== "raised" ||
    r.foreign_stop ||
    r.dsh ||
    r.bb ||
    r.harness !== "opencode" ||
    !r.exec ||
    !r.dormant?.raised_auto ||
    !r.standing_id ||
    !hasLiveDoor(r.standing_id)
  )
    return null;
  try {
    if ((await readCaseStatus(base, token, r.room)) !== "open") {
      const { raised_auto: _ra, due_at: _da, due_key: _dk, unfinished: _u, ...rest } = r.dormant;
      r.dormant = rest;
      return null;
    }
    const history = await readCaseHistory(base, token, r.room);
    const latest = readRuns(authDir)[key];
    if (
      gone?.gone ||
      !latest ||
      latest.state !== "raised" ||
      latest.foreign_stop ||
      r.foreign_stop ||
      runIdentity(latest) !== runIdentity(r)
    )
      return null;
    refreshAutoExpectations(r, history.entries, now);
  } catch {
    return null;
  }
  const wake = wakeOf(r, null, null, now);
  if (!wake || (!wake.due && !wake.unfinished)) {
    const { raised_auto: _ra, ...rest } = r.dormant;
    r.dormant = rest;
    return null;
  }
  if (!deliverAliveWake(authDir, r, r.dormant, wake, null)) return null;
  return `dormant_woken_${wakeName(wake)}, raised_auto`;
}
