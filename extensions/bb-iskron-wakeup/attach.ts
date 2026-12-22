import { extractThreadIdFromCwd, type BridgePlace } from "./bridge.ts";

export interface Refusal {
  code: string;
  message: string;
  hint: string;
}

/**
 * Whether this plugin may hold a seat's door. An orchestrator launch's seat is not its: the
 * bridge's orchestrator wakes that thread itself, and a second watcher would wake it twice.
 */
export function refuseAttach(place: BridgePlace | undefined): Refusal | null {
  if (!place?.orchestra) return null;
  return {
    code: "orchestra_run",
    message: `${place.standingKey} is an orchestrator launch's seat: the bridge's orchestrator wakes its thread`,
    hint: "Nothing to attach: end your turn, the orchestrator wakes this thread on the next word.",
  };
}

/**
 * Seats to attach on their own: held, nobody listening, not an orchestrator launch, in a
 * personal-workspace thread, not bound yet and not detached by hand during this plugin's life.
 */
export function autoAttachable(
  places: readonly BridgePlace[],
  isBound: (standingKey: string) => boolean,
  detached: ReadonlySet<string>,
): Array<{ place: BridgePlace; threadId: string }> {
  const out: Array<{ place: BridgePlace; threadId: string }> = [];
  for (const place of places) {
    if (place.listening || place.orchestra || place.harness.includes("opencode")) continue;
    if (detached.has(place.standingKey) || isBound(place.standingKey)) continue;
    const threadId = extractThreadIdFromCwd(place.cwd);
    if (threadId) out.push({ place, threadId });
  }
  return out;
}
