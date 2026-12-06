// Case-local revocations (#12607); the journal, not a local run registry, is the source.
import { type CaseEntry, readCaseHistory } from "./orchestra-case-read.ts";
import type { Run } from "./orchestra-runs.ts";

const reported = new Set<string>();
type OwnRevoke = NonNullable<Run["own_revokes"]>[number];

/** This bridge's own stop order on the seat went; `at` is taken before it was sent. */
export function noteOwnRevoke(r: Run, seat: string, at: string): void {
  r.own_revokes = [...(r.own_revokes ?? []), { seat, at }];
}

export function revokedForRole(
  entries: CaseEntry[],
  role: string,
  own: readonly OwnRevoke[] = [],
  stopped: ReadonlySet<string> = new Set(),
): { revoked: boolean; unmatched: string[] } {
  const ownBefore = (seat: string, at: string | null): boolean =>
    !!at && own.some((o) => o.seat === seat && Date.parse(o.at) <= Date.parse(at));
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
    // The left's `by` names an account, never a seat: a release by this bridge and a revoke by
    // a person of the same account carry the same `by`, and a process exit proves neither. The
    // release is own only by this bridge's own order on the seat, sent before the left; another
    // account in `by`, another seat as author or a foreign stop is foreign whatever the registry says.
    const seatUser = users.get(seat);
    const foreign =
      stopped.has(seat) ||
      (!!e.author_standing_id && e.author_standing_id !== seat) ||
      (!!e.by_user && !!seatUser && e.by_user !== seatUser);
    if (!foreign && ownBefore(seat, e.at)) continue;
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
    const own = relevant.flatMap((r) => r.own_revokes ?? []);
    const stopped = new Set(relevant.filter((r) => !!r.foreign_stop).flatMap(seats));
    const result = revokedForRole(entries, role, own, stopped);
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
