// Tact lines that carried a human mark (graph @nks/nks-dev, nodes #12604, #12635). The api
// refuses a tick line by an error frame naming `channel_id` and `sub` (mux_sub.rs) — a
// subscription, never a seat or a line — so a refusal is never pinned on one mark: every mark
// sent under that sub, any age, goes back to pending (the next register carries it; a duplicate
// is harmless, the server keeps the greatest), and the busy line and usage of each seat that
// went under it go again once, without the mark and never older than what went for it since.
// Correlating a refusal to its line awaits an api field.
import { type TickEntry } from "./muxtick.ts";

/** Marks kept per sub: the newest are enough to put back to pending. */
const MARKS_MAX = 64;

export interface Marks {
  /** A line went on the wire under the seat `key`. */
  sent(e: TickEntry, key: string): void;
  /** A refusal under `sub` (absent or unknown — every sub of the channel): out of the record. */
  refused(channel: string, sub?: string): { marks: string[]; rows: [string, TickEntry][] };
  drop(channel: string): void;
}

/** `subOf` — the subscription a channel's lines go under now. */
export function createMarks(subOf: (channel: string) => string | null): Marks {
  /** `${channel}\n${sub}` → the marks sent under it. */
  const marks = new Map<string, string[]>();
  /** Seat key → its marked lines' numbers, merged (the newer wins), and the subs they went under. */
  const seats = new Map<string, { row: TickEntry; subs: Set<string> }>();
  const subKey = (channel: string, sub: string | null): string => `${channel}\n${sub ?? ""}`;
  const ofChannel = <T>(m: Map<string, T>, channel: string, has: (k: string, v: T) => boolean) =>
    [...m].filter(([k, v]) => k.startsWith(`${channel}\n`) && has(k, v));
  return {
    sent(e, key) {
      const { pulse: _p, person_said_at: mark, ...row } = e;
      const was = seats.get(key);
      if (!mark) {
        if (was && typeof e.status === "string") delete was.row.status;
        if (was && e.usage) delete was.row.usage;
        return;
      }
      const sub = subKey(e.channel_id, subOf(e.channel_id));
      const list = [...(marks.get(sub) ?? []), mark].slice(-MARKS_MAX);
      marks.set(sub, list);
      seats.set(key, { row: { ...was?.row, ...row }, subs: new Set([...(was?.subs ?? []), sub]) });
    },
    refused(channel, sub) {
      const named = sub === undefined ? null : subKey(channel, sub);
      const known = !!named && marks.has(named);
      const hit = ofChannel(marks, channel, (k) => !known || k === named);
      for (const [k] of hit) marks.set(k, []); // the sub stays known: a repeat touches it only
      const subs = new Set(hit.map(([k]) => k));
      const went = ofChannel(seats, channel, (_, s) => [...s.subs].some((x) => subs.has(x)));
      for (const [k] of went) seats.delete(k);
      return { marks: hit.flatMap(([, m]) => m), rows: went.map(([k, s]) => [k, s.row]) };
    },
    drop(channel) {
      for (const [k] of ofChannel(marks, channel, () => true)) marks.delete(k);
      for (const [k] of ofChannel(seats, channel, () => true)) seats.delete(k);
    },
  };
}
