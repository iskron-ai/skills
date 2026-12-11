// Local agent-secretary execution engine inside the bridge
// (graph @nks/nks-dev: #4322, #6075, #12978–#12982).
import {
  method,
  sanitizeMediatorProse,
  SECRETARY_PROMPTS,
  SECRETARY_WORDS,
  tool,
} from "../delivery/index.ts";
import { type ChatMessage } from "../shared/api/models.ts";
import { words } from "../shared/lang.ts";
import { callTool } from "./call.ts";
import { buildOracleContext, saveOracleTurn } from "./oracle-context.ts";
import { completeWithTier } from "./oracle-router.ts";
import {
  ensureUpstreamSchemas,
  extractRefs,
  recordOracleTrace,
  toToolDef,
} from "./oracle-schemas.ts";
import { recentSecretaryInboxText } from "./secretary-inbound.ts";
import {
  isSecretaryCall,
  SECRETARY_MODES,
  SECRETARY_VERDICTS,
  type SecretaryMode,
  type SecretaryVerdict,
} from "./secretary-tool.ts";
import { type CachedToolSchema } from "./toolsync.ts";
import { state } from "./transport.ts";
import { type JsonRpcMessage } from "./types.ts";

export { isSecretaryCall };

const SECRETARY_UPSTREAM_TOOLS = [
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

function guardSecretaryInnerCall(
  name: string,
  args: Record<string, unknown>,
  mode: SecretaryMode,
  hasSeat: boolean,
): string | null {
  const W = words(SECRETARY_WORDS);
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

export async function runSecretaryCall(msg: JsonRpcMessage): Promise<JsonRpcMessage> {
  const started = Date.now();
  const raw = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  const intent = String(raw.intent ?? "").trim();
  const mode: SecretaryMode = SECRETARY_MODES.includes(raw.mode as SecretaryMode)
    ? (raw.mode as SecretaryMode)
    : "auto";
  const verdict: SecretaryVerdict | undefined = SECRETARY_VERDICTS.includes(
    raw.verdict as SecretaryVerdict,
  )
    ? (raw.verdict as SecretaryVerdict)
    : undefined;
  const room = typeof raw.room === "string" && raw.room.trim() ? raw.room.trim() : undefined;
  const provenance =
    typeof raw.provenance === "string"
      ? raw.provenance.trim()
      : typeof raw.evidence === "string"
        ? raw.evidence.trim()
        : undefined;
  const anchors = Array.isArray(raw.anchors) ? raw.anchors.map(String) : [];

  const ctx = buildOracleContext(raw.realm, raw.cwd);
  const W = words(SECRETARY_WORDS);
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

  const absorbed = recentSecretaryInboxText();
  const prefetch = [
    `[Graph=${realm}${ctx.holon ? ` Area=#${ctx.holon}` : ""}${ctx.role ? ` Role=#${ctx.role}` : ""}${ctx.seat ? ` Seat=${ctx.seat}` : " Seat=none"}]`,
    absorbed ? `--- Absorbed live channel events ---\n${absorbed}` : "",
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
  const allowedTools = SECRETARY_UPSTREAM_TOOLS.filter((n) =>
    mode === "digest" ? n !== tool("update") : true,
  )
    .map((n) => schemas.get(n))
    .filter((s): s is CachedToolSchema => Boolean(s))
    .map(toToolDef);

  const userEnvelope = [
    `Secretary request: ${intent}`,
    `Requested mode: ${mode}`,
    room ? `Target case: ${room}` : "",
    verdict ? `Step status: ${verdict}` : "",
    provenance ? `Provenance / recommendation context: ${provenance}` : "",
    anchors.length ? `Anchors: ${anchors.join(", ")}` : "",
    ctx.transcriptTail ? `--- Session dialogue tail ---\n${ctx.transcriptTail}` : "",
    `--- Case & board prefetch ---\n${prefetch}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const P = words(SECRETARY_PROMPTS);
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
        const guardErr = guardSecretaryInnerCall(tc.function.name, parsedArgs, mode, hasSeat);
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
  const telemetry = {
    kind: "secretary",
    mode,
    models: usedModels,
    steps,
    tokens,
    ms: Date.now() - started,
  };

  saveOracleTurn(ctx.sessionKey, {
    at: new Date().toISOString(),
    mode: `secretary:${mode}`,
    model: usedModels.join("->"),
    intent,
    ...(provenance ? { provenance } : {}),
    readNodes: nodeRefs,
    writtenNodes: [],
    answer: answerText.slice(0, 1200),
  });
  recordOracleTrace({
    at: new Date().toISOString(),
    session: ctx.sessionKey,
    branch: `secretary:${mode}`,
    models: usedModels,
    steps,
    tokens,
    ms: telemetry.ms,
  });

  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: {
      content: [{ type: "text", text: answerText }],
      _meta: { [method("mediator")]: telemetry },
    },
  };
}
