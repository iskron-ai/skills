import { BRIDGE_CLIENT } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { scoped } from "../shared/scope.ts";
import { DownError, errorMessage, type Outcome, UpstreamError } from "./errors.ts";
import { oracleErr } from "./oracle-error.ts";
import { type JsonRpcMessage } from "./types.ts";
import { syntheticError } from "./verdict.ts";

const state = scoped(() => ({
  calls: new Map<string | number, AbortController>(),
  upstream: new Map<string | number, string>(),
  callers: new Map<string, string | number>(),
  dispatched: new Set<string>(),
  pending: new Map<string | number, { cancelled: boolean }>(),
}));

export async function withAcceptedOracle(
  id: JsonRpcMessage["id"],
  run: () => Promise<void>,
  emit: (msg: JsonRpcMessage) => void,
): Promise<void> {
  if (id == null) return run();
  const pending = { cancelled: false };
  state.pending.set(id, pending);
  try {
    await run();
  } catch (e) {
    if (!(e instanceof OracleCancelled)) throw e;
    emit(oracleCancelledReply(id));
  } finally {
    if (state.pending.get(id) === pending) state.pending.delete(id);
  }
}

export class OracleCancelled extends Error {}

export const oracleCancelledReply = (
  id: JsonRpcMessage["id"],
  outcome: Outcome = UpstreamError.NOT_SENT,
  failure?: unknown,
): JsonRpcMessage =>
  outcome === UpstreamError.UNKNOWN
    ? syntheticError(
        id,
        errorMessage(failure),
        outcome,
        failure instanceof DownError ? "down" : false,
      )
    : oracleErr(id, words(BRIDGE_CLIENT).aborted());

export const isOracleCancelled = (id: JsonRpcMessage["id"]): boolean =>
  id != null && !!state.pending.get(id)?.cancelled;

export function checkOracleCancellation(id: JsonRpcMessage["id"]): void {
  if (isOracleCancelled(id)) throw new OracleCancelled();
}

export async function withUpstreamId<T>(
  caller: JsonRpcMessage["id"],
  upstream: string,
  run: () => Promise<T>,
): Promise<T> {
  if (caller != null) {
    state.upstream.set(caller, upstream);
    state.callers.set(upstream, caller);
  }
  try {
    return await run();
  } finally {
    if (caller != null && state.upstream.get(caller) === upstream) state.upstream.delete(caller);
    state.callers.delete(upstream);
    state.dispatched.delete(upstream);
  }
}

export function guardOracleDispatch(id: JsonRpcMessage["id"]): void {
  if (typeof id !== "string") return;
  const caller = state.callers.get(id);
  if (caller == null) return;
  checkOracleCancellation(caller);
  state.dispatched.add(id);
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
  const pending = typeof id === "string" || typeof id === "number" ? state.pending.get(id) : null;
  if (pending) pending.cancelled = true;
  const active = typeof id === "string" || typeof id === "number" ? state.calls.get(id) : undefined;
  if (active) {
    active.abort();
    return true;
  }
  if (!pending || (typeof id !== "string" && typeof id !== "number")) return false;
  const upstream = state.upstream.get(id);
  if (upstream && state.dispatched.has(upstream)) return false;
  return true;
}
