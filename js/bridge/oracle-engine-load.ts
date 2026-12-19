// Bundle v1 loader and authenticated callerStanding builder (#13312, #13345, #13357, #13469, #13470, #13537).
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { lang } from "../shared/lang.ts";
import {
  type OracleClientContext,
  type OracleSessionContext,
  type OracleTrigger,
} from "./oracle-context.ts";
import type * as OracleBundle from "./oracle-engine-api.d.mts";

const MICRO_SKILL_STAGES = ["situation", "L0", "L2", "L3", "L4"] as const;
const DIRECT_PERSON_PROVENANCE_RE =
  /(?:слов[оауе]\s+(?:человека|владельца|пользователя)|(?:человек|владелец|пользователь)\s+(?:сказал[аи]?|решил[аи]?|отменил[аи]?|подтвердил[аи]?|отказал(?:ся|ась|ись)?|выбрал[аи]?|велел[аи]?|попросил[аи]?|запретил[аи]?|разрешил[аи]?|утвердил[аи]?)|(?:акт(?:ом|а|у|е)?|решени[еяюи]|вол[яеию]|распоряжени[еяюи]|указани[еяюи]|приказ(?:ом|а|у|е)?|санкци[яиюей]|поручени[еяюи]|подтверждени[еяюи]|отказ(?:ом|а|у|е)?|отмен[аыуеой])\s+владельца|в\s+чате\s+сессии|прям[оаяые]+\s+слов[оауе]\s+(?:человека|владельца|пользователя)|(?:owner|human|user)(?:'s)?\s+(?:word|decision|act|will|sanction|approval|instruction)|(?:owner|human|user)\s+(?:said|decided|confirmed|cancelled|canceled|rejected|approved|chose|directed|instructed)|direct\s+(?:human|owner|user)\s+(?:word|turn|decision|chat))/i;
const HEARSAY_PROVENANCE_RE =
  /(?:пересказ|со\s+слов\s+(?:агента|бота|соседа)|по\s+словам\s+(?:агента|бота|соседа)|second[- ]hand|hearsay|agent\s+paraphrase)/i;
const RECORDED_REF_RE = /(?:^|[\s([,;])(?:#\d+|\u2116\s*\d+|case\s+#?\d+|node\s+#?\d+)/i;

function isDirectPersonAuthority(
  provenance: string | undefined,
  context: OracleSessionContext,
  trigger?: OracleTrigger,
): boolean {
  if (trigger === "user_word" || trigger === "session_end") return true;
  const p = (provenance ?? "").trim();
  if (!p || !DIRECT_PERSON_PROVENANCE_RE.test(p)) return false;
  const hasRecordedRef = RECORDED_REF_RE.test(p);
  if (HEARSAY_PROVENANCE_RE.test(p) && !hasRecordedRef) return false;
  if (context.transcriptPresent && !context.transcriptHasUserTurn && !hasRecordedRef) return false;
  return true;
}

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

export function effectiveEngineProvenance(provenance: string, confirmedMind: boolean): string {
  if (provenance) return provenance;
  if (!confirmedMind) return "";
  return lang() === "ru"
    ? "Слово человека в личной сессии mind"
    : "Direct human word in personal mind session";
}

export function buildCallerStanding(
  input: {
    realm: string;
    provenance?: string;
    client_context: OracleClientContext;
    context: OracleSessionContext;
  },
  opts: { allowWrite?: boolean; isMind?: boolean; trigger?: OracleTrigger } = {},
): OracleBundle.CallerStanding {
  const allowWrite = opts.allowWrite ?? true;
  const role = parseNodeRef(input.realm, input.context.role);
  const holon = parseNodeRef(input.realm, input.context.holon);
  const standing = (input.context.seat || "").trim() || "unseated";
  const delegated =
    input.client_context.actor_tier === "subagent" ||
    input.client_context.actor_tier === "spawned_worker";
  const tier: NonNullable<OracleBundle.CallerStanding["tier"]> = delegated
    ? "worker"
    : opts.isMind || isDirectPersonAuthority(input.provenance, input.context, opts.trigger)
      ? "person"
      : role || holon
        ? "steward"
        : "unknown";
  const instruments: OracleBundle.StandingInstrument[] = allowWrite ? ["read", "write"] : ["read"];
  return {
    standing,
    ...(role ? { role } : {}),
    ...(holon ? { holon } : {}),
    tier,
    instruments,
  };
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
