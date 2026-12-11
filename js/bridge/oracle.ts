// Local graph oracle execution engine inside the bridge (graph @nks/nks-dev: #12951–#12956).
import { ORACLE_PATTERNS, ORACLE_PROMPTS, ORACLE_WORDS, tool } from "../delivery/index.ts";
import { type ChatMessage } from "../shared/api/models.ts";
import { words } from "../shared/lang.ts";
import { callTool } from "./call.ts";
import { buildOracleContext, saveOracleTurn } from "./oracle-context.ts";
import { composeOraclePrompt, decideOraclePlan } from "./oracle-decision.ts";
import {
  epistemicCeilingOf,
  guardOracleToolCall,
  hasChecksWarning,
  type OracleBranch,
  READ_ORACLE_TOOLS,
  WRITE_ORACLE_TOOLS,
} from "./oracle-guards.ts";
import { completeWithTier, type ModelTier } from "./oracle-router.ts";
import {
  ensureUpstreamSchemas,
  ESCALATE_TOOL,
  extractRefs,
  recordOracleTrace,
  toToolDef,
} from "./oracle-schemas.ts";
import {
  isOracleCall,
  ORACLE_BASES,
  ORACLE_MODES,
  type OracleBasis,
  type OracleMode,
} from "./oracle-tool.ts";
import { type CachedToolSchema } from "./toolsync.ts";
import { type JsonRpcMessage } from "./types.ts";

export { isOracleCall };

const orientCache = new Map<string, { at: number; text: string }>();

export async function runOracleCall(msg: JsonRpcMessage): Promise<JsonRpcMessage> {
  const started = Date.now();
  const raw = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const intent = String(raw.intent ?? "").trim();
  const mode: OracleMode = ORACLE_MODES.includes(raw.mode as OracleMode)
    ? (raw.mode as OracleMode)
    : "auto";
  const basis: OracleBasis | undefined = ORACLE_BASES.includes(raw.basis as OracleBasis)
    ? (raw.basis as OracleBasis)
    : undefined;
  const evidence = typeof raw.evidence === "string" ? raw.evidence.trim() : undefined;
  const anchors = Array.isArray(raw.anchors) ? raw.anchors.map(String) : [];

  const ctx = buildOracleContext(raw.realm, raw.cwd);
  if (!ctx.realm) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: { isError: true, content: [{ type: "text", text: words(ORACLE_WORDS).noRealm() }] },
    };
  }
  const realm = ctx.realm;
  const explicitIds = [...new Set([...anchors.flatMap(extractRefs), ...extractRefs(intent)])].slice(
    0,
    4,
  );

  if (
    (mode === "inspect" || (mode === "auto" && ORACLE_PATTERNS.inspectOnly.test(intent))) &&
    explicitIds.length > 0
  ) {
    const looks = await Promise.all(
      explicitIds.map((node_id) => callTool(tool("look"), { realm, node_id })),
    );
    const body = looks.map((l) => l.text).join("\n\n---\n\n");
    const out = `${body}\n\n[oracle: mode=inspect · model=none · steps=0 · read=${explicitIds.map((x) => `#${x}`).join(",")}]`;
    saveOracleTurn(ctx.sessionKey, {
      at: new Date().toISOString(),
      mode: "inspect",
      model: "none",
      intent,
      readNodes: explicitIds,
      writtenNodes: [],
      answer: out.slice(0, 1200),
    });
    recordOracleTrace({
      at: new Date().toISOString(),
      branch: "inspect",
      decisionSource: "deterministic",
      models: [],
      steps: 0,
      ms: Date.now() - started,
    });
    return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: out }] } };
  }

  const readSet = new Set<string>(explicitIds);
  const writtenSet = new Set<string>();
  const cacheKey = `${realm}:${ctx.holon ?? "root"}`;
  const cachedOrient = orientCache.get(cacheKey);
  const orientPromise =
    cachedOrient && Date.now() - cachedOrient.at < 45_000
      ? Promise.resolve(cachedOrient.text)
      : callTool(tool("orient"), ctx.holon ? { realm, focus: ctx.holon } : { realm }).then((r) => {
          if (!r.isError) orientCache.set(cacheKey, { at: Date.now(), text: r.text });
          return r.text;
        });
  const [orientText, semanticRes, ...anchorLooks] = await Promise.all([
    orientPromise,
    intent ? callTool(tool("semantic_search"), { realm, q: intent.slice(0, 240), limit: 6 }) : null,
    ...explicitIds.slice(0, 3).map((node_id) => callTool(tool("look"), { realm, node_id })),
  ]);
  const prefetchBlocks = [
    `[Graph=${realm}${ctx.holon ? ` Focus=#${ctx.holon}` : ""}${ctx.role ? ` Role=#${ctx.role}` : ""}${ctx.seat ? ` Seat=${ctx.seat}` : ""}]`,
    `--- Orient ---\n${orientText.slice(0, 3200)}`,
    ...(semanticRes && !semanticRes.isError
      ? [`--- Semantic candidates ---\n${semanticRes.text.slice(0, 1800)}`]
      : []),
    ...anchorLooks
      .filter((l) => !l.isError)
      .map((l) => `--- Anchor card ---\n${l.text.slice(0, 2600)}`),
  ];

  const anchorSignalText = anchorLooks
    .filter((l) => !l.isError)
    .map((l) => l.text.slice(0, 1200))
    .join("\n");
  let plan;
  try {
    plan = await decideOraclePlan(mode, intent, ctx, anchorSignalText);
  } catch (e) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        isError: true,
        content: [{ type: "text", text: words(ORACLE_WORDS).noApi((e as Error).message) }],
      },
    };
  }
  if (plan.extraSearchPhrase && plan.extraSearchPhrase !== intent) {
    const extra = await callTool(tool("semantic_search"), {
      realm,
      q: plan.extraSearchPhrase,
      limit: 5,
    });
    if (!extra.isError) prefetchBlocks.push(`--- Extra search ---\n${extra.text.slice(0, 1200)}`);
  }

  const branch: OracleBranch = plan.branch;
  const canWrite = ["record", "design", "reconcile"].includes(branch);
  const witness = { present: ctx.transcriptPresent, sawExec: ctx.transcriptSawExec };
  const ceiling = epistemicCeilingOf(basis, witness);
  const ownerWord = basis === "owner_word" && Boolean(evidence);
  const schemas = await ensureUpstreamSchemas();
  const allowedNames: string[] = canWrite
    ? [...READ_ORACLE_TOOLS, ...WRITE_ORACLE_TOOLS]
    : [...READ_ORACLE_TOOLS];
  const baseTools = allowedNames
    .map((n) => schemas.get(n))
    .filter((s): s is CachedToolSchema => Boolean(s))
    .map(toToolDef);

  const historyBlock = ctx.history.length
    ? ctx.history
        .map(
          (h, i) =>
            `#${i + 1} [${h.mode}/${h.model}] agent: ${h.intent}\n   oracle: ${h.answer.slice(0, 360)}`,
        )
        .join("\n")
    : "(first turn in this session)";
  const realityBlock = [
    ctx.gitSummary ? `Git worktree:\n${ctx.gitSummary}` : "",
    ctx.transcriptTail ? `Harness conversation tail:\n${ctx.transcriptTail}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const userEnvelope = [
    `Agent request: ${intent}`,
    basis ? `Declared basis: ${basis}${evidence ? ` (evidence: ${evidence})` : ""}` : "",
    anchors.length ? `Anchors: ${anchors.join(", ")}` : "",
    `--- Dialogue history with this agent session ---\n${historyBlock}`,
    realityBlock ? `--- Agent reality window ---\n${realityBlock}` : "",
    `--- Graph prefetch ---\n${prefetchBlocks.join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const usedModels: string[] = plan.decisionModel ? [plan.decisionModel] : [];
  let totalSteps = 0;
  let totalTokens = 0;

  const runLoop = async (
    tier: ModelTier,
    sysPrompt: string,
    seedUser: string,
    allowWriteNow: boolean,
    allowEscalate: boolean,
  ): Promise<{ text: string; escalated?: string }> => {
    const loopTools = [
      ...(allowWriteNow
        ? baseTools
        : baseTools.filter((t) =>
            (READ_ORACLE_TOOLS as readonly string[]).includes(t.function.name),
          )),
      ...(allowEscalate ? [ESCALATE_TOOL] : []),
    ];
    const messages: ChatMessage[] = [
      { role: "system", content: sysPrompt },
      { role: "user", content: seedUser },
    ];
    const maxTurns = branch === "orient" ? 3 : canWrite ? 5 : 4;
    for (let step = 0; step < maxTurns; step++) {
      const res = await completeWithTier(tier, messages, {
        tools: loopTools,
        sessionKey: ctx.sessionKey,
      });
      if (!usedModels.includes(res.model)) usedModels.push(res.model);
      totalTokens += res.completion.usage?.total_tokens ?? 0;
      const choice = res.completion.choices[0]?.message;
      if (!choice) break;
      messages.push(choice);
      if (!choice.tool_calls?.length) return { text: (choice.content ?? "").trim() };
      for (const tc of choice.tool_calls) {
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
        if (tc.function.name === "escalate_to_critique") {
          return { text: choice.content ?? "", escalated: String(parsedArgs.reason ?? "conflict") };
        }
        if (!parsedArgs.realm) parsedArgs.realm = realm;
        const guardErr = guardOracleToolCall(
          tc.function.name,
          parsedArgs,
          branch,
          basis,
          evidence,
          witness,
        );
        if (guardErr) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: guardErr });
          continue;
        }
        const mcpAns = await callTool(tc.function.name, parsedArgs);
        const isWrite = (WRITE_ORACLE_TOOLS as readonly string[]).includes(tc.function.name);
        for (const r of extractRefs(JSON.stringify(parsedArgs))) readSet.add(r);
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
          content: mcpAns.text.slice(0, 6000) + warnTail,
        });
      }
    }
    messages.push({ role: "user", content: words(ORACLE_PROMPTS).finalSynthesis() });
    const finalRes = await completeWithTier(tier, messages, {
      sessionKey: ctx.sessionKey,
      tools: [],
    });
    if (!usedModels.includes(finalRes.model)) usedModels.push(finalRes.model);
    totalTokens += finalRes.completion.usage?.total_tokens ?? 0;
    const cleaned = (finalRes.completion.choices[0]?.message.content ?? "")
      .replace(/<[｜|]+DSML[｜|]+[\s\S]*$/g, "")
      .trim();
    return { text: cleaned };
  };

  let answerText: string;
  try {
    if (branch === "design") {
      const arch = await runLoop(
        "architect",
        composeOraclePrompt(plan, "architect", false, ceiling, ownerWord),
        userEnvelope,
        false,
        false,
      );
      const weaveSeed = `${userEnvelope}\n\n--- Architect specification ---\n${arch.text}`;
      const woven = await runLoop(
        "craft",
        composeOraclePrompt(plan, "architectWeave", true, ceiling, ownerWord),
        weaveSeed,
        true,
        false,
      );
      answerText = woven.text || arch.text;
    } else if (plan.initialTier === "critique") {
      const crit = await runLoop(
        "critique",
        composeOraclePrompt(plan, "critique", canWrite, ceiling, ownerWord),
        userEnvelope,
        canWrite,
        false,
      );
      answerText = crit.text;
    } else {
      const first = await runLoop(
        "craft",
        composeOraclePrompt(plan, "craft", canWrite, ceiling, ownerWord),
        userEnvelope,
        canWrite,
        true,
      );
      answerText = first.escalated
        ? (
            await runLoop(
              "critique",
              composeOraclePrompt(plan, "critique", canWrite, ceiling, ownerWord),
              `${userEnvelope}\n\n--- Escalation reason ---\n${first.escalated}`,
              canWrite,
              false,
            )
          ).text
        : first.text;
    }
  } catch (e) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        isError: true,
        content: [{ type: "text", text: words(ORACLE_WORDS).noApi((e as Error).message) }],
      },
    };
  }

  const capsuleText =
    plan.agentCapsule !== "none"
      ? `\n\n${words(ORACLE_PROMPTS).agentCapsule(plan.agentCapsule)}`
      : "";
  const readList =
    [...readSet]
      .slice(0, 12)
      .map((x) => `#${x}`)
      .join(",") || "-";
  const wroteList =
    [...writtenSet]
      .slice(0, 12)
      .map((x) => `#${x}`)
      .join(",") || "-";
  const footer = `[oracle: mode=${branch} · attention=${plan.attention} · slices=${plan.slices.join("+")} · model=${usedModels.join("->") || "none"} · steps=${totalSteps} · read=${readList} · wrote=${wroteList}]`;
  const finalOut = `${answerText}${capsuleText}\n\n${footer}`;

  saveOracleTurn(ctx.sessionKey, {
    at: new Date().toISOString(),
    mode: branch,
    model: usedModels.join("->"),
    intent,
    ...(basis ? { basis } : {}),
    readNodes: [...readSet],
    writtenNodes: [...writtenSet],
    answer: answerText.slice(0, 1200),
  });
  recordOracleTrace({
    at: new Date().toISOString(),
    session: ctx.sessionKey,
    branch,
    attention: plan.attention,
    slices: plan.slices,
    agentCapsule: plan.agentCapsule,
    decisionSource: plan.decisionSource,
    ...(plan.rationale ? { rationale: plan.rationale } : {}),
    models: usedModels,
    steps: totalSteps,
    tokens: totalTokens,
    read: [...readSet],
    wrote: [...writtenSet],
    ms: Date.now() - started,
  });

  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: { content: [{ type: "text", text: finalOut }] },
  };
}
