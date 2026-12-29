// Образцы пересылки слова человека от сервера (#48, дело №6109 [346]–[349], #11690), с заглушками
// образца. Правок две: body_chars образца — «N», здесь число знаков body; адреса — публичные
// (граф @nks/nks-dev, #15404–#15406): граф rN, место standing_seq, дело seq, учётка человека
// user_seq — внутренних номеров базы на проводе нет (#8930).
// Строка истории (items[].line) — [346] с fields из [347]; кадр сокета — [348]+[349]: ключа
// payload в кадре нет, payload записи — line.fields.
import { delivery, ME_SEAT, MY_REALM } from "./room-frames.mjs";

export const SAMPLE_FIELDS = {
  kind: "text",
  relays_word: true,
  by_word_of: 71,
  on_behalf_of: {
    person: { user_seq: 41, handle: "alari" },
    seq: 3,
    name: "<роль человека>",
    realm: MY_REALM,
  },
};

export const SAMPLE_LINE = {
  entry_id: 14,
  at: "<RFC3339>",
  kind: "said",
  author: {
    kind: "standing",
    standing: "@alari:companion",
    seat_kind: "other",
    name: "companion",
    karta: { seq: 12, name: "<роль Спутника>" },
    companion_of: { seq: 3, name: "<роль человека>", realm: MY_REALM },
  },
  fields: SAMPLE_FIELDS,
  done: "<текст сообщения человека>",
};

const BODY = "<текст сообщения человека>";

export const SAMPLE_FRAME = {
  type: "message",
  id: "forward-14",
  ...delivery("forward-14"),
  received_at: "<RFC3339>",
  stale: false,
  content_type: "text/plain",
  body_chars: [...BODY].length,
  to: ME_SEAT,
  to_standing: "@x:y",
  karta_seq: 7,
  room: { seq: 31, zachin: "…", realm: MY_REALM, status: "open", entry_id: 14 },
  entry_id: 14,
  numbering: "case",
  kind: "said",
  event_kind: "room.said",
  line: Object.fromEntries(Object.entries(SAMPLE_LINE).filter(([k]) => k !== "done")),
  stack: "interrupt",
  stack_by: "platform",
  said: "text",
  provenance: {
    via: "room",
    auth: "<header|pat|oidc>",
    user: "<username>",
    from_standing: "@alari:companion",
    from_seat_kind: "other",
    from_companion_of: 3,
    from_karta_seq: 12,
    user_karta_seq: 3,
    reply_to_karta_seq: 12,
  },
  body: BODY,
};

/** Глубокая копия образца кадра с правкой: change(копия) меняет её на месте. */
export function sample(change = () => {}) {
  const f = structuredClone(SAMPLE_FRAME);
  change(f);
  return f;
}
