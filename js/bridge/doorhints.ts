// A door client's word on the missed hints (graph @nks/nks-dev, node #6751; review of case №973):
// the door asks an attaching client first (`asks`), and its ring — a wake too — waits for the
// answer, so the pending wake goes to a reader already known; an earlier client never answers
// and the ring goes after ASK_MS. A client that said it shows the block is a hints reader of the
// session (hints.ts) while it stays attached.
import { type Socket } from "node:net";

import { takesHints } from "../shared/hints.ts";
import { bindScope } from "../shared/scope.ts";
import type { ChannelEvent } from "./door.ts";
import { addReader, dropReader } from "./hints.ts";

/** How long the ring waits for an attaching client's word on the hints. */
const ASK_MS = 400;

export class HintAsks {
  /** Clients that said they close their wakes with the missed hints. */
  readonly clients = new Set<Socket>();
  private readonly asking = new Map<Socket, () => void>();

  /** The client's own lines: its word that it shows the block makes it a reader, its ring goes. */
  listen(sock: Socket): void {
    let said = "";
    sock.on(
      "data",
      bindScope((c: Buffer) => {
        const lines = (said + c.toString("utf8")).split("\n");
        said = lines.pop()?.slice(-4096) ?? "";
        if (!lines.some(takesHints) || sock.destroyed) return;
        this.clients.add(sock);
        addReader(sock);
        this.asking.get(sock)?.();
      }),
    );
  }

  /** Asks the client; `then` (its ring) after the answer or ASK_MS, once. */
  ask(sock: Socket, then: () => void): void {
    const go = (): void => {
      if (this.asking.get(sock) !== go) return;
      this.asking.delete(sock);
      clearTimeout(timer);
      then();
    };
    const timer = setTimeout(bindScope(go), ASK_MS);
    timer.unref?.();
    this.asking.set(sock, go);
    sock.write(JSON.stringify({ kind: "asks", hintsAsked: true } satisfies ChannelEvent) + "\n");
  }

  /** The client left: the next capable reader takes the session's hints. */
  gone(sock: Socket): void {
    this.asking.delete(sock);
    this.clients.delete(sock);
    dropReader(sock);
  }

  clear(): void {
    for (const c of this.clients) dropReader(c);
    this.clients.clear();
    this.asking.clear();
  }
}
