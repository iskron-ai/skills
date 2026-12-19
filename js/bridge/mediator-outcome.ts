// A mediator call's fate on the bridge ↔ gateway seam (graph @nks/nks-dev, nodes #13545, #12991):
// the bridge stamps the idempotency key, checks its echo, and closes a call that left and lost
// its answer — or was cancelled after it left — itself, in the gateway's own not_established shape.
import { randomUUID } from "node:crypto";

import { method, tool } from "../delivery/index.ts";
import { DownError, errorMessage, UpstreamError } from "./errors.ts";
import { log } from "./streams.ts";
import { type JsonRpcMessage } from "./types.ts";
import { syntheticError } from "./verdict.ts";

const META = method("mediator");

export type NotEstablished = "timeout" | "network" | "http_5xx" | "unreadable" | "cancelled";

/**
 * How a request that left lost its answer, read off transport.ts's own errors: a down-window
 * error that left is the front line's 502/503/504; an http one — a 5xx or an unparseable body;
 * a network one that is not repeatable — the deadline; an ended stream without the answer is
 * unreadable; the rest — the connection broke.
 */
function lostAs(e: UpstreamError): NotEstablished {
  if (e instanceof DownError) return "http_5xx";
  if (e.kind === "http") return /^upstream HTTP 5\d\d/.test(e.message) ? "http_5xx" : "unreadable";
  if (/without an answer/.test(e.message)) return "unreadable";
  return e.retryable ? "network" : "timeout";
}

/** A mediator call that left and whose outcome the bridge cannot establish. */
export class MediatorNotEstablished extends Error {
  kind: string;
  reason: NotEstablished;
  key: string;
  down: boolean;
  constructor(kind: string, reason: NotEstablished, key: string, failure?: unknown) {
    super(
      reason === "cancelled"
        ? `${kind} cancelled after it was sent`
        : failure === undefined
          ? `${kind}: answer lost`
          : errorMessage(failure),
    );
    this.kind = kind;
    this.reason = reason;
    this.key = key;
    this.down = failure instanceof DownError;
  }
}

export const mediatorKind = (name: string): string =>
  name === tool("collab") ? "collab" : "oracle";

const given = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** The call's key: the client's own, else one fresh for this call. */
export const mediatorKey = (v: unknown): string => given(v) ?? randomUUID();

/** Stamps the key on the client's arguments once, so every resend of the call carries it. */
export function stampMediatorKey(msg: JsonRpcMessage): void {
  const args = msg.params?.arguments as Record<string, unknown> | undefined;
  if (args && typeof args === "object" && !given(args.idempotency_key))
    args.idempotency_key = randomUUID();
}

/** The gateway echoes the key on a 200; another one is logged, the call stands. */
export function checkKeyEcho(reply: JsonRpcMessage, kind: string, key: string): void {
  const echo: unknown = reply.result?._meta?.[META]?.idempotency_key;
  if (echo !== undefined && echo !== key)
    log(`${kind}: idempotency_key echo mismatch — sent ${key}, echoed ${String(echo)}`);
}

/**
 * The error of a send that left, as not established; null — the request certainly was not
 * accepted (never connected, a refusal before the handler), and the caller may resend.
 */
export function notEstablishedOf(
  e: unknown,
  kind: string,
  key: string,
  left: boolean,
): MediatorNotEstablished | null {
  if (e instanceof UpstreamError) {
    if (e.outcome !== UpstreamError.UNKNOWN) return null;
    return new MediatorNotEstablished(kind, lostAs(e), key, e);
  }
  return left ? new MediatorNotEstablished(kind, "network", key, e) : null;
}

/** The client's answer: the unknown-outcome text and the gateway's own _meta shape. */
export function notEstablishedReply(
  id: JsonRpcMessage["id"],
  e: MediatorNotEstablished,
): JsonRpcMessage {
  const text = String(
    syntheticError(id, e.message, UpstreamError.UNKNOWN, e.down && "down").error?.message,
  );
  log(`${e.kind} not established (${e.reason}, key ${e.key}): ${e.message}`);
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    result: {
      isError: true,
      content: [{ type: "text", text }],
      _meta: {
        [META]: {
          kind: e.kind,
          status: "not_established",
          reason: e.reason,
          idempotency_key: e.key,
        },
      },
    },
  };
}
