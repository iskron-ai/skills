// The seat of a bridge-own run whose process is gone — crashed, killed, an exit not clean — goes
// by the seat's own hand (graph @nks/nks-dev, nodes #12941, #12741; LAB 10.12 on 8.26.0; case
// №6456 [20], [23], [25], [28]). Never our stop order: nobody alive could confirm it, it expired,
// and the api ended the seat as a person's — the stop trace, no ownerless call. Never the end
// event process_died either: the api only marks the holder gone and its sweeper ends the seat an
// hour later. The session is not returnable, so the daemon revokes the seat itself, once, with the
// seat's own session (X-NKS-Session-Id — the MCP session its registration bound, seatsession.ts):
// by the seat itself, ended_by self, and the api writes the ownerless call at once. Without that
// session it sends nothing — a revoke without it is a person's. The process is read again by its
// pair first (R1); a reading that failed sends nothing (R2). A person's stop order on the seat
// keeps its trace: nothing goes. A refused revoke is said, not repeated; the hour's wait for the
// holder stays the fallback.
import { revokeStanding } from "../shared/api/places.ts";
import { dshFailure } from "./orchestra-dsh-proc.ts";
import { ownTag } from "./orchestra-headless.ts";
import { runProcess } from "./orchestra-own-proof.ts";
import type { Run } from "./orchestra-runs.ts";
import { ORCHESTRA_SESSION_HEADER } from "./orchestra-session.ts";
import { dshSleepable } from "./orchestra-sleepable.ts";
import { forgetSeat, seatSessionOf } from "./seatsession.ts";

/** What the pass did: the row ended; kept — not read, nothing sent, the next pass reads again;
 * none — not this path's (a clean end, a stop of ours or of a hand, the process alive). */
export type OwnEnd = "ended" | "kept" | "none";

/** The process's end is ours to say: our own process gone by no stop of ours or of a hand, not a
 * clean end. */
export const ownEndDue = (r: Run): boolean => {
  const d = r.dsh;
  return (
    !!d?.exit &&
    !!r.standing_id &&
    !dshSleepable(r) &&
    !d.signalled &&
    !d.terminated &&
    !d.hung &&
    !d.mismatch &&
    !r.order_id &&
    !r.foreign_stop &&
    r.process_end?.kind !== "quenched"
  );
};

/** The one revoke by the seat's own session: its outcome as the row keeps it. */
async function revokeOwn(base: string, token: string, r: Run, seat: string): Promise<string> {
  const session = seatSessionOf(seat);
  if (!session) return "no_seat_session";
  try {
    const res = await revokeStanding(base, seat, {
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        "x-nks-realm": r.realm,
        [ORCHESTRA_SESSION_HEADER]: session,
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "revoked";
    if (res.status === 410) return "gone";
    return `refused_${res.status}`;
  } catch (e) {
    return `failed ${(e as Error).message.slice(0, 60)}`;
  }
}

/** End the row of a gone process; its seat by its own hand. */
export async function endOwnSeat(base: string, token: string, r: Run): Promise<OwnEnd> {
  if (!ownEndDue(r)) return "none";
  const now = await runProcess(r);
  if ("unknown" in now) {
    r.why = `own_end_unread ${now.unknown}`;
    return "kept";
  }
  if (!("gone" in now)) return "none";
  const seat = r.standing_id ?? "";
  const got = await revokeOwn(base, token, r, seat);
  r.own_revoke = got;
  if (got === "revoked" || got === "gone") {
    r.seat_ended = true;
    r.sent = [...(r.sent ?? []), { seat, reason: "own_revoke" }];
    forgetSeat(seat);
  } else
    process.stderr.write(
      `own_revoke_not_done ${r.room} ${r.invite} ${seat} ${got} — the seat waits its holder's term\n`,
    );
  r.state = "ended";
  r.why = dshFailure(r) ?? `${ownTag(r)}_ended_${r.dsh?.final ?? "no_final"}`;
  return "ended";
}
