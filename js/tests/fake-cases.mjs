// The case doors a probe's own stand-in api serves on public addresses (graph @nks/nks-dev, nodes
// #15404, #15405, #15412): one border with the fake NKS (fake-addresses.mjs). The probe keeps its
// entries by the inner names — author_standing_id, to_karta_node_id — and names a seat "r1/s801",
// a role "r1#931"; the page carries {realm, standing_seq} and karta_seq. A request without the
// case's graph in X-NKS-Realm, or naming the case by anything but its number, is refused.
import { createAddresses } from "./fake-addresses.mjs";

const book = createAddresses({ realms: [], channels: new Map() }, (name) => name);
/** A value of the inner names as the wire carries it. */
export const wire = (v, realm = "r1") => book.out(v, realm, "", true);
/** A seat's address: "r1/s801" → {realm, standing_seq}. */
export const seatOf = (key) => book.seat(key);

/** What a request asks of the case doors; null — not a public case address: answer it 400. */
export function caseAsked(req) {
  const url = new URL(req.url, "http://x");
  const m = /\/cases\/v1\/rooms\/([1-9]\d*)(\/history)?$/.exec(url.pathname);
  const realm = req.headers["x-nks-realm"];
  if (!m || !/^r[1-9]\d*$/.test(realm ?? "")) return null;
  return {
    realm,
    seq: Number(m[1]),
    history: !!m[2],
    since: Number(url.searchParams.get("since")) || 0,
  };
}
export const caseStatus = ({ realm, seq }, status = "open") => ({ realm, seq, status });
/** One page of a case's journal from `since`. */
export function casePage(entries, { realm = "r1", seq = 42, since = 0 } = {}) {
  const items = entries.filter((e) => e.id > since);
  return {
    realm,
    room_seq: seq,
    items: wire(items, realm),
    cursor: items.at(-1)?.id ?? since,
    numbering: "case",
  };
}
/** A stop order as the api answers it: laid for the seat and the holder asked. */
export const stopOrder = (seat, body, order_seq = 1) => ({
  ...seatOf(seat),
  order_seq,
  holder_gen: body.holder_gen,
  kind: "stop",
  state: "issued",
  reason_code: body.reason_code,
});
/** An order of the account's list, named as the bridge keeps it ("r1-o17"), as the api rows it. */
export const orderRow = ({ id, standing_id, ...rest }) => ({
  kind: "stop",
  holder_gen: 1,
  karta_seq: 931,
  ...rest,
  ...seatOf(standing_id),
  order_seq: Number(/-o(\d+)$/.exec(id)[1]),
});
/** The graph list the bridge reads names by: {5: "@probe/own"} (#15492). */
export const realmList = (graphs) => ({
  items: Object.entries(graphs).map(([short_id, name]) => {
    const [owner_handle, slug] = name.slice(1).split("/");
    return { short_id: Number(short_id), owner_handle, slug };
  }),
});
