import { tool, TOOL_PREFIX } from "../delivery/index.ts";
import { callTool } from "./call.ts";
import { type Json, type RawGraphTransport } from "./oracle-engine-types.ts";

const READ_OPS = new Set(["look", "search", "semantic_search", "orient"]);

export function engineGraphTransport(): RawGraphTransport {
  const prefix = TOOL_PREFIX.replace(/_$/, "");
  const header = `X-${prefix.charAt(0).toUpperCase()}${prefix.slice(1)}-Raw-Data`;
  return {
    async read({ op, args }, signal) {
      if (!READ_OPS.has(op)) throw new Error(`unsupported graph operation: ${op}`);
      signal.throwIfAborted();
      const answer = await callTool(tool(op), args, { [header]: "v1" }, signal);
      signal.throwIfAborted();
      return {
        ...(answer.structured !== undefined
          ? { structuredContent: answer.structured as Json }
          : {}),
        ...(answer.isError ? { isError: true } : {}),
      };
    },
  };
}
