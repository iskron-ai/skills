import { scoped } from "../shared/scope.ts";
import { type JsonRpcMessage } from "./types.ts";

const state = scoped(() => ({
  calls: new Map<string | number, AbortController>(),
  upstream: new Map<string | number, string>(),
}));

export async function withUpstreamId<T>(
  caller: JsonRpcMessage["id"],
  upstream: string,
  run: () => Promise<T>,
): Promise<T> {
  if (caller != null) state.upstream.set(caller, upstream);
  try {
    return await run();
  } finally {
    if (caller != null && state.upstream.get(caller) === upstream) state.upstream.delete(caller);
  }
}

export function mapOracleCancellation(msg: JsonRpcMessage): JsonRpcMessage {
  if (msg.method !== "notifications/cancelled") return msg;
  const id: unknown = msg.params?.requestId;
  const mapped = typeof id === "string" || typeof id === "number" ? state.upstream.get(id) : null;
  return mapped ? { ...msg, params: { ...msg.params, requestId: mapped } } : msg;
}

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
