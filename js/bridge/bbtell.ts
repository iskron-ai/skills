// The bb CLI side of the bridge's own BB thread wake (graph @nks/nks-dev, #4057, #13626):
// which bb runs, with which environment, and one tell at a time per thread (bbwake.ts).
import { isAbsolute, resolve } from "node:path";

import { envOf, scoped, sessionCwd } from "../shared/scope.ts";
import { BB_CLI_ENV, BB_HOST_DAEMON_PORT_ENV, BB_SERVER_URL_ENV } from "./bbrun.ts";
import { type Door } from "./door.ts";
import { isCut } from "./endedseats.ts";
import { BB_RUN_TIMEOUT_MS, bbBin, bbRun } from "./orchestra-bb.ts";
import { binOf, runnable } from "./orchestra-bin.ts";
import { log } from "./streams.ts";

/**
 * How a wake enters the thread. `queue` never steers or interrupts a turn the human is
 * in: the message waits in the thread's queue, and an idle thread takes it at once as a
 * new turn. `auto` may steer a running turn, so it is not used for a bridge wake.
 */
const TELL_MODE = "queue";

/**
 * Only the thread itself gone ends the wake; "command not found", a 404 of an absent host
 * or any other failure is transient and leaves the frames unmarked. Observed on bb 0.52.0
 * (`bb thread tell <missing> --json`, exit 1): `{"ok":false,"error":{"code":"thread_not_found",
 * "message":"HTTP 404: Thread not found"}}`; "already archived" is the orchestrator's
 * observed archive refusal (orchestra-bb-proc.ts).
 */
const threadGone = (said: string): boolean =>
  /"code"\s*:\s*"thread_not_found"/.test(said) || /already archived/i.test(said);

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

/** Who asked for a tell: a wake consumer on one door. */
export interface TellOwner {
  readonly door: Door;
}

export interface Tell {
  owner: TellOwner;
  text: string;
  terminal: boolean;
  /** `gone` (optional): the thread is gone or archived, the owner detaches too. */
  done: (delivered: boolean, gone?: boolean) => void;
}

/**
 * Tells to one thread, one at a time: a burst that arrives while a tell runs waits and
 * goes as its own message, never racing another process on the same thread.
 */
export class TellQueue {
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
  drop(owner: TellOwner): void {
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
        // Exit 0 is the delivery (sent or queued): the message is in the thread.
        item.done(true);
        return this.drain();
      }
      if (abort.signal.aborted) {
        item.done(false);
        return this.drain();
      }
      const said = `${res.err}\n${res.out}`;
      // Not marked: a later seat arm gets the frame from the ring.
      if (threadGone(said)) {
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

export const queues = scoped(() => new Map<string, TellQueue>());

export function queueFor(thread: string, bin: string): TellQueue {
  let queue = queues.get(thread);
  if (!queue || queue.dead) {
    queue = new TellQueue(bin, thread);
    queues.set(thread, queue);
  }
  return queue;
}
