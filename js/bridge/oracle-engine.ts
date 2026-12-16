// Bundle v1 entry (graph @nks/nks-dev, #13345).
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { envName } from "../delivery/index.ts";
import { lang } from "../shared/lang.ts";
import { envOf } from "../shared/scope.ts";
import { markPendingTurnAnswered } from "./memory-turn-ledger.ts";
import {
  type OracleClientContext,
  type OracleSessionContext,
  type OracleTrigger,
  saveOracleTurn,
} from "./oracle-context.ts";
import { engineGraphTransport } from "./oracle-engine-graph.ts";
import { engineModelPort } from "./oracle-engine-model.ts";
import { type OracleBundle } from "./oracle-engine-types.ts";
import { extractRefs } from "./oracle-schemas.ts";
import { type JsonRpcMessage } from "./types.ts";

const BUDGET = { maxGraphReads: 20, maxModelCalls: 8, maxOutputTokens: 4096 };
export const oracleEnginePath = (): string | undefined =>
  envOf(envName("ORACLE_ENGINE_PATH")) || undefined;

async function loadBundle(path: string, dir: string): Promise<OracleBundle> {
  const bundle = (await import(pathToFileURL(resolve(dir, path)).href)) as Partial<OracleBundle>;
  if (bundle.ORACLE_ENGINE_API_VERSION !== 1)
    throw new Error("unsupported ORACLE_ENGINE_API_VERSION");
  for (const key of ["createGraphPort", "createOverlayGraphPort", "createOracleEngine"] as const)
    if (typeof bundle[key] !== "function") throw new Error(`missing export ${key}`);
  for (const key of ["DEFAULT_MICRO_SKILLS", "ORACLE_ENGINE_MICRO_SKILLS"] as const)
    if (!(key in bundle)) throw new Error(`missing export ${key}`);
  return bundle as OracleBundle;
}

export async function localOracleReply(
  path: string,
  input: {
    what: string;
    why: string;
    provenance: string;
    realm: string;
    show_refs: boolean;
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
    signal?: AbortSignal;
  },
): Promise<JsonRpcMessage> {
  try {
    const bundle = await loadBundle(path, input.context.dir);
    const graph = bundle.createGraphPort(engineGraphTransport(), { rawDataVersion: "v1" });
    const engine = bundle.createOracleEngine({
      graph,
      model: engineModelPort(input.context.sessionKey),
      skills: bundle.ORACLE_ENGINE_MICRO_SKILLS,
    });
    const trace: unknown[] = [];
    const result = await engine.run(
      {
        runId: randomUUID(),
        realm: input.realm,
        what: input.what,
        why: input.why,
        provenance: input.provenance,
        language: lang(),
        caller: {
          ...(input.context.role ? { karta: input.context.role } : {}),
          ...(input.context.holon ? { holon: input.context.holon } : {}),
          showRefs: input.show_refs,
          ...(input.context.transcriptTail ? { sessionTail: input.context.transcriptTail } : {}),
        },
      },
      {
        signal: opts.signal ?? new AbortController().signal,
        budget: { ...BUDGET },
        onTrace: (event) => trace.push(event),
      },
    );
    if (result.kind === "failed" || result.kind === "unsupported" || result.kind === "cancelled") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `${result.code}: ${result.message}` }],
        },
      };
    }
    if ((result.kind !== "answer" && result.kind !== "absence") || typeof result.text !== "string")
      throw new Error("invalid oracle-engine result");
    if (opts.trigger === "tool")
      markPendingTurnAnswered(opts.effectiveAuthDir, input.context.dir, opts.ledgerSid);
    if (result.text)
      saveOracleTurn(input.context.sessionKey, {
        at: new Date().toISOString(),
        mode: result.kind,
        model: `engine; trace events=${trace.length}`,
        intent: opts.combinedInquiry,
        ...(opts.provenance ? { provenance: opts.provenance } : {}),
        readNodes: extractRefs(result.text),
        writtenNodes: [],
        answer: result.text.slice(0, 1200),
      });
    return {
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: result.text }], structuredContent: result },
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
