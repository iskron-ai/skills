// Native wake of a BB thread from the bridge (graph @nks/nks-dev, #4057): inside BB the
// thread stays blocked while a background `watchdog-exit` command runs, so a harness
// without notifications (agy, claude-code, codex without the app-server door) is woken by
// `bb thread tell` on its own thread instead. The bridge already holds the seat's door;
// this consumer reads the same events a watchdog would and tells only what would wake it.
// BB hands the thread's environment to the MCP bridge (BB_THREAD_ID, BB_CLI,
// BB_SERVER_URL, BB_HOST_DAEMON_PORT); the thread token is never forwarded.
import { isAbsolute, resolve } from "node:path";

import { envOf, scoped, sessionCwd } from "../shared/scope.ts";
import { carryGraphMarks, noteSeen, seenIds } from "../shared/seen.ts";
import { staleOf } from "../shared/stalebatch.ts";
import { frameId, WakeFeed, wakeText } from "../shared/wake.ts";
import { BB_CLI_ENV, BB_HOST_DAEMON_PORT_ENV, BB_SERVER_URL_ENV, bbThread } from "./bbrun.ts";
import { notifiedClient } from "./client.ts";
import { type ChannelEvent, type Door } from "./door.ts";
import { isCut } from "./endedseats.ts";
import {
  BB_ARCHIVED_OR_GONE_RE,
  BB_GONE_RE,
  BB_RUN_TIMEOUT_MS,
  bbBin,
  bbRun,
} from "./orchestra-bb.ts";
import { binOf, runnable } from "./orchestra-bin.ts";
import { isOrchestraLaunch } from "./orchestra-launch.ts";
import { heldIds, whenOrdersRead } from "./ordergate.ts";
import { log } from "./streams.ts";

/**
 * How a wake enters the thread. `queue` never steers or interrupts a turn the human is
 * in: the message waits in the thread's queue, and an idle thread takes it at once as a
 * new turn. `auto` may steer a running turn, so it is not used for a bridge wake.
 */
const TELL_MODE = "queue";

/** The bb CLI of this session: BB_CLI (possibly renamed by a wrapper), else bb on PATH. */
export function bbCli(): string | null {
  const named = envOf(BB_CLI_ENV)?.trim();
  if (named) {
    if (isAbsolute(named)) return runnable(named) ? named : null;
    if (named.includes("/") || named.includes("\\")) {
      const path = resolve(sessionCwd(), named);
      return runnable(path) ? path : null;
    }
    return binOf(null, named);
  }
  return bbBin();
}

/** The session's BB address for the CLI child; never its thread id or token. */
function bbChildEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of [BB_SERVER_URL_ENV, BB_HOST_DAEMON_PORT_ENV]) {
    const v = envOf(k)?.trim();
    if (v) out[k] = v;
  }
  return out;
}

interface Tell {
  owner: BbWake;
  text: string;
  terminal: boolean;
  /** `gone` (optional): the thread is gone or archived, the owner detaches too. */
  done: (delivered: boolean, gone?: boolean) => void;
}

/**
 * Tells to one thread, one at a time: a burst that arrives while a tell runs waits and
 * goes as its own message, never racing another process on the same thread.
 */
class TellQueue {
  private readonly items: Tell[] = [];
  private readonly bin: string;
  private readonly thread: string;
  private running: { item: Tell; result: Promise<void>; abort: AbortController } | null = null;
  private stopped = false;
  constructor(bin: string, thread: string) {
    this.bin = bin;
    this.thread = thread;
  }

  push(item: Tell): void {
    if (this.stopped) return item.done(false, true);
    if (item.terminal) for (const waiting of this.items.splice(0)) waiting.done(false);
    this.items.push(item);
    this.drain();
  }

  /** Includes an in-flight tell from any predecessor door of this seat. */
  pending(key: string): Promise<void> | undefined {
    return this.running?.item.owner.door.key === key ? this.running.result : undefined;
  }

  cut(key: string): void {
    const running = this.running;
    if (!running || running.item.terminal) return;
    const runningKey = running.item.owner.door.key;
    if (runningKey === key || isCut(runningKey)) running.abort.abort();
  }

  /** A consumer left: its waiting messages are not delivered (their frames stay unmarked). */
  drop(owner: BbWake): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].owner !== owner) continue;
      const [item] = this.items.splice(i, 1);
      item.done(false);
    }
  }

  /** The thread is gone: a later attach (a returned seat) takes a fresh queue. */
  get dead(): boolean {
    return this.stopped;
  }

  private stop(gone = false): void {
    this.stopped = true;
    for (const item of this.items.splice(0)) item.done(false, gone);
  }

  private drain(): void {
    if (this.running || this.stopped) return;
    const item = this.items.shift();
    if (!item) return;
    if (!item.terminal && isCut(item.owner.door.key)) {
      item.done(false);
      return this.drain();
    }
    if (!item.text.trim()) {
      item.done(true);
      return this.drain();
    }
    const abort = new AbortController();
    const result = bbRun(
      this.bin,
      ["thread", "tell", this.thread, "--mode", TELL_MODE, "--message-file", "-", "--json"],
      item.text,
      BB_RUN_TIMEOUT_MS,
      bbChildEnv(),
      abort.signal,
    ).then((res) => {
      this.running = null;
      if (res.code === 0) {
        // In --json both delivery "sent" and "queued" are success: the message is in the
        // thread. A queued one is never sent again.
        item.done(true);
        return this.drain();
      }
      if (abort.signal.aborted) {
        item.done(false);
        return this.drain();
      }
      const said = `${res.err}\n${res.out}`;
      // Not marked: a later seat arm gets the frame from the ring.
      if (BB_GONE_RE.test(said) || BB_ARCHIVED_OR_GONE_RE.test(said)) {
        item.done(false, true);
        log(`bb wake: thread ${this.thread} is gone or archived (${res.code}) — stopping`);
        return this.stop(true);
      }
      item.done(false);
      log(
        `bb wake: bb thread tell ${this.thread} failed (${res.code}): ${said.trim().slice(0, 300)}; frames left unmarked`,
      );
      this.drain();
    });
    this.running = { item, result, abort };
  }
}

const queues = scoped(() => new Map<string, TellQueue>());

function queueFor(thread: string, bin: string): TellQueue {
  let queue = queues.get(thread);
  if (!queue || queue.dead) {
    queue = new TellQueue(bin, thread);
    queues.set(thread, queue);
  }
  return queue;
}

/** Attached consumers by door: a door belongs to one session, so this crosses no scope. */
const attached = new WeakMap<Door, BbWake>();

/** How long a left watchdog has to re-arm before the bridge takes its frames over. */
const REGAIN_MS = 2_000;

class BbWake {
  private readonly feed: WakeFeed;
  private readonly tap: (ev: ChannelEvent) => void;
  readonly door: Door;
  private readonly queue: TellQueue;
  private closed = false;
  private replaying = true;
  private deferred = false;
  private regain: ReturnType<typeof setTimeout> | null = null;

  constructor(door: Door, queue: TellQueue) {
    this.door = door;
    this.queue = queue;
    // The seat's memory may hold marks of a watchdog that ran before this consumer.
    for (const k of seenIds(door.seenPath)) door.seen.add(k);
    this.feed = new WakeFeed({
      seenPath: () => door.seenPath,
      seen: door.seen,
      sink: {
        // A watchdog on this door (a BB plugin's or a hand-run one) delivers by its own exit:
        // the thread is woken once, so the bridge stands down and leaves the frames unmarked.
        deliver: (lines) => {
          if (door.clients.size > 0) {
            log(`bb wake: a watchdog listens at ${door.key} — it delivers, no tell`);
            this.deferred = true; // taken over when the last client leaves (regain)
            return false;
          }
          return lines.length ? this.tell(wakeText(lines)) : true; // else only marks
        },
        quiet: (ids) => {
          for (const k of ids) noteSeen(door.seenPath, k, door.seen);
        },
        note: (text) => log(text),
      },
    });
    this.tap = (ev) => {
      // Frames arriving before a predecessor settles are picked up by the same ring replay.
      if (!this.replaying || ev.kind !== "frame" || ev.frame?.type !== "message") this.event(ev);
    };
    door.taps.add(this.tap);
    door.onGone.add(this.gone);
  }

  /**
   * A client left after the bridge stood down: a watchdog that exits on a wake re-arms
   * within the grace; if none came back (it died, or was a short probe), the bridge takes
   * over and replays what is still unmarked — a frame the watchdog delivered is marked.
   */
  private readonly gone = (): void => {
    if (!this.deferred || this.closed || this.door.clients.size > 0 || this.regain) return;
    this.regain = setTimeout(() => {
      this.regain = null;
      if (this.closed || this.door.clients.size > 0) return;
      this.deferred = false;
      this.door.replay(this.tap);
    }, REGAIN_MS);
    this.regain.unref?.();
  };

  arm(): void {
    const replay = (): void =>
      whenOrdersRead(() => {
        if (this.closed) return;
        this.replaying = false;
        this.door.replay(this.tap);
      });
    const pending = this.queue.pending(this.door.key);
    if (pending) void pending.then(replay);
    else replay();
  }

  private tell(text: string, terminal = false): Promise<boolean> {
    return new Promise((done) =>
      this.queue.push({
        owner: this,
        text,
        terminal,
        done: (delivered, gone) => {
          if (gone) this.stop(false); // the thread is gone: no more wakes for this door
          done(delivered);
        },
      }),
    );
  }

  private event(ev: ChannelEvent): void {
    if (this.closed) return;
    carryGraphMarks(ev.frame, ev.marks);
    switch (ev.kind) {
      case "frame":
        return this.feed.frame(ev);
      case "stale": {
        const b = staleOf(ev, (k) => this.door.seen.has(k));
        if (b.text) log(b.text);
        for (const k of b.keys) noteSeen(this.door.seenPath, k, this.door.seen);
        break;
      }
      case "note":
        if (ev.batch) this.feed.markBatchHead();
        if (ev.text) log(ev.text);
        break;
      case "released":
        if (ev.own && !ev.ended && !ev.beside) {
          this.feed.close(true); // the last batch leaves before the release
          return this.stop(true);
        }
        return this.stop(false);
      case "handover":
        return this.stop(false);
      case "dead":
      case "evicted":
        return this.stop(false);
      case "stopped":
        this.queue.cut(this.door.key);
        this.stop(false);
        // Every door hears this event, but only the primary sends the terminal word.
        if (ev.key === this.door.key && ev.text) void this.tell(ev.text, true);
        break;
      case "alive":
        if (ev.text) log(ev.text);
        break;
      default:
        break;
    }
  }

  /** Cancel ordinary work at the cut, keeping the tap for the terminal event. */
  discard(): void {
    this.feed.close(false);
    this.queue.drop(this);
  }

  /** Detach; `keepQueue` lets an already flushed tell finish (an own release). */
  stop(keepQueue = false): void {
    if (this.closed) return;
    this.closed = true;
    if (attached.get(this.door) === this) attached.delete(this.door);
    this.door.taps.delete(this.tap);
    this.door.onGone.delete(this.gone);
    if (this.regain) clearTimeout(this.regain);
    this.regain = null;
    if (!keepQueue) this.discard();
  }
}

/**
 * Attach the thread's wake consumer to a held seat's door: only a harness that is not
 * notified itself, not an orchestrator launch, under BB, with a runnable bb CLI. Idempotent.
 */
export function attachBbWake(door: Door): void {
  if (attached.has(door)) return;
  const thread = bbThread();
  const bin = bbCli();
  if (!thread || !bin || !bbWakePossible(door.key, bin)) return;
  const wake = new BbWake(door, queueFor(thread, bin));
  attached.set(door, wake);
  wake.arm();
}

/**
 * Whether this seat would be woken natively: under BB, by a harness that is not notified
 * itself, not an orchestrator launch, with a runnable bb CLI (`bin` may be resolved already).
 */
export function bbWakePossible(key: string | null, bin: string | null = bbCli()): boolean {
  return !!bin && !!bbThread() && !notifiedClient() && !(key && isOrchestraLaunch(key));
}

export function detachBbWake(door: Door): void {
  attached.get(door)?.stop(false);
}

export function cutBbWake(door: Door): void {
  const thread = bbThread();
  if (thread) queues.get(thread)?.cut(door.key);
  attached.get(door)?.discard();
}

/** Snapshot native replay debt before closing the doors; in-flight success still marks it. */
export function bbHandover(doors: Door[]): (put: (raw: string) => void) => Promise<void> {
  const thread = bbThread();
  const queue = thread ? queues.get(thread) : undefined;
  const gated = heldIds();
  const debt = doors
    .filter((door) => attached.has(door) && !isCut(door.key))
    .map((door) => ({
      door,
      frames: door.unmarkedMessages(gated),
      pending: queue?.pending(door.key),
    }));
  return async (put) => {
    for (const { door, frames, pending } of debt) {
      if (pending) await pending;
      for (const entry of frames) {
        if (!door.marks(frameId(entry))) put(entry.raw);
      }
    }
  };
}

/** Whether this door is woken natively: then no watchdog-exit is needed for it. */
export const bbWakeHeld = (door: Door | null | undefined): boolean => !!door && attached.has(door);
