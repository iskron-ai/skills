// Кадры комнаты в форме провода (граф nks-dev: #5893): конверт несёт
// event_kind "room.<род>" и строку журнала line; stack — только у said и body (метка слова).
// Одно место для проб моста, сторожей, плагина OpenCode и расширения pi.
// Своё стояние проб — @tester:proba (так фейк NKS адресует место «proba»).

//
// Адреса — публичные (граф nks-dev: #15404–#15406): граф rN, место {realm, standing_seq}, дело
// {realm, seq} с entry_id, доставка frame_seq и слово message_seq. `id` кадра — имя, которым
// его зовёт проба: на провод оно не едет, его номер даёт fake-addresses.mjs — тот же, что здесь.
import { frameKey, wordSeq } from "./fake-addresses.mjs";

export const ME = "@tester:proba";
/** Граф проб: @nks/nks-dev фейка NKS. */
export const MY_REALM = "r5";
/** Место проб: первое в своём графе фейка — s1; ключ invite и мост зовут его «r5/s1». */
export const ME_SEAT = { realm: MY_REALM, standing_seq: 1 };
export const ME_ID = "r5/s1";
/** Адрес места с этим номером в графе проб: чужие места — от 900, фейк столько не раздаёт. */
const seat = (standing_seq) => ({ realm: MY_REALM, standing_seq });
export const ALEKSEI_SEAT = seat(901);
export const ROOM = { seq: 7, zachin: "Стенд", realm: MY_REALM, status: "open" };
/** Доставка кадра, который проба зовёт `id`: канал проб — первый канал фейка. */
export const delivery = (id) => ({
  realm: MY_REALM,
  channel_seq: 1,
  frame_seq: Number(/\/f(\d+)$/.exec(frameKey(id))[1]),
  message_seq: wordSeq(id),
  to: ME_SEAT,
});
/** Тот же кадр другой доставкой: проба зовёт его `id`. */
export const again = (frame, id) => ({ ...frame, ...delivery(id), to: frame.to ?? ME_SEAT, id });
/** Тот же кадр в другом деле — и графе: место, которому он доставлен, — этого графа. */
export const inRoom = (frame, seq, realm = MY_REALM, id = `${frame.id}-${seq}`) => ({
  ...again(frame, id),
  realm,
  to: { realm, standing_seq: (frame.to ?? ME_SEAT).standing_seq },
  room: { ...ROOM, ...frame.room, seq, realm },
});
export const ALEKSEI = {
  kind: "standing",
  standing: "@aleksei:probe",
  name: "Алексей",
  karta: { seq: 48, name: "Архитектор" },
};
export const PLATFORM = { kind: "platform" };

let n = 0;

/** Кадр комнаты рода `kind`; всё, что не названо, — как на проводе у обычной строки. */
export function roomFrame(
  kind,
  {
    entry_id,
    key = kind,
    fields = {},
    author = ALEKSEI,
    stack,
    line = {},
    body = "",
    status,
    envelope = {},
  } = {},
) {
  const id = entry_id ?? 100 + ++n;
  return {
    ...envelope,
    type: "message",
    id: `room-msg-${id}`,
    ...delivery(`room-msg-${id}`),
    room: { ...ROOM, status: status ?? ROOM.status, entry_id: id },
    entry_id: id,
    event_kind: `room.${kind}`,
    ...(stack ? { stack, stack_by: "platform" } : {}),
    to_standing: ME,
    line: { entry_id: id, at: "2026-09-23T10:00:00Z", kind, key, author, fields, ...line },
    body,
    provenance:
      author.kind === "platform"
        ? { auth: "platform", via: "room" }
        : {
            from_standing: author.standing,
            from_karta_seq: author.karta?.seq,
            auth: "pat",
            via: "room",
          },
  };
}

/** Предложение закрыть комнату — стопка defer, а прерывать обязано; моё стояние в may_object. */
export const closing = () =>
  roomFrame("closing", {
    entry_id: 50,
    key: "closing",
    stack: "defer",
    status: "closing",
    // Форма боя (api 0.88.0, наблюдено живым прогоном): объекты мест, не голые id.
    fields: {
      evidence: [41],
      ends_at: "2026-09-23T10:05:00Z",
      may_object: [
        { ...ME_SEAT, standing: ME, name: "proba", karta: { seq: 3, name: "Прораб" } },
        { ...ALEKSEI_SEAT, standing: ALEKSEI.standing, name: "Алексей", karta: ALEKSEI.karta },
      ],
    },
    body: "сделано, см. 41",
  });

/** Роль места проб, которую кадр несёт в конверте (karta_seq рядом с realm). */
export const MY_KARTA = 4;

/**
 * Приглашение РОЛИ (api 0.89.6, форма наблюдена на бою): ключ называет роль,
 * поля строки — karta {name, realm, seq}; кадр доходит живому месту роли и
 * несёт его karta_seq. seq = MY_KARTA — моя роль, иначе чужая.
 */
export const roleInvite = (entry_id, seq = MY_KARTA) =>
  roomFrame("invite", {
    entry_id,
    key: `invite:${MY_REALM}#${seq}`,
    fields: {
      karta: {
        name: "🚚 Поставщик плитки",
        realm: MY_REALM,
        seq,
      },
    },
    envelope: { realm: MY_REALM, karta_seq: MY_KARTA },
  });

/** Отзыв приглашения моему месту — в пачку. */
export const withdraw = (entry_id) =>
  roomFrame("withdraw", {
    entry_id,
    key: `invite:${ME_ID}`,
    envelope: { realm: MY_REALM, karta_seq: MY_KARTA },
  });

/** Отчёт о ходе — в пачку; строки одного ключа в пачке сворачиваются в последнюю (#6718). */
export const progress = (entry_id = 44, key = "tests") =>
  roomFrame("progress", {
    entry_id,
    key,
    line: { done: "пробы зелёные", verdict: "ok", note: "без сети" },
    body: "",
  });

/** Слово участника со стопкой. */
export const said = (stack, entry_id) =>
  roomFrame("said", { entry_id, key: "said", stack, body: `слово со стопкой ${stack}` });

/** Чужое место — адресат слова, обращённого не мне. */
export const BORIS = "@boris:probe";

/**
 * Адресное слово (#6081; api 0.91.3, форма наблюдена на бою): addressee —
 * верхним полем конверта, строкой-адресом места; объект места — тоже.
 */
export const addressed = (entry_id, addressee = BORIS, stack = "interrupt") =>
  roomFrame("said", {
    entry_id,
    key: "said",
    stack,
    envelope: { addressee },
    body: `тайное слово ${entry_id}`,
  });

/**
 * Важное адресное слово, чей адресат вышел из дела: addressee остаётся в конверте,
 * addressee_left: true адреса не расширяет — прочим счёт (#6574). Важность — чтобы
 * проба различала: прежде такое слово шло всем целиком.
 */
export const addressedLeft = (entry_id, addressee = BORIS, stack = "interrupt") =>
  roomFrame("said", {
    entry_id,
    key: "said",
    stack,
    fields: { kind: "important" },
    envelope: { addressee, addressee_left: true, said: "important" },
    body: `явное слово ${entry_id}`,
  });

// ── Слово в две фазы (api 0.91.x; #5893 §4.5b, #5953) ──
// said в полёте: body_pending: true — верхним полем КОНВЕРТА (#5893 §4.5b; api
// подтвердил по коду провода), текста нет. Стопка interrupt: такой said не
// прерывает и со своей стопкой.
export const saidInFlight = (entry_id = 54) =>
  roomFrame("said", {
    entry_id,
    key: "said",
    stack: "interrupt",
    fields: { kind: "text" },
    envelope: { body_pending: true },
    body: "",
  });

/** Автор слова — место-объект in_reply_to_from конверта (#5893 §4.6). */
const WORD_FROM = { ...ALEKSEI_SEAT, standing: ALEKSEI.standing, name: "Алексей" };

// body: форма наблюдена на сокете места (локальный api 0.90.1-8, 2026-09-25):
// in_reply_to, kind, line (запись body: refers_to, fields, done), word, body,
// stack. В наблюдении срезаны provenance и room — их кладёт roomFrame, как и
// at и author строки (§4.1); ключа у body нет. in_reply_to_from в срезе не
// виден — он по §4.5b/§4.6 и слову api по коду провода.
const bodyLine = (refers_to, fields, done) => ({
  key: undefined,
  refers_to,
  fields,
  ...(done === undefined ? {} : { done }),
});
const wordOf = (refers_to, text) => ({
  entry_id: refers_to,
  line: text
    ? { entry_id: refers_to, kind: "said", fields: { kind: "text" }, done: text }
    : {
        entry_id: refers_to,
        kind: "said",
        fields: { aborted: true, kind: "text" },
        verdict: "bad",
      },
});

/** Текст слова refers_to второй фазой; стопка — метка слова. */
export const body = (entry_id = 55, refers_to = 54, text = "текст второй фазы") =>
  roomFrame("body", {
    entry_id,
    stack: "defer",
    line: bodyLine(refers_to, {}, text),
    envelope: {
      in_reply_to: refers_to,
      in_reply_to_from: WORD_FROM,
      kind: "body",
      word: wordOf(refers_to, text),
    },
    body: text,
  });

/** Обрыв слова автором: наблюдён без стопки и с пустым телом. */
export const bodyAborted = (entry_id = 57, refers_to = 56) =>
  roomFrame("body", {
    entry_id,
    line: bodyLine(refers_to, { aborted: true }),
    envelope: {
      in_reply_to: refers_to,
      in_reply_to_from: WORD_FROM,
      kind: "body",
      word: wordOf(refers_to),
    },
    body: "",
  });

/** Обрыв платформой по сроку: вживую не наблюдён — по §4.5b автор записи платформа, стопка defer. */
export const bodyLapsed = (entry_id = 59, refers_to = 58) =>
  roomFrame("body", {
    entry_id,
    author: PLATFORM,
    stack: "defer",
    line: bodyLine(refers_to, { aborted: true }),
    envelope: {
      in_reply_to: refers_to,
      in_reply_to_from: WORD_FROM,
      kind: "body",
      word: wordOf(refers_to),
    },
    body: "",
  });

/** Кадр комнаты прежней формы (без event_kind): верхний kind text|direct|digest|auto|… со своей стопкой, как на сегодняшнем бою. */
export const legacyRoom = (kind, stack, entry_id) => ({
  type: "message",
  id: `room-old-${entry_id}`,
  ...delivery(`room-old-${entry_id}`),
  room: { ...ROOM, entry_id },
  entry_id,
  kind,
  ...(stack ? { stack, stack_by: "platform" } : {}),
  body: `прежний род ${kind} со стопкой ${stack ?? "—"}`,
  provenance:
    kind === "text"
      ? { from_standing: "@aleksei:probe", from_karta_seq: 48, auth: "pat", via: "room" }
      : { auth: "platform", via: "room" },
});

/** Не кадр комнаты: прямое слово делателя. */
export const directWord = (id = "direct-1") => ({
  type: "message",
  id,
  ...delivery(id),
  body: "прямое слово соседа",
  provenance: { from_standing: "@alari:sosed", from_karta_seq: 48, auth: "oidc" },
});

/** Unknown non-room graph events retain their live path. */
export const graphOther = () => ({
  type: "message",
  id: "graph-other",
  ...delivery("graph-other"),
  provenance: { via: "graph" },
  body: { realm_slug: "nks-dev", event_kind: "node.updated", event_id: 9002 },
});

/** Не кадр комнаты: событие графа posed_to (via=graph, тело-объект с event_id и своим event_kind). */
export const graphPosed = (id = "graph-1", event_id = 9001) => ({
  type: "message",
  id,
  ...delivery(id),
  content_type: "application/json",
  provenance: { via: "graph" },
  body: {
    realm_slug: "nks-dev",
    event_kind: "posed_to",
    vimarsha_seq: 5829,
    vimarsha_version: 1,
    event_id,
    reason: "posed_to",
  },
});

/** Дочернее дело в полях link и auto — {realm, seq, zachin} (#5893 §4.3a). */
export const CHILD = { realm: MY_REALM, seq: 12, zachin: "Плитка" };

/** Запись платформы родителю о дочернем деле (#5893 §4.2): auto с code, ключ link:<дочернее>. */
export const auto = (code, entry_id = 80) =>
  roomFrame("auto", {
    entry_id,
    key: `link:${CHILD.seq}`,
    author: PLATFORM,
    fields: { code, room: CHILD, entry: 900 },
  });

/** Связь дел (#4915): link {room, rel}, автор — открывший. */
export const link = (rel, entry_id = 81) =>
  roomFrame("link", { entry_id, key: `link:${CHILD.seq}`, fields: { room: CHILD, rel } });

/** Место, ушедшее из дела и вошедшее в него, — в полях строки (api 0.89.6). */
export const MEMBER_ID = "r5/s903";
export const MEMBER = {
  ...seat(903),
  karta: { name: "Архитектор", seq: 48 },
  name: "fluence.nks-agents.rooms",
  standing: "@aleksei:fluence.nks-agents.rooms",
};

/** Уход по истечении (форма боя 2026-09-25, api 0.89.6): автор — платформа, ушедший — в fields.standing. */
export const leftExpired = (entry_id = 84) =>
  roomFrame("left", {
    entry_id,
    key: `member:${MEMBER_ID}`,
    author: PLATFORM,
    fields: { reason: "expired", standing: MEMBER },
  });

/** Вход места в дело с тем же полем standing, что у ухода. */
export const joinedMember = (entry_id = 85) =>
  roomFrame("joined", { entry_id, key: `member:${MEMBER_ID}`, fields: { standing: MEMBER } });

/** Узел в деле — {seq, name, realm}. */
export const NODE = { seq: 4057, name: "js-bundle", realm: MY_REALM };

/** Узел в деле без op и reasoning — сегодняшняя форма боя. */
export const nodeBound = (entry_id = 86) =>
  roomFrame("node", { entry_id, key: `node:${NODE.seq}`, fields: { node: NODE } });

/**
 * Узел с op — форма по слову api (ветка api #546), не по бою: reasoning дельты —
 * ТЕЛО записи (line.done и body кадра), в fields рядом с node только op.
 */
export const nodeOp = (op, entry_id = 87) =>
  roomFrame("node", {
    entry_id,
    key: `node:${NODE.seq}`,
    fields: { node: NODE, op },
    line: { done: `причина ${op}` },
    body: `причина ${op}`,
  });

/** Род, которого словарь не знает. */
export const unknownKind = (entry_id = 61) =>
  roomFrame("weather", { entry_id, key: "weather", stack: "interrupt", body: "" });

/**
 * Провод api для неадресата (#6081): said: "direct", тело удержано — body пуст,
 * body_withheld: true, стопка defer от платформы. Кадр без to_standing: адресное
 * слово узнаётся по удержанию, не по сравнению мест.
 */
export const withheld = (entry_id, addressee = BORIS) => {
  const f = roomFrame("said", { entry_id, key: "said", stack: "defer", body: "" });
  delete f.to_standing;
  return { ...f, said: "direct", addressee, body_withheld: true };
};

// Адресное слово в две фазы (#5893 §4.5b): addressee несёт и said в полёте, и его body.
export const addressedInFlight = (entry_id, addressee = BORIS) => ({
  ...saidInFlight(entry_id),
  addressee,
});
// Слово в две фазы, адресованное месту не через addressee (#5893 §4.6, #4939):
// у said in_reply_to_from — автор отвечаемой записи, у его body — автор самого
// слова; род important — на said и в строке слова (word.line), не в полях body.
const MY_PLACE = { ...ME_SEAT, standing: ME, name: "proba" };
export const replyInFlight = (entry_id, to = MY_PLACE) => ({
  ...saidInFlight(entry_id),
  in_reply_to: 40,
  in_reply_to_from: to,
});
export const importantInFlight = (entry_id) => {
  const f = saidInFlight(entry_id);
  return { ...f, said: "important", line: { ...f.line, fields: { kind: "important" } } };
};
export const importantBody = (entry_id, refers_to) => {
  const f = body(entry_id, refers_to, `важное тело ${refers_to}`);
  f.word.line.fields = { kind: "important" };
  return f;
};
/** Тело моего же слова: in_reply_to_from — я, автор слова; месту оно не адресовано. */
export const ownBody = (entry_id, refers_to) => ({
  ...body(entry_id, refers_to, `моё тело ${refers_to}`),
  in_reply_to_from: MY_PLACE,
});
export const addressedBody = (entry_id, refers_to, addressee = BORIS) => ({
  ...body(entry_id, refers_to, `тайное тело ${refers_to}`),
  stack: "interrupt",
  addressee,
});

// ── Вопрос в деле (контракт Э1: граф nks-dev #6866, роды — #6867) ──
// Роды ask, answer, ack под свободным ключом; payload записи — поля строки
// (fields), как у прочих родов провода. Форма — по контракту, боем не наблюдена.
export const ASK_KEY = "выкат: сегодня?";
/** Ключ чужого вопроса — другой открытый вопрос дела. */
export const OTHER_KEY = "схема: менять?";
/** Человек, отвечающий на вопрос, — место роли-адресата, не участник дела. */
export const HUMAN = {
  kind: "standing",
  standing: "@dmitry:phone",
  name: "Дмитрий",
  karta: { seq: 1226, name: "Владелец" },
};

/**
 * Вопрос роли seq: yes_no с рекомендацией. Моей роли — с моим местом в to.standing:
 * «тебе» только по явному месту (#6574); роль без места — askRole.
 */
export const ask = (entry_id, seq = MY_KARTA, fields = {}, key = ASK_KEY) =>
  roomFrame("ask", {
    entry_id,
    key,
    line: { done: "Выкатывать сегодня?", verdict: "partial" },
    fields: {
      to: {
        karta: { seq, name: "🚚 Поставщик плитки", realm: MY_REALM },
        ...(seq === MY_KARTA ? { standing: { ...ME_SEAT, standing: ME, name: "proba" } } : {}),
      },
      form: "yes_no",
      recommendation: { option: "yes", why: "гейт зелёный" },
      ...fields,
    },
    envelope: { realm: MY_REALM, karta_seq: MY_KARTA },
  });

/** Переспрос (#6778): новый вопрос на ключе отвечает на ответ refers_to. */
export const reask = (entry_id, seq, refers_to) => {
  const f = ask(entry_id, seq);
  f.line.refers_to = refers_to;
  f.in_reply_to = refers_to;
  return f;
};

/** Место строкой-адресом — формой места провода {realm, standing_seq, standing, name?}. */
const SEATS = [ME, ALEKSEI.standing, BORIS, MEMBER.standing, "@tester:proba.1", HUMAN.standing];
const placeOf = (standing) => {
  if (standing === ME) return { ...ME_SEAT, standing };
  const at = SEATS.indexOf(standing);
  return { ...seat(at < 0 ? 990 : 900 + at), standing };
};

/** Строку кладёт место человека (окно, бот): провенанс — роль самого человека (#6867). */
const asPerson = (f) => ({
  ...f,
  provenance: { ...f.provenance, user_karta_seq: HUMAN.karta.seq },
});

/**
 * Ответ человека на вопрос refers_to: fields.to и addressee конверта — место
 * спросившего; номер вопроса — line.refers_to и in_reply_to конверта.
 */
export const answer = (entry_id, refers_to, addressee = ME, fields = { choice: "yes" }) =>
  asPerson(
    roomFrame("answer", {
      entry_id,
      key: ASK_KEY,
      author: HUMAN,
      line: { done: "после обеда", verdict: "partial", refers_to },
      fields: { to: placeOf(addressee), ...fields },
      envelope: {
        realm: MY_REALM,
        karta_seq: MY_KARTA,
        addressee,
        in_reply_to: refers_to,
        in_reply_to_from: placeOf(addressee),
      },
    }),
  );

/** Мой ответ на вопрос refers_to — место проб отвечает спросившему Борису. */
export const myAnswer = (entry_id, refers_to) => {
  const f = answer(entry_id, refers_to, BORIS);
  f.line.author = { kind: "standing", standing: ME, name: "proba" };
  f.provenance = { from_standing: ME, from_karta_seq: MY_KARTA, auth: "pat", via: "room" };
  return f;
};

/** «Принята» на ответ refers_to; кадр адресован месту ответившего. */
export const ack = (entry_id, refers_to, addressee = HUMAN.standing) =>
  roomFrame("ack", {
    entry_id,
    key: ASK_KEY,
    line: { done: "выкатываю после обеда", verdict: "ok", refers_to },
    fields: { to: placeOf(addressee) },
    envelope: {
      realm: MY_REALM,
      karta_seq: MY_KARTA,
      addressee,
      in_reply_to: refers_to,
      in_reply_to_from: placeOf(addressee),
    },
  });

/** Снятие вопроса: progress роли спросившего на ключе вопроса, fields.withdraws — номер снятого ask (#6867, ЧТЕНИЕ). */
export const askWithdrawn = (entry_id, withdraws) =>
  roomFrame("progress", {
    entry_id,
    key: ASK_KEY,
    line: { done: "снят: выкатили иначе", verdict: "bad" },
    fields: { withdraws },
    envelope: { realm: MY_REALM, karta_seq: MY_KARTA },
  });

// ── Два места одной роли и одной учётки в деле (#6574; дело №1249) ──
// Сосед — место моей роли и моей учётки с похожим именем. Его записи мне — только счёт.
export const SIB = { ...seat(904), standing: "@tester:proba.1", name: "proba.1" };
const said2 = (entry_id, extra, body) => ({
  ...roomFrame("said", { entry_id, key: "said", stack: "interrupt", body }),
  ...extra,
});

/**
 * Проба A — явное место. Записи дела соседу (кадры провода) и тексты, которых у
 * меня быть не должно: вопрос соседу (роль и учётка мои), ответ на его вопрос,
 * важное слово ушедшему соседу и живому, приглашение соседа, его вход, важное
 * слово в две фазы (тело без адресата).
 */
export function siblingMatrix() {
  const toSib = ask(60);
  toSib.line.fields.to.standing = SIB;
  toSib.line.done = "ВОПРОС-СОСЕДУ";
  const answered = answer(61, 60, SIB.standing);
  answered.line.done = "ОТВЕТ-СОСЕДУ";
  answered.line.fields.to = SIB;
  answered.in_reply_to_from = SIB;
  const important = { said: "important" };
  const left = said2(
    63,
    { ...important, addressee: SIB.standing, addressee_left: true },
    "СЛОВО-УШЕДШЕМУ",
  );
  left.line.fields = { kind: "important" };
  const alive = said2(64, { ...important, addressee: SIB }, "СЛОВО-ЖИВОМУ");
  const invite = roomFrame("invite", {
    entry_id: 67,
    key: `invite:r5/s${SIB.standing_seq}`,
    fields: { standing: SIB, karta: roleInvite(0).line.fields.karta },
    envelope: { realm: MY_REALM, karta_seq: MY_KARTA },
  });
  const joined = roomFrame("joined", {
    entry_id: 68,
    key: `member:r5/s${SIB.standing_seq}`,
    fields: { standing: SIB },
  });
  const inFlight = addressedInFlight(65, SIB.standing);
  const bodyOf = importantBody(66, 65);
  bodyOf.body = bodyOf.line.done = bodyOf.word.line.done = "ТЕЛО-СОСЕДУ";
  return {
    frames: [toSib, answered, left, alive, invite, joined, inFlight, bodyOf],
    hidden: [
      "ВОПРОС-СОСЕДУ",
      "ОТВЕТ-СОСЕДУ",
      "СЛОВО-УШЕДШЕМУ",
      "СЛОВО-ЖИВОМУ",
      "ТЕЛО-СОСЕДУ",
      "отвечает на [60]",
      "зовёт proba.1",
    ],
  };
}

/**
 * Проба B — вопрос только роли (#6867). Текст получает одно место, выбранное API:
 * провод (дело №1249 [19]) — line.fields.to.standing {id, standing, name?} и строка
 * addressee конверта. chosen — выбранное место; без него API адреса не разрешил.
 */
export const roleOnlyAsk = (entry_id, chosen, done = `ВОПРОС-РОЛИ-${entry_id}`) => {
  const f = ask(entry_id, MY_KARTA, {}, `роль: ${entry_id}`);
  delete f.line.fields.to.standing;
  f.line.done = done;
  if (!chosen) return f;
  f.line.fields.to.standing = chosen;
  return { ...f, addressee: chosen.standing };
};

/**
 * Проба C — сличение по id (дело №1249 [19]): id главнее строки addressee, а null
 * addressee сам ничего не решает. mine — мои записи, theirs — чужие; у каждой свой текст.
 */
export function idMatrix() {
  const asked = (entry_id, standing, addressee) => {
    const f = roleOnlyAsk(entry_id, standing, `ID-${entry_id}`);
    return { ...f, addressee };
  };
  const word = (entry_id, to, addressee) => {
    const f = roomFrame("said", { entry_id, key: "said", stack: "defer", body: `ID-${entry_id}` });
    f.line.fields = { kind: "text", to };
    return { ...f, addressee };
  };
  const me = { ...ME_SEAT, standing: ME, name: "proba" };
  const sibAsMe = { ...SIB, standing: ME, name: "proba" }; // строка совпала, номер чужой
  return {
    mine: [asked(75, me, null), asked(76, me, SIB.standing), word(77, me, SIB.standing)],
    theirs: [asked(78, sibAsMe, ME), word(79, sibAsMe, ME)],
  };
}

/** Зов роли платформой (#6870): приглашение роли с cause и погасшим местом. */
export const roleCall = (entry_id, cause, seq = MY_KARTA) => {
  const f = roleInvite(entry_id, seq);
  f.line.author = PLATFORM;
  f.provenance = { auth: "platform", via: "room" };
  f.line.fields = { ...f.line.fields, cause, gone_standing: "@aleksei:gone" };
  return f;
};

/**
 * Зов роли seq на мой вопрос (дело №1249): платформенный invite без автора, cause asked,
 * in_reply_to — мой вопрос, in_reply_to_from — моё место; адрес записи — роль, не я.
 * withdraws — отзыв этого зова: in_reply_to — само приглашение, его автор — платформа (null).
 */
export const roleAsked = (entry_id, seq, in_reply_to, withdraws = false) => {
  const f = roleInvite(entry_id, seq);
  if (withdraws) {
    f.event_kind = "room.withdraw";
    f.line.kind = "withdraw";
  } else f.line.fields.cause = "asked";
  f.line.author = null;
  f.provenance = { auth: "platform", via: "room" };
  const from = withdraws ? null : { ...ME_SEAT, standing: ME, name: "proba" };
  return { ...f, in_reply_to, in_reply_to_from: from };
};

/**
 * Переспрос (#6867) на ключе вопроса в ответ на мой ответ refers_to: in_reply_to_from —
 * моё место. to — роль без места; standing — место, явно выбранное переспросом.
 */
export const reaskRole = (entry_id, refers_to, standing) => {
  const f = reask(entry_id, MY_KARTA, refers_to);
  delete f.line.fields.to.standing;
  if (standing) f.line.fields.to.standing = standing;
  f.line.done = `ПЕРЕСПРОС-${entry_id}`;
  return { ...f, in_reply_to_from: { ...ME_SEAT, standing: ME, name: "proba" } };
};

/**
 * Слово человека в деле (#8281): место-автор человеческое по PERSONS_SEAT, а user_karta_seq
 * нет (две привязанные роли или непривязанная svatantra). fromPerson — provenance.from_person
 * API; без него у кадра нет ни одного признака человека.
 */
export const personWord = (entry_id, fromPerson = true) => {
  const f = roomFrame("said", {
    entry_id,
    key: "said",
    stack: "defer",
    author: HUMAN,
    body: `СЛОВО-ЧЕЛОВЕКА-${entry_id}`,
  });
  if (fromPerson) f.provenance.from_person = true;
  return f;
};
