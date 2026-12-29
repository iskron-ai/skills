// The api side of a stop order (graph @nks/nks-dev, nodes #7509, #7510, #7579): the answer,
// with the key of the account that opened the seat (the read — orderread.ts). An answer the
// api has not taken is repeated from the journal (orderjournal.ts) until it is taken.
import { envName } from "../delivery/index.ts";
import { ruleOf } from "../shared/api/door.ts";
import { ackOrder } from "../shared/api/orders.ts";
import { positiveSeq, seatFields } from "../shared/public-address.ts";
import { scoped } from "../shared/scope.ts";
import { CFG } from "./config.ts";
import { operationKey } from "./operation-key.ts";
import {
  ANSWER_WINDOW_MS,
  type OrderEntry,
  readOrder,
  unanswered,
  writeOrder,
} from "./orderjournal.ts";
import { log } from "./streams.ts";
import { bearer } from "./transport.ts";

/** An order as the frame and the read carry it. */
export interface Order {
  holder_gen: number;
  id: string;
  standing_id: string;
  /** the read's order of commit (api: since) */
  seq?: number;
  reason_code?: string;
  by?: string;
  issued_at?: string;
  ack_window_seconds?: number;
  /** the stop frame's addressee — the read of open orders names none (stophold.ts namesMain) */
  to_standing_id?: string;
  to_standing?: string;
}

/** The end of the order's answer window: issued_at + ack_window, each defaulted. */
export function windowEnd(o: Order, at: number): number {
  const issued = Date.parse(o.issued_at ?? "");
  const seconds = o.ack_window_seconds ?? 0;
  const span = seconds > 0 ? seconds * 1000 : ANSWER_WINDOW_MS;
  return (Number.isFinite(issued) ? issued : at) + span;
}

export const TIMEOUT_MS = 5000;
const RETRY_MS = (process.env[envName("ORDER_RETRY_MS")] || "1000,2000,5000,15000,30000,60000")
  .split(",")
  .map(Number)
  .filter((n) => Number.isFinite(n) && n > 0);

export function headers(): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  const token = bearer();
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

/**
 * One answer. taken — the api took it, repeated it as a no-op, or holds the order closed
 * (409: its state wins, 404: not this account's), or refuses this very answer (422) — nothing to
 * repeat; otherwise a later try. A 409 of the same request still under way is a later try (#15410).
 * The entry is the caller's: a disk that refused it does not lose its one answer.
 */
export async function sendAck(e: OrderEntry): Promise<"taken" | "later"> {
  const { base, id, state, reason, standing, holder_gen } = e;
  try {
    if (!positiveSeq(holder_gen)) return "later";
    const { realm, standing_seq } = seatFields(standing);
    const res = await ackOrder(
      base,
      id,
      {
        state,
        standing_seq,
        holder_gen,
        ...(reason ? { reason_code: reason } : {}),
        client_key: operationKey(CFG.authDir, base, id, standing, holder_gen, state),
      },
      { headers: { ...headers(), "x-nks-realm": realm }, signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (res.ok) return (await res.json())?.id === id ? "taken" : "later";
    const rule = await ruleOf(res);
    if (
      res.status === 404 ||
      res.status === 422 ||
      (res.status === 409 && rule !== "request_in_flight")
    ) {
      log(`stop order ${id}: answer ${state} not taken (${res.status}${rule ? ` ${rule}` : ""})`);
      return "taken";
    }
    log(`stop order ${id}: answer ${state} refused (${res.status}) — repeated later`);
  } catch (e) {
    log(
      `stop order ${id}: answer ${state} did not reach the api (${(e as Error).message}) — repeated later`,
    );
  }
  return "later";
}

/** The outcome is on disk; answer it now and keep answering until the api takes it. */
export async function answerOutcome(e: OrderEntry): Promise<void> {
  if ((await sendAck(e)) === "taken") markTaken(e.id);
  else repeatLater();
}

function markTaken(id: string): void {
  const e = readOrder(id);
  if (e && !e.acked) writeOrder({ ...e, acked: true });
}

const P = scoped(() => ({ timer: null as ReturnType<typeof setTimeout> | null, step: 0 }));

/**
 * Every journal outcome the api has not taken, once more — now and on a growing pause; so too
 * while another live process's accepted waits for its outcome (it may end without one).
 */
export function repeatLater(now = false): void {
  if (P.timer) {
    if (!now) return;
    clearTimeout(P.timer);
  }
  const pause = now ? 0 : RETRY_MS[Math.min(P.step, RETRY_MS.length - 1)];
  P.timer = setTimeout(() => {
    P.timer = null;
    void (async () => {
      const { left, watching } = unanswered();
      let open = watching;
      for (const e of left) {
        if ((await sendAck(e)) === "taken") markTaken(e.id);
        else open = true;
      }
      if (!open) return void (P.step = 0);
      P.step++;
      repeatLater();
    })();
  }, pause);
  P.timer.unref?.();
}
