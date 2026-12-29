// A signal of our own call whose seat address came incomplete (graph @nks/nks-dev, nodes #15405,
// #6010): it names our run, but no order could name its seat. The tape's cursor passes it all the
// same — one signal must not hold a graph's tape — so it is not dropped in silence: the seat is
// read whole from the account's own list of seats (#10435), and where that does not give it the
// signal stays on the row (`seat_unread`), told once by a tact, shown by status, asked again by the
// next tact. Only the latest is kept: the present composition is the one of the greatest n.
import { myStanding } from "../shared/api/places.ts";
import { heldSeat, seatKey } from "../shared/public-address.ts";
import { type Signal, signalOwner } from "./orchestra-quench.ts";
import type { Run } from "./orchestra-runs.ts";

const TIMEOUT_MS = 10_000;
type Row = Record<string, unknown>;

/** The account's row of the seat, only when it is whole and stands for the same call. */
async function seatWhole(
  base: string,
  token: string,
  key: string,
  pair: unknown,
): Promise<Row | null> {
  try {
    const res = await myStanding(base, key, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const { items } = ((await res.json()) ?? {}) as Row;
    const row = Array.isArray(items) && items.length === 1 ? (items[0] as Row | null) : null;
    if (!row || seatKey(row) !== key || !heldSeat(row)) return null;
    const [of, asked] = [row.spawned_for, pair] as (Row | null)[];
    if (!of || of.room !== asked?.room || of.invite !== asked?.invite) return null;
    const { realm, standing_seq, channel_seq, holder_gen, standing } = row;
    return { realm, standing_seq, channel_seq, holder_gen, standing };
  } catch {
    return null;
  }
}

const newer = (a: Signal, b: Signal): boolean => !(Number(a.n) < Number(b.n));

/** One graph's tape with the seats of our calls made whole, what waited on the rows before it; a
 * signal left incomplete waits on its row. */
export async function wholeSeats(
  base: string,
  token: string,
  realm: string,
  tape: readonly Signal[],
  runs: Record<string, Run>,
): Promise<Signal[]> {
  const waited = Object.values(runs).flatMap((r) =>
    r.realm === realm && r.seat_unread ? [r.seat_unread.signal] : [],
  );
  const read = new Map<string, Promise<Row | null>>();
  const out: Signal[] = [];
  for (const s of [...waited, ...tape]) {
    const run = signalOwner(realm, s, runs);
    if (!run || run.state === "ended") {
      out.push(s);
      continue;
    }
    let whole: Signal | null = heldSeat(s.standing) ? s : null;
    const key = seatKey(s.standing);
    if (!whole && key.startsWith(`${realm}/`)) {
      if (!read.has(key)) read.set(key, seatWhole(base, token, key, s.spawned_for));
      const standing = await read.get(key);
      if (standing) whole = { ...s, standing };
    }
    const kept = run.seat_unread;
    if (whole) {
      if (kept && newer(whole, kept.signal)) delete run.seat_unread;
      out.push(whole);
    } else if (!kept || newer(s, kept.signal)) {
      const { spawned_for, room, n, cause, rooms } = s;
      const { realm: at, standing_seq } = (s.standing ?? {}) as Row;
      const signal = {
        standing: { realm: at, standing_seq },
        ...{ spawned_for, room, n, cause, rooms },
      };
      run.seat_unread = { ...kept, signal };
    }
  }
  return out;
}

/** The rows whose seat is not read whole and not yet told by a tact: told by this one. */
export const seatsUntold = (runs: Record<string, Run>): Run[] =>
  Object.values(runs).filter((r) => {
    if (!r.seat_unread || r.seat_unread.told) return false;
    r.seat_unread.told = true;
    return true;
  });

/** The row's code while its seat is not read whole. */
export const SEAT_UNREAD = "raised_seat_incomplete";
