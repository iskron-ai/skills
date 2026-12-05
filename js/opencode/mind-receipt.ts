// A prepared root slice is retried until its execution succeeds.
import { method } from "../delivery/index.ts";
import type { Bridge } from "../shared/bridge-client.ts";

type Door = Pick<Bridge, "request">;
type Pending = {
  text: string;
  door: Door;
  gen: string;
  epoch: number;
  inserted?: number;
  committing?: boolean;
  stale?: boolean;
};

export function createMindReceipt() {
  const pending = new Map<string, Pending>();
  const call = (door: Door, params: object) =>
    door.request(method("mind-receipt"), params, { timeoutMs: 10_000, service: true }) as Promise<{
      gen?: string | null;
      epoch: number;
      given?: boolean;
    }>;
  return {
    async restored(door: Door | null, session: string): Promise<void> {
      const p = pending.get(session);
      if (p) p.stale = true;
      await door
        ?.request(method("context-restored"), {}, { timeoutMs: 10_000, service: true })
        .catch(() => {});
    },
    hasFallback(session: string): boolean {
      return !!pending.get(session)?.stale;
    },
    async prepare(session: string, door: Door | null, text: string | null): Promise<boolean> {
      if (!door || !text || pending.has(session)) return true;
      const state = await call(door, {}).catch(() => null);
      if (!state) return false;
      if (state.gen && !state.given && !pending.has(session))
        pending.set(session, { text, door, gen: state.gen, epoch: state.epoch });
      return true;
    },
    async replace(session: string, door: Door | null, text: string): Promise<void> {
      pending.delete(session);
      if (!door) return;
      const state = await call(door, {}).catch(() => null);
      if (state?.gen && !state.given)
        pending.set(session, {
          text,
          door,
          gen: state.gen,
          epoch: state.epoch,
          inserted: Date.now(),
        });
    },
    async insert(session: string, system: { type: string; text: string }[]): Promise<void> {
      const p = pending.get(session);
      if (!p || p.committing) return;
      const state = await call(p.door, {}).catch(() => null);
      if (pending.get(session) !== p) return;
      if (state && (state.given || state.gen !== p.gen || (!p.stale && state.epoch !== p.epoch))) {
        pending.delete(session);
        return;
      }
      p.inserted ??= Date.now();
      if (!system.some((part) => part.text === p.text)) system.push({ type: "text", text: p.text });
    },
    onEvent(event: { type?: string; created?: number; data?: { sessionID?: string } }): void {
      if (!event.data?.sessionID) return;
      const p = pending.get(event.data.sessionID);
      if (!p || p.stale || p.inserted === undefined || p.committing) return;
      if (event.type === "session.execution.failed" || event.type === "session.idle") {
        p.inserted = undefined;
        return;
      }
      if (
        event.type !== "session.execution.succeeded" ||
        typeof event.created !== "number" ||
        event.created < p.inserted
      )
        return;
      p.committing = true;
      const session = event.data.sessionID;
      void call(p.door, { delivered: p.gen, epoch: p.epoch })
        .then((result) => {
          if (pending.get(session) === p && (result.given || result.gen !== p.gen))
            pending.delete(session);
        })
        .catch(() => {})
        .finally(() => {
          p.committing = false;
        });
    },
    forget(session: string): void {
      pending.delete(session);
    },
    stop(): void {
      pending.clear();
    },
  };
}
