// A local human-input signal is stamped by the bridge, never by its client.
import { envName, method } from "../delivery/index.ts";
import { bindScope, scoped } from "../shared/scope.ts";
import { readHoldRecord, writeHoldRecord } from "./holdrecord.ts";
import { H } from "./holdstate.ts";
import { onDispatcher, tickFor } from "./muxhold.ts";
import { registerMove } from "./ratelimit.ts";
import { replayRegister } from "./standing.ts";
import { statusAddress } from "./statusaddr.ts";
import { type JsonRpcMessage } from "./types.ts";
import { usagePlace } from "./usage.ts";

const GAP = Number(process.env[envName("USAGE_GAP_MS")]) || 60_000;
const P = scoped(() => ({ at: 0, timer: null as ReturnType<typeof setTimeout> | null }));

export const isPersonSaidCall = (msg: JsonRpcMessage): boolean =>
  msg.method === method("person_said");

async function publish(): Promise<void> {
  const place = usagePlace();
  if (!place) return;
  P.at = Date.now();
  await replayRegister(place, false, registerMove("once"));
}

function schedule(): void {
  if (P.timer) return;
  P.timer = setTimeout(
    bindScope(() => {
      P.timer = null;
      void publish().catch(() => {});
    }),
    Math.max(0, P.at + GAP - Date.now()),
  );
  P.timer.unref?.();
}

export async function runPersonSaid(msg: JsonRpcMessage): Promise<JsonRpcMessage> {
  const now = new Date().toISOString();
  if (!H.personSaidAt || now > H.personSaidAt) H.personSaidAt = now;
  const mark = H.personSaidAt;
  const key = H.currentKey;
  const rec = key && readHoldRecord(key, true);
  if (key && rec && rec.url === H.currentUrl)
    writeHoldRecord(key, { ...rec, person_said_at: mark });
  const addr = statusAddress();
  const sent =
    !!addr &&
    onDispatcher(addr.url) &&
    tickFor(addr.url, addr.standingId, { person_said_at: mark }, bindScope(schedule));
  if (!sent && usagePlace()) {
    if (Date.now() - P.at >= GAP) await publish();
    else schedule();
  }
  return { jsonrpc: "2.0", id: msg.id, result: { person_said_at: mark } };
}
