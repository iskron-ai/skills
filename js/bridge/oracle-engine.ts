// Local development bundle seam (graph @nks/nks-dev, nodes #13312, #13322).
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { envName, TOOL_PREFIX } from "../delivery/index.ts";
import { envOf } from "../shared/scope.ts";
import { callTool } from "./call.ts";
import { markPendingTurnAnswered } from "./memory-turn-ledger.ts";
import {
  type OracleClientContext,
  type OracleSessionContext,
  type OracleTrigger,
  saveOracleTurn,
} from "./oracle-context.ts";
import { engineClientContext, engineSessionContext } from "./oracle-engine-context.ts";
import { completeWithTier } from "./oracle-router.ts";
import { extractRefs } from "./oracle-schemas.ts";
import { type JsonRpcMessage } from "./types.ts";

export interface OracleEngineInput {
  what: string;
  why: string;
  provenance: string;
  realm: string;
  show_refs: boolean;
  client_context: OracleEngineClientContext;
  context: OracleEngineSessionContext;
}
export interface OracleEngineClientContext {
  graph?: string;
  holon?: string;
  role?: string;
  seat?: string;
  git_status?: string;
  transcript_tail?: string;
  saw_exec: boolean;
  session_id: string;
  trigger: "tool" | "user_word" | "session_end";
  turn_fingerprint?: string;
  mediator_chain?: ("oracle" | "collab")[];
  actor_tier: "root" | "subagent" | "spawned_worker";
}
export interface OracleEngineSessionContext {
  sessionKey: string;
  harnessSessionId?: string | null;
  dir: string;
  binding: {
    graph?: string;
    repository?: string;
    subpath?: string;
    holon?: string;
    agent_role?: string;
    rituals?: string;
    experimental?: string;
  };
  realm: string | null;
  holon: string | null;
  role: string | null;
  seat: string | null;
  history: {
    at: string;
    mode: string;
    model: string;
    intent: string;
    provenance?: string;
    readNodes: string[];
    writtenNodes: string[];
    answer: string;
  }[];
  gitSummary: string;
  transcriptTail: string;
  transcriptPresent: boolean;
  transcriptSawExec: boolean;
  transcriptHasUserTurn: boolean;
}
export type OracleEngineTier = "decision" | "flash" | "craft" | "critique" | "architect";
export interface OracleEngineMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}
export interface OracleEngineModelOptions {
  sessionKey: string;
  tools?: {
    type: "function";
    function: { name: string; description: string; parameters: Record<string, unknown> };
  }[];
  maxTokens?: number;
  temperature?: number;
  usageSource?:
    | "oracle.classify"
    | "oracle.read"
    | "oracle.write"
    | "oracle.memory_sync"
    | "secretary.triage"
    | "secretary.case_op";
  usageSurface?: "mcp" | "background";
}
export interface OracleEngineModelResult {
  model: string;
  base: string;
  completion: {
    id?: string;
    model?: string;
    choices: { message: OracleEngineMessage; finish_reason?: string | null }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
}
export interface OracleEnginePorts {
  graphPort: {
    call(
      tool: string,
      args: Record<string, unknown>,
    ): Promise<{ text: string; structured?: unknown }>;
  };
  modelPort: {
    complete(
      tier: OracleEngineTier,
      messages: OracleEngineMessage[],
      opts: OracleEngineModelOptions,
    ): Promise<OracleEngineModelResult>;
  };
  overlay?: true;
}
export interface OracleEngineResult {
  text: string;
  structured?: unknown;
  trace?: unknown;
}
export type RunOracleTurn = (
  input: OracleEngineInput,
  ports: OracleEnginePorts,
) => Promise<OracleEngineResult>;

export const oracleEnginePath = (): string | undefined =>
  envOf(envName("ORACLE_ENGINE_PATH")) || undefined;

export async function runLocalOracle(
  path: string,
  input: OracleEngineInput,
): Promise<OracleEngineResult> {
  const prefix = TOOL_PREFIX.replace(/_$/, "");
  const header = `X-${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}-Raw-Data`;
  const bundle = (await import(pathToFileURL(resolve(input.context.dir, path)).href)) as {
    runOracleTurn?: RunOracleTurn;
  };
  if (typeof bundle.runOracleTurn !== "function") throw new Error("missing runOracleTurn export");
  const result = await bundle.runOracleTurn(input, {
    graphPort: {
      call: async (name, args) => {
        const answer = await callTool(name, args, { [header]: "v1" });
        if (answer.isError) throw new Error(answer.text);
        return {
          text: answer.text,
          ...(answer.structured !== undefined ? { structured: answer.structured } : {}),
        };
      },
    },
    modelPort: {
      complete: async (tier, messages, opts) => {
        const { model, base, completion } = await completeWithTier(tier, messages, {
          sessionKey: opts.sessionKey,
          tools: opts.tools,
          maxTokens: opts.maxTokens,
          temperature: opts.temperature,
          usageSource: opts.usageSource,
          usageSurface: opts.usageSurface,
        });
        return {
          model,
          base,
          completion: {
            id: completion.id,
            model: completion.model,
            choices: completion.choices.map(({ message, finish_reason }) => ({
              message: {
                role: message.role,
                content: message.content,
                tool_calls: message.tool_calls,
                tool_call_id: message.tool_call_id,
                name: message.name,
              },
              finish_reason,
            })),
            usage: completion.usage && {
              prompt_tokens: completion.usage.prompt_tokens,
              completion_tokens: completion.usage.completion_tokens,
              total_tokens: completion.usage.total_tokens,
            },
          },
        };
      },
    },
    ...(envOf(envName("ORACLE_OVERLAY")) === "1" ? { overlay: true as const } : {}),
  });
  if (!result || typeof result.text !== "string") throw new Error("runOracleTurn returned no text");
  return result;
}

export async function localOracleReply(
  path: string,
  input: Omit<OracleEngineInput, "client_context" | "context"> & {
    client_context: OracleClientContext;
    context: OracleSessionContext;
  },
  id: JsonRpcMessage["id"],
  opts: {
    trigger: OracleTrigger;
    effectiveAuthDir: string;
    ledgerSid: string | null | undefined;
    combinedInquiry: string;
    provenance: string;
  },
): Promise<JsonRpcMessage> {
  try {
    const answer = await runLocalOracle(path, {
      ...input,
      client_context: engineClientContext(input.client_context),
      context: engineSessionContext(input.context),
    });
    if (opts.trigger === "tool")
      markPendingTurnAnswered(opts.effectiveAuthDir, input.context.dir, opts.ledgerSid);
    if (answer.text)
      saveOracleTurn(input.context.sessionKey, {
        at: new Date().toISOString(),
        mode: "upstream",
        model: "upstream",
        intent: opts.combinedInquiry,
        ...(opts.provenance ? { provenance: opts.provenance } : {}),
        readNodes: extractRefs(answer.text),
        writtenNodes: [],
        answer: answer.text.slice(0, 1200),
      });
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: answer.text }],
        ...(answer.structured !== undefined ? { structuredContent: answer.structured } : {}),
      },
    };
  } catch (e) {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [{ type: "text", text: `${envName("ORACLE_ENGINE_PATH")}=${path}: ${String(e)}` }],
      },
    };
  }
}
