// Service slice reads from the OpenCode plugin (opencode/mindslice.ts, #9817, #13152): when a
// session runs under a narrowed profile (e.g. oracle,collab), the plugin's own SERVICE_ID-prefixed
// read-only slice calls (whoami, realm list, search) bypass outsideSetRefusal and execute over a
// short-lived full-capability MCP session so startup and compaction recovery never fail on hidden
// settings/graph tools.
import { MIND_ROW, tool } from "../delivery/index.ts";
import { SERVICE_ID } from "../shared/serviceid.ts";
import { downstreamCapabilityAllows } from "./capabilities.ts";
import { toolSet } from "./narrow.ts";
import { burstFullCapCall } from "./ownmind.ts";
import { noteServiceMindGiven, noteServiceStandardsGiven } from "./standtail.ts";
import type { JsonRpcMessage } from "./types.ts";

function isServiceSliceRead(name: string, args: Record<string, unknown>): boolean {
  if (name === tool("me")) return args.action === "whoami";
  if (name === tool("realm")) return args.action === "list";
  if (name === tool("search")) return true;
  return false;
}

export function localServiceSlice(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  if (msg?.method !== "tools/call" || typeof msg.id !== "string" || !msg.id.startsWith(SERVICE_ID))
    return null;
  const name = String(msg.params?.name ?? "");
  const set = toolSet();
  const hidden = !downstreamCapabilityAllows(name) || Boolean(set && !set.has(name));
  if (!hidden) return null;
  const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
  if (!isServiceSliceRead(name, args)) return null;
  return (async () => {
    try {
      const got = await burstFullCapCall(name, args);
      if (!got.isError && name === tool("search") && MIND_ROW.test(got.text)) {
        if (args.attrs_filter === "slice:agents,ways") noteServiceMindGiven();
        else if (typeof args.context_holon === "string" && typeof args.realm === "string")
          noteServiceStandardsGiven(args.realm);
      }
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          ...(got.isError ? { isError: true } : {}),
          content: [{ type: "text", text: got.text }],
          ...(got.structured !== undefined ? { structuredContent: got.structured } : {}),
        },
      };
    } catch (e) {
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: { isError: true, content: [{ type: "text", text: (e as Error).message }] },
      };
    }
  })();
}
