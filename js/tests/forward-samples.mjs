// Образцы пересылки слова человека от сервера (#48, дело №6109 [346]–[349], #11690) — дословно,
// с заглушками образца. Единственная правка: body_chars образца — «N», здесь число знаков body.
// Строка истории (items[].line) — [346] с fields из [347]; кадр сокета — [348]+[349]: ключа
// payload в кадре нет, payload записи — line.fields.

export const SAMPLE_FIELDS = {
  kind: "text",
  relays_word: true,
  by_word_of: "<id сообщения>",
  on_behalf_of: {
    person: { id: "<uuid учётки человека>", handle: "alari" },
    karta: "<uuid роли человека>",
    seq: 3,
    name: "<роль человека>",
    realm: "@alari/nks-dev",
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
    companion_of: {
      karta: "<uuid роли человека>",
      seq: 3,
      name: "<роль человека>",
      realm: "@alari/nks-dev",
    },
  },
  fields: SAMPLE_FIELDS,
  done: "<текст сообщения человека>",
};

const BODY = "<текст сообщения человека>";

export const SAMPLE_FRAME = {
  type: "message",
  id: "<uuid>",
  received_at: "<RFC3339>",
  stale: false,
  content_type: "text/plain",
  body_chars: [...BODY].length,
  to_standing_id: "<uuid>",
  to_standing: "@x:y",
  realm: "@alari/nks-dev",
  karta_seq: 7,
  room: { id: "<uuid дела>", seq: 31, zachin: "…", realm: "@alari/nks-dev", status: "open" },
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
    user_id: "<uuid учётки человека>",
    from_standing: "@alari:companion",
    from_seat_kind: "other",
    from_standing_id: "<uuid места Спутника>",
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
