// The session's open hints (graph @nks/nks-dev, nodes #6751, #7131; case №6254): the server
// puts hints of an expected move and the moves a call made into a tool reply's `_meta`, only for
// the bridge; the bridge keeps per agent session — its scope, not the MCP session the transport
// rebuilds — the hints no later `done` cleared, and stamps them on the frames it hands its seats'
// clients, where the wake text closes with them (shared/hints.ts). The reply reaches the harness
// without the fields; no wake — the hints wait.
import { DONE_KEY, HINTS_KEY } from "../delivery/index.ts";
import { type Frame } from "../shared/channel.ts";
import { withAsked } from "../shared/fields.ts";
import { doneOf, type Hint, hintsOf } from "../shared/hints.ts";
import { scoped } from "../shared/scope.ts";
import { type JsonRpcMessage } from "./types.ts";

/** Open hints kept per session; past it the oldest go. */
export const HINTS_KEEP = 50;

const S = scoped(() => ({ open: new Map<string, Hint>() }));

/** Initialize params that declare the bridge takes hints: the server then prints no nudge. */
export const withHintsAsked = (initParams: unknown): Record<string, unknown> =>
  withAsked(initParams, HINTS_KEY);

/**
 * A tool reply's hint fields into the session's account, the reply without them. A `done`
 * clears the hints given before it whose `need` holds any of its keys — compared as strings;
 * the reply's own hints come after its `done`.
 */
export function takeHints(reply: JsonRpcMessage): JsonRpcMessage {
  const meta: unknown = reply.result?._meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return reply;
  const m = meta as Record<string, unknown>;
  if (!(HINTS_KEY in m) && !(DONE_KEY in m)) return reply;
  const done = new Set(doneOf(m[DONE_KEY]));
  for (const [id, h] of S.open) if (h.need.some((k) => done.has(k))) S.open.delete(id);
  for (const h of hintsOf(m[HINTS_KEY])) {
    S.open.delete(h.id); // a hint given again is the newest
    S.open.set(h.id, h);
  }
  for (const id of [...S.open.keys()].slice(0, Math.max(0, S.open.size - HINTS_KEEP)))
    S.open.delete(id);
  const { [HINTS_KEY]: _h, [DONE_KEY]: _d, ...rest } = m;
  const { _meta: _m, ...result } = reply.result as Record<string, unknown>;
  return { ...reply, result: Object.keys(rest).length ? { ...result, _meta: rest } : result };
}

/**
 * A message frame with the session's open hints as they stand now; a field the server put on
 * the frame under the same key is not trusted and goes.
 */
export function withHints(frame: Frame): Frame {
  if (frame.type !== "message") return frame;
  const { [HINTS_KEY]: _, ...rest } = frame;
  if (S.open.size) return { ...rest, [HINTS_KEY]: [...S.open.values()] };
  return HINTS_KEY in frame ? rest : frame;
}
