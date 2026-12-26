import { type Socket } from "node:net";

import { type Frame } from "../shared/channel.ts";
import { deliveryKeys, type Marks } from "../shared/seen.ts";
import { frameId } from "../shared/wake.ts";
import { stampHints } from "./hints.ts";

type Entry = { raw: string; frame: Frame | null };

export class ReleasedFrames {
  private readonly pending = new Map<Socket, Entry[]>();
  private readonly clients: Set<Socket>;
  private readonly attaching: Set<Socket>;
  private readonly marks: Marks;
  constructor(clients: Set<Socket>, attaching: Set<Socket>, marks: Marks) {
    this.clients = clients;
    this.attaching = attaching;
    this.marks = marks;
  }

  give(entries: Entry[]): void {
    for (const client of this.clients) {
      if (this.attaching.has(client)) {
        const held = this.pending.get(client) ?? [];
        held.push(...entries);
        this.pending.set(client, held);
        continue;
      }
      for (const entry of entries) {
        if (this.marks(frameId(entry))) continue;
        client.write(
          JSON.stringify(
            stampHints({ kind: "frame", ...entry, marks: deliveryKeys(entry.frame) }),
          ) + "\n",
        );
      }
    }
  }

  take(client: Socket): Entry[] {
    const entries = this.pending.get(client) ?? [];
    this.pending.delete(client);
    return entries;
  }

  clear(): void {
    this.pending.clear();
  }
}
