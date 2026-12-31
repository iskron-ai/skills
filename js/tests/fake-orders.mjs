// Stop orders on the fake NKS, as api 0.122.0 serves them (graph @nks/nks-dev, nodes #7509,
// #7510; word of #48 in case №669): the stop frame on the seat's channel, GET
// /api/places/v1/me/orders, POST /api/places/v1/me/orders/{order_seq}/ack (the address table,
// #12640; the legacy addresses are not served). An outcome closes the order and ends the seat — the founder
// seat ends its channel whole, its seats beside too, and closes the channel's sockets once with
// 4001 revoked:self; a seat beside goes alone by a standing_ended frame. /control: stop_order {id, standing_id, frame?, by?, reason_code?, realm?, karta_seq?, holder_gen?} puts
// an order (frame: false — readable only), stop_orders: [...] many, orders_stop_answer: {status, body} — the stop of a seat on no channel answered so, orders_ack_drop: n — the next n answers lose their
// connection without an answer, orders_ack_delay: {state: ms} — answers of that state are taken
// so much later. The read pages by since and limit (≤200) as the api does: next_since — the
// last seq given.
//
// On the wire an order is {realm:"rN", order_seq}, its seat {realm, standing_seq} with the
// holder's generation (#15404); the state here keeps the ids the probes name (fake-addresses.mjs).
// A stop and an answer carry client_key (#15410): the same key with the same body gives the
// former receipt, with another body — 422; a stale holder_gen — 409, nothing done.
import { clientKey } from "../shared/client-key.ts";
import { positive, PUBLIC } from "./fake-addresses.mjs";

const OPEN = new Set(["issued", "accepted"]);

export const ordersState = () => ({
  list: new Map(),
  seq: 0,
  acks: [],
  reads: 0,
  queries: [],
  ackDrop: 0,
  ackDelay: {},
  human: [],
  keys: new Map(), // client_key → { said, status, body }: the receipts of the answered
  routeMissing: false,
});

/** The channel holding the seat with this id, and the seat's graph in it. */
function seatOf(st, id) {
  for (const [chan, c] of st.channels)
    for (const [realm, p] of c.places) if (p.standing_id === id) return { chan, c, realm };
  return null;
}

const channelSockets = (st, chan) => [...st.ws].filter((s) => !chan || st.wsChans.get(s) === chan);

function endSeat(st, id, wsFrame) {
  const at = seatOf(st, id);
  if (!at) return;
  const socks = channelSockets(st, at.chan);
  // The seat leaves the board as the api's removal ends it.
  const pl = at.c.places.get(at.realm);
  if (pl) {
    st.places.delete(`${pl.karta}:${pl.name}`);
    st.closedPlaces.add(`${pl.karta}:${pl.name}`);
  }
  // The founder (the channel's first seat) ends the channel whole, its seats beside too (#48 in №669).
  if (at.c.places.size === 1 || at.realm === at.c.places.keys().next().value) {
    st.channels.delete(at.chan);
    const why = Buffer.from("revoked:self");
    for (const s of socks) {
      s.write(wsFrame(0x8, Buffer.concat([Buffer.from([4001 >> 8, 4001 & 0xff]), why])));
      setTimeout(() => s.end(), 100).unref();
    }
    return;
  }
  at.c.places.delete(at.realm);
  for (const s of socks) st.push(s, { type: "standing_ended", standing_id: id, by: "self" });
}

export function ordersControl(st, patch) {
  if (Number.isInteger(patch.orders_ack_drop)) st.orders.ackDrop = patch.orders_ack_drop;
  if (patch.orders_ack_delay) st.orders.ackDelay = patch.orders_ack_delay;
  if ("orders_route_missing" in patch) st.orders.routeMissing = !!patch.orders_route_missing;
  if ("orders_stop_answer" in patch) st.orders.stopAnswer = patch.orders_stop_answer;
  if ("orders_on_read" in patch) st.orders.onRead = patch.orders_on_read;
  for (const o of [...(patch.stop_orders ?? []), patch.stop_order]) if (o) putOrder(st, o);
}

/** The order as the api names it: its address, its seat's, the holder it is for. */
export function orderOut(st, o, more = {}) {
  const book = st.addresses;
  const { id: _i, standing_id, realm: _r, unnamed, ...rest } = o;
  const seat = book.seat(standing_id, o.realm);
  return {
    kind: "stop",
    ...rest,
    ...seat,
    holder_gen: genOf(st, o),
    ...(unnamed ? {} : { order_seq: book.order(o.id, seat.realm) }),
    ...more,
  };
}
/** The generation an order is for; one a probe laid into the list itself — the holder's now. */
const genOf = (st, o) => o.holder_gen ?? st.addresses.holder(o.standing_id).gen;

function putOrder(st, asked_) {
  const book = st.addresses;
  // A probe may name the seat as the bridge does: "r5/s812".
  const by = /^(r\d+)\/(s\d+)$/.exec(asked_.standing_id);
  const o = by
    ? { ...asked_, standing_id: book.seatRef(by[1], by[2]) ?? asked_.standing_id }
    : asked_;
  const at = seatOf(st, o.standing_id);
  const place = at?.c.places.get(at.realm);
  const karta = o.karta_seq ?? (Number(place?.karta) || 931);
  const order = {
    id: o.id,
    seq: ++st.orders.seq,
    kind: "stop",
    standing_id: o.standing_id,
    holder_gen: o.holder_gen ?? book.holder(o.standing_id).gen,
    reason_code: o.reason_code ?? "person_request",
    by: o.by ?? "person",
    state: "issued",
    issued_at: new Date().toISOString(),
    karta_seq: karta,
    ...(o.realm ? { realm: o.realm } : {}),
  };
  // The number is given in the order of issue, like seq.
  book.order(order.id, book.seat(order.standing_id, o.realm).realm);
  st.orders.list.set(order.id, order);
  if (o.frame === false) return order;
  // Addressed as the api addresses every frame (to_standing) — to the seat it names; a seat on no
  // channel goes unaddressed to every socket; `to` — the probe's own address.
  const name = place?.name;
  const to =
    o.to ?? (name ? { to_standing: `@tester:${name}`, to_standing_id: o.standing_id } : {});
  const frame = {
    type: "stop",
    order_id: order.id,
    standing_id: order.standing_id,
    holder_gen: order.holder_gen,
    reason_code: order.reason_code,
    by: order.by,
    issued_at: order.issued_at,
    ack_window_seconds: 60,
    ...to,
  };
  for (const s of channelSockets(st, at?.chan)) st.push(s, frame);
  return order;
}

const refusal = (rule, data) => ({ errors: [{ rule, code: rule, ...(data ? { data } : {}) }] });

/** The former receipt of a repeated key, a refusal of a reused or missing one, or null — go on. */
function repeated(st, key, said) {
  if (!/^k_[A-Za-z0-9_-]{21}[AQgw]$/.test(key ?? ""))
    return { status: 400, body: refusal("client_key_required") };
  const before = st.orders.keys.get(key);
  if (!before) return null;
  if (before.said !== said) return { status: 422, body: refusal("idempotency_key_reused") };
  return before;
}

/**
 * The human's stop of a seat (graph @nks/nks-dev, nodes #7518, #5085): POST
 * /api/places/v1/standings/s{standing_seq}/stop puts an order (with its frame), as api 0.122; an older api
 * (/control orders_route_missing: true) answers it 404, and DELETE /api/places/v1/standings/s{standing_seq}
 * revokes the seat. Each request lands in st.orders.human: {method, id, realm, body, bearer}.
 */
async function standingsRoute(st, req, res, p, authed, { json, asked, wsFrame }) {
  const m = /^\/api\/places\/v1\/standings\/([^/]+)(\/stop)?$/.exec(p);
  if (!m || (!m[2] && req.method !== "DELETE")) return false;
  const book = st.addresses;
  const realm = req.headers["x-nks-realm"];
  if (!/^r[1-9]\d*$/.test(realm ?? "") || !/^s[1-9]\d*$/.test(m[1]))
    return (json(res, 400, refusal("standing_address_invalid")), true);
  const id = book.seatRef(realm, m[1]);
  const ask = m[2] ? await asked() : null;
  if (m[2] && !ask) return true;
  const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
  st.orders.human.push({
    method: req.method,
    id,
    realm,
    body: ask,
    bearer,
    // The account's hand goes without X-NKS-Session-Id (#12759); the api's stop trace is not modelled.
    session: req.headers["x-nks-session-id"] ?? null,
  });
  if (!authed) return (json(res, 401, { error: "unauthorized" }), true);
  // orders_stop_answer {status, body}: a seat on no channel is answered so (the orchestrator's probes).
  // Its `delay` (ms): the order is taken at once and answered so much later.
  if (m[2] && st.orders.stopAnswer && !seatOf(st, id)) {
    const { status, body: said, delay } = st.orders.stopAnswer;
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const receipt =
      status >= 200 && status < 300 && id
        ? orderOut(st, {
            id: said?.id ?? "unnamed",
            kind: "stop",
            standing_id: id,
            realm,
            holder_gen: ask.holder_gen,
            reason_code: ask.reason_code,
            state: "issued",
            // An answer the probe laid without an id names no order.
            ...(said && !said.id ? { unnamed: true } : {}),
          })
        : status === 410 && !said?.errors
          ? refusal("standing_ended")
          : (said ?? {});
    return (json(res, status, receipt), true);
  }
  if (!id) return (json(res, 404, refusal("standing_not_found")), true);
  if (!seatOf(st, id)) return (json(res, 410, refusal("standing_ended")), true);
  if (m[2] && req.method === "POST") {
    if (st.orders.routeMissing) return (json(res, 404, { error: "not found" }), true);
    const said = JSON.stringify([realm, m[1], ask]);
    const before = repeated(st, ask.client_key, said);
    if (before) return (json(res, before.status, before.body), true);
    if (!positive(ask.holder_gen) || ask.holder_gen !== book.holder(id).gen)
      return (json(res, 409, refusal("holder_changed")), true);
    const order = putOrder(st, { id: `ord-${st.orders.seq + 1}`, standing_id: id });
    const receipt = orderOut(st, order);
    st.orders.keys.set(ask.client_key, { said, status: 201, body: receipt });
    return (json(res, 201, receipt), true);
  }
  if (!m[2] && req.method === "DELETE") {
    // The api's rule for a revoke (#12941, case №6456 [25]): with the seat's own session (the MCP
    // session its register bound) — by the seat, ended_by self, the ownerless call is due; without
    // it or with another — by the account's person, the stop trace, no call.
    // The seat's session must still hold it: closed (DELETE /mcp) or the seat waiting for its
    // holder (the end notice's holder_gone) — no longer its own hand (LAB 10.12, pi U12946).
    const session = req.headers["x-nks-session-id"] ?? null;
    const own =
      !!session &&
      st.seatSessions?.get(id) === session &&
      !st.dead?.has(session) &&
      !st.holderGone?.has(id);
    st.orders.human.at(-1).ended_by = own ? "self" : "person";
    st.onSeatRevoke?.({ id, ended_by: own ? "self" : "person" });
    endSeat(st, id, wsFrame);
    res.writeHead(204).end();
    return true;
  }
  return false;
}

/** true — the request was an orders route and is answered. */
export async function ordersRoute(st, req, res, p, { json, asked, wsFrame }) {
  const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
  const authed = (!!st.pat && bearer === st.pat) || (!!st.access && bearer === st.access);
  if (p.startsWith("/api/places/v1/standings/"))
    return standingsRoute(st, req, res, p, authed, { json, asked, wsFrame });
  if (!p.startsWith("/api/places/v1/me/orders")) return false;
  if (p === "/api/places/v1/me/orders" && req.method === "GET") {
    st.orders.reads++;
    if (!authed) return (json(res, 401, { error: "unauthorized" }), true);
    const q = new URL(req.url, "http://x").searchParams;
    // orders_on_read {order}: put once, just before the first read of every state is answered —
    // an order issued between a tact's open-orders read and its read of all orders.
    if (st.orders.onRead && q.get("open") !== "true") {
      putOrder(st, st.orders.onRead);
      st.orders.onRead = null;
    }
    const since = Number(q.get("since") || 0);
    const limit = Math.min(Number(q.get("limit") || 50), 200);
    st.orders.queries.push({ since, limit });
    const items = [...st.orders.list.values()]
      .filter((o) => o.seq > since && (q.get("open") !== "true" || OPEN.has(o.state)))
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
    json(res, 200, {
      items: items.map((o) => orderOut(st, o)),
      next_since: items.at(-1)?.seq ?? since,
    });
    return true;
  }
  const m = /^\/api\/places\/v1\/me\/orders\/([^/]+)\/ack$/.exec(p);
  if (!m || req.method !== "POST") return false;
  const realm = req.headers["x-nks-realm"];
  if (!/^r[1-9]\d*$/.test(realm ?? "") || !positive(Number(m[1])))
    return (json(res, 400, refusal("order_address_invalid")), true);
  const ask = await asked();
  if (!ask) return true;
  const id = st.addresses.orderIn(realm, Number(m[1]));
  // In-process probe observer: witness durable state when the ack reaches the API, not later.
  st.orders.onAck?.(id, ask);
  // orders_ack_delay {state: ms}: the answer of that state is taken (and logged) so much later.
  const delay = st.orders.ackDelay[ask.state];
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (st.orders.ackDrop > 0) {
    st.orders.ackDrop--;
    st.orders.acks.push({ id, state: ask.state, dropped: true });
    req.socket.destroy();
    return true;
  }
  if (!authed) return (json(res, 401, { error: "unauthorized" }), true);
  const order = st.orders.list.get(id);
  // sockets — open channel sockets when the answer came: the bridge still held the seat or not.
  st.trail?.push(`ack:${ask.state}`);
  st.orders.acks.push({
    id,
    state: ask.state,
    reason_code: ask.reason_code,
    sockets: st.ws.size,
  });
  if (!order) return (json(res, 404, { error: "not found" }), true);
  const seat = st.addresses.seat(order.standing_id, order.realm);
  // The receipt repeats the order's exact target (#15404): another seat or generation — 409.
  if (ask.standing_seq !== seat.standing_seq || ask.holder_gen !== genOf(st, order))
    return (json(res, 409, refusal("holder_changed")), true);
  const said = JSON.stringify([realm, m[1], ask]);
  const before = repeated(st, ask.client_key, said);
  if (before?.status >= 400) return (json(res, before.status, before.body), true);
  if (!OPEN.has(order.state)) {
    if (ask.state === order.state || ask.state === "accepted")
      return (json(res, 200, orderOut(st, order, { idempotent_noop: true })), true);
    json(res, 409, {
      errors: [
        {
          rule: "order_closed",
          code: "order_closed",
          data: { realm, order_seq: Number(m[1]), state: order.state },
        },
      ],
    });
    return true;
  }
  if (ask.state === "accepted" && order.state === "accepted")
    return (json(res, 200, orderOut(st, order, { idempotent_noop: true })), true);
  order.state = ask.state;
  if (ask.state !== "accepted") endSeat(st, order.standing_id, wsFrame);
  const receipt = orderOut(st, order);
  st.orders.keys.set(ask.client_key, { said, status: 200, body: receipt });
  json(res, 200, receipt);
  return true;
}

/** The agent's bridge answers the order a probe called `id` with `state`, as it closes it. */
export function ackOrder(fake, id, state, pat = "probe-pat") {
  const o = orderOut(fake.state, fake.state.orders.list.get(id));
  return fetch(`${fake.base}/api/places/v1/me/orders/${o.order_seq}/ack`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${pat}`,
      "content-type": "application/json",
      "user-agent": "iskron-bridge/0.0.0",
      "x-nks-realm": o.realm,
      "x-nks-public-addresses": PUBLIC,
    },
    body: JSON.stringify({
      standing_seq: o.standing_seq,
      holder_gen: o.holder_gen,
      client_key: clientKey(),
      state,
    }),
  });
}
