// A seat a session released by its own act through one of its bridges, heard ended by another
// bridge of the same harness session (graph @nks/nks-dev, node #11496): after a self-update with
// the previous plugin instance still loaded, the session has two thin bridges in the machine's
// daemon; the new one takes the seat back and then replaces it (a provisional seat released for
// the explicit stand, an own revoke), and the old one's socket of it hears 4001 or standing_ended.
// That is the session's own release, never an owner's stop (#7439): the seat goes quietly. The
// note is process-wide — the daemon's sessions share it —, keyed by role, seat name and harness
// session, and short-lived; an owner's stop of the same seat later is a stop again.
import { log } from "./streams.ts";

const WINDOW_MS = 30_000;
const notes = new Map<string, number>();
const keyOf = (karta: unknown, name: string, session: string): string =>
  `${String(karta)}:${name}:${session}`;

/** This bridge revokes `name` of role `karta` as its harness session's own act. */
export function noteOwnRelease(karta: unknown, name: string, session: string | null): void {
  if (!name || !session) return;
  const now = Date.now();
  for (const [k, at] of notes) if (now - at > WINDOW_MS) notes.delete(k);
  notes.set(keyOf(karta, name, session), now);
}

/** The seat's end (`what`) is its harness session's own release by another of its bridges. */
export function releasedBySibling(
  seat: { karta: unknown; name?: string | null } | null | undefined,
  session: string | null,
  what: string,
): boolean {
  if (!seat?.name || !session) return false;
  const at = notes.get(keyOf(seat.karta, seat.name, session));
  if (at === undefined || Date.now() - at > WINDOW_MS) return false;
  log(`${seat.name}: ${what} — released by another bridge of this session, not a stop (#11496)`);
  return true;
}
