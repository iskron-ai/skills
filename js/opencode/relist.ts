// The shared tool catalog's relisting and publication (graph @nks/nks-dev, #12111, #5406).
//
// Which bridge relists: a root's, which sees every group. A child's list_changed (a satellite:
// graph,case) is neither narrowing nor lost — it relists by its root's bridge, found in any
// instance of the process (twins.ts `heldInProcess`, the lookup the moved child's reads use), else
// a root of this instance or the spare; the child's own bridge rereads its list too, the answer
// dropped, so its next change is heard as well. No full bridge at hand — the change stays pending
// and the next call through a full (non-child) bridge relists. Fetches go one at a time.
//
// Publication is each instance's own choke point: every list that lands in an instance's catalog
// — its first list, its relists, a list fetched by another instance through a bridge this one owns
// — goes through this instance's one serialized queue and `applyList` (the asked_at rule, the
// commit only after reload). A publish that fails leaves THIS instance pending; its next call
// through a full bridge relists.
/* eslint-disable @typescript-eslint/no-explicit-any -- globalThis registry */
import { GLOBAL_PREFIX, OPENCODE, PLUGIN } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { applyList, type Catalog, listTools } from "./bridge-io.ts";
import type { Slot } from "./slot.ts";
import { heldInProcess, slotOwners } from "./twins.ts";

/** One list into an instance's catalog, with the moment it was asked. */
export type Publish = (list: unknown[], askedAt: number) => Promise<boolean>;

/** Each instance's publish queue by its slots map (twins.ts `slotOwners` names a slot's map). */
const publishers = (): WeakMap<object, Publish> =>
  ((globalThis as any)[`${GLOBAL_PREFIX}Publishers`] ??= new WeakMap<object, Publish>());

/** The slot whose bridge relists on a list_changed heard by `heard`; none — null. */
export async function catalogSlot(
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

export interface RelistDoors {
  slots: ReadonlyMap<string, Slot>;
  spare: () => Slot | null;
  rootOf: (session: string) => Promise<string>;
  state: Catalog;
  reload: () => Promise<void>;
  say: (text: string, level: "info" | "warning") => void;
  /** The plugin is not stopped: after a stop — no replacement, no word. */
  live: () => boolean;
}

export function createRelist(d: RelistDoors) {
  let pending = false;
  let queue: Promise<unknown> = Promise.resolve();
  /** This instance's one publish queue; false — not published (the caller may retry itself). */
  const publish: Publish = (list, askedAt) => {
    const step = queue.then(async () => {
      if (!d.live()) return true;
      try {
        if ((await applyList(d.state, list, askedAt, d.reload)) === "changed")
          d.say(words(OPENCODE).serverChanged(list.length), "info");
        return true;
      } catch (e) {
        pending = true; // not published: this instance's next full-bridge call relists
        if (d.live()) d.say(words(PLUGIN).relistFailed((e as Error).message), "warning");
        return false;
      }
    });
    queue = step;
    return step;
  };
  publishers().set(d.slots, publish);

  let fetching = false;
  let next: Slot | null = null;
  const run = async (s: Slot): Promise<void> => {
    if (fetching) return void (next = s);
    fetching = true;
    try {
      const askedAt = Date.now();
      const list = await listTools(s.bridge);
      const owner = slotOwners().get(s);
      const other = owner && owner !== d.slots ? publishers().get(owner) : undefined;
      // The bridge's own instance had its server mark cleared by this list: it publishes it too.
      if (other) void other(list, askedAt);
      await publish(list, askedAt);
    } catch (e) {
      pending = true; // refused: the next full-bridge call retries
      if (d.live()) d.say(words(PLUGIN).relistFailed((e as Error).message), "warning");
    } finally {
      fetching = false;
    }
    const again = next;
    next = null;
    if (again) await run(again);
  };
  return {
    publish,
    relist(s: Slot): void {
      void catalogSlot(s, d.slots, d.spare(), d.rootOf).then((b) => {
        if (b) return run(b);
        pending = true;
      });
    },
    /** After a call through `s`: a full bridge relists a change kept pending. */
    afterCall(s: Slot): void {
      if (!pending || s.child || s.bridge.failure) return;
      pending = false;
      void run(s);
    },
  };
}
