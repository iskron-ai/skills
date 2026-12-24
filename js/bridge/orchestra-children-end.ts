// A lead that is gone leaves the threads it raised by hand (graph @nks/nks-dev, #14778): a clean one
// is ended by the bridge — its runtime stopped, its seat taken off, the thread archived; one with
// something left is not touched, only named with the reason. Gone is a fact read here: the lead's
// thread is over, its run has ended, or its seat sat in a case and sits in none. The end of a turn
// ends nobody.
import { type SeatHolds, seatHolds } from "../shared/api/places.ts";
import { BB_GONE_RE, bbRun } from "./orchestra-bb.ts";
import { archiveThread, stopRuntime } from "./orchestra-bb-proc.ts";
import { caseGet } from "./orchestra-case-read.ts";
import { agentsOwn, atRest, type BbChild, type Known } from "./orchestra-children-bb.ts";
import { endSeat } from "./orchestra-children-seat.ts";
import type { Run } from "./orchestra-run-types.ts";
import { git } from "./orchestra-tree-check.ts";
import { savedAt } from "./orchestra-tree-saved.ts";

/** What the thread's seats hold: added up; "gone" — none stands; null — not known or not read. */
export async function threadHolds(
  base: string,
  token: string,
  k: Known,
  thread: string,
): Promise<SeatHolds | "gone" | null> {
  const ids = Object.entries(k.seats[thread]?.ids ?? {});
  if (!ids.length) return null;
  const sum: SeatHolds = { cases: 0, lines: 0, asked: 0 };
  let stands = false;
  for (const [id, realm] of ids) {
    const got = await caseGet(token, (i) =>
      seatHolds(base, id, { ...i, headers: { ...i.headers, "x-nks-realm": realm } }),
    ).catch(() => null);
    if (!got) return null;
    if (got === "gone") continue;
    stands = true;
    sum.cases += got.cases;
    sum.lines += got.lines;
    sum.asked += got.asked;
  }
  return stands ? sum : "gone";
}

export const holdsAny = (h: SeatHolds | "gone" | null): boolean =>
  !!h && h !== "gone" && h.cases + h.lines + h.asked > 0;

/** bb itself says the thread is archived or deleted; anything unread — not known to be. */
async function threadOver(bin: string, thread: string): Promise<boolean> {
  const res = await bbRun(bin, ["thread", "show", thread, "--json"], undefined, 10_000);
  if (res.code !== 0) return BB_GONE_RE.test(`${res.err}\n${res.out}`);
  try {
    const got = JSON.parse(res.out) as { thread?: Record<string, unknown> };
    const t = got.thread ?? (got as Record<string, unknown>);
    return !!t.archivedAt || !!t.deletedAt;
  } catch {
    return false;
  }
}

/** The lead's exit, as this machine and the platform tell it. */
export async function leadGone(
  base: string,
  token: string,
  k: Known,
  bin: string,
  thread: string,
  /** The threads bb lists as living. */
  living: ReadonlySet<string>,
  run: Run | undefined,
): Promise<boolean> {
  // Off the list is no proof: the list may have moved between its pages.
  if (!living.has(thread) && (await threadOver(bin, thread))) return true;
  if (run) return run.state === "ended" || run.state === "no_seat";
  const holds = await threadHolds(base, token, k, thread);
  const seat = k.seats[thread];
  if (!holds || holds === "gone" || !seat) return false;
  if (holds.cases > 0) seat.sat = true;
  return !!seat.sat && holds.cases === 0;
}

/** Why the bridge does not end this child itself; null — it is clean. */
export async function keptWhy(
  k: Known,
  c: BbChild,
  holds: SeatHolds | "gone" | null,
  /** A session of its thread was seen holding a seat, its id known or not. */
  held: boolean,
): Promise<string | null> {
  if (!agentsOwn(k, c)) return "opener";
  if (c.status === "error") return "error";
  if (c.wanted || !atRest(c)) return "wanted";
  // A seat known to have stood but not read is not a clean one; none ever seen holds nothing.
  if (!holds && (k.seats[c.id] || held)) return "seat";
  if (holdsAny(holds)) return "holds";
  return c.path && (await savedAt(c.path, git)) ? null : "tree";
}

/** Ends a clean child; null — ended, else why it still stands. */
export async function endChild(
  base: string,
  token: string,
  k: Known,
  bin: string,
  c: BbChild,
): Promise<string | null> {
  if (!(await stopRuntime(bin, c.id))) return "bb";
  for (const [id, realm] of Object.entries(k.seats[c.id]?.ids ?? {}))
    if (!(await endSeat(base, token, realm, id))) return "seat";
  return (await archiveThread(bin, c.id)) ? null : "bb";
}
