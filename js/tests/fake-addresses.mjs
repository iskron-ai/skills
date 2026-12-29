// The one border between the fake server's inner state and the wire (graph @nks/nks-dev, nodes
// #15404, #15405, #15406, #15412, #15413). Inside, the fake keeps the ids its probes name — a
// seat's uuid, "ch-1", a case's uuid, "ord-1", a frame's "say-…" — and here each of them has one
// stable public number: a seat {realm:"rN", standing_seq}, a channel channel_seq, an order
// order_seq, a case {realm, seq}, a delivery frame_seq and message_seq. Everything the fake says
// leaves through `out`, `frame`, `seats`; everything it hears comes in through `legacyIn`,
// `seatIn`, `roomIn`, `orderIn`. Inner ids never leave: `leaks` names those that would.

import { createHash } from "node:crypto";

export const PUBLIC = "public-addresses-v1";
export const PUBLIC_HEADER = "x-nks-public-addresses";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const isUuid = (v) => typeof v === "string" && new RegExp(`^${UUID.source}$`, "i").test(v);
export const positive = (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const shortRef = (v) => typeof v === "string" && /^r[1-9]\d*$/.test(v);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The former address fields: a body or a frame of the bridge that carries one is refused. */
const LEGACY = new Set([
  "room_id",
  "channel_id",
  "frame_id",
  "message_id",
  "order_id",
  "standing_id",
  "seat_id",
  "to_standing_id",
  "from_standing_id",
  "realm_id",
  "user_id",
  "karta_node_id",
  "client_id",
]);

/** What of the former format this carries: the path of the first such field or value, or null. */
export function legacyIn(v, at = "") {
  if (typeof v === "string") return isUuid(v) ? at || "value" : null;
  if (!v || typeof v !== "object") return null;
  for (const [k, x] of Object.entries(v)) {
    const here = at ? `${at}.${k}` : k;
    if (!Array.isArray(v) && LEGACY.has(k)) return here;
    const deep = legacyIn(x, here);
    if (deep) return deep;
  }
  return null;
}

/** Fields whose object is a seat: its `id` is the seat's. */
const SEATS = new Set([
  "addressee",
  "asker",
  "author",
  "author_standing",
  "from",
  "from_standing",
  "gone_standing",
  "in_reply_to_from",
  "lead",
  "may_object",
  "opened_by_standing",
  "satellite_of",
  "secretary",
  "standing",
  "to",
  "to_standing",
]);
const ROOMS = new Set(["room", "rooms", "parent"]);

/** One numbering: key → number and back; numbers start after `from`. */
const numbering = (from = 0) => {
  const to = new Map();
  const back = new Map();
  let last = from;
  const bind = (key, n) => (to.set(key, n), back.set(n, key), n);
  const next = () => {
    while (back.has(++last)); // a number given by hand (`bind`) is not given again
    return last;
  };
  return {
    of: (key) => to.get(key) ?? bind(key, next()),
    has: (key) => to.has(key),
    key: (n) => back.get(n),
    bind,
  };
};
const scoped = (from) => {
  const by = new Map();
  return (realm) => {
    if (!by.has(realm)) by.set(realm, numbering(from));
    return by.get(realm);
  };
};

// Deliveries, words and events are numbered once for the probe's whole process, not per fake: a
// probe names a frame before and after the send and across two servers by the same word.
const frames = scoped(1000);
const words = scoped(2000);
const events = scoped(50_000);
const orders = scoped(3000);
let unnamed = 0;

/** How the bridge names the delivery a probe called `id`: "r5/c1/f1001" (deliveryKey). */
export const frameKey = (id, { realm = "r5", channel = 1 } = {}) =>
  `${realm}/c${channel}/f${frames(realm).of(String(id))}`;
/** Whether a text names the delivery a probe called `id` — by its address in this graph, any channel. */
export const names = (text, id, realm = "r5") =>
  new RegExp(`${realm}/c\\d+/f${frames(realm).of(String(id))}(?!\\d)`).test(text);
/** The probe's own name of a delivery the bridge names by its address; anything else is itself. */
export const nameOf = (key) => {
  const m = /^(r\d+)\/c\d+\/f(\d+)$/.exec(String(key ?? ""));
  return m ? (frames(m[1]).key(Number(m[2])) ?? key) : key;
};
/** How the bridge names an order a probe called `id`: "r5-o3001" (orderKey). */
export const orderKey = (id, realm = "r5") => `${realm}-o${orders(realm).of(String(id))}`;
/** The number of the word a probe called `id`: what a reply names in in_reply_to. */
export const wordSeq = (id, realm = "r5") => words(realm).of(String(id));
/** The number of the event a probe called `id`; a number is itself. */
export const eventSeq = (id, realm = "r5") => (positive(id) ? id : events(realm).of(String(id)));
/**
 * A probe's mark of .seen as the bridge writes it (shared/seen.ts): a frame's id, or an event
 * `ev:<n>` / `evs:<n>` — events are the graph's, so the mark names it.
 */
export const seenKey = (mark, at = {}) => {
  const ev = /^(evs?):([^|]+)$/.exec(mark);
  return ev
    ? `${ev[1]}:${at.realm ?? "r5"}|${eventSeq(Number(ev[2]) || ev[2])}`
    : frameKey(mark, at);
};

/** A launch as its environment and first line name it (#15405): the pair in its graph. */
export const launchEnv = (pair, realm = "r5") => JSON.stringify({ realm, spawned_for: pair });

/** A register that names the seat and leaves the launch's pair out: its receipt is not confirmed. */
export const noPairEcho = (a, seat_id) => ({
  action: "register",
  seats: [{ seat_id, standing: `@tester:${a.name}`, karta_seq: Number(a.karta) || undefined }],
});

/** `slug` — the fake's own resolver of a graph's name to @owner/slug (fake-nks.mjs). */
export function createAddresses(st, slug) {
  const realms = numbering(9000);
  const channels = numbering();
  const seatNumbers = scoped();
  const lives = scoped();
  const rooms = numbering(700);
  const roles = numbering(5000);
  const users = numbering(40);
  const homes = new Map(); // seat id → its graph rN
  const aliases = new Map(); // an id a fixture gives a seat → the seat's own id
  const cut = new Map(); // "rN|frame_seq" → the frame as sent, for the full read of a cut one

  const realm = (name) => {
    const canon = slug(name);
    const known = st.realms.find((r) => r.canon === canon)?.short;
    return known ?? (shortRef(canon) ? canon : `r${realms.of(canon)}`);
  };
  const canon = (short) =>
    st.realms.find((r) => r.short === short)?.canon ??
    (shortRef(short) ? realms.key(Number(short.slice(1))) : undefined) ??
    short;

  const placeOf = (id) => {
    for (const [chan, c] of st.channels)
      for (const [r, p] of c.places) if (p.standing_id === id) return { chan, realm: r, p };
    return null;
  };
  const own = (id) => aliases.get(id) ?? id;
  /** A seat's address; `hint` — the graph of the place it is named in, when it stands nowhere. */
  const seat = (raw, hint) => {
    const id = own(raw);
    const said = /^(r[1-9]\d*)\/s([1-9]\d*)$/.exec(String(id)); // a probe names the seat by its address
    if (said) {
      const n = Number(said[2]);
      // …and is found by it again, unless a seat of the fake's own carries the number.
      if (!seatNumbers(said[1]).key(n)) seatNumbers(said[1]).bind(id, n);
      return { realm: said[1], standing_seq: n };
    }
    if (!homes.has(id)) homes.set(id, realm(placeOf(id)?.realm ?? hint ?? "r5"));
    const r = homes.get(id);
    return { realm: r, standing_seq: seatNumbers(r).of(id) };
  };
  const seatIn = (r, n) => (positive(n) ? seatNumbers(realm(r)).key(n) : undefined);
  /** The holder of a seat: its generation and the harness session that took it (#15447). */
  const holders = (st.holders ??= new Map());
  const holder = (raw) => {
    const id = own(raw);
    if (!holders.has(id)) holders.set(id, { gen: 1, session: null, spawned_for: null });
    return holders.get(id);
  };

  const room = (id, seq) => {
    if (rooms.has(String(id))) return rooms.of(String(id));
    const n = positive(seq) ? seq : positive(Number(id)) ? Number(id) : null;
    return n ? rooms.bind(String(id), n) : rooms.of(String(id));
  };
  /** The key the probe laid the case under; a case not named on the wire yet gets its number. */
  const roomIn = (n) => {
    for (const id of Object.keys(st.caseRooms ?? {})) room(id);
    return rooms.key(n) ?? String(n);
  };
  const role = (id, seq) => {
    const n = /(?:^|\D)(\d+)$/.exec(String(id))?.[1];
    if (roles.has(id)) return roles.of(id);
    if (positive(seq)) return roles.bind(id, seq);
    return n && !isUuid(id) ? Number(n) : roles.of(id);
  };
  const user = (id) => (positive(Number(id)) ? Number(id) : users.of(String(id).toLowerCase()));

  /** An address string of a line's key: `invite:<id>`, `member:<id>`, `link:<case>`; the line's
   * fields say what an invite calls — a seat, else a role. */
  const keyOut = (key, r, fields) => {
    const m = /^(invite|member|objection|link):(.+)$/.exec(key);
    if (!m) return key;
    const [, kind, id] = m;
    if (/^r\d+[/#]|^\d+$/.test(id)) return key; // public already
    if (kind === "link") return `link:${room(id, fields?.room?.seq)}`;
    if (kind === "invite" && !fields?.standing && fields?.karta)
      return `${kind}:${r}#${role(fields.karta.id ?? id, fields.karta.seq)}`;
    const a = seat(id, r);
    return `${kind}:${a.realm}/s${a.standing_seq}`;
  };

  /** A value of the inner state as the wire carries it; `r` — the graph it is named in. */
  function out(v, r, key = "", idWins = false) {
    if (Array.isArray(v)) return v.map((x) => out(x, r, key, idWins));
    if (!isObj(v)) return v;
    const o = {};
    const here = v.realm !== undefined && v.realm !== null ? realm(v.realm) : r;
    const seatHere = SEATS.has(key) && !("node" in v);
    for (const [k, x] of Object.entries(v)) {
      const pair = /^(?:(to|from|author|opened_by)_)?standing_id$/.exec(k);
      if (pair) {
        if (!pair[1]) Object.assign(o, x ? seat(x, here) : { standing_seq: null });
        else o[`${pair[1]}_standing`] = x ? seat(x, here) : null;
      } else if (k === "seat_id") Object.assign(o, seat(x, here));
      else if (k === "channel_id") o.channel_seq = channels.of(x);
      else if (k === "room_id") o.room_seq = x == null ? null : room(x);
      else if (k === "order_id") o.order_seq = orders(here).of(x);
      else if (k === "user_id") o.user_seq = user(x);
      else if (k === "author_user_id") o.author_user_seq = x == null ? null : user(x);
      else if (/^(?:(?:to|author)_)?karta_node_id$/.test(k))
        o[k.replace("node_id", "seq")] = x == null ? null : role(x);
      else if (k === "realm" && typeof x === "string") o.realm = realm(x);
      else if (k === "user" && key === "by") o.user_seq = user(x);
      else if (k === "by_user" && isUuid(x)) o.by_user = String(user(x));
      else if (k === "number" && ROOMS.has(key)) o.seq = x;
      else if (k === "id") {
        if (ROOMS.has(key)) Object.assign(o, { realm: here, seq: room(x, v.seq ?? v.number) });
        else if (key === "karta") {
          const n = role(x, idWins ? undefined : v.seq);
          if (v.seq === undefined || idWins) o.seq = n;
        } else if (key === "person") o.user_seq = user(x);
        else if (key === "by" || seatHere || "standing" in v)
          Object.assign(o, x == null ? {} : seat(x, here));
        else if (typeof x === "number") o.id = x;
        else if (!isUuid(x)) o.id = x;
      } else if (k === "spawned_for" && isObj(x))
        o.spawned_for = {
          ...x,
          ...(typeof x.room === "string" ? { room: room(x.room) } : {}),
        };
      else if (k === "key" && typeof x === "string") o.key = keyOut(x, here, v.fields);
      else if (k === "seq" && idWins && key === "karta" && v.id !== undefined) continue;
      else if (
        ["secretary", "satellite_of", "gone_standing", "opened_by_standing"].includes(k) &&
        typeof x === "string" &&
        !x.includes(":")
      )
        o[k] = seat(x, here);
      else if (k === "room" && typeof x === "string") o.room = { realm: here, seq: room(x) };
      else o[k] = out(x, here, k, idWins);
    }
    return o;
  }

  /** The seat a frame is for: the one its id or name says, else the channel's own. */
  function addressee(f, chan) {
    if (isObj(f.to) && "standing_seq" in f.to) return null; // the probe addressed it itself
    const places = [...(st.channels.get(chan)?.places ?? [])];
    const name = typeof f.to_standing === "string" ? f.to_standing.replace(/^.*:/, "") : null;
    const inRealm = (r) => f.realm == null || realm(f.realm) === realm(r);
    const id = f.to_standing_id ? own(f.to_standing_id) : null;
    const byId = id ? places.find(([, p]) => p.standing_id === id) : undefined;
    const byName = name
      ? (places.find(([r, p]) => p.name === name && inRealm(r)) ??
        places.find(([, p]) => p.name === name))
      : undefined;
    const hit =
      byId ?? byName ?? (id || name ? undefined : (places.find(([r]) => inRealm(r)) ?? places[0]));
    if (!hit) return seat(id ?? name ?? "nobody", f.realm);
    if (id && !byId) aliases.set(f.to_standing_id, hit[1].standing_id);
    return seat(hit[1].standing_id, hit[0]);
  }

  /**
   * A fixture's frame (room-frames.mjs) is written for the first seat of its graph; the seat it
   * names stands here under another number — the frame names that one everywhere instead.
   */
  function readdressed(f, chan) {
    if (!isObj(f.to) || !positive(f.to.standing_seq)) return f;
    const places = [...(st.channels.get(chan)?.places ?? [])].map(([r, p]) => ({
      name: p.name,
      ...seat(p.standing_id, r),
    }));
    const { realm: r, standing_seq: n } = f.to;
    const name = typeof f.to_standing === "string" ? f.to_standing.replace(/^.*:/, "") : null;
    const is = (p) => p.realm === r && p.standing_seq === n;
    if (!places.length || places.some((p) => is(p) && (!name || p.name === name))) return f;
    const at = places.find((p) => p.name === name) ?? (name ? null : places[0]);
    if (!at) return f;
    const swap = (v) =>
      Array.isArray(v)
        ? v.map(swap)
        : typeof v === "string"
          ? v.replace(`${r}/s${n}`, `${at.realm}/s${at.standing_seq}`)
          : !isObj(v)
            ? v
            : Object.fromEntries(
                Object.entries(v).map(([k, x]) => [
                  k,
                  k === "standing_seq" && is(v)
                    ? at.standing_seq
                    : k === "realm" && x === r
                      ? at.realm
                      : swap(x),
                ]),
              );
    return swap(f);
  }

  /** A case, an ask or any other word on the channel. */
  function message(given, chan) {
    const f = readdressed(given, chan);
    const to = addressee(f, chan) ?? { realm: f.to.realm, standing_seq: f.to.standing_seq };
    const r = to.realm;
    const { id: named, to_standing_id: _to, realm: _r, room: at, provenance, body, ...rest } = f;
    // A word the probe did not name is still one delivery with a number of its own.
    const id = named ?? (f.frame_seq === undefined ? `unnamed-${++unnamed}` : undefined);
    const o = out(rest, r);
    const entry = f.entry_id ?? f.line?.entry_id;
    const said = isObj(provenance)
      ? {
          ...out(
            Object.fromEntries(
              Object.entries(provenance).filter(
                ([k]) => !["from_standing_id", "user_id", "in_reply_to"].includes(k),
              ),
            ),
            r,
          ),
          ...(provenance.in_reply_to == null
            ? {}
            : {
                in_reply_to: positive(provenance.in_reply_to)
                  ? provenance.in_reply_to
                  : words(r).of(provenance.in_reply_to),
              }),
        }
      : provenance;
    const graph = provenance?.via === "graph" && isObj(body);
    const event = (v) => (v == null ? v : eventSeq(v, r));
    const wire = {
      ...o,
      realm: r,
      to,
      ...(id === undefined
        ? {}
        : { frame_seq: frames(r).of(String(id)), message_seq: words(r).of(String(id)) }),
      ...(at === undefined
        ? {}
        : {
            room: {
              // The case names its own graph (#15406); an unnamed one is the seat's.
              ...out(typeof at === "string" ? { id: at } : at, r, "room"),
              realm: at?.realm == null ? r : realm(at.realm),
              ...(entry === undefined ? {} : { entry_id: entry }),
            },
          }),
      ...("event_id" in rest ? { event_id: event(rest.event_id) } : {}),
      ...(provenance === undefined ? {} : { provenance: said }),
      ...(body === undefined
        ? {}
        : {
            body: graph && "event_id" in body ? { ...body, event_id: event(body.event_id) } : body,
          }),
    };
    if (wire.frame_seq) cut.set(`${r}|${wire.frame_seq}`, { wire, id });
    return wire;
  }

  /**
   * A frame of the server on the channel `chan`, as the wire carries it; `label` — the
   * dispatcher's own fields (sub, seq). A raw text that is no JSON object goes as it is.
   */
  function frame(raw, chan, label = {}) {
    let f = raw;
    if (typeof raw === "string") {
      try {
        f = JSON.parse(raw);
      } catch {
        return raw;
      }
    }
    if (!isObj(f)) return raw;
    const { channel_id: named, ...rest } = f;
    const at = named ?? chan;
    const channel_seq = f.channel_seq ?? (at === undefined ? undefined : channels.of(at));
    const head = { ...(channel_seq === undefined ? {} : { channel_seq }), ...label };
    if (f.type === "message") return JSON.stringify({ ...message(rest, at), ...head });
    // A hello a probe sends by hand (a waiting queue named anew) is still a whole hello.
    if (f.type === "hello" && !f.standings && at !== undefined)
      return JSON.stringify({ ...rest, public_addresses: PUBLIC, standings: rows(at), ...head });
    const seatId = f.standing_id ? own(f.standing_id) : null;
    if (f.type === "hello" || (!seatId && f.order_id === undefined))
      return JSON.stringify({ ...out(rest, undefined), ...head });
    const { standing_id: _s, order_id, ref, to_standing_id, ...more } = rest;
    const a = seat(seatId ?? to_standing_id, f.realm);
    return JSON.stringify({
      ...out(more, a.realm),
      ...a,
      holder_gen: f.holder_gen ?? holder(seatId ?? to_standing_id).gen,
      ...(order_id === undefined ? {} : { order_seq: orders(a.realm).of(order_id) }),
      ...(to_standing_id ? { to: seat(to_standing_id, a.realm) } : {}),
      ...(ref === undefined
        ? {}
        : f.type === "life_check"
          ? { life_seq: lives(a.realm).of(ref) }
          : { ref }),
      ...head,
    });
  }

  /** One seat of a channel as hello, register and connect name it. */
  const row = (chan, r, p, more = {}) => {
    const h = holder(p.standing_id);
    return {
      ...seat(p.standing_id, r),
      channel_seq: channels.of(chan),
      holder_gen: h.gen,
      ...(h.spawned_for ? { spawned_for: h.spawned_for } : {}),
      ...more,
    };
  };
  /** hello's standings: every seat of the channel (#5838, #5084); `bare` — a server naming no number. */
  function rows(chan, bare = false) {
    return [...(st.channels.get(chan)?.places ?? [])].map(([r, p]) => {
      const { standing_seq, ...rest } = row(chan, r, p);
      return {
        karta_seq: Number(p.karta),
        pending: 0,
        standing: st.seatHandle === "" ? p.name : `${st.seatHandle ?? "@tester"}:${p.name}`,
        ...rest,
        ...(bare ? {} : { standing_seq }),
      };
    });
  }
  /**
   * structuredContent of a channel answer: its seats by their public addresses. `said` — the
   * probe wrote the answer itself: a call it leaves out stays out.
   */
  const fields = (whole, r, said = false) => {
    if (!isObj(whole) || !Array.isArray(whole.seats)) return out(whole, realm(r ?? "r5"));
    const seats = whole.seats.map((s) => {
      if (!isObj(s)) return s;
      const id = s.seat_id ? own(s.seat_id) : null;
      const at = id ? placeOf(id) : null;
      const { seat_id: _i, channel_id: _c, ...rest } = s;
      const own_ =
        whole.action === "list" || !id
          ? id && seat(id, r)
          : at
            ? row(at.chan, at.realm, at.p)
            : { ...seat(id, r), channel_seq: channels.of(`of-${id}`), holder_gen: holder(id).gen };
      if (said) delete own_?.spawned_for;
      return {
        ...out(rest, realm(r ?? "r5")),
        ...own_,
        ...("spawned_for" in s ? out({ spawned_for: s.spawned_for }) : {}),
      };
    });
    return { ...whole, seats };
  };

  /** The bridge's frame with the names the fake's state and its probes use. */
  const heard = (f) => {
    if (!isObj(f)) return f;
    const { realm: r, standing_seq, channel_seq, life_seq, ...rest } = f;
    return {
      ...rest,
      ...(positive(channel_seq) ? { channel_id: channels.key(channel_seq) } : {}),
      ...(positive(standing_seq)
        ? { standing_id: seatIn(r, standing_seq) }
        : r === undefined
          ? {}
          : { realm: r }),
      ...(positive(life_seq) ? { ref: lives(realm(r)).key(life_seq) } : {}),
      ...(Array.isArray(f.entries) ? { entries: f.entries.map(heard) } : {}),
    };
  };

  return {
    realm,
    canon,
    seat,
    seatIn,
    /** The seat id behind a tool's `standing` or a path's segment: "s3" in a named graph. */
    seatRef: (r, ref) => {
      const m = /^s([1-9]\d*)$/.exec(String(ref ?? ""));
      return m ? (seatIn(r, Number(m[1])) ?? null) : undefined;
    },
    /** How the bridge holds a seat: "r5/s3" (shared/public-address.ts seatKey). */
    seatKey: (id, hint) => {
      const a = seat(id, hint);
      return `${a.realm}/s${a.standing_seq}`;
    },
    /** How the bridge keeps an order: "r5-o3001" (shared/public-address.ts orderKey). */
    orderKey: (id, r = "r5") => orderKey(id, realm(r)),
    order: (id, r) => orders(realm(r)).of(id),
    orderIn: (r, n) => orders(realm(r)).key(n),
    channel: (id) => channels.of(id),
    holder,
    row,
    rows,
    room,
    roomIn,
    role,
    user,
    out,
    frame,
    fields,
    heard,
    /** The whole frame behind a cut one, by its public number: {wire, id}. */
    sent: (r, n) => cut.get(`${r}|${n}`),
    /** Inner ids of seats in an outgoing text — a defect of this border, never of the bridge. */
    leaks: (text) => [...homes.keys()].filter((id) => isUuid(id) && text.includes(id)),
  };
}

/**
 * The agreement on the subscribe, before any data (graph @nks/nks-dev, nodes #15413, #15447):
 * the version, then the return from disk. `resume` is checked against the seats as they are —
 * their numbers, the holder's generation, the call they were raised for; another session raises
 * the generation once and the receipt names it; the same key with the same body gives the same
 * receipt; anything else is refused and changes nothing. → { refuse } or { hello }.
 */
export function admit(st, chan, msg) {
  const book = st.addresses;
  if (msg?.type !== "subscribe" || msg.public_addresses !== PUBLIC)
    return { refuse: "public_addresses_required" };
  if (legacyIn({ ...msg, session_id: undefined, secret: undefined }))
    return { refuse: "public_addresses_required" };
  const session = msg.session_id ?? null;
  if (session !== null && (typeof session !== "string" || !session || session.length > 128))
    return { refuse: "session_id_invalid" };
  const places = [...(st.channels.get(chan)?.places ?? [])];
  const live = places.map(([r, p]) => ({ r, p, h: book.holder(p.standing_id) }));
  let resume;
  if (msg.resume !== undefined) {
    const got = returned(st, chan, live, session, msg.resume);
    if (got.refuse) return got;
    resume = got.receipt;
  } else
    for (const { h } of live) {
      // A plain subscribe of another session takes the seats over: a new generation.
      if (h.session !== null && h.session !== session) h.gen++;
      h.session = session;
    }
  if (session) st.channelHarness.set(chan, session);
  else st.channelHarness.delete(chan);
  return {
    hello: {
      public_addresses: PUBLIC,
      channel_seq: book.channel(chan),
      ...(resume ? { resume } : {}),
    },
  };
}

function returned(st, chan, live, session, resume) {
  const book = st.addresses;
  if (!/^k_[A-Za-z0-9_-]{21}[AQgw]$/.test(resume?.client_key ?? ""))
    return { refuse: "client_key_required" };
  const FIELDS = "channel_seq,holder_gen,realm,spawned_for,standing_seq";
  const asked = resume.previous;
  if (
    !Array.isArray(asked) ||
    !asked.length ||
    asked.some((p) => !isObj(p) || Object.keys(p).sort().join() !== FIELDS)
  )
    return { refuse: "resume_invalid" };
  const said = JSON.stringify(asked);
  const now = live.map(({ r, p, h }) => ({ ...book.row(chan, r, p), spawned_for: h.spawned_for }));
  const of = (x) => `${x.realm}/s${x.standing_seq}`;
  if (new Set(asked.map(of)).size !== asked.length) return { refuse: "resume_invalid" };
  const same = (rows, gen) =>
    rows.length === now.length &&
    rows.every((p) => {
      const n = now.find((x) => of(x) === of(p));
      return (
        n &&
        n.channel_seq === p.channel_seq &&
        n.holder_gen === p[gen] &&
        JSON.stringify(n.spawned_for) === JSON.stringify(p.spawned_for)
      );
    });
  const receipts = (st.resumes ??= new Map());
  const before = receipts.get(resume.client_key);
  if (before) {
    if (before.said !== said || before.session !== session)
      return { refuse: "idempotency_key_reused" };
    if (!same(before.standings, "holder_gen")) return { refuse: "holder_changed" };
    return { receipt: { ...before.receipt, replayed: true } };
  }
  if (!same(asked, "holder_gen")) return { refuse: "holder_changed" };
  const standings = live.map(({ r, p, h }) => {
    const previous_holder_gen = h.gen;
    if (session === null || h.session !== session) h.gen++;
    h.session = session;
    const { standing_seq, realm, channel_seq, holder_gen } = book.row(chan, r, p);
    return {
      realm,
      standing_seq,
      channel_seq,
      previous_holder_gen,
      holder_gen,
      spawned_for: h.spawned_for,
    };
  });
  const receipt = { client_key: resume.client_key, replayed: false, standings };
  receipts.set(resume.client_key, { said, session, standings, receipt });
  return { receipt };
}

/** The server session a probe calls `name`, in the one form the bridge takes (transport-headers.ts):
 * sess_ + base64url of 32 bytes; the same name is the same session. */
export const sessionId = (name) =>
  `sess_${createHash("sha256").update(String(name)).digest("base64url")}`;

/** The version door of a probe's own small server, before any session (graph @nks/nks-dev, node
 * #15413): true — the request asked the version and is answered with the agreed format. */
export function versionDoor(req, res) {
  if (!/\/version(?:\?|$)/.test(req.url)) return false;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ version: "fake-9", public_addresses: PUBLIC }));
  return true;
}
