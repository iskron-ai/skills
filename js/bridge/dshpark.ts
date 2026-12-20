// A dormant dsh run's seat parked in the daemon (graph @nks/nks-dev, nodes #10995, #13573, #13572,
// #7493; the steward's decision in case №6685, 20.12): a raised dsh run that ends its turn may
// sleep, and the word a person sends to its seat — a channel word, an ask, the platform's wake-up —
// went to a seat nobody heard, so nothing woke the run. Now the end of such a session hands its
// seat's socket to the daemon instead of the death window, as a daemon handover does (handoff.ts):
// the subscription and its harness session stay, the frames go to the seat's spool — the
// continuation that returns by the hold record drains it on its hello (hold.ts takeSpool) — and a
// word to the seat wakes the run (orchestra-dsh-dormant.ts). Process-wide, by seat id: a
// restarted daemon has none.
import { unlinkSync } from "node:fs";

import { DEAD_TOKEN_CODES, EVICTED_CODE, type Frame, type Holder } from "../shared/channel.ts";
import { spoolFilePathOf } from "../shared/standings.ts";
import { CFG } from "./config.ts";
import { reportEnd } from "./endreport.ts";
import { dropOwnHoldRecord, readHoldRecord, writeHoldRecord } from "./holdrecord.ts";
import { closeSpool, openSpool, spoolFrame } from "./spool.ts";
import { log } from "./streams.ts";

export interface Park {
  key: string;
  url: string;
  standing: string;
  since: number;
  /** Words to the seat spooled since the park began. */
  words: number;
  /** Why the hold ended: evicted, stopped, dead, dropped; null — the daemon holds it. */
  gone: string | null;
  holder: Holder;
  /** The launch pair the session stood for: the run's row is found by it before its seat binds. */
  pair: { invite: number; room: string };
  /** Our own composition order on the seat is coming (orchestra-quench.ts). */
  ownStop?: boolean;
}

const parks = new Map<string, Park>();
const REVOKED = new Set([4001, 4004]);

const goneWord = (code: number): string =>
  code === EVICTED_CODE
    ? "evicted"
    : REVOKED.has(code)
      ? "stopped"
      : DEAD_TOKEN_CODES.includes(code)
        ? "dead"
        : "dropped";

/** A word that wakes the run: a message to the seat — a direct word, the platform's wake-up; a
 * case's frame only when addressed to the seat (the journal judges the rest), a graph event never. */
export function wakesSeat(frame: Frame | null, seat: string): boolean {
  if (frame?.type !== "message" || frame.provenance?.via === "graph") return false;
  const f = frame as Record<string, unknown>;
  const room = !!f.room || (typeof f.event_kind === "string" && f.event_kind.startsWith("room."));
  return !room || frame.to_standing_id === seat;
}

function onRaw(p: Park, path: string, raw: string): void {
  let f: Frame | null = null;
  try {
    f = JSON.parse(raw) as Frame;
  } catch {
    /* not JSON — spooled as is */
  }
  if (f?.type === "hello") return;
  // The server asks whether the seat's session lives: it is away, as a paused one (lifeanswer.ts).
  if (f?.type === "life_check") {
    const ref = typeof f.ref === "string" ? f.ref : null;
    if (ref)
      p.holder.send(
        JSON.stringify({ type: "life", standing_id: p.standing, ref, state: "unknown" }),
      );
    return;
  }
  // Our own composition order (orchestra-quench.ts) is no hand's: the seat ends by its token.
  if (f?.type === "stop" && p.ownStop) return;
  // A stop order or the seat ended: a hand ends the sleep, nobody here carries the order.
  if (f?.type === "stop" || f?.type === "standing_ended")
    return void ended(p, path, "stopped", true);
  spoolFrame(path, raw);
  if (wakesSeat(f, p.standing)) p.words++;
}

function ended(p: Park, path: string, why: string, close = false): void {
  if (p.gone) return;
  p.gone = why;
  closeSpool(path);
  if (close) p.holder.close(`parked seat ${why}`);
  log(`parked seat ${p.key}: ${why}`);
}

/** Take the session's live socket of `standing` over (runend.ts): kept until let go or gone. */
export function parkSeat(
  holder: Holder,
  key: string,
  url: string,
  standing: string,
  pair: Park["pair"],
): void {
  const path = spoolFilePathOf(CFG.authDir, key);
  openSpool(path);
  const p: Park = { key, url, standing, since: Date.now(), words: 0, gone: null, holder, pair };
  parks.set(standing, p);
  holder.handOff(
    (raw) => onRaw(p, path, raw),
    (code) => ended(p, path, goneWord(code)),
  );
  log(`parked seat ${key} (${standing}): its dsh run may sleep — the daemon holds it (#13573)`);
}

export const parkOf = (standing: string | null | undefined): Park | undefined =>
  standing ? parks.get(standing) : undefined;

/** A sleep has no window now (#5042): the parked seat's hold record would lapse at its age
 * (six hours) and the continuation could not return by it — it is kept fresh while held. */
const TOUCH_MS = 60 * 60_000;
export function touchPark(standing: string): void {
  const p = parks.get(standing);
  const rec = p && !p.gone ? readHoldRecord(p.key, true) : null;
  if (!p || !rec || rec.url !== p.url || Date.now() - (rec.at ?? 0) < TOUCH_MS) return;
  writeHoldRecord(p.key, rec);
}

export function expectOwnStop(standing: string): void {
  const p = parks.get(standing);
  if (p) p.ownStop = true;
}

/** Let the seat go: for a continuation the spool stays for the returning session; for an end
 * (`drop`) it goes. Answers the words it took. */
export function unpark(standing: string, why: string, drop = true): number {
  const p = parks.get(standing);
  if (!p) return 0;
  parks.delete(standing);
  const path = spoolFilePathOf(CFG.authDir, p.key);
  ended(p, path, why, true);
  if (drop)
    try {
      unlinkSync(path);
    } catch {
      /* none written */
    }
  return p.words;
}

/**
 * The session is not returnable (#12741): the seat ends by its own token — the vest of a deleted
 * harness session ends the seats bound to it at once, by the seat itself (endreport.ts), as the
 * own revoke does when the seat's MCP session is still known (orchestra-own-revoke.ts).
 */
export async function endPark(standing: string): Promise<string> {
  const p = parks.get(standing);
  if (!p) return "no_park";
  parks.delete(standing);
  const r = p.gone ? null : await reportEnd(p.url, "session_deleted");
  const path = spoolFilePathOf(CFG.authDir, p.key);
  ended(p, path, "ended", true);
  try {
    unlinkSync(path);
  } catch {
    /* none written */
  }
  dropOwnHoldRecord(p.key, p.url);
  if (!r) return "gone";
  if (r.how === "stopped" && (r.ended.includes(standing) || !r.waiting.includes(standing)))
    return "revoked";
  return r.how === "moved" ? "gone" : `park_end_${r.how}`;
}

export const parked = (): Park[] => [...parks.values()];
