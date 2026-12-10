// The seat of a bridge-own run whose process is gone — crashed, killed, an exit not clean — ends
// as its own (graph @nks/nks-dev, nodes #12941, #12741, #12730; LAB 10.12 on 8.26.0): never by
// our own stop order, which nobody alive could confirm — it expired and the api ended the seat as
// a person's revoke, with no ownerless call, so the role's need never reached the launcher. The
// daemon holds the hold record the run's own bridge left in its auth dir, stood for the run's
// pair: by that seat's own token it says the end a dead bridge says of itself (today's event
// process_died, which ends the seat at once — ended_by self; the vest's bridge_input_closed would
// keep it waiting an hour for a holder who never returns). The process is first read again by its
// pair (R1); a reading that failed ends nothing and sends nothing (R2).
import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import { sameSpawn } from "../shared/spawned-for.ts";
import { standingsDirOf } from "../shared/standings.ts";
import { reportEnd } from "./endreport.ts";
import type { HoldRecord } from "./holdrecord.ts";
import { dshFailure } from "./orchestra-dsh-proc.ts";
import { ownTag } from "./orchestra-headless.ts";
import { runProcess } from "./orchestra-own-proof.ts";
import type { Run } from "./orchestra-runs.ts";
import { dshSleepable } from "./orchestra-sleepable.ts";
import { otherRealm } from "./realms.ts";

/** What the pass did: the row ended; kept — not read or not confirmed, the next pass tries again
 * and no stop goes; none — no hold record to end it by, the exit stop goes as before. */
export type OwnEnd = "ended" | "kept" | "none";

/** The process's end is ours to say: our own process gone by no stop of ours, not a clean end. */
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

/** The run's own bridge's hold records: stood for its pair, in its graph, not left. */
function recordsOf(authDir: string, r: Run): { path: string; rec: HoldRecord }[] {
  const dir = standingsDirOf(authDir);
  const pair = { invite: r.pair ?? r.invite, room: r.room.toLowerCase() };
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".hold"));
  } catch {
    return [];
  }
  const out: { path: string; rec: HoldRecord }[] = [];
  for (const f of files)
    try {
      const rec = JSON.parse(readFileSync(join(dir, f), "utf8")) as HoldRecord;
      const sf = rec?.spawned_for;
      if (!sf || typeof rec.url !== "string" || rec.left === true) continue;
      if (!sameSpawn({ invite: sf.invite, room: String(sf.room).toLowerCase() }, pair)) continue;
      if (otherRealm(rec.realm, r.realm)) continue;
      out.push({ path: join(dir, f), rec });
    } catch {
      /* a record being rewritten: not this pass's */
    }
  return out;
}

/** End the seat of a gone process as its own. */
export async function endOwnSeat(authDir: string, r: Run): Promise<OwnEnd> {
  if (!ownEndDue(r)) return "none";
  const now = await runProcess(r);
  if ("unknown" in now) {
    r.why = `own_end_unread ${now.unknown}`;
    return "kept";
  }
  if (!("gone" in now)) return "none";
  const found = recordsOf(authDir, r);
  if (found.length !== 1) return "none";
  const [{ path, rec }] = found;
  const seat = r.standing_id ?? "";
  const got = await reportEnd(rec.url, "process_died", { legacy: true, session: rec.session });
  if (got.how === "unknown" || got.how === "refused") {
    r.why = `own_end_unconfirmed ${got.why.slice(0, 80)}`;
    return "kept";
  }
  // Stopped — the seats it named are over; moved (the token not current) — the seat ended
  // already or another holder took it: either way it is no seat of this dead process.
  if (got.ended.includes(seat)) r.seat_ended = true;
  r.sent = [...(r.sent ?? []), { seat, reason: "process_died" }];
  r.state = "ended";
  r.why = dshFailure(r) ?? `${ownTag(r)}_ended_${r.dsh?.final ?? "no_final"}`;
  try {
    unlinkSync(path);
  } catch {
    /* gone already */
  }
  return "ended";
}
