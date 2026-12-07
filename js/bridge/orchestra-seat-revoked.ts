// Case-local revocations (#12607); the journal, not a local run registry, is the source.
import { type CaseEntry, readCaseHistory } from "./orchestra-case-read.ts";
import type { Run } from "./orchestra-runs.ts";

const reported = new Set<string>();

export function revokedForRole(
  entries: CaseEntry[],
  role: string,
  own: ReadonlySet<string> = new Set(),
  stopped: ReadonlySet<string> = new Set(),
  families: readonly (readonly string[])[] = [],
): { revoked: boolean; unmatched: string[] } {
  // The left's by.id names the seat whose session revoked it (#12607): the seat itself, or the
  // run seat it was a satellite of, is its own release — a seat of the registry's runs revokes
  // its own satellites; a seat of another run of the case is not the left seat's parent.
  const ownBySeat = (seat: string, by: string): boolean => {
    if (by === seat) return true;
    const home = families.find((f) => f.includes(seat));
    return home ? home.includes(by) : families.some((f) => f.includes(by));
  };
  const joins = new Map<string, string>();
  const users = new Map<string, string>();
  for (const e of entries) {
    if (e.kind !== "joined" || !e.author_standing_id) continue;
    if (e.author_karta_node_id) joins.set(e.author_standing_id, e.author_karta_node_id);
    if (e.author_user_id) users.set(e.author_standing_id, e.author_user_id);
  }
  const unmatched = new Set<string>();
  let revoked = false;
  for (const e of entries) {
    if (e.kind !== "left" || e.reason !== "revoked") continue;
    const seat = e.key?.startsWith("member:") ? e.key.slice(7) : e.author_standing_id;
    if (!seat) continue;
    // Without by.id the left's `by` names an account (a revoke from no seat's session, or an
    // older api): the seat's own release and a revoke by its account's person carry the same
    // `by`. Only another account is proof of a foreign end; otherwise a proven own exit in the
    // registry tells the two apart.
    const seatUser = users.get(seat);
    const mine = e.by_standing
      ? ownBySeat(seat, e.by_standing)
      : !(e.by_user && seatUser && e.by_user !== seatUser) &&
        (e.author_standing_id === seat || (!e.author_standing_id && own.has(seat)));
    if (!stopped.has(seat) && mine) continue;
    const authorRole = e.karta_id ?? joins.get(seat);
    if (!authorRole) unmatched.add(seat);
    else if (authorRole === role) revoked = true;
  }
  return { revoked, unmatched: [...unmatched] };
}

export async function seatRevoked(
  base: string,
  token: string,
  room: string,
  invite: number,
  knownRole?: string,
  runs: readonly Run[] = [],
): Promise<string | null> {
  try {
    const { entries } = await readCaseHistory(base, token, room, 0);
    const role =
      entries.find((e) => e.n === invite && e.kind === "invite")?.to_karta_node_id ?? knownRole;
    if (!role) return "seat_role_unverified";
    const relevant = runs.filter((r) => r.room === room);
    const seats = (r: Run): string[] =>
      [...new Set([...(r.dormant?.seats ?? []), r.standing_id])].filter((s): s is string => !!s);
    const own = new Set(
      relevant.filter((r) => r.closed === "client_exited" && !r.foreign_stop).flatMap(seats),
    );
    const stopped = new Set(relevant.filter((r) => !!r.foreign_stop).flatMap(seats));
    const result = revokedForRole(entries, role, own, stopped, relevant.map(seats));
    // A missing joined entry is not evidence of revocation; report the seat once, never guess.
    for (const seat of result.unmatched) {
      const key = `${room}|${seat}`;
      if (!reported.has(key)) {
        reported.add(key);
        process.stderr.write(`seat_revoked_unmatched ${room} ${seat}\n`);
      }
    }
    return result.revoked ? "seat_revoked" : null;
  } catch {
    return "seat_history_unreadable";
  }
}
