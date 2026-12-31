// Фейк диспетчера каналов платформы — GET …/channel/mux по договору стыка (граф
// @nks/nks-dev, #8620, #8616): subscribe{public_addresses, secret, ref} → hello{ref,
// channel_seq, sub, …}; кадры сервера с номером канала, sub и seq; ack{channel_seq, sub, seq};
// пачка такта tick{entries}; sub — растущий номер подписки внутри канала (#15406).
// Здесь каналы и места названы прежними именами фейка; номера ставит граница
// (fake-addresses.mjs) на выходе `send` и на входе `onFrame`; кадр прежнего формата — отказ;
// unsubscribe → channel_closed{…, 1000, unsubscribed}; отказ подписки — error{ref, code}.
// Садится на сервер fake-nks.mjs: секрет — адрес сокета из connect, канал и места — его.
// mode "old" — сервер без диспетчера: апгрейд по адресу диспетчера отвечает 404;
// mode "down" — диспетчер есть, но лежит: 503; "downOnce" — один 503, затем mux;
// mode "cut" — обрыв до всякого ответа;
// "cutGet404"/"cutGet405" — апгрейд рвётся, а простой GET отвечает 404/405; "old405" — апгрейд 405.
// Тот же адрес простым GET без апгрейда: 404 без диспетчера, 426 с ним, 503 лежащий.
// Адрес — только новый, /api/places/v1/channel/mux (таблица адресов #12640).
import { createHash, randomUUID } from "node:crypto";

import { admit, legacyIn } from "./fake-addresses.mjs";
import { noteAsk } from "./fake-asks.mjs";
import { clientFrames, wsFrame } from "./fake-nks.mjs";

const ACCEPT = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
/** The dispatcher's address beside the channel. */
export const MUX_PATH = "/api/places/v1/channel/mux";
const REFUSED = { old: 404, down: 503, downOnce: 503, old405: 405 };
const PLAIN = {
  old: 404,
  down: 503,
  downOnce: 503,
  mux: 426,
  cutGet404: 404,
  cutGet405: 405,
  old405: 405,
};
/** Апгрейд рвётся до ответа. */
const CUT = new Set(["cut", "cutGet404", "cutGet405"]);
/** Предел объекта usage в записи такта, байт (#8620 v19). */
const USAGE_MAX = 2048;
/** Предел строки занятости, знаков: длиннее — кадр status_trimmed держателю (#2287). */
const STATUS_MAX = 64;

export function attachMux(fake, opts = {}) {
  const st = fake.state;
  const mux = {
    mode: opts.mode ?? "mux",
    credit: opts.credit ?? 32,
    pingS: opts.pingS ?? 30,
    attempts: [], // { at, path, answered } — каждый апгрейд по адресу диспетчера
    plain: [], // { at, answered } — простые GET по адресу диспетчера (answered null — обрыв)
    conns: [], // { id, socket, subs: Map(channel_id → подписка), frames: [], closed }
    refuse: new Map(), // секрет → код отказа подписки (secret_invalid, secret_dead…)
    refuseWhen: null, // (секрет) → код отказа или null — для секретов, ещё не выданных
    holdAcks: false, // квитанции пишутся, но не метят доставленным (потеря ack)
    stalled: new Map(), // channel_id → [{ conn, frame }] — квитанции, придержанные до unstall
    ignoredAcks: [], // ack с чужим sub — сервер их игнорирует
    queues: new Map(), // channel_id → [{ id, frame }] — недоставленное (до ack)
    peak: new Map(), // channel_id → наибольшее число кадров без ack в подписке
    oldClosed: [], // каналы, чей старый сокет закрыт 4000 подпиской
    superseded: [], // { channel_id, from } — подписка вытеснена другим соединением
    ticks: [], // { at, conn, entries }
    usage: new Map(), // standing_id → расход места из последнего tick
    refusedRows: [], // записи такта, отказанные строкой ({…запись, code})
    refuseMark: false, // true: строка такта с person_said_at отказана person_said_at_in_future; строка — этим кодом (person_said_at_invalid, not_stored — api 0.218.1)
    pulses: new Map(), // channel_id → последний пульс канала
    trimmed: [], // { channel_id, doing } — строки занятости длиннее предела, ответ status_trimmed
    closeNext: new Map(), // секрет → сколько подписок ответить channel_closed 1000 вместо hello
    noIds: opts.noIds ?? false, // hello называет места без standing_id
    helloLagMs: 0, // подписка разбирается с задержкой: hello приходит позже на столько мс
    lastSub: new Map(), // channel_id → последний выданный номер подписки: не переиспользуется
  };
  const book = st.addresses;
  // destroy() кончает сокет сразу, событие close — следующим тиком: обрыв виден без него.
  const live = () => mux.conns.filter((c) => !c.closed && !c.socket.destroyed);
  /** Кадр соединению: канал — номером; подписка — та, что держит канал здесь, если не названа. */
  const send = (conn, obj) => {
    if (conn.closed) return false;
    // Проверка жизни отпущенного канала называет последнюю его подписку (#15406).
    const past = obj.type === "life_check" ? mux.lastSub.get(obj.channel_id) : undefined;
    const sub = conn.subs.get(obj.channel_id)?.sub ?? past;
    const label = obj.sub === undefined && sub !== undefined ? { sub } : {};
    return conn.socket.write(wsFrame(0x1, book.frame(obj, undefined, label)));
  };
  const holderOf = (chan) => live().find((c) => c.subs.has(chan));
  /** Кадр соединению, держащему канал, — как его послал бы сервер (запоздалый отказ и т. п.). */
  mux.inject = (chan, frame) => {
    const conn = holderOf(chan);
    if (!conn) return;
    // Слово — строка очереди: свой seq у каждой отдачи, и у повтора того же кадра.
    if (frame.type === "message" && frame.seq === undefined) return enqueue(chan, frame);
    send(conn, { ...frame, channel_id: chan });
  };
  let lines = 0;
  const enqueue = (chan, frame) => {
    const line = `${frame.id ?? "line"}#${++lines}`;
    mux.queues.set(chan, [...(mux.queues.get(chan) ?? []), { id: line, frame }]);
    pump(chan);
  };
  /** Канал кадра: названный в нём, иначе канал места-адресата, иначе первый подписанный. */
  const channelFor = (frame) => {
    if (frame.channel_id) return frame.channel_id;
    const name = frame.to_standing?.replace(/^.*:/, "");
    const at = [...st.channels].find(([, c]) =>
      [...c.places.values()].some(
        (p) => p.standing_id === frame.to_standing_id || (name && p.name === name),
      ),
    );
    return at?.[0] ?? live().flatMap((c) => [...c.subs.keys()])[0];
  };
  /** Подписка канала на держащем его соединении — sub, который назовёт отказ строки. */
  mux.subOf = (chan) => holderOf(chan)?.subs.get(chan)?.sub;
  const standingsOf = (chan) => book.rows(chan, mux.noIds);
  const listen = (chan, on) => {
    for (const p of st.channels.get(chan)?.places.values() ?? []) {
      const board = st.places.get(`${p.karta}:${p.name}`);
      if (board) board.listening = on;
    }
  };

  /** Неподтверждённое канала — в его подписку, не сверх кредита. */
  const pump = (chan) => {
    const conn = holderOf(chan);
    if (!conn) return;
    const sub = conn.subs.get(chan);
    for (const item of mux.queues.get(chan) ?? []) {
      if (sub.sent.has(item.id)) continue;
      if (sub.sent.size >= mux.credit) return;
      const seq = ++sub.seq;
      sub.sent.set(item.id, seq);
      mux.peak.set(chan, Math.max(mux.peak.get(chan) ?? 0, sub.sent.size));
      send(conn, { ...item.frame, channel_id: chan, sub: sub.sub, seq });
    }
  };

  const subscribe = (conn, asked) => {
    const { secret, ref } = asked;
    const chan = st.wsChannel.get(secret);
    const code =
      mux.refuse.get(secret) ?? mux.refuseWhen?.(secret) ?? (chan ? null : "secret_invalid");
    if (code) return send(conn, { type: "error", ref, code, reason: code });
    // closeNext: ответ на подписку — снова непрошеный channel_closed 1000, до hello.
    if (mux.closeNext.get(secret) > 0) {
      mux.closeNext.set(secret, mux.closeNext.get(secret) - 1);
      const reason = "unsubscribed";
      const sub = mux.lastSub.get(chan);
      return send(conn, { type: "channel_closed", channel_id: chan, sub, code: 1000, reason });
    }
    if (conn.subs.size >= (opts.limit ?? 256))
      return send(conn, { type: "error", ref, code: "limit_subscriptions" });
    // Версия, сессия и привязки возврата — до взятия канала: отказ никого не вытесняет (#15447).
    const agreed = admit(st, chan, asked);
    if (agreed.refuse)
      return send(conn, { type: "error", ref, code: agreed.refuse, reason: agreed.refuse });
    const other = holderOf(chan);
    if (other && other !== conn) {
      const { sub } = other.subs.get(chan);
      other.subs.delete(chan);
      mux.superseded.push({ channel_id: chan, from: other.id });
      const why = { code: 4000, reason: "superseded" };
      send(other, { type: "channel_closed", channel_id: chan, sub, ...why });
    }
    for (const old of [...st.ws].filter((s) => st.wsChans.get(s) === chan)) {
      mux.oldClosed.push(chan);
      old.write(wsFrame(0x8, Buffer.from([4000 >> 8, 4000 & 0xff])));
      setTimeout(() => old.end(), 200).unref();
    }
    const number = (mux.lastSub.get(chan) ?? 0) + 1;
    mux.lastSub.set(chan, number);
    const sub = { sub: number, channel_id: chan, ref, seq: 0, sent: new Map() };
    conn.subs.set(chan, sub);
    listen(chan, true);
    send(conn, {
      type: "hello",
      ref,
      ...agreed.hello,
      sub: sub.sub,
      standings: standingsOf(chan),
      pending: (mux.queues.get(chan) ?? []).length,
      ttl_seconds: 86_400,
      ping_interval_seconds: mux.pingS,
      credit: mux.credit,
    });
    pump(chan);
  };

  const ack = (conn, frame) => {
    const { channel_id, sub, seq } = frame;
    const mine = conn.subs.get(channel_id);
    if (!mine || mine.sub !== sub) return mux.ignoredAcks.push({ channel_id, sub, seq });
    if (mux.holdAcks) return;
    if (mux.stalled.has(channel_id)) return mux.stalled.get(channel_id).push({ conn, frame });
    const done = new Set([...mine.sent].filter(([, s]) => s <= seq).map(([id]) => id));
    for (const id of done) mine.sent.delete(id);
    mux.queues.set(
      channel_id,
      (mux.queues.get(channel_id) ?? []).filter((x) => !done.has(x.id)),
    );
    pump(channel_id);
  };

  /** Место записи такта: её standing_id; без него — единственное место канала, иначе отказ (#8620 v15 (л)). */
  const seatOfEntry = (conn, e) => {
    if (e.standing_id) return e.standing_id;
    const places = [...(st.channels.get(e.channel_id)?.places.values() ?? [])];
    if (places.length === 1) return places[0].standing_id;
    refuseRow(conn, e, "standing_required");
    return null;
  };

  /**
   * Отказ строки такта, как живой API (mux_sub.rs): error{code, reason, channel_id, sub} — sub
   * подписки канала на соединении (её нет — без sub), и standing_id, когда строка его назвала и
   * подписка есть (api cdffdc29, LAB 2026-12-07: not_subscribed идёт без sub и без standing_id;
   * `mux.rowSeat = false` — прежний api без него); прочие строки идут.
   */
  const refuseRow = (conn, e, code) => {
    mux.refusedRows.push({ ...e, code });
    const sub = conn.subs.get(e.channel_id)?.sub;
    const seat = mux.rowSeat !== false && sub && e.standing_id;
    send(conn, {
      type: "error",
      code,
      reason: code,
      channel_id: e.channel_id,
      ...(sub ? { sub } : {}),
      ...(seat ? { standing_id: seat } : {}),
    });
  };

  const tick = (conn, { entries }) => {
    mux.ticks.push({ at: Date.now(), conn: conn.id, entries });
    for (const e of Array.isArray(entries) ? entries : []) {
      // Канал без подписки на этом соединении (её hello ещё не ушёл) записей такта не берёт:
      // not_subscribed, как живой API.
      if (!conn.subs.has(e.channel_id)) {
        refuseRow(conn, e, "not_subscribed");
        continue;
      }
      // api 0.218.0: метка человека впереди часов сервера — отказ всей строки.
      if (mux.refuseMark && e.person_said_at) {
        const code =
          typeof mux.refuseMark === "string" ? mux.refuseMark : "person_said_at_in_future";
        refuseRow(conn, e, code);
        continue;
      }
      // Пульс — головы, хранится по каналу: места записи не требует (#8620 v19).
      if (e.pulse) mux.pulses.set(e.channel_id, e.pulse);
      if (typeof e.status !== "string" && !e.usage) continue;
      if (e.usage && Buffer.byteLength(JSON.stringify(e.usage)) > USAGE_MAX) {
        refuseRow(conn, e, "usage_too_large");
        continue;
      }
      const id = seatOfEntry(conn, e);
      if (!id) continue;
      if (typeof e.status === "string") {
        st.placeStatus.set(id, e.status);
        st.status = e.status;
        // Длинная строка ложится обрезанной, держатель получает кадр без автора и тела (#2287).
        if ([...e.status].length > STATUS_MAX) {
          const doing = [...e.status].slice(0, STATUS_MAX - 1).join("") + "…";
          mux.trimmed.push({ channel_id: e.channel_id, doing });
          send(conn, {
            type: "status_trimmed",
            channel_id: e.channel_id,
            code: "trimmed_to_limit",
            doing,
            max: STATUS_MAX,
            message: `обрезано до ${STATUS_MAX}`,
          });
        }
      }
      if (e.usage) mux.usage.set(id, e.usage);
    }
  };

  const onFrame = (conn, wire) => {
    const { secret: _s, session_id: _h, ...said } = wire ?? {};
    const legacy = legacyIn(said);
    if (legacy) {
      st.legacyRefused.push({ path: `mux:${wire.type}`, field: legacy });
      const code = "public_addresses_required";
      return send(conn, { type: "error", ref: wire.ref, code, reason: code });
    }
    const frame = book.heard(wire);
    conn.frames.push({ at: Date.now(), frame, wire });
    if (frame?.type === "subscribe" && mux.helloLagMs)
      return void setTimeout(() => subscribe(conn, frame), mux.helloLagMs).unref();
    if (frame?.type === "subscribe") return subscribe(conn, frame);
    if (frame?.type === "ack") return ack(conn, frame);
    if (frame?.type === "tick") return tick(conn, frame);
    if (
      frame?.type === "unsubscribe" &&
      conn.subs.get(frame.channel_id)?.sub === frame.sub &&
      conn.subs.delete(frame.channel_id)
    ) {
      listen(frame.channel_id, false);
      send(conn, {
        type: "channel_closed",
        channel_id: frame.channel_id,
        sub: frame.sub,
        code: 1000,
        reason: "unsubscribed",
      });
    }
  };

  const open = (req, socket) => {
    const key = createHash("sha1")
      .update(req.headers["sec-websocket-key"] + ACCEPT)
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${key}\r\n\r\n`,
    );
    const conn = { id: mux.conns.length + 1, socket, subs: new Map(), frames: [], closed: false };
    mux.conns.push(conn);
    let inbound = Buffer.alloc(0);
    socket.on("data", (buf) => {
      inbound = Buffer.concat([inbound, buf]);
      for (const f of clientFrames(inbound)) {
        inbound = f.rest;
        if (f.opcode === 0x8) return socket.end();
        if (f.opcode !== 0x1) continue;
        let frame = null;
        try {
          frame = JSON.parse(f.payload.toString("utf8"));
        } catch {}
        onFrame(conn, frame);
      }
    });
    const gone = () => {
      if (conn.closed) return;
      conn.closed = true;
      for (const chan of conn.subs.keys()) if (!holderOf(chan)) listen(chan, false);
    };
    socket.on("end", () => socket.destroy());
    socket.on("close", gone);
    socket.on("error", gone);
  };

  st.upgradeHook = (req, socket, u) => {
    if (u.pathname !== MUX_PATH) return false;
    if (CUT.has(mux.mode)) {
      mux.attempts.push({ at: Date.now(), path: u.pathname, answered: null });
      socket.destroy();
      return true;
    }
    const answered = REFUSED[mux.mode] ?? 101;
    mux.attempts.push({ at: Date.now(), path: u.pathname, answered });
    if (mux.mode === "downOnce") mux.mode = "mux";
    socket.on("error", () => {}); // a refused upgrade may be reset by the bridge first
    if (answered !== 101) socket.end(`HTTP/1.1 ${answered} Refused\r\nContent-Length: 0\r\n\r\n`);
    else open(req, socket);
    return true;
  };

  st.requestHook = (req, res, u) => {
    if (u.pathname !== MUX_PATH) return false;
    const answered = PLAIN[mux.mode] ?? null;
    mux.plain.push({ at: Date.now(), answered });
    if (answered === null) req.socket.destroy();
    else res.writeHead(answered, { "content-length": "0" }).end();
    return true;
  };

  return Object.assign(mux, {
    live,
    /** Кадр месту по имени — в очередь его канала; уходит подпиской, держащей канал. */
    say(name, text, id = `mux-${randomUUID()}`) {
      for (const [chan, c] of st.channels) {
        const found = [...c.places].find(([, p]) => p.name === name);
        if (!found) continue;
        const [realm, pl] = found;
        const frame = {
          type: "message",
          id,
          received_at: new Date().toISOString(),
          stale: false,
          content_type: "text/plain",
          body_chars: text.length,
          to_standing_id: pl.standing_id,
          to_standing: `@tester:${pl.name}`,
          realm,
          karta_seq: Number(pl.karta),
          body: text,
        };
        mux.queues.set(chan, [...(mux.queues.get(chan) ?? []), { id, frame }]);
        pump(chan);
        return chan;
      }
      return null;
    },
    /** Обрыв: соединения диспетчера рвутся без кадра закрытия. */
    drop() {
      for (const c of live()) c.socket.destroy();
    },
    /** Закрытие соединений диспетчера сервером: кадр закрытия с кодом (4001 idle). */
    close(code, reason) {
      const payload = Buffer.concat([Buffer.from([code >> 8, code & 0xff]), Buffer.from(reason)]);
      for (const c of live()) {
        c.socket.write(wsFrame(0x8, payload));
        c.socket.end();
      }
    },
    /**
     * Конец подписки сервером без отписки моста: 4004 revoked:* — отзыв места, секрет канала
     * мёртв, повторная подписка — secret_dead (#8620 v13); иной код — как есть.
     */
    endSub(chan, code, reason) {
      const conn = holderOf(chan);
      if (!conn) return;
      const { sub } = conn.subs.get(chan);
      conn.subs.delete(chan);
      if (code === 4004)
        for (const [secret, c] of st.wsChannel)
          if (c === chan) mux.refuse.set(secret, "secret_dead");
      send(conn, { type: "channel_closed", channel_id: chan, sub, code, reason });
    },
    /** Кадр сервера как есть — во все живые соединения. */
    push(obj) {
      noteAsk(st, obj); // an ask opens its key, closing the older ask on it (fake-asks.mjs)
      if (obj.type === "message") return mux.inject(channelFor(obj), obj);
      for (const c of live()) send(c, obj);
    },
    /** Проводной кадр как есть, номера его — пробы, — во все живые соединения. */
    raw(wire) {
      for (const c of live()) c.socket.write(wsFrame(0x1, JSON.stringify(wire)));
    },
    /** Придержанные квитанции канала — в дело: кредит пополняется. */
    unstall(chan) {
      const held = mux.stalled.get(chan) ?? [];
      mux.stalled.delete(chan);
      for (const { conn, frame } of held) ack(conn, frame);
    },
    /** Кадры клиента данного типа по всем соединениям. */
    sent(type) {
      return mux.conns.flatMap((c) =>
        c.frames.filter((f) => f.frame?.type === type).map((f) => ({ conn: c.id, ...f.frame })),
      );
    },
    stop() {
      for (const c of mux.conns) c.socket.destroy();
    },
  });
}
