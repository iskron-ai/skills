// The session's half of "who called" (graph @nks/nks-dev, #14523): after a tool call the server
// accepted, the bridge keeps on this machine which bb thread stands behind the session's seats and,
// for an invite of a role, that this thread called it. The tact reads it (orchestra-bb-parents.ts);
// nothing of it goes into the call itself.
import { tool } from "../delivery/index.ts";
import { sessionCwd } from "../shared/scope.ts";
import { bbThread } from "./bbrun.ts";
import { CFG } from "./config.ts";
import { noteCaller, threadOf } from "./orchestra-bb-parents.ts";
import { readRuns } from "./orchestra-runs.ts";
import { standingAddresses } from "./places.ts";
import { canonRealm } from "./realms.ts";
import type { JsonRpcMessage } from "./types.ts";

/** What this process last kept of each address: a session's every call does not read the disk. */
const kept = new Map<string, string | null>();

function threadHere(): string | null {
  const own = bbThread();
  if (own) return own;
  try {
    return threadOf(readRuns(CFG.authDir), null, sessionCwd());
  } catch {
    return null; // an unread registry is no launch of ours
  }
}

/** The roles an accepted invite named: `#931`, a list of them in a string or an array. */
const kartasOf = (v: unknown): number[] =>
  (Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split(",") : [String(v ?? "")])
    .map((s) => Number(/^\s*#?(\d+)\s*$/.exec(s)?.[1]))
    .filter((n) => n > 0);

export function noteBbCaller(msg: JsonRpcMessage, reply: JsonRpcMessage): void {
  if (reply.error || reply.result?.isError) return;
  const addresses = standingAddresses();
  if (!addresses.length) return;
  const a = msg.params?.arguments ?? {};
  const kartas =
    msg.params?.name === tool("case") && a.action === "invite" ? kartasOf(a.karta) : [];
  const own = bbThread();
  if (!kartas.length && addresses.every((x) => kept.has(x) && kept.get(x) === own)) return;
  const thread = threadHere();
  noteCaller(
    CFG.authDir,
    addresses,
    thread,
    kartas.length ? { realm: canonRealm(a.realm), kartas } : undefined,
  );
  for (const x of addresses) kept.set(x, own);
}
