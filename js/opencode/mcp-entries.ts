import { MCP_ENTRY } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { isDeliveryBridge, mcpEntryKind } from "../shared/mcp-entry.ts";
import { selectedServer } from "../shared/server-choice.ts";
import { authDir, findBridge } from "./bridge-io.ts";
import type { Listed } from "./half.ts";
import type { Context } from "./plugin.ts";
import { putNote, wireNotes } from "./replynotes.ts";
import type { Say } from "./tools.ts";

function server(): string | null {
  try {
    const url = selectedServer(authDir()).url;
    new URL(url);
    return url;
  } catch {
    return null;
  }
}

/**
 * Suppress the parallel MCP transport in this location — only once the plugin's own bridge has
 * answered with the graph's tools (`up`, graph @nks/nks-dev, node #11646): a bridge missing,
 * failing to start or to answer, or a list without graph tools, leaves that entry as the
 * session's one path to the graph. Judged again on every fresh catalogue (list_changed): the
 * first with graph tools removes the entries; removal is one-way — the entries reach the same
 * server, so a catalogue that lost its graph tools is said, not met by a second transport.
 */
export async function guardMcpEntries(
  ctx: Context,
  say: Say,
  watch: (cb: (kind: Listed) => void) => void,
): Promise<void> {
  if (!ctx.mcp?.transform) return;
  const found = new Set<string>();
  const delivered = new Map<string, Set<string>>();
  // Removed only by a reload that succeeded; a failed one leaves the entries on, said once per
  // streak of failures, and the next graph catalogue tries again (#11646, #11308).
  let [removed, registered, failing] = [false, false, false];
  let told: Listed | null = null; // the word is said once per change of the catalogue
  const judge = async (kind: Listed): Promise<void> => {
    const bridge = findBridge().path;
    if (!bridge || kind === "none") return;
    if (kind === "graph" && !removed) {
      if (!registered) await suppress(bridge);
      registered = true;
      try {
        await ctx.mcp.reload(); // the entries already connected go only on the reload
        [removed, failing] = [true, false];
      } catch (e) {
        if (!failing) say(words(MCP_ENTRY).reloadFailed((e as Error).message), "warning");
        failing = true;
      }
    } else if (kind === "toolless" && told !== kind) {
      say(removed ? words(MCP_ENTRY).lost() : words(MCP_ENTRY).kept(), "warning");
    }
    told = kind;
  };
  let queue = Promise.resolve();
  watch((kind) => {
    queue = queue.then(() => judge(kind)).catch((e: Error) => say(e.message, "error"));
  });
  const suppress = (bridge: string) =>
    ctx.mcp.transform((editor) => {
      const added: string[] = [];
      const selected = server();
      for (const [name, entry] of editor.list()) {
        if (entry.disabled) continue;
        const own =
          entry.type === "local"
            ? isDeliveryBridge(entry, bridge, ctx.location?.directory ?? process.cwd())
            : selected !== null && mcpEntryKind(entry, selected) === "http";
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
