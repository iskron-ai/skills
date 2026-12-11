import { method, ORACLE_PATTERNS, ORACLE_WORDS } from "../delivery/index.ts";
import type { OraclePendulum } from "../delivery/words/oracle.ts";
import { words } from "../shared/lang.ts";
import { hasSecretary } from "./capabilities.ts";
import { CFG } from "./config.ts";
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

function inferPendulum(text: string, inquiry: string, provenance: string): OraclePendulum {
  if (ORACLE_PATTERNS.needOwner.test(text)) return "need_owner_will";
  if (ORACLE_PATTERNS.needSeam.test(text)) return "need_neighbor_seam";
  if (ORACLE_PATTERNS.needProbe.test(text)) return "need_world_probe";
  const returned =
    ORACLE_PATTERNS.settled.test(text) &&
    ORACLE_PATTERNS.returnedSynthesis.test(text) &&
    !ORACLE_PATTERNS.openAction.test(text);
  if (!returned && ORACLE_PATTERNS.needWitness.test(text)) return "need_independent_witness";
  if (ORACLE_PATTERNS.settled.test(text)) return "settled";
  if (
    !CFG.satellite &&
    !ORACLE_PATTERNS.returnedSynthesis.test(provenance) &&
    ORACLE_PATTERNS.escalateSubagent.test(inquiry)
  )
    return "escalate_subagent";
  return "settled";
}

export function withPendulum(
  reply: JsonRpcMessage,
  inquiry: string,
  trigger: string,
  opts: { provenance?: string } = {},
): JsonRpcMessage {
  const result = reply.result;
  if (!result || result.isError) return reply;
  const key = method("mediator");
  const meta = result._meta ?? {};
  const mediator = meta[key] ?? {};
  const candidate = mediator.pendulum;
  const text = (result.content ?? [])
    .map((part: { text?: unknown }) => (typeof part.text === "string" ? part.text : ""))
    .join("\n");
  let pendulum: OraclePendulum =
    typeof candidate === "string" && values.includes(candidate)
      ? (candidate as OraclePendulum)
      : inferPendulum(text, inquiry, opts.provenance ?? "");
  if (CFG.satellite && pendulum === "escalate_subagent") pendulum = "settled";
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
      text: `${words(ORACLE_WORDS).pendulumHint(pendulum, { satellite: CFG.satellite, hasSecretary: hasSecretary() })}${context ? ` (${context})` : ""}`,
    });
  }
  return reply;
}
