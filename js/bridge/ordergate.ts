// The open stop orders read after a hello (graph @nks/nks-dev, nodes #7519, #7579): an order the
// socket missed while it was down is executed by this read, so until its pages are through —
// bounded by the answer's timeout — every frame of the socket but the bridge's own control frames
// waits (hold.ts), direct words too: an order of its seat cuts its door first (stophold.ts
// heardStop). A read the api did not answer is tried again on a growing pause, a bounded number of
// times, until the next hello starts a read of its own.
import { scoped } from "../shared/scope.ts";
import { TIMEOUT_MS } from "./orderack.ts";

const RETRY_MS = [1000, 2000, 5000, 15_000, 30_000];

/** One read: `paged(ok)` once its pages are through; ok false — the api was not reached. */
export type Read = (paged: (ok: boolean) => void) => void;

const G = scoped(() => ({
  gate: null as Promise<void> | null,
  hello: 0,
  retry: null as ReturnType<typeof setTimeout> | null,
}));

/** A hello: the read now; the socket's frames wait until its pages are through or TIMEOUT_MS passed. */
export function readOnHello(read: Read): void {
  const hello = ++G.hello;
  if (G.retry) clearTimeout(G.retry);
  G.retry = null;
  let lift = (): void => {};
  const gate: Promise<void> = new Promise<void>((r) => (lift = r)).then(() => {
    if (G.gate === gate) G.gate = null;
  });
  G.gate = gate;
  const bound = setTimeout(lift, TIMEOUT_MS);
  bound.unref?.();
  attempt(read, hello, 0, () => {
    clearTimeout(bound);
    lift();
  });
}

function attempt(read: Read, hello: number, tries: number, paged: () => void): void {
  read((ok) => {
    paged();
    if (ok || tries >= RETRY_MS.length || G.hello !== hello) return;
    const t = setTimeout(() => {
      G.retry = null;
      if (G.hello === hello) attempt(read, hello, tries + 1, () => {});
    }, RETRY_MS[tries]);
    t.unref?.();
    G.retry = t;
  });
}

/** While the read after a hello is not through, `again` runs after it (true); false — nothing waits. */
export function waitForOrders(again: () => void): boolean {
  const gate = G.gate;
  if (!gate) return false;
  void gate.then(again);
  return true;
}
