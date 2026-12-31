// The person's moves of the live bridge run, straight at the api (graph @nks/nks-dev, node #7636):
// the MCP drops its as_person, the api keeps it. Taking one seat off — DELETE
// /places/v1/standings/sN (node #5085): the channel and its other seats live on; the founding seat
// with neighbours is refused 409 founding_seat_ends_with_channel, and the driver sees it — the
// whole channel (#2281) would take the seats beside with it. A word to a seat without a seat of
// one's own — POST /places/v1/channels/send with as_person: true. Who the person is: --person — a
// test identity the LOCAL api trusts by X-Forwarded-User; without it — the run's own credential, a
// PAT is its person.
//
// Addresses are public (node #15405): a graph rides X-NKS-Realm as rN, resolved here from the
// @owner/slug the drivers are given; a seat is the sN its board line prints; a POST carries an
// Idempotency-Key. The board's, the order's and the api's forms are read here only — the drivers
// share these readers.
//
// Answers in the MCP call's shape the drivers check: { error, text }.
import { randomBytes } from "node:crypto";

/** The seat's full address `@handle:name` from the board's text: the api names a seat in full. */
export function seatAddress(boardText, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return boardText.match(new RegExp(`@[^\\s:]+:${esc}(?=[\\s—]|$)`, "m"))?.[0] ?? name;
}

/** The seat's number `sN` from the `id sN` line under its head line on the board; null — none. */
export function seatNumber(boardText, name) {
  const lines = boardText.split("\n");
  const head = lines.findIndex((l) => l.includes(`:${name} —`));
  if (head === -1) return null;
  for (const l of lines.slice(head + 1, head + 8)) {
    if (/ · @[\w.-]+:\S+ —/.test(l)) return null; // the next seat's head line
    const id = l.match(/^\s+id (s[1-9]\d*)\s*$/)?.[1];
    if (id) return id;
  }
  return null;
}

/** An order's address `rN-oM` as the bridge writes it in its journal and log; "" — not an order. */
export const orderAddress = (o) =>
  /^r[1-9]\d*$/.test(o?.realm ?? "") && Number.isSafeInteger(o?.order_seq) && o.order_seq > 0 ? `${o.realm}-o${o.order_seq}` : "";

/** The api as one account: `person` — a trusted test identity, else the bearer of the token. */
export function apiAs({ api, person, token }) {
  const base = api.replace(/\/$/, "");
  const realms = new Map();
  async function raw(method, path, { realm, body } = {}) {
    const h = { "Content-Type": "application/json", "X-NKS-Public-Addresses": "public-addresses-v1" };
    if (person) Object.assign(h, { "X-Forwarded-User": person, "X-Forwarded-User-Pref-Username": person });
    else h.Authorization = `Bearer ${token}`;
    if (realm) h["X-NKS-Realm"] = await realmNumber(realm);
    if (method === "POST") h["Idempotency-Key"] = `k_${randomBytes(16).toString("base64url")}`;
    const r = await fetch(base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let j = null;
    try {
      j = JSON.parse(text);
    } catch {}
    return { status: r.status, ok: r.ok, body: j, text };
  }
  /** The graph's public address rN by its @owner/slug; rN goes as is. */
  async function realmNumber(ref) {
    if (/^r[1-9]\d*$/.test(ref)) return ref;
    let cursor = null;
    while (!realms.has(ref)) {
      const p = await raw("GET", `/graph/v1/realms?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (!p.ok) throw new Error(`the graph list → ${p.status} ${p.text.slice(0, 200)}`);
      for (const x of p.body?.items ?? []) if (/^r[1-9]\d*$/.test(x.realm ?? "")) realms.set(x.reference, x.realm);
      cursor = p.body?.next_cursor ?? null;
      if (!cursor) break;
    }
    if (!realms.has(ref)) throw new Error(`the graph ${ref} is not in the account's list`);
    return realms.get(ref);
  }
  return { raw, realmNumber };
}

/** The account's active seat as GET /places/v1/me/channels gives it, by its sN; null — none. */
export async function mySeat(account, realm, seat) {
  const r = await account.realmNumber(realm);
  const list = await account.raw("GET", "/places/v1/me/channels", { realm });
  if (!list.ok) throw new Error(`GET /places/v1/me/channels → ${list.status} ${list.text.slice(0, 200)}`);
  return (list.body?.items ?? []).find((x) => x.realm === r && `s${x.standing_seq}` === seat) ?? null;
}

export function personApi({ api, person, token }) {
  if (!api) throw new Error("the person's moves need --api: the MCP no longer acts as the person");
  const account = apiAs({ api, person, token });
  async function call(method, path, realm, body) {
    const r = await account.raw(method, path, { realm, body });
    return { error: !r.ok, text: `${method} ${path} → ${r.status}${r.text ? ` ${r.text.slice(0, 300)}` : ""}` };
  }
  return {
    revoke: (realm, seat) => call("DELETE", `/places/v1/standings/${seat}`, realm),
    send: (realm, karta, standing, text) =>
      call("POST", "/places/v1/channels/send", realm, { karta: String(karta).replace(/^#/, ""), standing, text, as_person: true }),
    /** The owner's stop order on a seat under the holder it has now: { status, body, order }. */
    async stop(realm, seat, holderGen) {
      const r = await account.raw("POST", `/places/v1/standings/${seat}/stop`, { realm, body: { reason_code: "person_request", holder_gen: holderGen } });
      return { status: r.status, body: r.body, order: orderAddress(r.body) };
    },
  };
}
