// Общее у проб приказа останова (stoporder*.test.mjs): мост на месте против фейка приказов
// (fake-orders.mjs) и чтение ответов api, уведомлений и журнала приказов.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { orderKey } from "./fake-addresses.mjs";
import { setup, stand, textOf, until } from "./ownseat-kit.mjs";

export const NKS = "@nks/nks-dev";
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export const seatId = (fake, canon, name) =>
  [...fake.state.channels.values()].map((c) => c.places.get(canon)).find((p) => p?.name === name)
    ?.standing_id;
export const acks = (fake, id) => fake.state.orders.acks.filter((a) => a.id === id && !a.dropped);
export const states = (fake, id) => acks(fake, id).map((a) => a.state);
export const kinds = (b) => b.notifications.map((n) => n.params?.data?.kind).filter(Boolean);
export const frames = (b) =>
  b.notifications.filter((n) => JSON.stringify(n.params?.data ?? {}).includes('"stop"'));
export const journal = (dir) => readFileSync(join(dir, "standings.log"), "utf8");
/**
 * The order's entry in the bridge's journal: kept under its server and its address, `<id>.<server>.json`;
 * none yet — the former build's `<id>.json`, the name a probe lays an entry under.
 */
export const orderFile = (dir, id) => {
  const at = join(dir, "orders");
  const own = existsSync(at) && statSync(at).isDirectory() ? readdirSync(at) : [];
  const [f] = own.filter((n) => n.startsWith(`${orderKey(id)}.`) && n.endsWith(".json"));
  return join(at, f ?? `${orderKey(id)}.json`);
};
export const orderOnDisk = (dir, id) => JSON.parse(readFileSync(orderFile(dir, id), "utf8"));
/** The stop word naming this order. */
export const stoppedBy = (b, id) =>
  b.notifications.find(
    (n) => n.params?.data?.kind === "stopped" && n.params.data.order === orderKey(id),
  );
/** An entry of the journal a former bridge left for the order `id` of the seat `standing`. */
export const entryOf = (fake, id, standing, more = {}) => ({
  id: orderKey(id),
  standing: fake.state.addresses.seatKey(standing),
  holder_gen: fake.state.addresses.holder(standing).gen,
  base: `${new URL(fake.mcpUrl).origin}/api`,
  acked: false,
  at: Date.now(),
  ...more,
});

/** Мост на месте `name`; capabilities — что клиент объявил в initialize, clientInfo — чей он. */
export async function standing(t, name = "proba", capabilities, clientInfo) {
  const env = await setup(t);
  const b = await env.up(undefined, capabilities, undefined, clientInfo);
  const r = await stand(b, { realm: "nks-dev", karta: 931, name });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => env.fake.state.ws.size === 1, "the socket");
  await until(() => seatId(env.fake, NKS, name), "the seat id");
  // The open orders read of the socket's hello: an order the probe puts before it would be read
  // too, and a refused or settled one answered again (an idempotent repeat the probe would count).
  await until(() => env.fake.state.orders.reads >= 1, "the open orders read");
  return { ...env, b, id: seatId(env.fake, NKS, name) };
}
