// Live local doors indexed for synthetic wake delivery to a seated plugin or watchdog (#15067).
import { runIn, type Scope } from "../shared/scope.ts";
import type { ChannelEvent, Door } from "./door.ts";
import { keyed, notify } from "./doorout.ts";
import { hasSessionOutput } from "./streams.ts";

export interface LiveDoor {
  readonly key: string;
  readonly standingId: string | null;
  readonly taps: ReadonlySet<unknown>;
  readonly closed: boolean;
  readyClients(): number;
  broadcast(ev: ChannelEvent): void;
}

const liveDoors = new Map<LiveDoor, Scope>();

export const registerDoor = (d: LiveDoor, scope: Scope): void => {
  liveDoors.set(d, scope);
};

export const unregisterDoor = (d: LiveDoor): void => {
  liveDoors.delete(d);
};

/** Delivers a synthetic wake frame (carrying raw + text) to a ready local client, tap, or
 * MCP notifications/message listener (OpenCode/pi) on `standingId`. Never counts an attaching
 * socket or absent listener as delivered (#15067). */
export function sendWakeToSeat(standingId: string, text: string): boolean {
  for (const [d, scope] of liveDoors) {
    if (d.closed || d.standingId !== standingId) continue;
    const frame = { type: "message", text };
    const raw = JSON.stringify(frame);
    const ev: ChannelEvent = { kind: "frame", key: d.key, raw, frame, text };
    const hasLocal = d.readyClients() > 0 || d.taps.size > 0;
    const hasNotify = runIn(scope, () => hasSessionOutput());
    if (!hasLocal && !hasNotify) continue;
    if (hasLocal) d.broadcast(ev);
    if (hasNotify) runIn(scope, () => notify("info", keyed(d as Door, ev)));
    return true;
  }
  return false;
}
