// A card this session already answered (graph @nks/nks-dev, node #10328): the bridge saw its
// own iskron_case answer go out and succeed, so a later repeat of that card (repeat: true) enters
// no turn — the agent would answer twice. Only what this process saw; the case is not read.
import { tool } from "../delivery/index.ts";
import { type Frame } from "../shared/channel.ts";
import { scoped } from "../shared/scope.ts";
import { log } from "./streams.ts";
import type { JsonRpcMessage } from "./types.ts";

const MAX = 500;
const S = scoped(() => ({ answered: new Set<string>() }));

const digits = (v: unknown): string => {
  const m = /\d+/.exec(String(v ?? ""));
  return typeof v === "number" || typeof v === "string" ? (m?.[0] ?? "") : "";
};
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

function mark(k: string): void {
  const a = S.answered;
  a.add(k);
  for (const x of a) if (a.size > MAX) a.delete(x);
}

/** After the reply: a successful answer of this session marks its card by key and by entry. */
export function noteCardAnswer(msg: JsonRpcMessage, reply: JsonRpcMessage): void {
  if (msg.params?.name !== tool("case") || reply.error || reply.result?.isError) return;
  const a = obj(msg.params?.arguments);
  if (a.action !== "answer") return;
  const room = digits(a.room);
  if (!room) return;
  const key = text(a.key);
  const entry = digits(a.in_reply_to);
  if (key) mark(`${room}|k:${key}`);
  if (entry) mark(`${room}|e:${entry}`);
}

/** A server repeat of a card this session answered: logged, and true — it goes to no one. */
export function answeredRepeat(frame: Frame | null): boolean {
  if (frame?.type !== "message" || frame.repeat !== true || !S.answered.size) return false;
  const f = frame as Record<string, unknown>;
  const r = obj(f.room);
  const room = digits(r.seq ?? r.number); // case records name the case by seq
  const line = obj(f.line);
  const key = text(line.key ?? f.key);
  const entry = digits(f.entry_id ?? line.entry_id);
  const hit =
    !!room &&
    ((!!key && S.answered.has(`${room}|k:${key}`)) ||
      (!!entry && S.answered.has(`${room}|e:${entry}`)));
  if (hit)
    log(`card repeat ${String(frame.id ?? "?")} of a card this session answered — not raised`);
  return hit;
}
