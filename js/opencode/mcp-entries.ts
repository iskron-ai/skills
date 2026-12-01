import { envName, MCP_ENTRY } from "../delivery/index.ts";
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

/** The pause before the next reload try: doubling from the base to a minute, with jitter. */
const backoff = (attempt: number): number => {
  const base = Number(process.env[envName("MCP_RELOAD_RETRY_MS")]) || 2000;
  return Math.min(base * 2 ** attempt, 60_000) * (0.75 + Math.random() * 0.5);
};

/**
 * The parallel MCP transport of this location, as one state (graph @nks/nks-dev, node #11646):
 * `target` — the delivery entries on or off — and `committed` — a reload with target off
 * succeeded. The transform, registered once, removes the entries only while target is off and
 * decides nothing itself. A graph catalogue of the plugin's bridge sets target off and reloads;
 * a failed reload is said once per streak and retried on its own backoff. A catalogue without
 * graph tools before the commit sets target on — any reload keeps the entries; after it the
 * entries stay off (they reach the same server: a second transport, #11308) and the loss is said.
 * Returns the stop of the retry.
 */
export async function guardMcpEntries(
  ctx: Context,
  say: Say,
  watch: (cb: (kind: Listed) => void) => void,
): Promise<() => void> {
  if (!ctx.mcp?.transform) return () => {};
  const found = new Set<string>();
  const delivered = new Map<string, Set<string>>();
  let target: "on" | "off" = "on";
  let [committed, failing, attempt, stopped] = [false, false, 0, false];
  let told: Listed | null = null; // the word is said once per change of the catalogue
  let retry: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (retry) clearTimeout(retry);
    [retry, failing, attempt] = [null, false, 0];
  };

  const reload = async (): Promise<void> => {
    retry = null;
    if (stopped || target !== "off" || committed) return;
    try {
      await ctx.mcp.reload(); // the entries already connected go only on a reload
      committed = true;
      cancel();
    } catch (e) {
      if (!failing) say(words(MCP_ENTRY).reloadFailed((e as Error).message), "warning");
      failing = true;
      if (stopped || target !== "off") return;
      retry = setTimeout(() => serial(reload), backoff(attempt++));
      retry.unref?.();
    }
  };
  const judge = async (kind: Listed): Promise<void> => {
    if (kind === "graph") {
      if (!committed && findBridge().path) target = "off";
      if (!retry) await reload(); // a pending retry keeps its own backoff
    } else if (committed) {
      if (told !== kind) say(words(MCP_ENTRY).lost(), "warning");
    } else {
      target = "on";
      cancel();
      if (kind === "toolless" && told !== kind) say(words(MCP_ENTRY).kept(), "warning");
    }
    told = kind;
  };
  let queue = Promise.resolve();
  const serial = (step: () => Promise<void>): void => {
    queue = queue.then(step).catch((e: Error) => say(e.message, "error"));
  };
  watch((kind) => serial(() => judge(kind)));

  await ctx.mcp.transform((editor) => {
    const bridge = findBridge().path;
    if (target !== "off" || !bridge) return;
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
  return () => {
    stopped = true;
    cancel();
  };
}
