// The human mark on a seat (graph @nks/nks-dev, nodes #12604, #12635): person_said_at rides a
// register only when it is newer than the mark the server accepted for that seat, and a refusal
// naming the field never blocks the seat — the register goes again once without it, and that
// mark is not sent again; the next human signal stamps a fresh one.
import { scoped } from "../shared/scope.ts";
import { keyOf, readHoldRecord, writeHoldRecord } from "./holdrecord.ts";
import { H } from "./holdstate.ts";
import { log } from "./streams.ts";

const M = scoped(() => ({
  accepted: new Map<string, string>(),
  /** Marks queued for the tact, not on the wire yet: memory only, never written as accepted. */
  handed: new Map<string, string>(),
  refused: null as string | null,
}));

type Seat = { realm?: unknown; karta?: unknown; name?: unknown };
const seatKey = (p: Seat | string): string =>
  typeof p === "string"
    ? p
    : keyOf(String(p.realm ?? ""), String(p.karta ?? ""), String(p.name ?? ""));

/** The mark the server accepted for the seat: this session's, else its hold record's (a restored seat). */
function acceptedOf(key: string): string {
  let v = M.accepted.get(key);
  if (v === undefined)
    M.accepted.set(key, (v = readHoldRecord(key, true)?.person_said_accepted ?? ""));
  return v;
}

/** The mark a register of the seat carries: newer than the accepted one and not refused; else none. */
export function markFor(p: Seat): { person_said_at?: string } {
  const key = seatKey(p);
  const taken = acceptedOf(key);
  const mark = H.personSaidAt;
  return mark && mark !== M.refused && mark > taken && mark > (M.handed.get(key) ?? "")
    ? { person_said_at: mark }
    : {};
}

/** A mark of a hold record returns with its seat: it never moves the session's mark backwards. */
export function adoptMark(mark: string | undefined): void {
  if (mark && (!H.personSaidAt || mark > H.personSaidAt)) H.personSaidAt = mark;
}

/** The server took `mark` for the seat (a register answered, a tick sent); the hold record keeps it. */
export function noteMarkAccepted(p: Seat | string, mark: unknown): void {
  const key = seatKey(p);
  if (typeof mark !== "string" || !mark || mark <= acceptedOf(key)) return;
  M.accepted.set(key, mark);
  const rec = readHoldRecord(key, true);
  if (rec) writeHoldRecord(key, { ...rec, person_said_accepted: mark }, false, rec.at);
}

/**
 * A mark queued for the tact: a register meanwhile does not carry it again, but it is not taken
 * until its frame is on the wire (noteMarkSent) — a daemon stopping first leaves the record as it
 * was, and the successor sends the mark. `undo` — it never left (no dispatcher after all).
 */
export function noteMarkHanded(key: string, mark: string): () => void {
  M.handed.set(key, mark);
  return () => {
    if (M.handed.get(key) === mark) M.handed.delete(key);
  };
}

/** The tact frame carrying `mark` went on the wire: taken by the seats it was queued for. */
export function noteMarkSent(mark: string): void {
  for (const [key, m] of [...M.handed]) {
    if (m !== mark) continue;
    M.handed.delete(key);
    noteMarkAccepted(key, mark);
  }
}

/** The server refused `mark`: it is not sent again (one journal line). */
export function noteMarkRefused(mark: unknown, how: string): void {
  if (typeof mark !== "string" || M.refused === mark) return;
  M.refused = mark;
  log(`person_said_at ${mark} refused by the server (${how}) — it goes no more`);
}

/** A refusal naming the field (api 0.218.0: 422 person_said_at_in_future). */
export const namesMark = (...said: unknown[]): boolean =>
  said.some((x) => typeof x === "string" && x.includes("person_said_at"));

/**
 * The answer to a register that carried `args.person_said_at`: taken — the seat's accepted mark;
 * refused by the mark — true, and the field is gone from `args` for the one retry.
 */
export function settleMark(
  args: Record<string, unknown>,
  ok: boolean,
  ...said: unknown[]
): boolean {
  const mark = args.person_said_at;
  if (typeof mark !== "string") return false;
  if (ok) return (noteMarkAccepted(args, mark), false);
  if (!namesMark(...said)) return false;
  noteMarkRefused(mark, "register");
  delete args.person_said_at;
  return true;
}
