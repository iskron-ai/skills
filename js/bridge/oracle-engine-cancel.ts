import { scoped } from "../shared/scope.ts";
import { type JsonRpcMessage } from "./types.ts";

const state = scoped(() => ({ calls: new Map<string | number, AbortController>() }));

export async function withOracleCancellation<T>(
  id: JsonRpcMessage["id"],
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  if (id != null) state.calls.set(id, controller);
  try {
    return await run(controller.signal);
  } finally {
    if (id != null && state.calls.get(id) === controller) state.calls.delete(id);
  }
}

export function cancelOracle(msg: JsonRpcMessage): boolean {
  if (msg.method !== "notifications/cancelled") return false;
  const id: unknown = msg.params?.requestId;
  const active = typeof id === "string" || typeof id === "number" ? state.calls.get(id) : undefined;
  if (!active) return false;
  active.abort();
  return true;
}
