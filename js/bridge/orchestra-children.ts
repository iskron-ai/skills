// The pulse of a lead's units (graph @nks/nks-dev, #14774, #14775): which of the units raised from
// its seat stand and need its hand — fell, asleep with nothing to wake them, never let go. The
// tact lays it in the daemon's memory for every lead whose session lives here; the session's next
// tool reply carries it (childrenpulse.ts). A fact of this machine: nothing is woken or ended here.
import { CHILDREN, type PulseUnit } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { bbBin } from "./orchestra-bb.ts";
import { threadHeld } from "./orchestra-bb-parents.ts";
import {
  atRest,
  changeKnown,
  childThreads,
  noteSeats,
  readKnown,
  settleChildren,
} from "./orchestra-children-bb.ts";
import { endChild, holdsAny, keptWhy, leadGone, threadHolds } from "./orchestra-children-end.ts";
import { readHeld } from "./orchestra-held-share.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import type { Run } from "./orchestra-run-types.ts";
import { LIVE } from "./orchestra-runs.ts";

/** One unit that needs its lead's hand; `id` — its run's key or its thread. */
export type Unit = PulseUnit & { id: string };

/** A session that may lead: its bb thread and its seats' addresses. */
export type Lead = Pick<SeatHolder, "thread" | "addresses">;

const FELL_MS = 24 * 60 * 60_000;
/** A turn that has only just ended may yet be told on. */
const REST_MS = 60_000;

/** The lead whose call raised this run: its thread where known, else its seat's address. */
export const raisedBy = (r: Run, l: Lead): boolean =>
  r.bb_parent ? r.bb_parent === l.thread : !!r.author && !!l.addresses?.includes(r.author);

/** The run's end was none of ours or a person's: its turn failed, or its session cannot return. */
const fell = (r: Run, now: number): boolean =>
  (r.state === "ended" || r.state === "no_seat") &&
  !r.foreign_stop &&
  !!r.end &&
  ["client_exited", "session_lost"].includes(r.end.cause) &&
  now - Date.parse(r.end.at) < FELL_MS;

/** A later live or sleeping run of the same role in the same case carries the work. */
const followed = (r: Run, runs: Record<string, Run>): boolean =>
  Object.values(runs).some(
    (x) =>
      x !== r &&
      x.realm === r.realm &&
      x.room.toLowerCase() === r.room.toLowerCase() &&
      x.karta === r.karta &&
      Date.parse(x.at) > Date.parse(r.at) &&
      (LIVE.includes(x.state) || x.state === "dormant"),
  );

/** A live session of this daemon already holds the sleeping row's thread or its seat — a person's
 * word opened the thread (#14753): the row lags behind, the thread is not asleep. */
const inHand = (r: Run, holders: readonly SeatHolder[]): boolean =>
  holders.some(
    (h) =>
      (!!r.bb?.thread && h.thread === r.bb.thread) ||
      (!!r.standing_id && !!h.ids?.includes(r.standing_id)),
  );

async function runUnit(
  base: string,
  token: string,
  key: string,
  r: Run,
  runs: Record<string, Run>,
  holders: readonly SeatHolder[],
  now: number,
): Promise<Unit | null> {
  const down = fell(r, now) && !followed(r, runs);
  if (!down && r.state !== "dormant") return null;
  if (!down && inHand(r, holders)) return null;
  const held = await readHeld(base, token, r, now);
  if (!held?.key || (!down && held.waits)) return null;
  // Its own dispatched cases stand open: their entries wake it (orchestra-child-cases.ts).
  if (!down && Object.keys(r.dormant?.children ?? {}).length) return null;
  return {
    kind: down ? "fell" : "asleep",
    id: key,
    ...(r.bb?.thread ? { thread: r.bb.thread } : {}),
    ...(r.bb_title ? { title: r.bb_title } : {}),
    karta: r.karta,
    room: r.room,
    key: held.key,
    since: (down ? r.end?.at : r.dormant?.since) ?? r.at,
  };
}

/** What each lead's units need now; by the lead's thread, else by its seat's address. */
const pulses = new Map<string, Unit[]>();
const keysOf = (l: Lead): string[] => (l.thread ? [l.thread] : (l.addresses ?? []));

export const pulseOf = (l: Lead): Unit[] =>
  keysOf(l)
    .map((k) => pulses.get(k))
    .find((u) => u) ?? [];

/** Every lead's pulse, for the orchestrator's status. */
export const pulsesNow = (): [string, Unit[]][] => [...pulses].filter(([, u]) => u.length);

/** One tact over every lead's units: the clean threads of a lead that is gone are ended
 * (orchestra-children-end.ts), the rest told. `holders` — the sessions living in this daemon;
 * `realms` — the graphs this tact read. An unread bb keeps what the last tact knew of it. */
export async function stepChildren(
  authDir: string,
  base: string,
  token: string,
  runs: Record<string, Run>,
  holders: readonly SeatHolder[],
  realms: readonly string[],
  now = Date.now(),
): Promise<string[]> {
  const said: string[] = [];
  const taken = new Map<string, Unit[]>();
  const add = (l: Lead, u: Unit): void => {
    const [name] = keysOf(l);
    if (name && !taken.get(name)?.some((x) => x.id === u.id))
      taken.set(name, [...(taken.get(name) ?? []), u]);
  };
  const read = new Map<Run, Unit | null>();
  for (const l of holders)
    for (const [key, r] of Object.entries(runs)) {
      if (!realms.includes(r.realm) || !raisedBy(r, l)) continue;
      if (!read.has(r)) read.set(r, await runUnit(base, token, key, r, runs, holders, now));
      const u = read.get(r);
      if (u) add(l, u);
    }
  const loose = await looseUnits(authDir, base, token, runs, holders, said, now);
  for (const l of holders)
    for (const u of loose ?? pulseOf(l).filter((x) => x.kind === "unreleased"))
      if (!loose || (u as { lead?: string }).lead === l.thread) add(l, u);
  pulses.clear();
  for (const l of holders) {
    const units = taken.get(keysOf(l)[0] ?? "");
    for (const k of units ? keysOf(l) : []) pulses.set(k, units ?? []);
  }
  // Left by a lead with nobody above it here: the orchestrator's status still names them.
  for (const u of loose ?? [])
    if (!holders.some((l) => l.thread === u.lead))
      pulses.set(u.lead, [...(pulses.get(u.lead) ?? []), u]);
  return said;
}

/** The threads raised past a role's call and not let go, each under the lead that hears of it;
 * null — bb was not read. */
async function looseUnits(
  authDir: string,
  base: string,
  token: string,
  runs: Record<string, Run>,
  holders: readonly SeatHolder[],
  said: string[],
  now: number,
): Promise<(Unit & { lead: string })[] | null> {
  const byThread = new Map(
    Object.values(runs).flatMap((r) => (r.bb?.thread ? [[r.bb.thread, r] as const] : [])),
  );
  const before = readKnown(authDir);
  const parents = new Set([
    ...holders.flatMap((h) => (h.thread ? [h.thread] : [])),
    ...Object.keys(before.leads),
  ]);
  const bin = parents.size ? bbBin(binOf(runs)) : null;
  if (!bin) return [];
  const listed = await childThreads(bin, parents);
  if (!listed) return null;
  const children = listed.children.filter((c) => !byThread.has(c.id));
  const works = new Set(holders.flatMap((h) => (h.works && h.thread ? [h.thread] : [])));
  // Laid at once, not after the reads below: a spawn noted meanwhile must not be written over.
  let known = before;
  changeKnown(
    authDir,
    (k) => {
      noteSeats(k, holders, new Set([...parents, ...children.map((c) => c.id)]), now);
      settleChildren(k, children, now);
      known = k;
    },
    now,
  );
  const out: (Unit & { lead: string })[] = [];
  const gone = new Map<string, boolean>();
  for (const c of children) {
    if (!atRest(c) || works.has(c.id) || now - Date.parse(c.since) < REST_MS) continue;
    const run = byThread.get(c.parent);
    if (!gone.has(c.parent))
      gone.set(c.parent, await leadGone(base, token, known, bin, c.parent, listed.living, run));
    const holds = await threadHolds(base, token, known, c.id);
    let kept: string | null = null;
    if (gone.get(c.parent)) {
      kept = await keptWhy(known, c, holds, threadHeld(authDir, c.id));
      kept ??= await endChild(base, token, known, bin, c);
      if (!kept) {
        said.push(words(CHILDREN).ended(c.id, c.title));
        continue;
      }
    } else if (holdsAny(holds)) continue;
    const lead = gone.get(c.parent) ? (run?.bb_parent ?? c.parent) : c.parent;
    out.push({
      kind: "unreleased",
      id: c.id,
      thread: c.id,
      title: c.title,
      since: c.since,
      ...(kept ? { kept } : {}),
      lead,
    });
  }
  const sat = Object.keys(known.seats).filter((t) => known.seats[t].sat);
  changeKnown(authDir, (k) => {
    for (const t of sat) if (k.seats[t]) k.seats[t].sat = true;
  });
  return out;
}

/** The bb this machine's launches ran by, where a description named one. */
export const binOf = (runs: Record<string, Run>): string | undefined =>
  Object.values(runs)
    .filter((r) => r.bb?.bin)
    .at(-1)?.bb?.bin;
