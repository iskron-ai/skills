// The session's tool groups, named by the client on initialize (graph @nks/nks-dev, nodes #12111,
// #12113): a satellite seat opens with graph and case only; a root session names none — all groups.
// A server refusing the header gets the initialize once more without it, for the session's life:
// the agent keeps the graph over a capability mismatch.
import { scoped } from "../shared/scope.ts";
import { CFG } from "./config.ts";
import { UpstreamError } from "./errors.ts";
import { log } from "./streams.ts";
import { type JsonRpcMessage } from "./types.ts";

export const CAPABILITIES_HEADER = "x-capabilities";
export const SATELLITE_CAPABILITIES = "graph,case";

const caps = scoped(() => ({ refused: false }));

type Heard = (m: JsonRpcMessage) => void;
type PostOnce = (msg: JsonRpcMessage, heard: Heard, caps: string | null) => Promise<void>;

/** The header value this message opens its session with; null — no header (all groups). */
function capabilitiesFor(msg: JsonRpcMessage): string | null {
  if (msg?.method !== "initialize" || !CFG.satellite || caps.refused) return null;
  return SATELLITE_CAPABILITIES;
}

/** A thrown initialize failure that is the server judging the request (a 4xx, not auth). */
const refusedByServer = (e: unknown): boolean =>
  e instanceof UpstreamError && e.kind === "http" && e.outcome === UpstreamError.NOT_SENT;

const why = (refusal: JsonRpcMessage | Error): string =>
  (refusal instanceof Error ? refusal.message : JSON.stringify(refusal.error ?? null)).slice(
    0,
    200,
  );

/**
 * One message under the session's capabilities: a satellite's initialize carries the header;
 * its refusal (a JSON-RPC error or a 4xx) is swallowed, said once, and the initialize goes
 * again without it after `reopen` lets go of whatever session the refusal left.
 */
export async function withCapabilities(
  msg: JsonRpcMessage,
  heard: Heard,
  once: PostOnce,
  reopen: () => void,
): Promise<void> {
  const header = capabilitiesFor(msg);
  if (!header) return once(msg, heard, null);
  let refusal: JsonRpcMessage | Error | null = null;
  const sieve = (m: JsonRpcMessage): void => {
    if (!refusal && m.id === msg.id && m.error) refusal = m;
    else heard(m);
  };
  try {
    await once(msg, sieve, header);
  } catch (e) {
    if (!refusedByServer(e)) throw e;
    refusal = e as Error;
  }
  if (!refusal) return;
  caps.refused = true;
  log(`capabilities ${header} refused on initialize (${why(refusal)}) — opening with all groups`);
  reopen();
  return once(msg, heard, null);
}
