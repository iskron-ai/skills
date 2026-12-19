// Upstream schema compaction and trace logging helpers for the local graph oracle
// (graph @nks/nks-dev, nodes #12953, #12956, #13360).
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import {
  envName,
  extractCaseRefs,
  ID_PREFIX,
  method,
  ORACLE_PATTERNS,
  ORACLE_PROMPTS,
  ORACLE_WORDS,
  sanitizeMediatorProse,
  tool,
} from "../delivery/index.ts";
import { type ChatToolDef } from "../shared/api/models.ts";
import { words } from "../shared/lang.ts";
import { envOf } from "../shared/scope.ts";
import { CFG } from "./config.ts";
import {
  checkKeyEcho,
  mediatorKey,
  mediatorKind,
  MediatorNotEstablished,
  notEstablishedOf,
  takesKey,
} from "./mediator-outcome.ts";
import { markPendingTurnAnswered } from "./memory-turn-ledger.ts";
import { annotateToolList } from "./moment.ts";
import {
  buildCompactOracleTools,
  buildWriteCommitTools,
  isReadOnlyDraftInquiry,
} from "./oracle-compact-tools.ts";
import { type OracleSessionContext, type OracleTrigger, saveOracleTurn } from "./oracle-context.ts";
import { type decideOraclePlan } from "./oracle-decision.ts";
import { checkOracleCancellation, hasLeft, withUpstreamId } from "./oracle-engine-cancel.ts";
import { type OracleBranch } from "./oracle-guards.ts";
import { withPendulum } from "./oracle-pendulum.ts";
import { OWN_CALL_PREFIX } from "./repeat.ts";
import { ensureStanding } from "./standing.ts";
import { loadServerCache, saveServerCache } from "./store.ts";
import { type CachedToolSchema, noteToolSchemas, upstreamToolSchemas } from "./toolsync.ts";
import { post, state } from "./transport.ts";
import { type JsonRpcMessage } from "./types.ts";

type OraclePlan = Awaited<ReturnType<typeof decideOraclePlan>>;

export const ESCALATE_TOOL: ChatToolDef = {
  type: "function",
  function: {
    name: "escalate_to_critique",
    description: "Escalate mid-navigation to the stronger cross-holon critique model.",
    parameters: {
      type: "object",
      properties: { reason: { type: "string" } },
      required: ["reason"],
    },
  },
};

export const extractRefs = (text: string): string[] => [
  ...new Set([...text.matchAll(/#(\d+)/g)].map((m) => m[1])),
];

function trimSchema(s: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!s || typeof s !== "object") return { type: "object", properties: {} };
  const props = s.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props) return { type: "object", properties: {} };
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!v || typeof v !== "object") continue;
    const copy: Record<string, unknown> = { ...v };
    if (typeof copy.description === "string") copy.description = copy.description.slice(0, 140);
    if (copy.items && typeof copy.items === "object")
      copy.items = trimSchema(copy.items as Record<string, unknown>);
    next[k] = copy;
  }
  return {
    type: "object",
    properties: next,
    ...(Array.isArray(s.required) ? { required: s.required } : {}),
  };
}

const READ_ONLY_ACTION_ENUMS: Record<string, readonly string[]> = {
  [tool("history")]: ["realm", "node", "delta", "invert"],
  [tool("case")]: ["read", "history", "mine", "at"],
  [tool("channel")]: ["list"],
};

export function narrowReadOnlyToolDef(def: ChatToolDef): ChatToolDef {
  const allowed = READ_ONLY_ACTION_ENUMS[def.function.name];
  if (!allowed) return def;
  const params = def.function.parameters ?? { type: "object", properties: {} };
  const props = ((params as { properties?: Record<string, unknown> }).properties ?? {}) as Record<
    string,
    unknown
  >;
  return {
    type: "function",
    function: {
      ...def.function,
      parameters: {
        ...params,
        properties: {
          ...props,
          action: { type: "string", enum: [...allowed] },
        },
      },
    },
  };
}

export function toToolDef(schema: CachedToolSchema, readOnly = false): ChatToolDef {
  const firstLine =
    (schema.description ?? schema.name).split("\n")[0]?.slice(0, 180) ?? schema.name;
  const def: ChatToolDef = {
    type: "function",
    function: {
      name: schema.name,
      description: firstLine,
      parameters: trimSchema(schema.inputSchema),
    },
  };
  return readOnly ? narrowReadOnlyToolDef(def) : def;
}

export { buildCompactOracleTools, buildWriteCommitTools, isReadOnlyDraftInquiry };

export async function ensureUpstreamSchemas(): Promise<Map<string, CachedToolSchema>> {
  const map = upstreamToolSchemas();
  if (map.size > 0) return map;
  const cached = loadServerCache().tools;
  if (cached) noteToolSchemas(cached);
  if (map.size > 0) return map;
  const id = `${ID_PREFIX}oracle-tools-${++state.reinitCounter}`;
  let got: JsonRpcMessage | null = null;
  await post(
    { jsonrpc: "2.0", id, method: "tools/list", params: {} },
    (m) => {
      if (m.id === id) got = m;
    },
    true,
  );
  const reply = got as JsonRpcMessage | null;
  if (reply?.result) {
    annotateToolList(reply);
    saveServerCache({ tools: reply.result });
  }
  return map;
}

let mediatorSeq = 0;

/**
 * Forward a mediator call directly to upstream nks-mcp when the server already advertises
 * that tool (#12984, #12993). Returns null when the server lacks the tool or local-only override is set.
 */
export async function callUpstreamMediator(
  name: string,
  args: Record<string, unknown>,
  callerId: string | number | null | undefined,
  clientKey?: unknown,
): Promise<JsonRpcMessage | null> {
  if (envOf(envName("ORACLE_LOCAL_ONLY"))?.trim() === "1") return null;
  const schemas = await ensureUpstreamSchemas();
  checkOracleCancellation(callerId);
  if (!schemas.has(name)) return null;
  await ensureStanding();
  checkOracleCancellation(callerId);
  const id = `${OWN_CALL_PREFIX}med-${++mediatorSeq}`;
  const kind = mediatorKind(name);
  // A gateway whose schema does not declare the key is sent none (#13545).
  const key = takesKey(schemas.get(name)) ? mediatorKey(clientKey) : null;
  const sent = key === null ? args : { ...args, idempotency_key: key };
  const controller = new AbortController();
  let got: JsonRpcMessage | null = null;
  try {
    await withUpstreamId(
      callerId,
      id,
      () =>
        post(
          { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: sent } },
          (m) => {
            if (m.id === id) got = m;
          },
          false,
          undefined,
          controller.signal,
        ),
      controller,
    );
  } catch (e) {
    // Cancelled after it left: the gateway answers nothing (#13545), the bridge closes it —
    // unless the answer already came: the real answer wins.
    if (!controller.signal.aborted) throw notEstablishedOf(e, kind, key, hasLeft(controller)) ?? e;
    if (!got) throw new MediatorNotEstablished(kind, "cancelled", key);
  }
  const reply = got as JsonRpcMessage | null;
  if (!reply) return null;
  checkKeyEcho(reply, kind, key);
  if (reply.error) {
    return {
      jsonrpc: "2.0",
      id: callerId ?? null,
      result: {
        isError: true,
        content: [
          { type: "text", text: String(reply.error.message ?? JSON.stringify(reply.error)) },
        ],
      },
    };
  }
  return { jsonrpc: "2.0", id: callerId ?? null, result: reply.result };
}

export function finalizeUpstreamOracleReply(
  upstreamReply: JsonRpcMessage,
  opts: {
    trigger: string | undefined;
    authDir: string;
    dir: string;
    ledgerSid: string | null | undefined;
    sessionKey: string;
    combinedInquiry: string;
    provenance: string;
    showRefs: boolean;
    started: number;
    whatWhy: string;
  },
): JsonRpcMessage {
  const upContent = upstreamReply.result?.content;
  const upText = Array.isArray(upContent)
    ? upContent.map((c: { text?: string }) => String(c?.text ?? "")).join("\n")
    : "";
  if (upstreamReply.result?.isError && upText) {
    const guided = words(ORACLE_WORDS).timeoutGuidance(upText);
    if (guided !== upText) {
      upstreamReply = {
        ...upstreamReply,
        result: { ...upstreamReply.result, content: [{ type: "text", text: guided }] },
      };
    }
  } else if (!upstreamReply.result?.isError) {
    if ((opts.trigger ?? "tool") === "tool") {
      markPendingTurnAnswered(opts.authDir, opts.dir, opts.ledgerSid);
    }
    if (upText) {
      saveOracleTurn(opts.sessionKey, {
        at: new Date().toISOString(),
        mode: String(upstreamReply.result?._meta?.[method("mediator")]?.branch ?? "upstream"),
        model: "upstream",
        intent: opts.combinedInquiry,
        ...(opts.provenance ? { provenance: opts.provenance } : {}),
        readNodes: extractRefs(upText),
        writtenNodes: [],
        answer: upText.slice(0, 1200),
      });
    }
  }
  recordOracleTrace({
    at: new Date().toISOString(),
    session: opts.sessionKey,
    delegated: "nks-mcp",
    trigger: opts.trigger,
    show_refs: opts.showRefs,
    ms: Date.now() - opts.started,
  });
  return withPendulum(upstreamReply, opts.whatWhy, opts.trigger ?? "tool", {
    provenance: opts.provenance,
  });
}

const ORIENT_PREFETCH_LIMIT = 4800;
const SEMANTIC_PREFETCH_LIMIT = 2400;
const LOOK_PREFETCH_LIMIT = 12000;
const NEIGHBORHOOD_PREFETCH_LIMIT = 4800;

export function clipOraclePrefetchText(
  text: string,
  limit: number,
  checkConnections = true,
): { text: string; truncated: boolean } {
  const serverTruncated = checkConnections && ORACLE_PATTERNS.truncatedPage.test(text);
  if (text.length <= limit) return { text, truncated: serverTruncated };
  return {
    text: `${text.slice(0, limit)}\n${words(ORACLE_PROMPTS).prefetchTruncated(limit, text.length)}`,
    truncated: true,
  };
}

export function assembleOraclePrefetch(opts: {
  realm: string;
  ctx: OracleSessionContext;
  orientRes: { isError: boolean; text: string };
  semanticRes: { isError: boolean; text: string } | null;
  anchorLooks: readonly { node_id: string; res: { isError: boolean; text: string } }[];
  anchorOrients: readonly { node_id: string; res: { isError: boolean; text: string } }[];
  skippedLookIds?: readonly string[];
  skippedOrientIds: readonly string[];
}): { blocks: string[]; sawTruncated: boolean } {
  const {
    realm,
    ctx,
    orientRes,
    semanticRes,
    anchorLooks,
    anchorOrients,
    skippedLookIds = [],
    skippedOrientIds,
  } = opts;
  let sawTruncated = orientRes.isError;
  const orientClip = clipOraclePrefetchText(orientRes.text, ORIENT_PREFETCH_LIMIT);
  if (orientClip.truncated) sawTruncated = true;
  const blocks: string[] = [
    `[Graph=${realm}${ctx.holon ? ` Area=#${ctx.holon}` : ""}${ctx.role ? ` Role=#${ctx.role}` : ""}${ctx.seat ? ` Seat=${ctx.seat}` : ""}]`,
    `--- Orient ---\n${orientClip.text}`,
  ];
  if (semanticRes && !semanticRes.isError) {
    const semClip = clipOraclePrefetchText(semanticRes.text, SEMANTIC_PREFETCH_LIMIT, false);
    blocks.push(`--- Semantic candidates ---\n${semClip.text}`);
  }
  for (const { res } of anchorLooks) {
    if (res.isError) continue;
    const lookClip = clipOraclePrefetchText(res.text, LOOK_PREFETCH_LIMIT);
    if (lookClip.truncated) sawTruncated = true;
    blocks.push(`--- Anchor card ---\n${lookClip.text}`);
  }
  for (const { node_id, res } of anchorOrients) {
    if (res.isError || !res.text.trim()) continue;
    const nbClip = clipOraclePrefetchText(res.text, NEIGHBORHOOD_PREFETCH_LIMIT);
    if (nbClip.truncated) sawTruncated = true;
    blocks.push(`--- Anchor neighborhood (#${node_id}) ---\n${nbClip.text}`);
  }
  const unreadOrFailed = [
    ...(orientRes.isError ? ["area/root orient: error"] : []),
    ...anchorLooks.filter(({ res }) => res.isError).map(({ node_id }) => `#${node_id}: look error`),
    ...skippedLookIds.map((node_id) => `#${node_id}: card not prefetched (limit 8)`),
    ...anchorOrients
      .filter(({ res }) => res.isError || !res.text.trim())
      .map(({ node_id, res }) =>
        res.isError ? `#${node_id}: orient error` : `#${node_id}: empty neighborhood`,
      ),
    ...skippedOrientIds.map((node_id) => `#${node_id}: not prefetched (limit 3)`),
  ];
  if (unreadOrFailed.length > 0) {
    sawTruncated = true;
    blocks.push(
      `--- Unread or failed cards/neighborhoods (inspect via look/orient if needed) ---\n${unreadOrFailed.join("\n")}`,
    );
  }
  return { blocks, sawTruncated };
}

export function buildOracleUserEnvelope(
  ctx: OracleSessionContext,
  args: { what: string; why: string; provenance: string; showRefs: boolean },
  prefetchBlocks: readonly string[],
): string {
  const historyBlock = ctx.history.length
    ? ctx.history
        .slice(-4)
        .map(
          (h, i) =>
            `#${i + 1} [${h.mode}] caller: ${h.intent.slice(0, 260)}\n   oracle: ${h.answer.slice(0, 280)}`,
        )
        .join("\n")
    : "(first turn in this session)";
  const realityBlock = [
    ctx.authenticatedUser && `Authenticated session key holder: ${ctx.authenticatedUser}`,
    ctx.gitSummary && `Git worktree:\n${ctx.gitSummary}`,
    ctx.transcriptTail && `Session dialogue tail:\n${ctx.transcriptTail.slice(-1800)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return [
    `Three-part inquiry (Triputi):\n- Subject (what): ${args.what}\n- Purpose (why): ${args.why || "(not specified)"}\n- Provenance (how known / authority): ${args.provenance || "(not yet verified)"}\n- Show numeric IDs (#N, №N) in prose: ${args.showRefs ? "yes" : "no (conversational memory surface)"}`,
    `--- Dialogue history with this session (non-authoritative pointer — always read full node bodies from prefetch or ${tool("look")} when exact node text, rules, or criteria are requested) ---\n${historyBlock}`,
    realityBlock && `--- Session reality window ---\n${realityBlock}`,
    `--- Graph prefetch (already executed: reuse these cards/candidates instead of repeating broad searches; read at most 1-3 missing neighbor cards if needed, and on write turns submit all mutations in one atomic ${tool("batch")} call) ---\n${prefetchBlocks.join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function recordOracleTrace(row: Record<string, unknown>): void {
  try {
    mkdirSync(CFG.authDir, { recursive: true, mode: 0o700 });
    appendFileSync(join(CFG.authDir, "oracle-traces.jsonl"), JSON.stringify(row) + "\n", {
      mode: 0o600,
    });
  } catch {
    /* non-fatal */
  }
}

export function finalizeOracleResponse(opts: {
  id: JsonRpcMessage["id"];
  realm: string;
  branch: OracleBranch;
  showRefs: boolean;
  what: string;
  why: string;
  provenance: string;
  combinedInquiry: string;
  rawAnswer: string;
  sawTruncatedConnections: boolean;
  trigger: OracleTrigger;
  baseTrigger?: OracleTrigger;
  effectiveAuthDir: string;
  ctx: OracleSessionContext;
  ledgerSid?: string;
  plan: OraclePlan;
  usedModels: string[];
  totalSteps: number;
  totalTokens: number;
  readSet: Set<string>;
  writtenSet: Set<string>;
  failedIds: Set<string>;
  started: number;
}): JsonRpcMessage {
  for (const r of extractRefs(opts.rawAnswer)) if (!opts.failedIds.has(r)) opts.readSet.add(r);
  const caseSeqs = extractCaseRefs(`${opts.what} ${opts.why} ${opts.provenance} ${opts.rawAnswer}`);
  const allNodeSeqs = [...new Set([...opts.readSet, ...opts.writtenSet])]
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const answerText = sanitizeMediatorProse(opts.rawAnswer, opts.showRefs);
  const completeness = opts.sawTruncatedConnections
    ? `\n\n${words(ORACLE_WORDS).completenessNote(opts.showRefs)}`
    : "";
  const capsuleText =
    opts.plan.agentCapsule !== "none"
      ? `\n\n${words(ORACLE_PROMPTS).agentCapsule(opts.plan.agentCapsule)}`
      : "";
  const finalOut = `${answerText}${completeness}${capsuleText}`.trim();
  if (opts.trigger === "tool")
    markPendingTurnAnswered(opts.effectiveAuthDir, opts.ctx.dir, opts.ledgerSid);
  const nowIso = new Date().toISOString();
  saveOracleTurn(opts.ctx.sessionKey, {
    at: nowIso,
    mode: opts.branch,
    model: opts.usedModels.join("->"),
    intent: opts.combinedInquiry,
    ...(opts.provenance ? { provenance: opts.provenance } : {}),
    readNodes: [...opts.readSet],
    writtenNodes: [...opts.writtenSet],
    answer: answerText.slice(0, 1200),
  });
  const telemetry = {
    kind: "oracle" as const,
    branch: opts.branch,
    show_refs: opts.showRefs,
    nodes: allNodeSeqs.map((seq) => ({ seq, realm: opts.realm })),
    cases: caseSeqs.map((seq) => ({ seq, realm: opts.realm })),
    attention: opts.plan.attention,
    micro_skills: opts.plan.slices,
    agent_capsule: opts.plan.agentCapsule,
    decision_source: opts.plan.decisionSource,
    models: opts.usedModels,
    steps: opts.totalSteps,
    tokens: opts.totalTokens,
    read: [...opts.readSet],
    wrote: [...opts.writtenSet],
    ms: Date.now() - opts.started,
  };
  recordOracleTrace({
    at: nowIso,
    session: opts.ctx.sessionKey,
    trigger: opts.baseTrigger,
    slices: opts.plan.slices,
    agentCapsule: opts.plan.agentCapsule,
    decisionSource: opts.plan.decisionSource,
    ...(opts.plan.rationale ? { rationale: opts.plan.rationale } : {}),
    ...telemetry,
  });
  const rpcRes = {
    jsonrpc: "2.0" as const,
    id: opts.id,
    result: {
      content: [{ type: "text", text: finalOut }],
      _meta: { [method("mediator")]: telemetry },
    },
  };
  return withPendulum(rpcRes, `${opts.what} ${opts.why}`, opts.baseTrigger ?? "tool", {
    provenance: opts.provenance,
  });
}
