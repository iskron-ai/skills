// One session's bridge — a slot of the "tools" half (tools.ts); the type stands apart so
// that modules tools.ts calls (twins.ts, half.ts) take it without an import cycle.
import { envName, GLOBAL_PREFIX, OPENCODE, PRODUCT } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { type KeptSlot, WATCH_MS } from "./keep.ts";
import type { SatelliteSlot } from "./satellite.ts";
import { heldInProcess, slotOwners } from "./twins.ts";

/**
 * The bridge of a session long silent and holding nothing is released. Invariant:
 * IDLE_MS > WATCH_MS — the hearing watchdog (keep.ts) looks at a slot that stood more
 * often than the reaper shrinks it, or a bridge that lost its seat would go before the return.
 */
export const IDLE_MS = Number(process.env[envName("BRIDGE_IDLE_MS")] || 30 * 60_000);
if (IDLE_MS <= WATCH_MS)
  process.stderr.write(`[${PRODUCT}/warning] ${words(OPENCODE).idleShort(IDLE_MS, WATCH_MS)}\n`);
/** The idle reaper's step; the variable is for probes. */
export const REAP_MS = Number(process.env[envName("BRIDGE_REAP_MS")] || 60_000);

/** One session's bridge. */
export interface Slot extends KeptSlot, SatelliteSlot {
  /** The handshake passed — tools may be called. */
  ready: Promise<unknown>;
  /** The root session the bridge belongs to; null — not given to anyone yet. */
  session: string | null;
  lastCall: number;
  /** Calls in flight — a bridge in the middle of a call is not given to the reaper. */
  busy: number;
  /** Stopped by the plugin itself — its exit is not a loss of hearing. */
  ownStop: boolean;
}

/**
 * The bridge that relists the shared tool catalog on a list_changed heard by `heard` (#12111): a
 * root's, which sees every group. A child's (a satellite: graph,case) is not lost — it relists by
 * a root's bridge, so definitions do not go stale while only the child is active; none — nothing.
 * The child's own bridge rereads its list too, the answer dropped: a bridge tells a change once
 * until its list is read again, and its next change must be heard as well. The child's root is
 * found in any instance of the process — the lookup its reads use (twins.ts `heldInProcess`,
 * moves.ts `farRoot`): a child moved to another folder relists by its root's bridge there.
 */
export async function catalogBridge(
  heard: Slot,
  slots: ReadonlyMap<string, Slot>,
  spare: Slot | null,
  rootOf: (session: string) => Promise<string>,
): Promise<Slot | null> {
  if (!heard.child) return heard;
  void heard.bridge.request("tools/list", {}).catch(() => {});
  const root = heard.session ? await rootOf(heard.session).catch(() => null) : null;
  const held = root ? heldInProcess(root) : null;
  if (held && !held.bridge.failure) return held;
  for (const s of slots.values()) if (!s.child && !s.bridge.failure) return s;
  return spare && !spare.bridge.failure ? spare : null;
}

/** A list as it was asked: the instance's catalog takes it through its one choke point. */
export type TakeList = (list: unknown[], askedAt: number) => void;
/** Each instance's catalog door, by its slots map (twins.ts `slotOwners` names a slot's map). */
const catalogs = (): WeakMap<object, TakeList> =>
  ((globalThis as Record<string, unknown>)[`${GLOBAL_PREFIX}Catalogs`] ??=
    new WeakMap()) as WeakMap<object, TakeList>;

/**
 * An instance's relisting (#12111): `relist` on a bridge's list_changed; no full bridge at hand —
 * the change is kept pending, and `afterCall` relists by the next full (non-child) bridge a call
 * went through: a change heard while no root bridge stood is never lost. Rereads go one at a
 * time: a change heard during one schedules exactly one more, so an older answer never lands
 * after a newer one, in the catalog or in its cache on disk. A relist through a bridge another
 * instance owns (a moved satellite's root) cleared that session's mark on the server: the list
 * goes to that instance's catalog too (`take`, the asked_at rule), or it would stay stale.
 */
export function createRelist(
  slots: ReadonlyMap<string, Slot>,
  spare: () => Slot | null,
  rootOf: (session: string) => Promise<string>,
  reread: (bridge: Slot["bridge"], also?: TakeList) => Promise<boolean>,
  take: TakeList,
) {
  catalogs().set(slots, take);
  let pending = false;
  let running = false;
  let next: Slot | null = null;
  const run = async (s: Slot): Promise<void> => {
    if (running) return void (next = s);
    running = true;
    try {
      const owner = slotOwners().get(s);
      const also = owner && owner !== slots ? catalogs().get(owner) : undefined;
      // A refused relist keeps the change pending: the next full-bridge call retries it.
      if (!(await reread(s.bridge, also))) pending = true;
    } finally {
      running = false;
    }
    const again = next;
    next = null;
    if (again) await run(again);
  };
  const relist = (s: Slot): void =>
    void catalogBridge(s, slots, spare(), rootOf).then((b) => {
      if (b) return run(b);
      pending = true;
    });
  return {
    relist,
    afterCall(s: Slot): void {
      if (!pending || s.child || s.bridge.failure) return;
      pending = false;
      void run(s);
    },
  };
}
