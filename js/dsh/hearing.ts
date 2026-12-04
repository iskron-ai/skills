// The hearing of a dsh session (graph @nks/nks-dev, node #10776): the machine bridge
// holds the standing, and this local client attaches to the standing's socket the way
// the watchdogs do (watchdog/client.ts). Each frame addressed to the seat becomes ONE
// message of the live session (where it goes — steer.ts); the rest — hello, status, unaddressed case
// records — passes by. No bridge and no tools of its own live here.
import { randomUUID } from "node:crypto";

import { type ChannelEvent } from "../bridge/hold.ts";
import { CLIENTS, DSH } from "../delivery/index.ts";
import { addressedToMine } from "../shared/addressed.ts";
import { frameToText, markFrame } from "../shared/frame-text.ts";
import { withHintBlock } from "../shared/hints.ts";
import { words } from "../shared/lang.ts";
import { deliveryKeys, noteSeen, seenIds } from "../shared/seen.ts";
import { seenFilePathOf } from "../shared/standings.ts";
import { ackShown, adoptSeenPath, attach, staleOf } from "../watchdog/client.ts";
import { awaitSeat, type Seat } from "./seat.ts";

export interface DshAgent {
  /**
   * One next-turn message of the live session; returns its landing or a promise of it. `hints` —
   * the missed-hints block the frame came with: the message carries it only where it opens a
   * turn (plugin.ts), and there `shown` acks it to the door.
   */
  followup(message: unknown, hints?: string, shown?: () => void): unknown;
}

export interface Hearing {
  /** The standing this hearing attached to; null while unknown or deaf. */
  key(): string | null;
  /** Attached or still waiting for its seat — not stopped. */
  live(): boolean;
  /** The session ended: detach and send nothing more into it. */
  stop(): void;
}

/** One next-turn message of the dsh session (the plugin message form, #10776 stage 1). */
export function turnMessage(text: string): Record<string, unknown> {
  return {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: CLIENTS.dsh },
  };
}

/** A message of the hearing closed by the missed-hints block (shared/hints.ts); none — as is. */
export function withHintsIn(m: unknown, hints?: string): unknown {
  const c = (m as { content?: unknown } | null)?.content;
  const first = Array.isArray(c) ? (c[0] as { type?: unknown; text?: unknown }) : null;
  if (!hints || first?.type !== "text" || typeof first.text !== "string") return m;
  const text = withHintBlock(first.text, hints);
  return { ...(m as object), content: [{ ...first, text }, ...(c as unknown[]).slice(1)] };
}

/**
 * Attach and deliver: each addressed frame is one message, marked seen after its send.
 * The own seat is waited for within the attach window (seat.ts): the session's bridge
 * takes its place after agent/created, so the hearing starts deaf and attaches the
 * moment exactly one own hold record stands.
 */
export function startHearing(
  agent: () => DshAgent | null,
  log: (text: string) => void,
  startedAt = Date.now(),
  onStop: () => void = () => {},
): Hearing {
  const W = () => words(DSH);
  const state = { key: null as string | null };
  let detach: (() => void) | null = null;
  let cancelWait: (() => void) | null = null;
  let stopped = false;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    onStop(); // the seat is over: the turn's tracker and any held word go with it (#11362)
    cancelWait?.();
    cancelWait = null;
    detach?.();
    detach = null;
  };

  const listen = (target: Seat): void => {
    let seenPath = seenFilePathOf(target.authDir, target.key);
    const seen = seenIds(seenPath);
    const sending = new Set<string>(); // delivery keys of a send that has not landed yet
    const known = (k: string): boolean => seen.has(k) || sending.has(k);

    const send = (text: string, keys: string[], hints?: string): void => {
      const a = agent();
      if (!a) return log(W().notDelivered("no live agent"));
      for (const k of keys) sending.add(k);
      let res: unknown;
      try {
        res = a.followup(turnMessage(markFrame(text)), hints, () => ackShown(hints ?? ""));
      } catch (e) {
        for (const k of keys) sending.delete(k);
        return log(W().notDelivered((e as Error).message));
      }
      void Promise.resolve(res).then(
        () => {
          for (const k of keys) {
            noteSeen(seenPath, k, seen);
            sending.delete(k);
          }
        },
        (e: Error) => {
          for (const k of keys) sending.delete(k);
          log(W().notDelivered(e.message));
        },
      );
    };

    detach = attach(target.path, {
      onEvent: (ev: ChannelEvent) => {
        switch (ev.kind) {
          case "attached":
            seenPath = adoptSeenPath(ev.seen, seenPath, seen);
            state.key = ev.key ?? target.key;
            return log(W().listening(state.key));
          case "frame": {
            const f = ev.frame;
            if (f?.type !== "message") return; // hello and service proofs are not for the turn
            const keys = deliveryKeys(f);
            if (keys.some(known)) return; // a repeat of a delivered frame (#5831)
            if (!addressedToMine(f)) return; // a case record of another seat stays a count (#6574)
            // The missed hints it came with ride along; the plugin closes a wake with them.
            return send(frameToText(f, ev.raw ?? ""), keys, ev.hints);
          }
          case "stale":
          case "backlog": {
            const b = staleOf(ev, known);
            if (b.text) return send(b.text, b.keys, ev.hints);
            return void b.keys.forEach((k) => noteSeen(seenPath, k, seen)); // nothing to wake
          }
          case "dead":
          case "evicted":
          case "stopped":
            log(W().seatGone(ev.text ?? ev.kind));
            return stop();
          case "released":
            if (!ev.own) log(W().gone(ev.text ?? ev.kind));
            return stop();
          default:
            return; // notes and service words stay out of the turn
        }
      },
      onGone: (why) => {
        log(W().gone(why));
        stop();
      },
    });
  };

  cancelWait = awaitSeat(startedAt, listen, log);
  return {
    key: () => state.key,
    live: () => !stopped,
    stop,
  };
}
