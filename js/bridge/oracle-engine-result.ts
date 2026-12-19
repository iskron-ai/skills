// Result validation, written-node extraction, and telemetry for local oracle-engine (#13312, #13332, #13335, #13357, #13499, #13504).
import type * as OracleBundle from "./oracle-engine-api.d.mts";

export type SuccessRunResult = Extract<
  OracleBundle.RunResult,
  { kind: "answer" | "absence" | "asserted" | "woven" | "fallback" }
>;

export function isRoutingReceipt(v: unknown): v is OracleBundle.RoutingReceipt {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.route_id === "string" &&
    typeof r.maturity === "string" &&
    typeof r.fell_back === "boolean" &&
    "fallback_reason" in r &&
    "intent_cluster" in r
  );
}

export function assertSuccessResult(result: OracleBundle.RunResult): SuccessRunResult {
  if (result.kind === "asserted") {
    if (
      typeof result.text !== "string" ||
      !Array.isArray(result.committedOps) ||
      !Array.isArray(result.secretaryCalls) ||
      !Array.isArray(result.checks)
    ) {
      throw new Error("invalid asserted oracle-engine result");
    }
    return result;
  }
  if (result.kind === "woven") {
    if (
      typeof result.text !== "string" ||
      !Array.isArray(result.committedOps) ||
      !Array.isArray(result.secretaryCalls) ||
      !Array.isArray(result.checks) ||
      !result.ruptureSeed ||
      typeof result.ruptureSeed !== "object" ||
      Array.isArray(result.ruptureSeed) ||
      !Array.isArray(result.compressedGaps) ||
      typeof result.paused !== "boolean"
    ) {
      throw new Error("invalid woven oracle-engine result");
    }
    return result;
  }
  if (
    (result.kind !== "answer" && result.kind !== "absence" && result.kind !== "fallback") ||
    typeof result.text !== "string"
  ) {
    throw new Error("invalid oracle-engine result");
  }
  return result;
}

export function writtenNodesOf(result: SuccessRunResult): string[] {
  const ops =
    result.kind === "asserted" || result.kind === "woven"
      ? result.committedOps
      : result.kind === "answer" && Array.isArray(result.concomitantOps)
        ? result.concomitantOps
        : [];
  return [
    ...new Set(
      ops
        .map((op) => (typeof op?.target === "string" ? op.target.trim().replace(/^#/, "") : ""))
        .filter((clean) => /^\d+$/.test(clean)),
    ),
  ];
}

export function usedModelsOf(
  live: readonly OracleBundle.TraceEvent[],
  returned?: readonly OracleBundle.TraceEvent[],
): string[] {
  return [
    ...new Set(
      [...live, ...(returned ?? [])]
        .map((e) => e.model)
        .filter((m): m is string => typeof m === "string" && m.length > 0),
    ),
  ];
}

export function buildEngineTelemetry(
  result: SuccessRunResult,
  usedModels: string[],
  showRefs: boolean,
  traceEvents: number,
  ms: number,
) {
  return {
    kind: "oracle" as const,
    branch: result.kind,
    route: result.route,
    routing: result.routing,
    models: usedModels,
    show_refs: showRefs,
    trace_events: traceEvents,
    ms,
    ...(result.kind === "asserted" || result.kind === "woven"
      ? {
          committed_ops: result.committedOps.length,
          secretary_calls: result.secretaryCalls,
          checks: result.checks,
          ...(result.kind === "asserted"
            ? {
                ...(result.mandateDecision ? { mandate_decision: result.mandateDecision } : {}),
                ...(result.reflectiveIntent
                  ? { revision_kind: result.reflectiveIntent.revisionKind }
                  : {}),
              }
            : {
                paused: result.paused,
                compressed_gaps: result.compressedGaps.length,
              }),
        }
      : {}),
  };
}
