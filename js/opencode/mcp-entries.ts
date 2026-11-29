import { readFileSync } from "node:fs";
import { join } from "node:path";

import { envName, MCP_ENTRY } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { isDeliveryBridge, mcpEntryKind } from "../shared/mcp-entry.ts";
import { authDir, findBridge } from "./bridge-io.ts";
import type { Context } from "./plugin.ts";
import { putNote, wireNotes } from "./replynotes.ts";
import type { Say } from "./tools.ts";

function server(): string | null {
  const env = process.env[envName("BRIDGE_URL")];
  if (env) return env;
  try {
    return readFileSync(join(authDir(), "server"), "utf8").trim();
  } catch {
    return null;
  }
}

/** Suppress the parallel MCP transport in this location. */
export async function guardMcpEntries(ctx: Context, say: Say): Promise<void> {
  if (!ctx.mcp?.transform) return;
  const found = new Set<string>();
  const delivered = new Map<string, Set<string>>();
  await ctx.mcp.transform((editor) => {
    const added: string[] = [];
    for (const [name, entry] of editor.list()) {
      if (entry.disabled) continue;
      const own =
        entry.type === "local"
          ? isDeliveryBridge(entry, findBridge().path, ctx.location?.directory ?? process.cwd())
          : mcpEntryKind(entry, server()) === "http";
      if (!own) continue;
      editor.remove(name);
      if (!found.has(name)) added.push(name);
      found.add(name);
    }
    if (added.length) say(words(MCP_ENTRY).removed(added.join(", ")), "warning");
  });
  await ctx.tool.hook("execute.after", async (event) => {
    if (event.status !== "completed" || !found.size) return;
    const session = String(event.sessionID);
    const seen = delivered.get(session) ?? new Set<string>();
    const pending = [...found].filter((name) => !seen.has(name));
    if (!pending.length) return;
    try {
      const info = await ctx.session.get({ sessionID: event.sessionID });
      if (info.parentID) return;
    } catch {
      return;
    }
    for (const name of pending) seen.add(name);
    delivered.set(session, seen);
    putNote(session, words(MCP_ENTRY).removed(pending.join(", ")));
  });
  await wireNotes(ctx);
}
