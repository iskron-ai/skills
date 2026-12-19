// Graph oracle engine: enriches client_context, delegates upstream to nks-mcp, or runs Triputi locally
// (graph @nks/nks-dev: #672, #4322, #6075, #12886, #12951–#12956, #12972–#12976, #12983–#12994, #13260).
import {
  ORACLE_PATTERNS,
  ORACLE_PROMPTS,
  ORACLE_WORDS,
  resolveShowRefs,
  tool,
} from "../delivery/index.ts";
import { type ChatMessage } from "../shared/api/models.ts";
import { words } from "../shared/lang.ts";
import { authDirFromEnv } from "../shared/standings.ts";
import { callTool } from "./call.ts";
import { hasSecretary } from "./capabilities.ts";
import { CFG } from "./config.ts";
import { handleUpstreamOracleReply, mapOracleModelError, oracleUsage } from "./mediator-quota.ts";
import {
  buildClientContext,
  buildOracleContext,
  checkMediatorCircuitBreaker,
  extractInternalClientHints,
  type OracleCallOpts,
} from "./oracle-context.ts";
import { composeOraclePrompt, decideOraclePlan, policyPlanForBranch } from "./oracle-decision.ts";
import { localOracleReply, oracleEnginePath } from "./oracle-engine.ts";
import { checkOracleCancellation } from "./oracle-engine-cancel.ts";
import { oracleErr } from "./oracle-error.ts";
import {
  epistemicCeilingFromProvenance,
  guardOracleInnerCall,
  hasChecksWarning,
  hasOwnerAuthority,
  isOracleWriteCall,
  type OracleBranch,
  postPlanDelegatedMindRefusal,
  preflightDelegatedOracleMind,
  WRITE_ORACLE_TOOLS,
} from "./oracle-guards.ts";
import { inquiryText } from "./oracle-pendulum.ts";
import { completeWithTier, type ModelTier } from "./oracle-router.ts";
import {
  assembleOraclePrefetch,
  buildCompactOracleTools,
  buildOracleUserEnvelope,
  buildWriteCommitTools,
  callUpstreamMediator,
  clipOraclePrefetchText,
  ensureUpstreamSchemas,
  ESCALATE_TOOL,
  extractRefs,
  finalizeOracleResponse,
  isReadOnlyDraftInquiry,
} from "./oracle-schemas.ts";
import { isOracleCall, ORACLE_TOOL_NAME } from "./oracle-tool.ts";
import { type JsonRpcMessage } from "./types.ts";
export { isOracleCall };
const orientCache = new Map<string, { at: number; text: string }>();
export async function runOracleCall(
  msg: JsonRpcMessage,
  opts: OracleCallOpts = {},
): Promise<JsonRpcMessage> {
  const raw = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const [what, why, provenance] = [raw.what, raw.why, raw.provenance].map((v) =>
    String(v ?? "").trim(),
  );
  const trigger = opts.trigger ?? "tool";
  const effectiveAuthDir = opts.authDir || CFG.authDir || authDirFromEnv();
  if (trigger === "tool" && !why) return oracleErr(msg.id, words(ORACLE_WORDS).emptyWhy());
  const started = Date.now();
  const combinedInquiry = inquiryText(what, why, provenance);
  const searchQuery = [what, why].filter(Boolean).join(" — ").slice(0, 240);
  const hints = extractInternalClientHints(raw.client_context);
  const ctx = buildOracleContext(raw.realm, opts.cwd || hints.cwd, opts.transcriptPath);
  if (!ctx.realm) return oracleErr(msg.id, words(ORACLE_WORDS).noRealm());
  const [realm, showRefs] = [
    ctx.realm,
    resolveShowRefs(raw.show_refs, ctx.realm, `${what} ${why}`),
  ];
  const ledgerSid = opts.sessionId || ctx.harnessSessionId || hints.sessionId;
  const baseContext = buildClientContext(ctx, trigger, raw.client_context, {
    authDir: opts.authDir,
    turnFingerprint: opts.turnFingerprint,
    sessionId: ledgerSid,
  });
  const breaker = checkMediatorCircuitBreaker(baseContext.mediator_chain ?? [], "oracle");
  if (breaker.blocked)
    return oracleErr(msg.id, words(ORACLE_WORDS).refuseMediatorCycle(breaker.chainLabel));
  const preMind = await preflightDelegatedOracleMind(
    baseContext.actor_tier,
    realm,
    baseContext.trigger,
    combinedInquiry,
  );
  if (preMind.refusal) return oracleErr(msg.id, preMind.refusal);
  const baseWhy = why || what; // Delegate upstream when available (#12984, #12993, #13213).
  const noCollab =
    trigger === "tool" &&
    !baseContext.mediator_chain?.length &&
    hasSecretary() &&
    !ORACLE_PATTERNS.wantsOpenRoom.test(what) &&
    ORACLE_PATTERNS.ambientCaseRef.test(`${why}\n${provenance}`)
      ? words(ORACLE_WORDS).graphOnlyNoCollab()
      : "";
  const upWhy = noCollab && !baseWhy.includes(noCollab) ? `${baseWhy}${noCollab}` : baseWhy;
  const upArgs = {
    what,
    why: upWhy,
    provenance,
    realm,
    show_refs: showRefs,
    client_context: baseContext,
  };
  const enginePath = oracleEnginePath();
  checkOracleCancellation(msg.id);
  if (enginePath)
    return localOracleReply(enginePath, { ...upArgs, why: why || what, context: ctx }, msg.id, {
      trigger,
      effectiveAuthDir,
      ledgerSid,
      combinedInquiry,
      mindTarget: preMind.mindTarget,
      turn: opts.turn,
      signal: opts.signal,
    });
  const settledUpstream = await handleUpstreamOracleReply(
    preMind.mindTarget
      ? null
      : await callUpstreamMediator(ORACLE_TOOL_NAME, upArgs, msg.id, raw.idempotency_key),
    msg.id,
    {
      trigger: baseContext.trigger,
      authDir: effectiveAuthDir,
      dir: ctx.dir,
      ledgerSid,
      sessionKey: ctx.sessionKey,
      combinedInquiry,
      provenance,
      showRefs,
      started,
      whatWhy: `${what} ${why}`,
    },
  );
  if (settledUpstream) return settledUpstream;
  const clientContext = { ...baseContext, mediator_chain: breaker.nextChain };
  const allExplicitIds = [...new Set(extractRefs(`${what} ${why} ${provenance}`))];
  const [explicitIds, skippedLookIds] = [allExplicitIds.slice(0, 8), allExplicitIds.slice(8)];
  const nonHolonIds = allExplicitIds.filter(
    (id) => id !== String(ctx.holon ?? "").replace(/^#/, ""),
  );
  const [orientAnchorIds, skippedOrientIds] = [nonHolonIds.slice(0, 3), nonHolonIds.slice(3)];
  const [readSet, writtenSet, failedIds] = [
    new Set<string>(),
    new Set<string>(),
    new Set<string>(skippedLookIds),
  ];
  const cacheKey = `${effectiveAuthDir}:${CFG.serverUrl}:${realm}:${ctx.holon ?? "root"}`;
  const cachedOrient = orientCache.get(cacheKey);
  const orientPromise =
    cachedOrient && Date.now() - cachedOrient.at < 45_000
      ? Promise.resolve({ isError: false, text: cachedOrient.text })
      : callTool(tool("orient"), ctx.holon ? { realm, focus: ctx.holon } : { realm }).then((r) => {
          if (!r.isError) orientCache.set(cacheKey, { at: Date.now(), text: r.text });
          return r;
        });
  const [orientRes, semanticRes, anchorLooks, anchorOrients] = await Promise.all([
    orientPromise,
    searchQuery ? callTool(tool("semantic_search"), { realm, q: searchQuery, limit: 6 }) : null,
    Promise.all(
      explicitIds.map(async (id) => ({
        node_id: id,
        res: await callTool(tool("look"), { realm, node_id: id }),
      })),
    ),
    Promise.all(
      orientAnchorIds.map(async (id) => ({
        node_id: id,
        res: await callTool(tool("orient"), { realm, focus: `#${id}` }),
      })),
    ),
  ]);
  for (const a of anchorLooks) (a.res.isError ? failedIds : readSet).add(a.node_id);
  const prefetched = assembleOraclePrefetch({
    realm,
    ctx,
    orientRes,
    semanticRes,
    anchorLooks,
    anchorOrients,
    skippedLookIds,
    skippedOrientIds,
  });
  let sawTruncatedConnections = prefetched.sawTruncated;
  const prefetchBlocks = prefetched.blocks;
  const decisionSignals = [
    semanticRes && !semanticRes.isError ? semanticRes.text.slice(0, 600) : "",
    ...anchorLooks.filter(({ res }) => !res.isError).map(({ res }) => res.text.slice(0, 900)),
  ]
    .filter(Boolean)
    .join("\n");
  let plan;
  try {
    plan =
      clientContext.trigger === "user_word" || clientContext.trigger === "session_end"
        ? policyPlanForBranch("record", {
            hasConflict: ORACLE_PATTERNS.conflict.test(`${combinedInquiry}\n${decisionSignals}`),
            hasSeat: Boolean(ctx.seat),
            gitDirty: false,
            wantsRealityRule: ORACLE_PATTERNS.realityRuleWrite.test(combinedInquiry),
          })
        : await decideOraclePlan(combinedInquiry, ctx, decisionSignals);
  } catch (e) {
    return mapOracleModelError(msg.id, e);
  }
  if (plan.extraSearchPhrase && plan.extraSearchPhrase !== searchQuery) {
    const q = plan.extraSearchPhrase;
    const extra = await callTool(tool("semantic_search"), { realm, q, limit: 5 });
    if (!extra.isError) prefetchBlocks.push(`--- Extra search ---\n${extra.text.slice(0, 1200)}`);
  }
  // Selective slice:reality catalog prefetch (#12976): pull area index so the model inspects 1–2 matching rules.
  const needsRealityCatalog =
    plan.branch === "reconcile" ||
    plan.slices.includes("reality-check") ||
    plan.slices.includes("reality-rule") ||
    ORACLE_PATTERNS.realityQuery.test(combinedInquiry);
  if (needsRealityCatalog) {
    const realityCatalog = await callTool(tool("search"), {
      realm,
      q: "",
      node_type: "kriya",
      attrs_filter: "slice:reality",
      ...(ctx.holon ? { context_holon: String(ctx.holon) } : {}),
      include_description: true,
      limit: 20,
    });
    if (!realityCatalog.isError)
      prefetchBlocks.push(
        `--- Area reality-verification rules (slice:reality index — inspect only the 1–2 matching the carrier) ---\n${realityCatalog.text.slice(0, 2000)}`,
      );
  }
  const draftReadOnly = trigger === "tool" && isReadOnlyDraftInquiry(what, why);
  const branch: OracleBranch =
    draftReadOnly && ["record", "design", "reconcile"].includes(plan.branch) ? "ask" : plan.branch;
  const planRefusal = postPlanDelegatedMindRefusal(
    clientContext.actor_tier,
    preMind.mindTarget,
    branch,
  );
  if (planRefusal) return oracleErr(msg.id, planRefusal);
  const canWrite =
    !draftReadOnly && !preMind.mindTarget && ["record", "design", "reconcile"].includes(branch);
  const witness = {
    present: ctx.transcriptPresent,
    sawExec: ctx.transcriptSawExec,
    hasUserTurn: ctx.transcriptHasUserTurn,
  };
  const ceiling = epistemicCeilingFromProvenance(provenance, witness);
  const ownerWord = hasOwnerAuthority(provenance, witness, clientContext.trigger);
  const schemas = await ensureUpstreamSchemas();
  const [writeToolsList, commitToolsList, readToolsList] = [
    buildCompactOracleTools(schemas, true, WRITE_ORACLE_TOOLS),
    buildWriteCommitTools(schemas, WRITE_ORACLE_TOOLS),
    buildCompactOracleTools(schemas, false),
  ];
  const userEnvelope = buildOracleUserEnvelope(
    ctx,
    { what, why, provenance, showRefs },
    prefetchBlocks,
  );
  const usedModels: string[] = plan.decisionModel ? [plan.decisionModel] : [];
  let [totalSteps, totalTokens] = [0, 0];
  const runLoop = async (
    tier: ModelTier,
    sysPrompt: string,
    seedUser: string,
    allowWriteNow: boolean,
    allowEscalate: boolean,
    commitImmediate = false,
  ): Promise<{ text: string; escalated?: string }> => {
    const loopTools = [
      ...(allowWriteNow ? (commitImmediate ? commitToolsList : writeToolsList) : readToolsList),
      ...(allowEscalate ? [ESCALATE_TOOL] : []),
    ];
    const messages: ChatMessage[] = [
      { role: "system", content: sysPrompt },
      { role: "user", content: seedUser },
    ];
    const usageMeta = oracleUsage(clientContext.trigger, canWrite);
    const maxTurns = allowWriteNow ? (commitImmediate ? 2 : 3) : 2;
    for (let step = 0; step < maxTurns; step++) {
      const inCommitPhase = allowWriteNow && (commitImmediate || step >= 1);
      if (allowWriteNow && !commitImmediate && step === 1 && writtenSet.size === 0) {
        const last = messages[messages.length - 1];
        if (last?.role === "tool") {
          last.content = `${last.content ?? ""}\n\n[${words(ORACLE_PROMPTS).commitPhase()}]`;
        } else {
          messages.push({ role: "user", content: words(ORACLE_PROMPTS).commitPhase() });
        }
      }
      const res = await completeWithTier(tier, messages, {
        tools: inCommitPhase && commitToolsList.length > 0 ? commitToolsList : loopTools,
        sessionKey: ctx.sessionKey,
        maxTokens: allowWriteNow ? 10240 : 4096,
        ...usageMeta,
      });
      if (!usedModels.includes(res.model)) usedModels.push(res.model);
      totalTokens += res.completion.usage?.total_tokens ?? 0;
      const firstChoice = res.completion.choices[0];
      const choice = firstChoice?.message;
      if (!choice) break;
      if (!choice.tool_calls?.length) {
        const trimmed = (choice.content ?? "").trim();
        if (!trimmed && firstChoice?.finish_reason === "length") break;
        messages.push(choice);
        return { text: trimmed };
      }
      messages.push(choice);
      for (const tc of choice.tool_calls.slice(0, 4)) {
        totalSteps++;
        let parsedArgs: Record<string, unknown>;
        try {
          parsedArgs = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
        } catch {
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: "Invalid JSON in tool arguments; retry with valid JSON.",
          });
          continue;
        }
        if (tc.function.name === "escalate_to_critique")
          return { text: choice.content ?? "", escalated: String(parsedArgs.reason ?? "conflict") };
        if (!parsedArgs.realm) parsedArgs.realm = realm;
        if (
          inCommitPhase &&
          writtenSet.size === 0 &&
          !isOracleWriteCall(tc.function.name, parsedArgs)
        ) {
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: words(ORACLE_PROMPTS).commitPhase(),
          });
          continue;
        }
        const guardErr = await guardOracleInnerCall(
          tc.function.name,
          parsedArgs,
          branch,
          provenance,
          witness,
          clientContext.trigger,
          clientContext.actor_tier,
          ctx.authenticatedUser,
        );
        if (guardErr) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: guardErr });
          continue;
        }
        const mcpAns = await callTool(tc.function.name, parsedArgs);
        const innerLimit = tc.function.name === tool("look") ? 12000 : 4800;
        const clippedAns = !mcpAns.isError
          ? clipOraclePrefetchText(
              mcpAns.text,
              innerLimit,
              tc.function.name === tool("orient") || tc.function.name === tool("look"),
            )
          : { text: mcpAns.text.slice(0, 4800), truncated: false };
        if (clippedAns.truncated) sawTruncatedConnections = true;
        const isWrite = isOracleWriteCall(tc.function.name, parsedArgs);
        for (const r of extractRefs(JSON.stringify(parsedArgs))) {
          if (!mcpAns.isError) {
            failedIds.delete(r);
            readSet.add(r);
          } else if (!readSet.has(r)) failedIds.add(r);
        }
        if (isWrite && !mcpAns.isError) {
          orientCache.delete(cacheKey);
          for (const r of extractRefs(mcpAns.text)) writtenSet.add(r);
        }
        const warnTail =
          isWrite && !mcpAns.isError && hasChecksWarning(mcpAns.text)
            ? "\n\n[ORACLE LOOP: CHECKS warning above — inspect and fix before returning final answer.]"
            : "";
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: clippedAns.text + warnTail,
        });
      }
      for (const skippedTc of choice.tool_calls.slice(4)) {
        messages.push({
          role: "tool",
          tool_call_id: skippedTc.id,
          content: "Skipped excess parallel call (max 4 per step); synthesize from read cards.",
        });
      }
    }
    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.role === "tool") {
      lastMsg.content = `${lastMsg.content ?? ""}\n\n[${words(ORACLE_PROMPTS).finalSynthesis()}]`;
    } else {
      messages.push({ role: "user", content: words(ORACLE_PROMPTS).finalSynthesis() });
    }
    const finalRes = await completeWithTier(tier, messages, {
      sessionKey: ctx.sessionKey,
      tools: [],
      maxTokens: 4096,
      ...usageMeta,
    });
    if (!usedModels.includes(finalRes.model)) usedModels.push(finalRes.model);
    totalTokens += finalRes.completion.usage?.total_tokens ?? 0;
    const cleaned = (finalRes.completion.choices[0]?.message.content ?? "")
      .replace(/<[｜|]+DSML[｜|]+[\s\S]*$/g, "")
      .trim();
    return { text: cleaned };
  };
  let rawAnswer: string;
  try {
    if (branch === "design") {
      const arch = await runLoop(
        "architect",
        composeOraclePrompt(plan, "architect", false, ceiling, ownerWord, showRefs),
        userEnvelope,
        false,
        false,
      );
      const weaveSeed = `${userEnvelope}\n\n--- Architect specification ---\n${arch.text}`;
      const woven = await runLoop(
        "craft",
        composeOraclePrompt(plan, "architectWeave", canWrite, ceiling, ownerWord, showRefs),
        weaveSeed,
        canWrite,
        false,
        true,
      );
      rawAnswer = woven.text || arch.text;
    } else if (plan.initialTier === "critique") {
      rawAnswer = (
        await runLoop(
          "critique",
          composeOraclePrompt(plan, "critique", canWrite, ceiling, ownerWord, showRefs),
          userEnvelope,
          canWrite,
          false,
        )
      ).text;
    } else {
      const first = await runLoop(
        "craft",
        composeOraclePrompt(plan, "craft", canWrite, ceiling, ownerWord, showRefs),
        userEnvelope,
        canWrite,
        true,
      );
      rawAnswer = first.escalated
        ? (
            await runLoop(
              "critique",
              composeOraclePrompt(plan, "critique", canWrite, ceiling, ownerWord, showRefs),
              `${userEnvelope}\n\n--- Escalation reason ---\n${first.escalated}`,
              canWrite,
              false,
            )
          ).text
        : first.text;
    }
  } catch (e) {
    return mapOracleModelError(msg.id, e);
  }
  return finalizeOracleResponse({
    id: msg.id,
    realm,
    branch,
    showRefs,
    what,
    why,
    provenance,
    combinedInquiry,
    rawAnswer,
    sawTruncatedConnections,
    trigger,
    baseTrigger: baseContext.trigger,
    effectiveAuthDir,
    ctx,
    ledgerSid,
    plan,
    usedModels,
    totalSteps,
    totalTokens,
    readSet,
    writtenSet,
    failedIds,
    started,
  });
}
