// A narrow mediator root and the plugin's one shared catalog (graph @nks/nks-dev, node
// #13267): the root's bridge lists only its own profile, so the catalog every session of
// the plugin shares would hide the graph read tools and the case tools from children too —
// while a child with its own satellite bridge is narrowed by the server alone (graph,case).
// A narrow landing merges one satellite listing under the root's own entries; a call by the
// root itself, or by a child with no satellite of its own, is judged by the root session's
// own profile and refused before any bridge — the shared catalog is never the authority.
import { ORACLE_WORDS, tool } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import {
  isNarrowMediatorCaps,
  parseCapSet,
  resolveEffectiveCaps,
} from "../shared/mediator-lifecycle.ts";
import { resolveSessionCapabilities } from "../shared/session-caps.ts";
import { listTools } from "./bridge-io.ts";
import { STAND_TOOL } from "./satellite.ts";
import type { Slot } from "./slot.ts";

/** The graph's read tools a satellite's set carries (#12111); a narrow profile hides them. */
const READ_TOOLS = ["look", "orient", "search", "semantic_search", "history"].map(tool);
const CASE_TOOLS = [tool("case"), tool("channel")];
const SETTINGS_TOOLS = [tool("realm"), tool("org"), tool("admin"), tool("me")];
/** What a narrow landing takes from the satellite listing: the graph reads and the case pair. */
const SATELLITE_SET = new Set([...READ_TOOLS, ...CASE_TOOLS]);

const nameOf = (t: unknown): string => String((t as { name?: unknown } | null)?.name ?? "");

/** A landing narrow enough to need the satellite's set: an oracle profile without the graph reads. */
export function narrowLanding(list: readonly unknown[]): boolean {
  const names = new Set(list.map(nameOf));
  return names.has(tool("oracle")) && READ_TOOLS.some((n) => !names.has(n));
}

/** The satellite listing under the root's own: the root's entries win on a name clash. */
export function underRoot(root: readonly unknown[], satellite: readonly unknown[]): unknown[] {
  const names = new Set(root.map(nameOf));
  return [
    ...root,
    ...satellite.filter((t) => {
      const name = nameOf(t);
      return SATELLITE_SET.has(name) && !names.has(name);
    }),
  ];
}

/**
 * One landing (relist.ts): a narrow list takes one satellite listing under it — the caller
 * provides the listing, a bridge raised with the satellite args. null leaves the list as it
 * landed, no merge: the root keeps its own tools, children keep the old refusal.
 */
export async function mergeNarrow(
  list: unknown[],
  satellite: () => Promise<readonly unknown[] | null>,
): Promise<unknown[]> {
  if (!narrowLanding(list)) return list;
  const extra = await satellite().catch(() => null);
  return extra ? underRoot(list, extra) : list;
}

/** How long a landing waits for the satellite listing's bridge: a slow or stuck answer leaves the catalog narrow for that landing, never empty or hanging. */
const SAT_LIST_MS = 15_000;

/**
 * The satellite listing of a narrow landing (#13267): one bridge raised with the satellite
 * args lists the graph,case set and goes down with the answer. The slot is marked a child,
 * so a stray list_changed of its own never relists the catalog by it (relist.ts catalogSlot).
 */
export function satelliteLister(doors: {
  spawn: (args: string[]) => Slot;
  ready: (slot: Slot) => Promise<void>;
  stopped: () => boolean;
}): () => Promise<unknown[] | null> {
  return function satelliteList(): Promise<unknown[] | null> {
    if (doors.stopped()) return Promise.resolve(null);
    const slot = doors.spawn(["--satellite"]);
    slot.child = true;
    const listing = (async () => {
      await doors.ready(slot);
      return await listTools(slot.bridge);
    })();
    let fire = (): void => {};
    const cap = new Promise<null>((r) => (fire = () => r(null)));
    const timer = setTimeout(fire, SAT_LIST_MS);
    timer.unref?.();
    return Promise.race([listing, cap])
      .catch(() => null)
      .finally(() => {
        clearTimeout(timer);
        slot.ownStop = true;
        slot.bridge.stop();
      });
  };
}

/** Whether a session profile allows a tool — the plugin's mirror of the bridge's own rule. */
export function profileAllows(name: string, caps: Set<string>): boolean {
  if (name === STAND_TOOL) return true;
  if (name === tool("oracle")) return caps.has("oracle");
  if (name === tool("collab")) return caps.has("collab") || caps.has("secretary");
  if (CASE_TOOLS.includes(name)) return caps.has("case");
  if (SETTINGS_TOOLS.includes(name))
    return (
      caps.has("settings") || (caps.has("graph") && (name === tool("realm") || name === tool("me")))
    );
  return caps.has("graph");
}

/** The profile's own tools, the summary form of the bridge's refusal (bridge/narrow.ts). */
function shownTools(caps: Set<string>): string {
  const shown = [STAND_TOOL];
  if (caps.has("oracle")) shown.push(tool("oracle"));
  if (caps.has("collab") || caps.has("secretary")) shown.push(tool("collab"));
  if (caps.has("case")) shown.push(...CASE_TOOLS);
  if (caps.has("settings")) shown.push(...SETTINGS_TOOLS);
  return shown.sort().join(", ");
}

/**
 * The refusal for a call outside the calling root's own profile (#13267) — the wording the
 * bridge gives such a call (outsideSetRefusal). null — the profile allows the tool, or no
 * narrow profile stands.
 */
export function outsideProfile(name: string, profile: string | undefined): string | null {
  if (!profile || !isNarrowMediatorCaps(profile)) return null;
  const caps = parseCapSet(profile);
  return profileAllows(name, caps)
    ? null
    : words(ORACLE_WORDS).outsideCapability(name, profile, shownTools(caps));
}

/**
 * The refusal that judges a call by the root session's own profile: resolveSessionCapabilities
 * of the root — never the merged catalog, which is shared and must not become the authority.
 * `dir` — the root's directory, as the oracle guard finds it (oracle-guard.ts).
 */
export async function rootProfileRefusal(
  name: string,
  root: string,
  dir: () => Promise<string | null>,
  auth: string,
): Promise<string | null> {
  const d = await dir();
  const profile = resolveSessionCapabilities(
    root,
    () => (d ? resolveEffectiveCaps(undefined, d, auth) : undefined),
    auth,
  );
  return outsideProfile(name, profile);
}
