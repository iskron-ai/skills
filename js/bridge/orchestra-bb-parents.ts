// Which bb thread called an agent (graph @nks/nks-dev, #14523): bb's list shows a raised thread
// under its caller's. The machine's own knowledge — it lies beside the run registry, survives the
// daemon and the caller's session, and never goes to the server. `callers` — the thread behind a
// seat address, `asks` — the thread that invited a role from that address, both kept a week past
// the last sight; `calls` — a queued call bound to its thread the first time a tact sees it, so a
// later holder of the address is not taken for the caller. A bound call leaves when its run row
// carries the parent (Run.bb_parent) or the call is gone from its graph's queue.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { seamRunDir } from "../shared/seam-entrance.ts";
import { launchSuffix } from "../shared/spawned-for.ts";
import { platformCall } from "./orchestra-inherit.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import type { Run } from "./orchestra-run-types.ts";
import { runKey } from "./orchestra-runs.ts";
import { sameTreePath } from "./orchestra-tree-path.ts";
import { log } from "./streams.ts";

type Row = Record<string, unknown>;
interface Seen {
  thread: string;
  at: number;
}
interface Known {
  callers: Record<string, Seen>;
  asks: Record<string, Seen>;
  /** null — seen in the queue with no thread known: it stays a root one. */
  calls: Record<string, string | null>;
}

const KEEP_MS = 7 * 24 * 60 * 60_000;
/** A thread seen again renews its record no oftener than this. */
const RENEW_MS = 60 * 60_000;

const file = (authDir: string): string => join(seamRunDir(authDir), "orchestra-bb-parents.json");
const obj = <T>(v: unknown): Record<string, T> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};

/** Unreadable is nothing known: a thread goes to the root of the list, no launch is lost. */
function read(authDir: string): Known {
  let f: Row = {};
  try {
    f = obj(JSON.parse(readFileSync(file(authDir), "utf8")));
  } catch {
    /* none yet */
  }
  return { callers: obj(f.callers), asks: obj(f.asks), calls: obj(f.calls) };
}

/** One change of the file, written only when something moved. */
function change(authDir: string, act: (k: Known) => void): void {
  try {
    const k = read(authDir);
    const before = JSON.stringify(k);
    act(k);
    const after = JSON.stringify(k);
    if (after === before) return;
    mkdirSync(seamRunDir(authDir), { recursive: true, mode: 0o700 });
    const tmp = `${file(authDir)}.${randomUUID()}.tmp`;
    writeFileSync(tmp, after + "\n", { mode: 0o600 });
    renameSync(tmp, file(authDir));
  } catch (e) {
    log(`the callers' bb threads are not kept: ${(e as Error).message}`);
  }
}

function seen(at: Record<string, Seen>, key: string, thread: string | null): void {
  const had = at[key];
  if (!thread) delete at[key];
  else if (had?.thread !== thread || Date.now() - had.at > RENEW_MS)
    at[key] = { thread, at: Date.now() };
}

const askKey = (address: string, realm: string, karta: number): string =>
  `${address}|${realm}|${karta}`;

/** A session's own seats and its thread (null — not under bb: the address is no thread's now);
 * `asked` — the roles its accepted invite named. */
export function noteCaller(
  authDir: string,
  addresses: readonly string[],
  thread: string | null,
  asked?: { realm: string; kartas: readonly number[] },
): void {
  change(authDir, (k) => {
    for (const a of addresses) {
      seen(k.callers, a, thread);
      for (const karta of asked?.kartas ?? []) seen(k.asks, askKey(a, asked!.realm, karta), thread);
    }
  });
}

/** The thread of a session: its own environment's, else the launch whose tree it works in — a
 * provider that hands its bridge no environment (#13431). */
export const threadOf = (
  runs: Record<string, Run>,
  thread: string | null | undefined,
  cwd: string | null | undefined,
): string | null =>
  thread ||
  (cwd &&
    Object.values(runs).find((r) => r.bb?.thread && sameTreePath(r.worktree, cwd))?.bb?.thread) ||
  null;

function callerOf(k: Known, row: Row, runs: Record<string, Run>): string | null {
  const author = typeof row.author === "string" ? row.author : "";
  if (!author) return null;
  // A launch's seat carries its call's own suffix: the registry names its thread by itself.
  const own = Object.values(runs).find(
    (r) =>
      r.bb?.thread &&
      [r.invite, r.pair].some(
        (n) => n && author.endsWith(launchSuffix({ room: r.room, invite: n })),
      ),
  );
  if (own) return own.bb?.thread ?? null;
  const ask = askKey(author, String(row.realm), Number(row.karta));
  const thread = k.asks[ask]?.thread ?? k.callers[author]?.thread ?? null;
  delete k.asks[ask];
  return thread;
}

/** The queue's rows of this tact get their caller's thread (`bb_parent`); the platform's own call
 * takes its earlier run's instead (orchestra-inherit.ts). `whole` — the graphs read whole. */
export function bindParents(
  authDir: string,
  start: Row[],
  runs: Record<string, Run>,
  holders: readonly SeatHolder[],
  whole: readonly string[],
): void {
  change(authDir, (k) => {
    for (const h of holders)
      for (const a of h.addresses ?? []) seen(k.callers, a, threadOf(runs, h.thread, h.cwd));
    const queued = new Set<string>();
    for (const row of start) {
      const key = runKey(String(row.realm), String(row.room), Number(row.invite));
      if (runs[key] || platformCall(row)) continue;
      queued.add(key);
      if (!Object.hasOwn(k.calls, key)) {
        const thread = callerOf(k, row, runs);
        // A machine with no bb thread seen keeps no file.
        if (thread || Object.keys(k.callers).length) k.calls[key] = thread;
      }
      if (k.calls[key]) row.bb_parent = k.calls[key];
    }
    for (const key of Object.keys(k.calls))
      if (runs[key] || (!queued.has(key) && whole.some((r) => key.startsWith(`${r}|`))))
        delete k.calls[key];
    for (const at of [k.callers, k.asks])
      for (const [key, s] of Object.entries(at)) if (!(Date.now() - s.at < KEEP_MS)) delete at[key];
  });
}
