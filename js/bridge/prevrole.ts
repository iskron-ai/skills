// The role a root session held when its process died (case №6388): the death window ends the
// seat and drops its hold record, so a returning session found nothing on disk and its plugin's
// auto-seat stood the cover's role. The end leaves this mark instead — the session's main seat by
// harness session, beside the hold records and never one of them, so no return resumes it as a
// live hold — and the same session's first auto-seat stands on that role, once, under a fresh
// name (an ended seat's name returns only by an explicit word, #11362 rule 4). It
// lives as long as a hold record may (HOLD_RECORD_MAX_AGE_MS, 6 h).
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import { normKarta } from "../shared/seat.ts";
import { HOLD_RECORD_MAX_AGE_MS, standingsDirOf } from "../shared/standings.ts";
import { CFG } from "./config.ts";
import { writeOwned } from "./doorfiles.ts";
import { seatRealm } from "./hearing.ts";
import { sessionOfBridge } from "./holdrecord.ts";
import { canonRealm, resolvedRealm } from "./realms.ts";
import { log } from "./streams.ts";
import { type Standing } from "./transport.ts";
import type { JsonRpcMessage } from "./types.ts";

interface Ended {
  realm: string;
  karta: string;
  name: string;
  reason: string;
  at: number;
}

const fileOf = (session: string): string =>
  join(
    standingsDirOf(CFG.authDir),
    `${createHash("sha256").update(session).digest("hex").slice(0, 16)}.ended`,
  );

/** The death window ended this session's main seat: its role waits for the session (the name is kept for the journal). */
export function noteEnded(seat: Standing, reason: string): void {
  const session = sessionOfBridge();
  if (!session || !seat.name) return;
  const rec: Ended = {
    realm: seat.realm,
    karta: normKarta(seat.karta),
    name: seat.name,
    reason,
    at: Date.now(),
  };
  try {
    writeOwned(fileOf(session), JSON.stringify(rec));
  } catch (e) {
    log(`the ended seat of session ${session} not written: ${(e as Error).message}`);
  }
}

/**
 * Takes the mark: renamed away first — one atomic step, before any await — so a parallel
 * auto-seat of the same session finds none and stands the cover's role; then read and erased.
 */
function takeEnded(session: string): Ended | null {
  const claimed = `${fileOf(session)}.${process.pid}.${randomBytes(4).toString("hex")}`;
  try {
    renameSync(fileOf(session), claimed);
  } catch {
    return null; // none, or another auto-seat took it
  }
  let rec: Ended | null = null;
  try {
    rec = JSON.parse(readFileSync(claimed, "utf8")) as Ended;
  } catch {}
  try {
    unlinkSync(claimed);
  } catch {}
  const fresh = typeof rec?.at === "number" && Date.now() - rec.at < HOLD_RECORD_MAX_AGE_MS;
  return fresh && rec?.realm && rec.karta && rec.name ? rec : null; // expired or malformed — gone
}

/** A mark taken for an auto-seat in another graph goes back, unless a newer one stands. */
function putBack(session: string, rec: Ended): void {
  if (existsSync(fileOf(session))) return;
  try {
    writeOwned(fileOf(session), JSON.stringify(rec));
  } catch (e) {
    log(`the ended seat of session ${session} not put back: ${(e as Error).message}`);
  }
}

/**
 * The plugin's auto-seat (`auto`) of a session whose seat its process death ended in this graph
 * stands on that role, still an auto-seat with a fresh name; any other stand — as asked.
 */
export async function previousRole(msg: JsonRpcMessage, auto: boolean): Promise<JsonRpcMessage> {
  const a = msg.params?.arguments;
  const session = sessionOfBridge();
  if (!auto || !a || !session || typeof a.realm !== "string") return msg;
  const rec = takeEnded(session); // once: a refused stand is not repeated on the old role
  if (!rec) return msg;
  // Only a resolved graph equal to the mark's: an unknown address is no proof of the same graph
  // — the cover's role, and the mark goes back to wait for its own graph.
  const here = await seatRealm(a.realm);
  if (!resolvedRealm(here) || here !== canonRealm(rec.realm)) {
    putBack(session, rec);
    return msg;
  }
  // An ended seat's name is taken again only by an explicit word, as a new seat (#11362 rule 4):
  // the role returns, the name is derived fresh as for any auto-seat.
  log(`session ${session} returns to its role ${rec.karta} (${rec.reason}; was ${rec.name})`);
  return { ...msg, params: { ...msg.params, arguments: { ...a, karta: rec.karta } } };
}
