// (graph @nks/nks-dev, node #15447) Direct /ws/{token} subscribe/hello/refusal wire helpers.
import { CHANNEL } from "../delivery/index.ts";
import { addressVersion } from "./api/public-version.ts";
import { serviceVersion } from "./api/service.ts";
import { words } from "./lang.ts";
import { heldSeat, positiveSeq, seatKey } from "./public-address.ts";

export interface HelloStanding {
  channel_seq?: number;
  spawned_for?: unknown;
  holder_gen?: number;
  standing_seq?: number;
  karta_seq?: number;
  pending?: number;
  realm?: string;
  secretary?: { realm: string; standing_seq: number } | null;
  standing?: string;
}

export async function serviceUp(socketUrl: string): Promise<{ version?: string } | null> {
  return serviceVersion(socketUrl, { signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

export function deadTokenAdvice(code: number): string {
  return words(CHANNEL).deadTokenAdvice(code);
}

export interface ResumeSeat {
  realm: string;
  standing_seq: number;
  channel_seq: number;
  holder_gen: number;
  spawned_for: { room: number; invite: number } | null;
}

export interface ResumeRequest {
  client_key: string;
  previous: ResumeSeat[];
}

export const DEAD_WS_REFUSALS = new Set(["secret_invalid", "secret_dead"]);
export const TERMINAL_WS_REFUSALS = new Set([
  "holder_changed",
  "client_key_required",
  "resume_invalid",
  "idempotency_key_reused",
  "receipt_unavailable",
  "session_id_invalid",
]);

export function subscribeFrame(
  session: string | null,
  resume: ResumeRequest | null,
): Record<string, unknown> {
  return {
    type: "subscribe",
    public_addresses: addressVersion,
    ...(session ? { session_id: session } : {}),
    ...(resume ? { resume } : {}),
  };
}

/**
 * The seats of an open channel with their holders' generations (graph @nks/nks-dev, node
 * #15404): hello names them all, a register receipt adds or renews one, a seat that ended need
 * not stand in the next hello.
 */
export class ChannelSeats {
  readonly channel: number;
  readonly seats: Map<string, number>;
  private readonly over = new Set<string>();
  constructor(channel: number, list: Array<{ holder_gen?: number }>) {
    this.channel = channel;
    this.seats = new Map(list.map((s) => [seatKey(s), Number(s.holder_gen)]));
  }
  note(key: string, gen: number | null): void {
    if (gen === null) return void this.over.add(key);
    this.seats.set(key, gen);
    this.over.delete(key);
  }
  /**
   * A control frame of a seat's present holder. A life check of a seat the channel never named
   * passes too: it is answered "unknown" (graph @nks/nks-dev, node #11362).
   */
  current(frame: Record<string, unknown>): boolean {
    const key = seatKey(frame);
    if (!positiveSeq(frame.holder_gen) || !key) return false;
    const gen = this.seats.get(key);
    return gen === frame.holder_gen || (gen === undefined && frame.type === "life_check");
  }
  /** Every seat that has not ended stands in the list under the same holder. */
  standIn(list: Array<{ holder_gen?: number }>): boolean {
    return [...this.seats].every(
      ([key, gen]) =>
        this.over.has(key) || list.some((s) => seatKey(s) === key && s.holder_gen === gen),
    );
  }
}

export function validDirectHello(
  frame: {
    public_addresses?: unknown;
    channel_seq?: unknown;
    standings?: Array<{ realm?: string; standing_seq?: number; holder_gen?: number }>;
  },
  prior: ChannelSeats | undefined,
): boolean {
  const channel = frame.channel_seq;
  const list = Array.isArray(frame.standings) ? frame.standings : null;
  return (
    frame.public_addresses === addressVersion &&
    positiveSeq(channel) &&
    list !== null &&
    list.length > 0 &&
    !list.some((s) => !heldSeat(s, channel)) &&
    new Set(list.map(seatKey)).size === list.length &&
    (!prior || (prior.channel === channel && prior.standIn(list)))
  );
}
