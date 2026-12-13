// Decision router and multi-tier inference client over /models/v1 for the local graph oracle
// (graph @nks/nks-dev, nodes #1772, #4096, #12953, #12955, #12956).
import { envName } from "../delivery/index.ts";
import { apiBase } from "../shared/api/door.ts";
import {
  type ChatCompletion,
  type ChatMessage,
  type ChatToolDef,
  completeChat,
  listModels,
} from "../shared/api/models.ts";
import { envOf } from "../shared/scope.ts";
import { ensureAuth } from "./auth.ts";
import { BUILD } from "./build.ts";
import { CFG } from "./config.ts";
import { apisOf } from "./realmapi.ts";
import { bearer } from "./transport.ts";

export type ModelTier = "decision" | "flash" | "craft" | "critique" | "architect";
export type UsageSource =
  | "oracle.classify"
  | "oracle.read"
  | "oracle.write"
  | "oracle.memory_sync"
  | "secretary.triage"
  | "secretary.case_op";
export type UsageSurface = "mcp" | "background";

export class QuotaExhaustedError extends Error {
  readonly status = 402;
  readonly byokErrors: readonly string[];
  constructor(message = "usage_quota_exhausted", byokErrors: readonly string[] = []) {
    super(message);
    this.name = "QuotaExhaustedError";
    this.byokErrors = byokErrors;
  }
}

const LIGHT_BYOK_RE = /(?:flash|mini|lite|haiku|cheapest|routines)/i;

// Per #1772 v12 and #4097 v4, every `@<provider>/<model>` identifier in `/models/v1/models`
// belongs to a personal BYOK provider of the caller; platform identifiers never carry `@`.
export function isPersonalByokModel(id: string): boolean {
  return /^@[^/\s]+\/\S+/.test(id.trim());
}

const DEFAULT_FAST_FLASH = [
  "deepseek-v4.1-flash",
  "@fluence/deepseek/deepseek-v4.1-flash",
  "deepseek-4.1-flash",
  "glm-5.3-flash",
  "@z.ai/glm-5.3-flash",
  "@justprosh/glm-5.3-flash",
  "@fluence/z-ai/glm-5.3-flash",
];

const TIER_PREFERENCES: Record<ModelTier, string[]> = {
  decision: [...DEFAULT_FAST_FLASH],
  flash: [...DEFAULT_FAST_FLASH],
  craft: [
    ...DEFAULT_FAST_FLASH,
    "@justprosh/gpt-6.1-terra",
    "gpt-6.1-terra",
    "@justprosh/claude-sonnet-5-5",
    "claude-sonnet-5-5",
  ],
  critique: [
    ...DEFAULT_FAST_FLASH,
    "@justprosh/claude-sonnet-5-5",
    "claude-sonnet-5-5",
    "@justprosh/gpt-6.1-sol",
    "gpt-6.1-sol",
    "@justprosh/gemini-4-carbon-medium",
  ],
  architect: [
    ...DEFAULT_FAST_FLASH,
    "@justprosh/claude-opus-5-5",
    "claude-opus-5-5",
    "@justprosh/claude-sonnet-5-5",
    "@justprosh/gpt-6.1-sol",
  ],
};

const TIER_ENV: Record<ModelTier, string> = {
  decision: "ORACLE_MODEL_DECISION",
  flash: "ORACLE_MODEL_FLASH",
  craft: "ORACLE_MODEL_CRAFT",
  critique: "ORACLE_MODEL_CRITIQUE",
  architect: "ORACLE_MODEL_ARCHITECT",
};

const catalogCache = new Map<string, { at: number; ids: Set<string> }>();
const deadChatModels = new Map<string, number>();
const CATALOG_TTL_MS = 5 * 60_000;

export function oracleApiBases(): string[] {
  const out: string[] = [];
  const explicit = envOf(envName("ORACLE_API_BASE"))?.trim();
  if (explicit) out.push(explicit.replace(/\/+$/, ""));
  for (const b of apisOf()) out.push(b);
  if (CFG.serverUrl.includes("://mcp.")) {
    out.push(apiBase(CFG.serverUrl.replace("://mcp.", "://app.")));
  }
  out.push(apiBase(CFG.serverUrl));
  return [...new Set(out)];
}

export async function resolveBearer(): Promise<string | null> {
  const cur = bearer();
  if (cur) return cur;
  const refreshed = await ensureAuth(null, { interactive: false }).catch(() => null);
  return refreshed?.access_token ?? bearer();
}

async function catalogFor(base: string, token: string): Promise<Set<string> | null> {
  const cached = catalogCache.get(base);
  if (cached && Date.now() - cached.at < CATALOG_TTL_MS) return cached.ids;
  const res = await listModels(base, {
    headers: {
      authorization: `Bearer ${token}`,
      "user-agent": `${CFG.clientName}/${BUILD}`,
    },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const list = await res.json();
  if (!list?.data.length) return null;
  const ids = new Set(list.data.map((m) => m.id));
  catalogCache.set(base, { at: Date.now(), ids });
  return ids;
}

export function candidatesForTier(tier: ModelTier, available: Set<string> | null): string[] {
  const pinned = envOf(envName(TIER_ENV[tier]))?.trim();
  if (pinned) return [pinned];
  const prefs = TIER_PREFERENCES[tier];
  const platformPrefs = prefs.filter((id) => !isPersonalByokModel(id));
  if (!available || !available.size)
    return (platformPrefs.length ? platformPrefs : prefs).slice(0, 3);
  const matched = prefs.filter((id) => available.has(id));
  let baseList: string[];
  if (matched.length) baseList = matched;
  else {
    const bySuffix = prefs.flatMap((want) => {
      const bare = want.replace(/^@[^/]+\//, "");
      return [...available].filter((have) => have === bare || have.endsWith(`/${bare}`));
    });
    baseList = bySuffix.length
      ? [...new Set(bySuffix)]
      : (platformPrefs.length ? platformPrefs : prefs).slice(0, 2);
  }
  // Put non-BYOK platform models first so personal BYOK models are ordered consistently
  // (light BYOK first, then remaining BYOK) unless already matched in order.
  const basePlatform = baseList.filter((id) => !isPersonalByokModel(id));
  const seen = new Set(basePlatform);
  const byok = [...available].filter((id) => isPersonalByokModel(id) && !seen.has(id));
  const light = byok.filter((id) => LIGHT_BYOK_RE.test(id));
  const rest = byok.filter((id) => !LIGHT_BYOK_RE.test(id));
  return [...basePlatform, ...light, ...rest];
}

export interface TierCompletionResult {
  completion: ChatCompletion;
  model: string;
  base: string;
}

export async function completeWithTier(
  tier: ModelTier,
  messages: ChatMessage[],
  opts: {
    tools?: ChatToolDef[];
    sessionKey: string;
    maxTokens?: number;
    temperature?: number;
    usageSource?: UsageSource;
    usageSurface?: UsageSurface;
  },
): Promise<TierCompletionResult> {
  const token = await resolveBearer();
  if (!token) throw new Error("no active authorization token");
  const bases = oracleApiBases();
  const errors: string[] = [];
  const byokErrors: string[] = [];
  let saw402 = false;

  for (const base of bases) {
    const available = await catalogFor(base, token);
    const models = candidatesForTier(tier, available).filter((m) => {
      const deadAt = deadChatModels.get(`${base}::${m}`);
      return !deadAt || Date.now() - deadAt > CATALOG_TTL_MS;
    });
    let basePlatform402 = false;
    let baseSaw402 = false;
    for (const model of models) {
      const personal = isPersonalByokModel(model);
      if (basePlatform402 && !personal) continue;
      const res = await completeChat(
        base,
        {
          model,
          messages,
          ...(opts.tools?.length ? { tools: opts.tools, tool_choice: "auto" as const } : {}),
          temperature: opts.temperature ?? 0.1,
          ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
        },
        {
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            "user-agent": `${CFG.clientName}/${BUILD}`,
            "x-session-id": opts.sessionKey,
            ...(opts.usageSource
              ? {
                  "x-nks-usage-source": opts.usageSource,
                  "x-nks-usage-surface": opts.usageSurface ?? "mcp",
                }
              : {}),
          },
          signal: AbortSignal.timeout(Math.min(CFG.timeoutMs, 90_000)),
        },
      ).catch((e: unknown) => {
        const msg = `${base} (${model}): ${(e as Error).message}`;
        errors.push(msg);
        if (personal) byokErrors.push(`${model}: ${(e as Error).message}`);
        return null;
      });
      if (!res) {
        if (personal) continue;
        break;
      }
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 180);
        errors.push(`${model}@HTTP ${res.status}: ${body}`);
        if (personal) byokErrors.push(`${model} (HTTP ${res.status})`);
        if (res.status === 402) {
          saw402 = true;
          baseSaw402 = true;
          if (!personal) basePlatform402 = true;
          continue;
        }
        if (res.status === 400 || res.status === 404) {
          deadChatModels.set(`${base}::${model}`, Date.now());
          continue;
        }
        if (personal || [422, 429, 502, 503].includes(res.status)) continue;
        break;
      }
      const parsed = await res.json();
      if (parsed?.choices?.length)
        return { completion: parsed, model: parsed.model || model, base };
      errors.push(`${model}: empty choices`);
      if (personal) byokErrors.push(`${model}: empty choices`);
    }
    if (baseSaw402) break;
  }
  if (saw402) {
    throw new QuotaExhaustedError(errors.join("; ") || "usage_quota_exhausted", byokErrors);
  }
  throw new Error(errors.join("; ") || "no routable model answered");
}
