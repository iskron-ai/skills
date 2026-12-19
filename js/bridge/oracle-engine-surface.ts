// Outgoing surface of the local oracle engine under show_refs=false (#13536): prose fields of the
// result, the error and the `_meta` telemetry go through sanitizeMediatorProse on every path.
// Identifier-like and structured fields (realm, target, model, ids, NodeRef) stay as they are.
import { sanitizeMediatorProse } from "../delivery/index.ts";

/** Field names that carry prose in the engine's RunResult, TraceEvent and telemetry (oracle-engine-api.d.mts). */
export const ENGINE_PROSE_FIELDS: ReadonlySet<string> = new Set([
  "text",
  "message",
  "summary",
  "reason",
  "detail",
  "rationale",
  "reasoning",
  "why",
]);

function walk(v: unknown, key: string | undefined): unknown {
  if (typeof v === "string")
    return key && ENGINE_PROSE_FIELDS.has(key) ? sanitizeMediatorProse(v, false) : v;
  if (Array.isArray(v)) return v.map((x) => walk(x, key));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
}

export const engineSurfaceStructured = <T>(value: T, showRefs: boolean): T =>
  showRefs ? value : (walk(value, undefined) as T);
