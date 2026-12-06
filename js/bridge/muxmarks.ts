// Tact lines that carried a human mark, kept per seat until their outcome (graph @nks/nks-dev,
// nodes #12604, #12635): the api refuses a tick line by an error frame naming `channel_id` and
// `sub`, never `standing_id` (mux_sub.rs) — the line is found by the subscription it went under;
// none known, every seat still awaiting its outcome on the channel. Each goes again with its own
// busy line and usage only — its marked lines merged until their outcome — nothing a later line
// of that seat already replaced.
import { type TickEntry } from "./muxtick.ts";

/** How long a sent marked line awaits its outcome: a refusal later than this is not its. */
const OUTCOME_MS = 30_000;

interface Awaiting {
  row: TickEntry;
  marks: string[];
  subs: Set<string | null>;
  at: number;
}

export interface Marks {
  /** A line went on the wire under the seat `key`. */
  sent(e: TickEntry, key: string): void;
  /** The seats a refusal under `sub` answers, their lines out of the wait. */
  refused(channel: string, sub?: string): { key: string; row: TickEntry; marks: string[] }[];
  drop(channel: string): void;
}

/** `subOf` — the subscription a channel's lines go under now. */
export function createMarks(subOf: (channel: string) => string | null): Marks {
  const rows = new Map<string, Awaiting>();
  const live = (a: Awaiting): boolean => Date.now() - a.at <= OUTCOME_MS;
  return {
    sent(e, key) {
      const { pulse: _p, person_said_at: mark, ...row } = e;
      if (mark) {
        // A seat's lines merge until their outcome, field by field, the newer winning: a second
        // marked line keeps the first one's numbers it does not carry itself.
        const was = rows.get(key);
        const w = was && live(was) ? was : undefined;
        rows.set(key, {
          row: { ...w?.row, ...row },
          marks: [...(w?.marks ?? []), mark],
          subs: new Set([...(w?.subs ?? []), subOf(e.channel_id)]),
          at: Date.now(),
        });
        return;
      }
      const was = rows.get(key)?.row;
      if (was && typeof e.status === "string") delete was.status;
      if (was && e.usage) delete was.usage;
    },
    refused(channel, sub) {
      const mine = [...rows].filter(([, a]) => a.row.channel_id === channel);
      for (const [k, a] of mine) if (!live(a)) rows.delete(k);
      const awaiting = mine.filter(([, a]) => live(a));
      const bySub = sub ? awaiting.filter(([, a]) => a.subs.has(sub)) : [];
      const hit = bySub.length ? bySub : awaiting;
      for (const [k] of hit) rows.delete(k);
      return hit.map(([key, a]) => ({ key, row: a.row, marks: a.marks }));
    },
    drop(channel) {
      for (const [k, a] of rows) if (a.row.channel_id === channel) rows.delete(k);
    },
  };
}
