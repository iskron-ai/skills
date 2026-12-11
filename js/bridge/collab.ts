// Local case and coordination mediator execution engine inside the bridge
// (graph @nks/nks-dev: #12978–#12981).
import { COLLAB_PROMPTS, COLLAB_WORDS, sanitizeMediatorProse, tool } from "../delivery/index.ts";
import { type ChatMessage } from "../shared/api/models.ts";
import { words } from "../shared/lang.ts";
import { callTool } from "./call.ts";
import {
  COLLAB_MODES,
  COLLAB_VERDICTS,
  type CollabMode,
  type CollabVerdict,
  isCollabCall,
} from "./collab-tool.ts";
import { buildOracleContext, saveOracleTurn } from "./oracle-context.ts";
import { completeWithTier } from "./oracle-router.ts";
import {
  ensureUpstreamSchemas,
  extractRefs,
  recordOracleTrace,
  toToolDef,
} from "./oracle-schemas.ts";
import { type CachedToolSchema } from "./toolsync.ts";
import { state } from "./transport.ts";
import { type JsonRpcMessage } from "./types.ts";

export { isCollabCall };

const COLLAB_UPSTREAM_TOOLS = [
  tool("case"),
  tool("channel"),
  tool("orient"),
  tool("look"),
  tool("search"),
  tool("update"),
] as const;

const READ_CASE_ACTIONS = new Set(["read", "history", "mine", "at", "?"]);
const ALLOWED_UPDATE_KEYS = new Set([
  "realm",
  "node_id",
  "basis_version",
  "open_room",
  "parent_room",
  "continues_room",
  "reasoning",
]);

function guardCollabInnerCall(
  name: string,
  args: Record<string, unknown>,
  mode: CollabMode,
  hasSeat: boolean,
): string | null {
  const W = words(COLLAB_WORDS);
  if (name === tool("update")) {
    if (mode === "digest") return W.guardReadOnly("open_room");
    if (!hasSeat) return W.needSeat();
    const keys = Object.keys(args);
    if (!args.open_room || keys.some((k) => !ALLOWED_UPDATE_KEYS.has(k))) {
      return W.guardUpdateOnlyRoom();
    }
    return null;
  }
  if (name === tool("channel")) {
    const act = String(args.action ?? "list");
    if (act !== "list" && mode === "digest") return W.guardReadOnly(act);
    if (act !== "list" && !hasSeat) return W.needSeat();
    return null;
  }
  if (name === tool("case")) {
    const act = String(args.action ?? "");
    if (!READ_CASE_ACTIONS.has(act)) {
      if (mode === "digest") return W.guardReadOnly(act);
      if (!hasSeat) return W.needSeat();
    }
    if (act === "ask") {
      const text = String(args.text ?? "");
      if (text.length > 580) return W.guardAskTooLong(text.length);
      const payload =
        args.payload && typeof args.payload === "object"
          ? (args.payload as Record<string, unknown>)
          : {};
      const form = String(payload.form ?? "");
      if ((form === "yes_no" || form === "choice") && !payload.recommendation) {
        return W.guardAskNeedRec();
      }
    }
  }
  return null;
}

export async function runCollabCall(msg: JsonRpcMessage): Promise<JsonRpcMessage> {
  const started = Date.now();
  const raw = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const intent = String(raw.intent ?? "").trim();
  const mode: CollabMode = COLLAB_MODES.includes(raw.mode as CollabMode)
    ? (raw.mode as CollabMode)
    : "auto";
  const verdict: CollabVerdict | undefined = COLLAB_VERDICTS.includes(raw.verdict as CollabVerdict)
    ? (raw.verdict as CollabVerdict)
    : undefined;
  const room = typeof raw.room === "string" && raw.room.trim() ? raw.room.trim() : undefined;
  const evidence = typeof raw.evidence === "string" ? raw.evidence.trim() : undefined;
  const anchors = Array.isArray(raw.anchors) ? raw.anchors.map(String) : [];

  const ctx = buildOracleContext(raw.realm, raw.cwd);
  const W = words(COLLAB_WORDS);
  if (!ctx.realm) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: { isError: true, content: [{ type: "text", text: W.noRealm() }] },
    };
  }
  const hasSeat = Boolean(state.standing);
  if (!hasSeat && ["report", "ask_peer", "ask_owner", "reply", "tidy"].includes(mode)) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: { isError: true, content: [{ type: "text", text: W.needSeat() }] },
    };
  }

  const realm = ctx.realm;
  const nodeRefs = [...new Set([...anchors.flatMap(extractRefs), ...extractRefs(intent)])].slice(
    0,
    4,
  );
  const [mineRes, boardRes, roomRes, ...atResults] = await Promise.all([
    callTool(tool("case"), { realm, action: "mine" }),
    ctx.role
      ? callTool(tool("orient"), { realm, lens: "board", focus: ctx.role, scope: "role" })
      : null,
    room ? callTool(tool("case"), { realm, action: "read", room }) : null,
    ...(!room
      ? nodeRefs
          .slice(0, 2)
          .map((n) => callTool(tool("case"), { realm, action: "at", node: `#${n}` }))
      : []),
  ]);

  const prefetch = [
    `[Graph=${realm}${ctx.holon ? ` Area=#${ctx.holon}` : ""}${ctx.role ? ` Role=#${ctx.role}` : ""}${ctx.seat ? ` Seat=${ctx.seat}` : " Seat=none"}]`,
    !mineRes.isError ? `--- My active cases (mine) ---\n${mineRes.text.slice(0, 2400)}` : "",
    boardRes && !boardRes.isError ? `--- Role board ---\n${boardRes.text.slice(0, 2400)}` : "",
    roomRes && !roomRes.isError ? `--- Case ${room} ---\n${roomRes.text.slice(0, 2600)}` : "",
    ...atResults
      .filter((r) => !r.isError)
      .map((r) => `--- Cases at subject node ---\n${r.text.slice(0, 1400)}`),
  ]
    .filter(Boolean)
    .join("\n\n");

  const schemas = await ensureUpstreamSchemas();
  const allowedTools = COLLAB_UPSTREAM_TOOLS.filter((n) =>
    mode === "digest" ? n !== tool("update") : true,
  )
    .map((n) => schemas.get(n))
    .filter((s): s is CachedToolSchema => Boolean(s))
    .map(toToolDef);

  const userEnvelope = [
    `Coordination request: ${intent}`,
    `Requested mode: ${mode}`,
    room ? `Target case: ${room}` : "",
    verdict ? `Step status: ${verdict}` : "",
    evidence ? `Witness / ceiling: ${evidence}` : "",
    anchors.length ? `Anchors: ${anchors.join(", ")}` : "",
    ctx.transcriptTail ? `--- Session conversation tail ---\n${ctx.transcriptTail}` : "",
    `--- Case & board prefetch ---\n${prefetch}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const P = words(COLLAB_PROMPTS);
  const messages: ChatMessage[] = [
    { role: "system", content: P.system(mode, hasSeat) },
    { role: "user", content: userEnvelope },
  ];
  const usedModels: string[] = [];
  let steps = 0;
  let tokens = 0;
  let rawAnswer = "";

  try {
    const maxTurns = mode === "digest" ? 3 : 5;
    let finished = false;
    for (let step = 0; step < maxTurns; step++) {
      const res = await completeWithTier("craft", messages, {
        tools: allowedTools,
        sessionKey: ctx.sessionKey,
      });
      if (!usedModels.includes(res.model)) usedModels.push(res.model);
      tokens += res.completion.usage?.total_tokens ?? 0;
      const choice = res.completion.choices[0]?.message;
      if (!choice) break;
      messages.push(choice);
      if (!choice.tool_calls?.length) {
        rawAnswer = (choice.content ?? "").trim();
        finished = true;
        break;
      }
      for (const tc of choice.tool_calls) {
        steps++;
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
        if (!parsedArgs.realm && tc.function.name !== tool("case")) parsedArgs.realm = realm;
        if (tc.function.name === tool("case") && parsedArgs.action !== "?" && !parsedArgs.realm) {
          parsedArgs.realm = realm;
        }
        const guardErr = guardCollabInnerCall(tc.function.name, parsedArgs, mode, hasSeat);
        if (guardErr) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: guardErr });
          continue;
        }
        const ans = await callTool(tc.function.name, parsedArgs);
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: ans.text.slice(0, 5000),
        });
      }
    }
    if (!finished) {
      messages.push({ role: "user", content: P.finalSynthesis() });
      const finalRes = await completeWithTier("craft", messages, {
        sessionKey: ctx.sessionKey,
        tools: [],
      });
      if (!usedModels.includes(finalRes.model)) usedModels.push(finalRes.model);
      tokens += finalRes.completion.usage?.total_tokens ?? 0;
      rawAnswer = (finalRes.completion.choices[0]?.message.content ?? "")
        .replace(/<[｜|]+DSML[｜|]+[\s\S]*$/g, "")
        .trim();
    }
  } catch (e) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      result: { isError: true, content: [{ type: "text", text: W.noApi((e as Error).message) }] },
    };
  }

  const answerText = sanitizeMediatorProse(rawAnswer);
  const footer = `[collab: mode=${mode} · model=${usedModels.join("->") || "none"} · steps=${steps}]`;
  const finalOut = `${answerText}\n\n${footer}`;

  saveOracleTurn(ctx.sessionKey, {
    at: new Date().toISOString(),
    mode: `collab:${mode}`,
    model: usedModels.join("->"),
    intent,
    readNodes: nodeRefs,
    writtenNodes: [],
    answer: answerText.slice(0, 1200),
  });
  recordOracleTrace({
    at: new Date().toISOString(),
    session: ctx.sessionKey,
    branch: `collab:${mode}`,
    models: usedModels,
    steps,
    tokens,
    ms: Date.now() - started,
  });

  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: { content: [{ type: "text", text: finalOut }] },
  };
}
