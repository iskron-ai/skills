// The open stop orders read after a hello (graph @nks/nks-dev, nodes #7519, #7579): an order the
// socket missed while it was down is executed by this read, so until its pages are through —
// each page bounded by the answer's timeout — every frame of the socket but the bridge's own control frames
// waits (hold.ts deliverTo), direct words too: an order of its seat cuts its door first
// (stophold.ts heardStop). A held frame keeps the seat it was routed to: given to that door after
// the read, or to no one if the seat went or its stop is heard meanwhile — never re-addressed. A
// pass that hit its page cap goes on from the cursor it reached, the frames still held. A
// read the api did not answer is tried again on a growing pause, a bounded number of times, until
// the next hello starts a read of its own.
import { scoped } from "../shared/scope.ts";
import { isCut } from "./endedseats.ts";
import { standingLog } from "./store.ts";

const RETRY_MS = [1000, 2000, 5000, 15_000, 30_000];

/**
 * One read pass from `from` (absent — the home's cursor): `paged(ok)` once its pages are through,
 * ok false — the api was not reached; `paged(ok, next)` — its page cap reached, more from `next`;
 * `asking` before each page.
 */
export type Read = (
  paged: (ok: boolean, next?: number) => void,
  asking: () => void,
  from?: number,
) => void;

/** Passes of one read that hit their page cap and go on, at most; past them — not through. */
const MAX_PASSES = 20;

const G = scoped(() => ({
  gate: null as Promise<void> | null,
  hello: 0,
  retry: null as ReturnType<typeof setTimeout> | null,
}));

/**
 * A hello: the read now; the socket's frames wait until its pages are through. The bound is per
 * page — `bound` ms from each page asked: pages that keep answering keep the frames waiting, a
 * page that does not answer within it lets them go.
 */
export function readOnHello(read: Read, bound: number): void {
  const hello = ++G.hello;
  if (G.retry) clearTimeout(G.retry);
  G.retry = null;
  let lift = (): void => {};
  const gate: Promise<void> = new Promise<void>((r) => (lift = r)).then(() => {
    if (G.gate === gate) G.gate = null;
  });
  G.gate = gate;
  let t: ReturnType<typeof setTimeout> | null = null;
  const arm = (): void => {
    if (t) clearTimeout(t);
    t = setTimeout(lift, bound);
    t.unref?.();
  };
  arm();
  const done = (): void => {
    if (t) clearTimeout(t);
    lift();
  };
  attempt(read, hello, 0, done, arm);
}

function attempt(
  read: Read,
  hello: number,
  tries: number,
  paged: () => void,
  asking: () => void = () => {},
  from?: number,
  passes = 0,
): void {
  read(
    (ok, next) => {
      // A pass that hit its page cap goes on from where it stopped, the frames still held.
      if (ok && next !== undefined && G.hello === hello && passes + 1 < MAX_PASSES)
        return attempt(read, hello, tries, paged, asking, next, passes + 1);
      paged();
      if ((ok && next === undefined) || tries >= RETRY_MS.length || G.hello !== hello) return;
      const t = setTimeout(() => {
        G.retry = null;
        if (G.hello === hello) attempt(read, hello, tries + 1, () => {});
      }, RETRY_MS[tries]);
      t.unref?.();
      G.retry = t;
    },
    asking,
    from,
  );
}

type Seat = { key: string; closed: boolean };
type Framed = { type?: unknown; id?: unknown } | null;

/**
 * A frame for `door` goes to no one (true): its seat is gone or its stop heard — a line in standings.log.
 * hello goes on. Live delivery (withheld) and the ring a watchdog gets on attaching (door.ts) ask it.
 */
export function cutFor(door: Seat, frame: Framed): boolean {
  if (frame?.type === "hello" || !(door.closed || isCut(door.key))) return false;
  const id = typeof frame?.id === "string" ? frame.id : "?";
  const why = door.closed ? "its seat is gone" : "its stop order is heard";
  standingLog(`frame ${id} for ${door.key} not given: ${why}`);
  return true;
}

/**
 * A frame for `door` is not given now (true): its seat is gone or its stop heard — to no one,
 * a line in standings.log; or the orders read after a hello is not through — `give` gives it to the same
 * door after it. hello goes on.
 */
export function withheld(door: Seat, frame: Framed, give: () => void): boolean {
  if (frame?.type === "hello") return false;
  if (cutFor(door, frame)) return true;
  const gate = G.gate;
  if (!gate) return false;
  void gate.then(give);
  return true;
}

/**
 * `then` now, or once no orders read after a hello is open (a watchdog's ring, door.ts): the
 * gate is read again after each one ends — a later hello's read may still hold.
 */
export function whenOrdersRead(then: () => void): void {
  const gate = G.gate;
  if (gate) void gate.then(() => whenOrdersRead(then));
  else then();
}
