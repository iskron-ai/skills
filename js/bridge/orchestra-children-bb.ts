// The bb threads raised out of a lead's thread past a role's call (graph @nks/nks-dev, #14774): no
// run row speaks of them, bb's own tree does (parentThreadId). bb keeps no word of who opened a
// thread — a person in the app and an agent by `bb thread spawn` read the same — so an agent's
// spawn is noted here at its own command (stagegate.ts), and only a thread that one such command
// accounts for is known to be an agent's.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { seamRunDir } from "../shared/seam-entrance.ts";
import { bbRun } from "./orchestra-bb.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import { log } from "./streams.ts";

/** One child thread as `bb thread list` gives it. */
export interface BbChild {
  id: string;
  parent: string;
  title: string;
  status: string;
  /** Since when its status stands. */
  since: string;
  createdAt: number;
  path: string | null;
  /** A question to the person, a pin, a queued word: somebody still counts on the thread. */
  wanted: boolean;
}

const PAGE = 200;
const PAGES = 10;
const time = (v: unknown): number =>
  typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN;

function childOf(t: Record<string, unknown>): BbChild | null {
  if (typeof t.id !== "string" || typeof t.parentThreadId !== "string") return null;
  if (t.archivedAt || t.deletedAt) return null;
  const activity = (t.activity ?? {}) as Record<string, unknown>;
  const works = Object.values(activity).some((n) => typeof n === "number" && n > 0);
  const since = [t.statusChangedAt, t.updatedAt, t.createdAt].map(time).find(Number.isFinite);
  return {
    id: t.id,
    parent: t.parentThreadId,
    title: typeof t.title === "string" ? t.title : "",
    // Work beside the ended turn: the thread is not at rest.
    status: works ? "active" : String(t.status ?? ""),
    since: new Date(since ?? 0).toISOString(),
    createdAt: time(t.createdAt),
    path: typeof t.environmentPath === "string" ? t.environmentPath : null,
    wanted:
      !!t.hasPendingInteraction || !!t.pinnedAt || (!!t.queuedWork && t.queuedWork !== "none"),
  };
}

/** Its turn is over: with or without an error. */
export const atRest = (c: BbChild): boolean => c.status === "idle" || c.status === "error";

/** The living threads under these ones; null — the list was not read whole. One list for all of
 * them: a thread missed as the list moved between two pages is seen the next tact. */
export async function childThreads(
  bin: string,
  parents: ReadonlySet<string>,
): Promise<{ children: BbChild[]; living: Set<string> } | null> {
  const living = new Set<string>();
  const out = new Map<string, BbChild>();
  for (let n = 0; n < PAGES; n++) {
    const res = await bbRun(
      bin,
      [
        ...["thread", "list", "--include-hidden"],
        ...["--limit", String(PAGE), "--offset", String(n * PAGE), "--json"],
      ],
      undefined,
      10_000,
    );
    let page: Record<string, unknown>[];
    try {
      const got = res.code === 0 ? (JSON.parse(res.out) as unknown) : null;
      if (!Array.isArray(got)) return null;
      page = got as Record<string, unknown>[];
    } catch {
      return null;
    }
    for (const t of page) {
      if (typeof t.id === "string" && !t.archivedAt && !t.deletedAt) living.add(t.id);
      const c = childOf(t);
      if (c && parents.has(c.parent)) out.set(c.id, c);
    }
    if (page.length < PAGE) return { children: [...out.values()], living };
  }
  return null;
}

const KEEP_MS = 7 * 24 * 60 * 60_000;
/** The command is noted before it runs; the thread is made within this of it. */
const SPAWN_MS = 60_000;
/** Clocks of one machine: the daemon's and bb's. */
const SKEW_MS = 2_000;
/** How long a command's moment is kept: a thread of its window is decided a window and a skew
 * after its own making, which may be a window after the command. */
const SPAWN_KEEP_MS = 4 * SPAWN_MS;

/** What this machine knows of the threads agents raised and of the seats behind them. */
export interface Known {
  /** The moments an agent of the thread ran a spawn. */
  spawns: Record<string, number[]>;
  /** The seats a thread's sessions held — id to graph; `sat` — one of them was seen in a case. */
  seats: Record<string, { ids: Record<string, string>; at: number; sat?: boolean }>;
  /** The threads whose agents raised others: their children are looked after once they are gone. */
  leads: Record<string, { at: number }>;
  /** Whose a child thread is, decided once: true — an agent's own command made it. */
  children: Record<string, { agent: boolean; at: number }>;
}
const file = (authDir: string): string => join(seamRunDir(authDir), "orchestra-bb-spawns.json");
const obj = <T>(v: unknown): Record<string, T> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};

export function readKnown(authDir: string): Known {
  let v: Record<string, unknown> = {};
  try {
    v = obj(JSON.parse(readFileSync(file(authDir), "utf8")));
  } catch {
    /* none yet */
  }
  return {
    spawns: obj(v.spawns),
    seats: obj(v.seats),
    children: obj(v.children),
    leads: obj(v.leads),
  };
}

/** One change of the file; what a week has passed over goes. */
export function changeKnown(authDir: string, act: (k: Known) => void, now = Date.now()): void {
  try {
    const k = readKnown(authDir);
    const before = JSON.stringify(k);
    for (const [t, at] of Object.entries(k.spawns)) {
      const kept = at.filter((x) => now - x < KEEP_MS);
      if (kept.length) k.spawns[t] = kept;
      else delete k.spawns[t];
    }
    for (const all of [k.seats, k.children, k.leads])
      for (const [t, x] of Object.entries<{ at: number }>(all))
        if (now - x.at >= KEEP_MS) delete all[t];
    act(k);
    if (JSON.stringify(k) === before) return;
    mkdirSync(seamRunDir(authDir), { recursive: true, mode: 0o700 });
    const tmp = `${file(authDir)}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(k) + "\n", { mode: 0o600 });
    renameSync(tmp, file(authDir));
  } catch (e) {
    log(`the agents' bb spawns are not kept: ${(e as Error).message}`);
  }
}

/** An agent of this thread is about to raise another by its own command. */
export const noteSpawn = (authDir: string, thread: string, now = Date.now()): void =>
  changeKnown(
    authDir,
    (k) => {
      (k.spawns[thread] ??= []).push(now);
      k.leads[thread] = { at: now };
    },
    now,
  );

/** The seats these threads' live sessions stand now. */
export function noteSeats(
  k: Known,
  holders: readonly SeatHolder[],
  of: ReadonlySet<string>,
  now = Date.now(),
): void {
  for (const h of holders) {
    if (!h.thread || !of.has(h.thread) || !h.seats.length) continue;
    const seat = (k.seats[h.thread] ??= { ids: {}, at: now });
    for (const [n, id] of (h.ids ?? []).entries()) if (id) seat.ids[id] = h.realms?.[n] ?? "";
    // Hourly: the file is not rewritten each tact for a session that only goes on.
    if (now - seat.at > 60 * 60_000) seat.at = now;
  }
}

/** Decides whose the new threads are: an agent's, when one spawn of the parent's agent accounts for
 * it and for no other. A thread is decided once its window is past: by then every thread the
 * commands that could have made it had made stands on the list, decided or not, and the rivals are
 * counted among all of them — a command answers for one thread on whatever tact they are decided. */
export function settleChildren(k: Known, all: readonly BbChild[], now = Date.now()): void {
  const open = all.filter((c) => !k.children[c.id] && now - c.createdAt > SPAWN_MS + SKEW_MS);
  const within = (c: BbChild, at: number): boolean =>
    c.createdAt >= at - SKEW_MS && c.createdAt <= at + SPAWN_MS;
  for (const c of open) {
    const mine = (k.spawns[c.parent] ?? []).filter((at) => within(c, at));
    const rivals = all.filter((x) => x.parent === c.parent && mine.some((at) => within(x, at)));
    k.children[c.id] = { agent: mine.length > 0 && mine.length >= rivals.length, at: now };
  }
  for (const [t, at] of Object.entries(k.spawns))
    k.spawns[t] = at.filter((x) => now - x < SPAWN_KEEP_MS);
}
