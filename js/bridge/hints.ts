// The session's open hints (graph @nks/nks-dev, nodes #6751, #7131; case №6254): the server
// puts hints of an expected move and the moves a call made into a tool reply's `_meta`, only for
// the bridge; the bridge keeps per agent session — its scope, not the MCP session the transport
// rebuilds — the hints no later `done` cleared. When it hands its seat's client a wake — a live
// frame, a batch whose window closed, a ring replayed to a late watchdog — the event carries the
// block of those open at that moment (`hints`); the client closes its wake text with it
// (shared/hints.ts). The reply reaches the harness without the fields; no wake — the hints wait.
import { DONE_KEY, HINTS_KEY, HINTS_WAKE_KEY, method } from "../delivery/index.ts";
import { withAsked } from "../shared/fields.ts";
import { doneOf, type Hint, hintsOf, hintsText } from "../shared/hints.ts";
import { scoped } from "../shared/scope.ts";
import type { ChannelEvent } from "./door.ts";
import { type JsonRpcMessage } from "./types.ts";

/** Open hints kept per session; past it the oldest go. */
export const HINTS_KEEP = 50;

const S = scoped(() => ({ open: new Map<string, Hint>() }));

/**
 * Initialize params that declare the bridge takes hints: the server then prints no nudge. The
 * server key is the bridge's alone: a client's bridge-local key (HINTS_WAKE_KEY) stays here.
 */
export function withHintsAsked(initParams: unknown): Record<string, unknown> {
  const p = withAsked(initParams, HINTS_KEY);
  const caps = p.capabilities as Record<string, unknown>;
  const { [HINTS_WAKE_KEY]: _local, ...experimental } = caps.experimental as Record<
    string,
    unknown
  >;
  return { ...p, capabilities: { ...caps, experimental } };
}

/**
 * A tool reply's hint fields into the session's account, the reply without them. A `done`
 * clears the hints given before it whose `need` holds any of its keys — compared as strings;
 * the reply's own hints come after its `done`. `woken` — the session's wake reaches a client
 * that shows the block (hintsink.ts); else a hint is never lost: its text stays in this reply,
 * as the server would print it to a client without the key, and no debt is kept.
 */
export function takeHints(reply: JsonRpcMessage, woken = true): JsonRpcMessage {
  const meta: unknown = reply.result?._meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return reply;
  const m = meta as Record<string, unknown>;
  if (!(HINTS_KEY in m) && !(DONE_KEY in m)) return reply;
  const done = new Set(doneOf(m[DONE_KEY]));
  for (const [id, h] of S.open) if (h.need.some((k) => done.has(k))) S.open.delete(id);
  const given = hintsOf(m[HINTS_KEY]);
  for (const h of woken ? given : []) {
    S.open.delete(h.id); // a hint given again is the newest
    S.open.set(h.id, h);
  }
  for (const id of [...S.open.keys()].slice(0, Math.max(0, S.open.size - HINTS_KEEP)))
    S.open.delete(id);
  const { [HINTS_KEY]: _h, [DONE_KEY]: _d, ...rest } = m;
  const { _meta: _m, ...result } = reply.result as Record<string, unknown>;
  const inText =
    woken || !given.length ? [] : [{ type: "text", text: given.map((h) => h.text).join("\n") }];
  if (inText.length)
    result.content = [...(Array.isArray(result.content) ? result.content : []), ...inText];
  return { ...reply, result: Object.keys(rest).length ? { ...result, _meta: rest } : result };
}

/**
 * A plugin's local ask (method `hints`, no server call): the session's open block now — a pile
 * the plugin flushes later than the bridge's send takes it at the flush (opencode/pilecuts.ts).
 */
export function localHints(msg: JsonRpcMessage): Promise<JsonRpcMessage> | null {
  if (msg?.method !== method("hints")) return null;
  const result = { hints: hintsText([...S.open.values()]) };
  return Promise.resolve({ jsonrpc: "2.0", id: msg.id, result });
}

/** A wake: a message frame or a batch — what the client opens or enters a turn with. */
const isWake = (ev: ChannelEvent): boolean =>
  (ev.kind === "frame" && ev.frame?.type === "message") ||
  ev.kind === "backlog" ||
  ev.kind === "stale";

/**
 * A wake event as it leaves for a client: with the block of the session's open hints now — a
 * block it carried from an earlier send goes; any other event as is.
 */
export function stampHints(ev: ChannelEvent): ChannelEvent {
  if (!isWake(ev)) return ev;
  const block = hintsText([...S.open.values()]);
  const { hints: _, ...rest } = ev;
  return block ? { ...rest, hints: block } : "hints" in ev ? rest : ev;
}
