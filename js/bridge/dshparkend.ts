// Which session end parks its seat (graph @nks/nks-dev, nodes #13573, #10995; dshpark.ts): the
// main seat of a session the orchestrator raised for a dsh run of its own — the launch pair of
// the session names a run of the registry with harness dsh that has not ended. Its end is no
// death: the run may sleep and a word to its seat must wake it, so the death window does not
// close it — the orchestrator ends it, lets it go to the continuation, or a hand ends it.
import { CFG } from "./config.ts";
import { parked, parkOf, parkSeat, unpark } from "./dshpark.ts";
import { standingIdIn } from "./hold.ts";
import { H } from "./holdstate.ts";
import { DUE } from "./orchestra-own-revoke.ts";
import { readRuns, type Run } from "./orchestra-runs.ts";
import { sameRealm } from "./realms.ts";
import { launchPairOf } from "./spawned-for.ts";
import { state } from "./transport.ts";

/** The session's main seat belongs to a live own dsh run of the orchestrator. */
export function parkable(): boolean {
  const s = state.standing;
  if (CFG.satellite || !s?.name || !H.holder?.alive || !H.currentKey || !H.currentUrl) return false;
  if (!standingIdIn(s.realm)) return false;
  const pair = launchPairOf(s);
  if (!pair) return false;
  let runs: ReturnType<typeof readRuns>;
  try {
    runs = readRuns(CFG.authDir);
  } catch {
    return false;
  }
  return Object.values(runs).some(
    (r) =>
      r.harness === "dsh" &&
      !!r.dsh &&
      r.state !== "ended" &&
      r.state !== "refused" &&
      sameRealm(r.realm, s.realm) &&
      r.room.toLowerCase() === pair.room.toLowerCase() &&
      (r.pair ?? r.invite) === pair.invite,
  );
}

/**
 * A park whose run is over goes (exec-exit.ts, each observer pass): the run ended and its own
 * revoke is not still due (done, or a hand ended it — orchestra-own-revoke.ts), or no row of the
 * registry names the seat. A row that sleeps, judges its exit or continues keeps its park.
 */
export function settleParks(runs: Record<string, Run>): void {
  for (const { standing: seat, pair } of parked()) {
    const rows = Object.values(runs).filter(
      (r) =>
        r.standing_id === seat ||
        (r.dormant?.seats ?? []).includes(seat) ||
        ((r.pair ?? r.invite) === pair.invite && r.room.toLowerCase() === pair.room.toLowerCase()),
    );
    const live = rows.some((r) => r.state !== "ended" && r.state !== "refused");
    const due = rows.some((r) => r.own_revoke === DUE);
    if (!live && !due) unpark(seat, rows.length ? "its run ended" : "no run names it");
  }
}

/**
 * The sleep's park as the tact reads it (orchestra-dsh-dormant.ts): a stop, a revoke or another
 * holder ended its hold — the code the sleep ends with, and no own revoke follows (a hand's end);
 * a dropped connection only loses the park, its words stay counted on the row; else null.
 */
export function parkGone(r: Run): string | null {
  const park = r.dsh ? parkOf(r.standing_id) : undefined;
  if (!park?.gone || !r.standing_id || !r.dormant) return null;
  const words = unpark(r.standing_id, "its hold ended", park.gone !== "dropped");
  if (park.gone === "dropped") {
    if (words) r.dormant = { ...r.dormant, seat_words: (r.dormant.seat_words ?? 0) + words };
    return null;
  }
  r.own_revoke = `park_${park.gone}`;
  return `dormant_seat_${park.gone}`;
}

/** Words to the sleeping run's seat not yet handed to a continuation. */
export const seatWordsOf = (r: Run): number =>
  r.dsh ? (parkOf(r.standing_id)?.words ?? 0) + (r.dormant?.seat_words ?? 0) : 0;

/** The parked seat goes to the continuation, which returns to it by the hold record and drains
 * its spool (hold.ts takeSpool); the words stay counted on the row until the launch holds. */
export function parkToContinuation(r: Run, words: number): void {
  if (!r.standing_id || !r.dormant || !parkOf(r.standing_id)) return;
  unpark(r.standing_id, "a continuation returns to it", false);
  r.dormant = { ...r.dormant, seat_words: words };
}

/** Hand the main seat's live socket to the park; the session's release then finds no holder. */
export function parkHeld(): boolean {
  const s = state.standing;
  const id = s ? standingIdIn(s.realm) : null;
  const pair = s ? launchPairOf(s) : undefined;
  if (!H.holder?.alive || !H.currentKey || !H.currentUrl || !id || !pair) return false;
  parkSeat(H.holder, H.currentKey, H.currentUrl, id, { invite: pair.invite, room: pair.room });
  H.holder = null;
  return true;
}
