// A prepared root slice is retried until a later execution succeeds.
import { method } from "../delivery/index.ts";
import type { Bridge } from "../shared/bridge-client.ts";

type Door = Pick<Bridge, "request">;
type Pending = {
  text: string;
  door: Door;
  gen: string;
  inserted?: number;
  started?: boolean;
  committing?: boolean;
};

export function createMindReceipt() {
  const pending = new Map<string, Pending>();
  const call = (door: Door, params: object) =>
    door.request(method("mind-receipt"), params, { timeoutMs: 10_000, service: true }) as Promise<{
      gen?: string | null;
      given?: boolean;
    }>;
  return {
    async restored(door: Door | null): Promise<void> {
      await door
        ?.request(method("context-restored"), {}, { timeoutMs: 10_000, service: true })
        .catch(() => {});
    },
    async prepare(session: string, door: Door | null, text: string | null): Promise<boolean> {
      if (!door || !text || pending.has(session)) return true;
      const state = await call(door, {}).catch(() => null);
      if (!state) return false;
      if (state.gen && !state.given && !pending.has(session))
        pending.set(session, { text, door, gen: state.gen });
      return true;
    },
    async insert(session: string, system: { type: string; text: string }[]): Promise<void> {
      const p = pending.get(session);
      if (!p || p.committing) return;
      const state = await call(p.door, {}).catch(() => null);
      if (pending.get(session) !== p) return;
      if (state && (state.given || state.gen !== p.gen)) {
        pending.delete(session);
        return;
      }
      p.inserted ??= Date.now();
      system.push({ type: "text", text: p.text });
    },
    onEvent(event: { type?: string; created?: number; data?: { sessionID?: string } }): void {
      if (!event.data?.sessionID) return;
      const p = pending.get(event.data.sessionID);
      if (!p || p.inserted === undefined || p.committing) return;
      if (event.type === "session.execution.started") {
        p.started = typeof event.created === "number" && event.created >= p.inserted;
        return;
      }
      if (event.type === "session.execution.failed" || event.type === "session.idle") {
        p.started = false;
        return;
      }
      if (event.type !== "session.execution.succeeded" || !p.started) return;
      p.started = false;
      p.committing = true;
      const session = event.data.sessionID;
      void call(p.door, { delivered: p.gen })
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
