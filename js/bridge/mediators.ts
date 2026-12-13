// Unified dispatcher for downstream narrow mediators (graph @nks/nks-dev: #12953, #12979).
import { isOracleCall, runOracleCall } from "./oracle.ts";
import { isSecretaryCall, runSecretaryCall } from "./secretary.ts";
import { oracleFirstTail } from "./standtail.ts";
import { type JsonRpcMessage } from "./types.ts";

export const isMediatorCall = (msg: JsonRpcMessage): boolean =>
  isOracleCall(msg) || isSecretaryCall(msg);

export const runMediatorCall = async (msg: JsonRpcMessage): Promise<JsonRpcMessage> =>
  isSecretaryCall(msg) ? runSecretaryCall(msg) : withFirstTail(await runOracleCall(msg));

/** A narrow session's first oracle answer carries the human's rules and ways once (#13150). */
async function withFirstTail(reply: JsonRpcMessage): Promise<JsonRpcMessage> {
  const result = reply.result as { isError?: boolean; content?: unknown[] } | undefined;
  if (!result || result.isError || !Array.isArray(result.content)) return reply;
  const tail = await oracleFirstTail().catch(() => [] as string[]);
  if (!tail.length) return reply;
  const content = [...result.content, { type: "text", text: tail.join("\n\n") }];
  return { ...reply, result: { ...result, content } };
}
