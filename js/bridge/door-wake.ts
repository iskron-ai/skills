// Live local doors indexed for synthetic wake delivery to a seated plugin (#15067).
import type { ChannelEvent } from "./door.ts";

export interface LiveDoor {
  readonly key: string;
  readonly standingId: string | null;
  readonly clients: ReadonlySet<unknown>;
  readonly taps: ReadonlySet<unknown>;
  readonly closed: boolean;
  broadcast(ev: ChannelEvent): void;
}

const liveDoors = new Set<LiveDoor>();

export const registerDoor = (d: LiveDoor): void => {
  liveDoors.add(d);
};

export const unregisterDoor = (d: LiveDoor): void => {
  liveDoors.delete(d);
};

/** Delivers a synthetic wake frame to a live listener (plugin/tap) on `standingId`. */
export function sendWakeToSeat(standingId: string, text: string): boolean {
  for (const d of liveDoors) {
    if (d.closed || d.standingId !== standingId) continue;
    if (!d.clients.size && !d.taps.size) continue;
    d.broadcast({ kind: "frame", key: d.key, text });
    return true;
  }
  return false;
}
