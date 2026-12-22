import { extractThreadIdFromCwd, parseStandingKey, type BridgePlace } from "./bridge.ts";

export interface Refusal {
  code: string;
  message: string;
  hint: string;
}

/** The name an orchestrator launch's seat gets (`<host>.<repo>.<model>.run-<12 hex>`). */
const LAUNCH_NAME = /\.run-[0-9a-f]{12}$/u;

/**
 * Whether this plugin may hold a seat's door. An orchestrator launch's seat is not its: the
 * bridge's orchestrator wakes that thread itself, and a second watcher would wake it twice.
 * A bridge newer than 8.38.1 says so (`orchestra` in status); an older one says nothing, and
 * then the launch's seat name tells — as it does for a seat status does not list.
 */
export function refuseAttach(standingKey: string, place: BridgePlace | undefined): Refusal | null {
  const name = place?.name ?? parseStandingKey(standingKey)?.name ?? "";
  const launch = place?.orchestra ?? LAUNCH_NAME.test(name);
  if (!launch) return null;
  return {
    code: "orchestra_run",
    message: `${standingKey} is an orchestrator launch's seat: the bridge's orchestrator wakes its thread`,
    hint: "Nothing to attach: end your turn, the orchestrator wakes this thread on the next word.",
  };
}

/**
 * The bridge's places for an attach. Unreadable, nothing attaches: without them the plugin
 * cannot tell an orchestrator launch's seat, and attaching one would wake its thread twice.
 */
export async function attachPlaces(read: () => Promise<BridgePlace[]>): Promise<BridgePlace[] | Refusal> {
  try {
    return await read();
  } catch (err) {
    return {
      code: "bridge_status_failed",
      message: `iskron-bridge status --json failed: ${err instanceof Error ? err.message : String(err)}`,
      hint: "Run `node ~/.iskron-bridge/iskron-bridge.mjs status` to see why; attach again when it answers.",
    };
  }
}

/**
 * Seats to attach on their own: held, nobody listening, not an orchestrator launch, in a
 * personal-workspace thread, not bound yet and not detached by hand.
 */
export function autoAttachable(
  places: readonly BridgePlace[],
  isBound: (standingKey: string) => boolean,
  detached: ReadonlySet<string>,
): Array<{ place: BridgePlace; threadId: string }> {
  const out: Array<{ place: BridgePlace; threadId: string }> = [];
  for (const place of places) {
    if (place.listening || place.harness.includes("opencode")) continue;
    if (refuseAttach(place.standingKey, place)) continue;
    if (detached.has(place.standingKey) || isBound(place.standingKey)) continue;
    const threadId = extractThreadIdFromCwd(place.cwd);
    if (threadId) out.push({ place, threadId });
  }
  return out;
}
