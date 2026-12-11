import { method, ORACLE_PATTERNS, ORACLE_WORDS } from "../delivery/index.ts";
import type { OraclePendulum } from "../delivery/words/oracle.ts";
import { words } from "../shared/lang.ts";
import type { JsonRpcMessage } from "./types.ts";

const values: readonly string[] = [
  "settled",
  "need_world_probe",
  "need_independent_witness",
  "need_neighbor_seam",
  "need_owner_will",
  "escalate_subagent",
];

export function inquiryText(what: string, why: string, provenance: string): string {
  return [
    what ? `What: ${what}` : "",
    why ? `Why: ${why}` : "",
    provenance ? `Provenance: ${provenance}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}

export function withPendulum(
  reply: JsonRpcMessage,
  inquiry: string,
  trigger: string,
): JsonRpcMessage {
  const result = reply.result;
  if (!result || result.isError) return reply;
  const key = method("mediator");
  const meta = result._meta ?? {};
  const mediator = meta[key] ?? {};
  const candidate = mediator.pendulum;
  const pendulum: OraclePendulum =
    typeof candidate === "string" && values.includes(candidate)
      ? (candidate as OraclePendulum)
      : ORACLE_PATTERNS.escalateSubagent.test(inquiry)
        ? "escalate_subagent"
        : "settled";
  result._meta = {
    ...meta,
    [key]: {
      ...mediator,
      pendulum,
      ...(pendulum !== "settled" && typeof mediator.return_to_oracle !== "boolean"
        ? { return_to_oracle: true }
        : {}),
    },
  };
  if (trigger === "tool" && pendulum !== "settled" && Array.isArray(result.content)) {
    const context = ["locus", "missing"]
      .flatMap((key) => (typeof mediator[key] === "string" ? [`${key}: ${mediator[key]}`] : []))
      .join("; ");
    result.content.push({
      type: "text",
      text: `${words(ORACLE_WORDS).pendulumHint(pendulum)}${context ? ` (${context})` : ""}`,
    });
  }
  return reply;
}
