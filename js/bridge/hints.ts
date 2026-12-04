// The session's open hints (graph @nks/nks-dev, nodes #6751, #7131; case №6254): the server
// puts hints of an expected move and the moves a call made into a tool reply's `_meta`, only for
// the bridge; the bridge keeps per agent session — its scope, not the MCP session the transport
// rebuilds — the hints no later `done` cleared. When it hands its seat's client a wake — a live
// frame, a batch whose window closed, a ring replayed to a late watchdog — the event carries the
// block of those open at that moment (`hints`); the client closes its wake text with it
// (shared/hints.ts). The reply reaches the harness without the fields; no wake — the hints wait.
import { readFileSync, rmSync, writeFileSync } from "node:fs";

import { DONE_KEY, HINTS_KEY, HINTS_WAKE_KEY, method } from "../delivery/index.ts";
import { withAsked } from "../shared/fields.ts";
import { doneOf, type Hint, hintsOf, hintsText } from "../shared/hints.ts";
import { scoped } from "../shared/scope.ts";
import { holdFilePathOf } from "../shared/standings.ts";
import type { ChannelEvent } from "./door.ts";
import { holderGenOf } from "./holdstate.ts";
import { type JsonRpcMessage } from "./types.ts";

/** Open hints kept per session; past it the oldest go. */
export const HINTS_KEEP = 50;

const S = scoped(() => ({
  open: new Map<string, Hint>(),
  readers: [] as object[],
  files: new Set<string>(), // beside each seat's hold record: the debt outlives the bridge
}));

/**
 * The session holds its seat at `url` (hold.ts): the debt an earlier bridge of the same holding —
 * restarted, or the daemon before a handover, back on the same socket address — wrote beside the
 * seat's hold record is the session's again, and the session's debt is kept there from now on.
 * The file is the holding's (its holder generation, holdstate.ts): another session that takes the
 * seat anew holds another address and gets none of it; with no reader it goes into a tool reply.
 */
export function restoreHints(authDir: string, key: string, url: string): void {
  const gen = holderGenOf(url);
  if (!gen) return;
  const path = `${holdFilePathOf(authDir, key)}.${gen}.hints`;
  S.files.add(path);
  let kept: Hint[] = [];
  try {
    kept = hintsOf(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    // none kept, or unreadable: nothing to restore
  }
  for (const h of kept) if (!S.open.has(h.id)) S.open.set(h.id, h);
  keep();
}

/** The session's debt beside each of its seats' hold records; none — the files go. */
function keep(): void {
  const open = [...S.open.values()];
  for (const p of S.files)
    try {
      if (open.length) writeFileSync(p, JSON.stringify(open), { mode: 0o600 });
      else rmSync(p, { force: true });
    } catch {
      // the debt stays in memory; the next change writes again
    }
}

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
  if (!reply.result || typeof reply.result !== "object") return reply; // an error: the debt waits
  const meta: unknown = reply.result._meta;
  const m = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Obj) : {};
  const fields = HINTS_KEY in m || DONE_KEY in m;
  const done = new Set(doneOf(m[DONE_KEY]));
  for (const [id, h] of S.open) if (h.need.some((k) => done.has(k))) S.open.delete(id);
  const given = hintsOf(m[HINTS_KEY]);
  // No reader now — it detached, the seat is gone (revoke, stop, end): the open debt and the
  // reply's own hints go into this reply's text, never nowhere (case №6254 [115]).
  const inText = woken ? [] : [...S.open.values(), ...given];
  if (!woken) S.open.clear();
  for (const h of woken ? given : []) {
    S.open.delete(h.id); // a hint given again is the newest
    S.open.set(h.id, h);
  }
  for (const id of [...S.open.keys()].slice(0, Math.max(0, S.open.size - HINTS_KEEP)))
    S.open.delete(id);
  if (!fields && !inText.length) return reply;
  keep();
  const { [HINTS_KEY]: _h, [DONE_KEY]: _d, ...rest } = m;
  const { _meta: _m, ...result } = reply.result as Obj;
  const text = [...new Map(inText.map((h) => [h.id, h.text])).values()].join("\n");
  if (text)
    result.content = [
      ...(Array.isArray(result.content) ? result.content : []),
      { type: "text", text },
    ];
  return { ...reply, result: Object.keys(rest).length ? { ...result, _meta: rest } : result };
}

type Obj = Record<string, unknown>;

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

/** The notified harness itself (pi, OpenCode) as a reader: its events go by notification. */
export const NOTIFY = "notify";
type Reader = object | typeof NOTIFY;

// Whether the notified harness reads the hints now — told by hintsink.ts, which knows the seat
// and the harness: handed down at load, not imported up (no cycle through hold.ts).
let notifyReads: () => boolean = () => false;
export const notifyReadsBy = (judge: () => boolean): void => {
  notifyReads = judge;
};

/** A door client that said it shows the block (door.ts), in the order they said it. */
export const addReader = (r: object): void => {
  if (!S.readers.includes(r)) S.readers.push(r);
};
export const dropReader = (r: object): void => {
  S.readers = S.readers.filter((x) => x !== r);
};

/**
 * The session's one hints reader (review of №973, case №6254 [119]): the notified harness that
 * declared the local key, else the first door client that said so and is still attached. Only
 * its events carry the block — one wake text per hint, however many readers there are.
 */
export const chosenReader = (): Reader | null => (notifyReads() ? NOTIFY : (S.readers[0] ?? null));

/**
 * A wake event as it leaves for `reader`: the chosen one's with the block of the session's open
 * hints now, any other's without — a block it carried from an earlier send goes; any other event
 * as is.
 */
export function stampHints(ev: ChannelEvent, reader: Reader): ChannelEvent {
  if (!isWake(ev)) return ev;
  const block = reader === chosenReader() ? hintsText([...S.open.values()]) : "";
  const { hints: _, ...rest } = ev;
  return block ? { ...rest, hints: block } : "hints" in ev ? rest : ev;
}
