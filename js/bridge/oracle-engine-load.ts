// Bundle v1 loader, callerStanding builder, and RoutingReceipt guard (#13312, #13345, #13357, #13469, #13470).
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { lang } from "../shared/lang.ts";
import { CFG } from "./config.ts";
import { type OracleClientContext, type OracleSessionContext } from "./oracle-context.ts";
import type * as OracleBundle from "./oracle-engine-api.d.mts";

const MICRO_SKILL_STAGES = ["situation", "L0", "L2", "L3", "L4"] as const;

function parseNodeRef(
  realm: string,
  raw: string | null | undefined,
): OracleBundle.NodeRef | undefined {
  const digits = String(raw ?? "")
    .trim()
    .replace(/^#/, "");
  if (!/^\d+$/.test(digits)) return undefined;
  const seq = Number(digits);
  return Number.isSafeInteger(seq) && seq > 0 ? { realm, seq } : undefined;
}

export function buildCallerStanding(input: {
  realm: string;
  client_context: OracleClientContext;
  context: OracleSessionContext;
}): OracleBundle.CallerStanding {
  const role = parseNodeRef(input.realm, input.client_context.role || input.context.role);
  const holon = parseNodeRef(input.realm, input.client_context.holon || input.context.holon);
  const standing = (input.client_context.seat || input.context.seat || "").trim() || "unseated";
  const tier: NonNullable<OracleBundle.CallerStanding["tier"]> =
    input.client_context.actor_tier === "subagent" ||
    input.client_context.actor_tier === "spawned_worker"
      ? "worker"
      : role || holon
        ? "steward"
        : "unknown";
  const instruments = CFG.capabilities ? [...CFG.capabilities] : ["graph", "case", "settings"];
  return {
    standing,
    ...(role ? { role } : {}),
    ...(holon ? { holon } : {}),
    tier,
    instruments,
  };
}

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

export async function loadOracleBundle(path: string, dir: string): Promise<typeof OracleBundle> {
  const bundle = (await import(pathToFileURL(resolve(dir, path)).href)) as Partial<
    typeof OracleBundle
  >;
  if (bundle.ORACLE_ENGINE_API_VERSION !== 1)
    throw new Error("unsupported ORACLE_ENGINE_API_VERSION");
  for (const key of ["createGraphPort", "createOverlayGraphPort", "createOracleEngine"] as const)
    if (typeof bundle[key] !== "function") throw new Error(`missing export ${key}`);
  for (const key of ["ORACLE_ENGINE_MICRO_SKILLS", "TACT_PROMPT_CATALOG"] as const)
    if (!bundle[key] || typeof bundle[key] !== "object") throw new Error(`missing export ${key}`);
  const skills = bundle.ORACLE_ENGINE_MICRO_SKILLS as Record<string, unknown>;
  if ("L1" in skills) throw new Error("unexpected legacy L1 in ORACLE_ENGINE_MICRO_SKILLS");
  for (const stage of MICRO_SKILL_STAGES)
    if (!(stage in skills)) throw new Error(`missing micro-skill ${stage}`);
  const prompts = bundle.TACT_PROMPT_CATALOG as Record<string, unknown>;
  if (!prompts[lang()]) throw new Error("incomplete TACT_PROMPT_CATALOG");
  return bundle as typeof OracleBundle;
}
