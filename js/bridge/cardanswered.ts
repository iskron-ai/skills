// A card this session already answered (graph @nks/nks-dev, node #10328): the bridge saw its
// own case-tool answer go out and succeed, so a later repeat of that card (repeat: true) enters
// no turn — the agent would answer twice. Only what this process saw; the case is not read. A card
// is its case (id, or graph and number) and its entry: the same number in another graph is another
// card, and another card on the same key — a clarification asked under it — is another card too
// (#11647). An answer naming only the key answers the last card this process saw on that key.
import { tool } from "../delivery/index.ts";
import { type Frame } from "../shared/channel.ts";
import { scoped } from "../shared/scope.ts";
import { canonRealm } from "./realms.ts";
import { log } from "./streams.ts";
import type { JsonRpcMessage } from "./types.ts";

const MAX = 500;
const S = scoped(() => ({ answered: new Set<string>(), last: new Map<string, string>() }));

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

/** The latest card on a key — the highest entry, whatever order its copies and repeats came in. */
function seen(caseKey: string, entry: string): void {
  const l = S.last;
  if (Number(l.get(caseKey) ?? -1) > Number(entry)) return;
  l.delete(caseKey);
  l.set(caseKey, entry);
  for (const x of l.keys()) if (l.size > MAX) l.delete(x);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The case as both sides name it: its id where the call or the frame gives one, else its graph
 * (canonical @owner/slug where known — realms.ts) and number. A number alone names nothing.
 */
const casesOf = (realm: unknown, room: unknown, id: unknown): string[] => {
  const uuid = text(id);
  const r = canonRealm(realm);
  const n = digits(room);
  return [...(uuid && UUID_RE.test(uuid) ? [`id:${uuid}`] : []), ...(r && n ? [`${r}#${n}`] : [])];
};

/** After the reply: a successful answer of this session marks its card by entry. */
export function noteCardAnswer(msg: JsonRpcMessage, reply: JsonRpcMessage): void {
  if (msg.params?.name !== tool("case") || reply.error || reply.result?.isError) return;
  const a = obj(msg.params?.arguments);
  if (a.action !== "answer") return;
  const uuid = UUID_RE.test(text(a.room));
  const key = text(a.key);
  const named = digits(a.in_reply_to);
  for (const c of casesOf(a.realm, uuid ? null : a.room, uuid ? a.room : null)) {
    const entry = named || (key ? S.last.get(`${c}|k:${key}`) : "");
    if (entry) mark(`${c}|e:${entry}`);
  }
}

/** A server repeat of a card this session answered: logged, and true — it goes to no one. */
export function answeredRepeat(frame: Frame | null): boolean {
  if (frame?.type !== "message") return false;
  const f = frame as Record<string, unknown>;
  const r = obj(f.room);
  // case records name the case by seq, and its graph on the room (the envelope's as a fallback)
  const cases = casesOf(r.realm ?? f.realm, r.seq ?? r.number, r.id);
  const line = obj(f.line);
  const key = text(line.key ?? f.key);
  const entry = digits(f.entry_id ?? line.entry_id);
  if (key && entry) for (const c of cases) seen(`${c}|k:${key}`, entry);
  if (frame.repeat !== true || !entry || !S.answered.size) return false;
  const hit = cases.some((c) => S.answered.has(`${c}|e:${entry}`));
  if (hit)
    log(`card repeat ${String(frame.id ?? "?")} of a card this session answered — not raised`);
  return hit;
}
