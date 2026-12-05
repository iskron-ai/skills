// Case-local revocations (#12607); the journal, not a local run registry, is the source.
import { type CaseEntry, readCaseHistory } from "./orchestra-case-read.ts";

const reported = new Set<string>();

export function revokedForRole(
  entries: CaseEntry[],
  role: string,
): { revoked: boolean; unmatched: string[] } {
  const joins = new Map<string, string>();
  for (const e of entries)
    if (e.kind === "joined" && e.author_standing_id && e.author_karta_node_id)
      joins.set(e.author_standing_id, e.author_karta_node_id);
  const unmatched = new Set<string>();
  let revoked = false;
  for (const e of entries) {
    if (e.kind !== "left" || e.reason !== "revoked" || !e.author_standing_id) continue;
    // When the API adds the role to left itself, prefer it over this join lookup (#48).
    const authorRole = joins.get(e.author_standing_id);
    if (!authorRole) unmatched.add(e.author_standing_id);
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
): Promise<string | null> {
  try {
    const { entries } = await readCaseHistory(base, token, room, 0);
    const role =
      entries.find((e) => e.n === invite && e.kind === "invite")?.to_karta_node_id ?? knownRole;
    if (!role) return "seat_role_unverified";
    const result = revokedForRole(entries, role);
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
