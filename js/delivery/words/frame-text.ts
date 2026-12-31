// Слова текста кадра и строк счёта дела (ядро shared/frame-text.ts), автор-платформа
// рода комнаты (shared/room-kinds.ts) и кавычки ответа вопроса (shared/asks.ts).
import type { Lang } from "../lang.ts";
import { tool } from "../protocol.ts";

export interface ClockNoticeFacts {
  room: number | null;
  realm: string | null;
  entry: number | null;
  key: string | null;
  standing: string | null;
  standingAddress: string | null;
  karta: number | null;
  listening: boolean | null;
  lastAct: string | null;
  roleCalled: boolean | null;
  due: string | null;
  escalated: boolean | null;
  /** A card to a person (#11372): its seat facts are none; delivery — null, none arrived. */
  person: { delivery: PersonDelivery | null } | null;
}

/** The server's delivery of a card to a person's fronts; `malformed` — entries not shown. */
export interface PersonDelivery {
  fronts: { front: string | null; taken: boolean }[];
  malformed: number;
  read: string | null;
}

export interface OpenCardFacts {
  room: string;
  entry: number;
  key: string;
  standing: string | null;
  karta: number | null;
  askedAt: string;
}

function openCard(lang: Lang, c: OpenCardFacts): string {
  const ru = lang === "ru";
  const role = c.karta === null ? null : `${ru ? "роль" : "role"} ${c.karta}`;
  const who =
    c.standing && role
      ? `${c.standing} (${role})`
      : (c.standing ?? role ?? (ru ? "неизвестно кто" : "unknown"));
  return ru
    ? `  ${c.room} [${c.entry}], ключ ${c.key}: спросил ${who}, с ${c.askedAt}`
    : `  ${c.room} [${c.entry}], key ${c.key}: asked by ${who}, since ${c.askedAt}`;
}

/**
 * A card to a person (#11372): the person, then the server's delivery to its fronts as it came —
 * no seat facts, nothing inferred; whether it was read the server does not know, and says so.
 */
function personCard(lang: Lang, f: ClockNoticeFacts, head: string): string {
  const ru = lang === "ru";
  const role = f.karta === null ? "" : ` (${ru ? "роль" : "role"} #${f.karta})`;
  const who = ru ? `адресат — человек${role}` : `recipient — a person${role}`;
  const d = f.person?.delivery ?? null;
  const lastAct = f.lastAct ? [`${ru ? "последний ход" : "last action"}: ${f.lastAct}`] : [];
  if (!d)
    return [head, who, ...lastAct, ru ? "доставка: неизвестно" : "delivery: unknown"].join("; ");
  const fronts = d.fronts.map(
    (x) =>
      `${x.front ?? (ru ? "без имени" : "unnamed")}: ${x.taken ? (ru ? "забрал" : "took it") : ru ? "не забрал" : "did not take it"}`,
  );
  if (!d.fronts.length && !d.malformed)
    fronts.push(ru ? "ни одним фронтом не взята" : "taken by no front");
  if (d.malformed)
    fronts.push(ru ? `фронтов неверной формы: ${d.malformed}` : `malformed fronts: ${d.malformed}`);
  const read = !d.read || d.read === "unknown" ? (ru ? "неизвестно" : "unknown") : d.read;
  return [head, who, ...lastAct, ...fronts, `${ru ? "прочитано" : "read"}: ${read}`].join("; ");
}

function clockNotice(
  lang: Lang,
  kind: "card_unanswered" | "line_due",
  f: ClockNoticeFacts,
): string {
  const ru = lang === "ru";
  const unknown = ru ? "неизвестно" : "unknown";
  const flag = (v: boolean | null) =>
    v === null ? unknown : v ? (ru ? "да" : "yes") : ru ? "нет" : "no";
  const head =
    kind === "card_unanswered"
      ? ru
        ? "карточка без ответа"
        : "unanswered card"
      : ru
        ? "срок строки"
        : "line due";
  const ref = `${ru ? "дело" : "case"} №${f.room ?? unknown} (${ru ? "граф" : "realm"}: ${f.realm ?? unknown}) [${f.entry ?? unknown}], ${ru ? "ключ" : "key"}: ${f.key ?? unknown}`;
  if (kind === "card_unanswered" && f.person) return personCard(lang, f, `${head}: ${ref}`);
  const who = `${kind === "card_unanswered" ? (ru ? "адресат" : "recipient") : ru ? "держатель" : "holder"}: ${f.standing ?? unknown} (${f.standingAddress ?? unknown}, ${ru ? "роль" : "role"}: ${f.karta ?? unknown})`;
  // A card's listening facts are printed only as they arrived (#252): an absent one is no «no».
  const facts =
    kind === "card_unanswered"
      ? [
          f.listening === null ? "" : `${ru ? "слушает" : "listening"}: ${flag(f.listening)}`,
          f.lastAct === null ? "" : `${ru ? "последний ход" : "last action"}: ${f.lastAct}`,
          f.roleCalled === null
            ? ""
            : `${ru ? "роль позвана" : "role called"}: ${flag(f.roleCalled)}`,
        ]
      : [
          `${ru ? "срок" : "due"}: ${f.due ?? unknown}`,
          `${ru ? "передано постановщику" : "escalated"}: ${flag(f.escalated)}`,
        ];
  return [`${head}: ${ref}`, who, ...facts.filter(Boolean)].join("; ");
}

export interface FrameTextWords {
  secretary: (role?: number) => string;
  sourceEntry: (realm: string, room: number, entry: number) => string;
  sourceWord: (realm: string, author: string, message: number) => string;
  clockNotice: (kind: "card_unanswered" | "line_due", facts: ClockNoticeFacts) => string;
  cardRepeat: (n: number | null) => string;
  openCards: (
    count: number | null,
    oldest: string | null,
    malformed?: boolean,
    legacy?: boolean,
  ) => string;
  /** Строка одной карточки снимка — под строкой счёта; время — как прислал сервер. */
  openCard: (card: OpenCardFacts) => string;
  /** Сколько карточек снимка не показано: неверная форма. */
  cardsMalformed: (n: number) => string;
  /**
   * Куда вести за не вошедшим и пропавшим: дела места — журнала канала у сервера нет
   * (граф @nks/nks-dev, узел #7636).
   */
  myCases: () => string;
  /** Род кадра без словаря: «кадр <id>». */
  frame: (id: string) => string;
  /** Хвост строки счёта: есть ли адресованные месту строками ниже. */
  yoursBelow: () => string;
  noneYours: () => string;
  /** head — «№N «зачин»», n — записей после свёртки, mine — адресованных месту. */
  count: (head: string, n: number, mine: number) => string;
  supersededLines: (gone: number) => string;
  /** Чужая запись закрыла вопрос ко мне [n] (#6867): ответил by — без её текста. */
  askAnswered: (n: string, by: string) => string;
  /** Переспрос на ключе вопроса ко мне [n] другому адресату to. */
  askMoved: (n: string, to: string) => string;
  /** Указание, где читать целиком: args — аргументы history дела через «; »; пусто — дела места. */
  inFull: (cases: string) => string;
  /** Вызов history одного дела. */
  caseHistory: (args: string, since: number | string) => string;
  /** Под текстом побудки о живости (дело №1046): чем на неё ответить. */
  lifeCheckReply: () => string;
  /** Какое место побудка предупредила; пусто — платформа места не назвала. */
  lifeCheckSeat: (name: string) => string;
  /**
   * Строка ответа под прямым словом — человека из окна или делателя (#9128): чем ответить,
   * чтобы ответ встал под словом. realm — граф кадра, karta — роль автора (from_karta_seq,
   * у человека иначе user_karta_seq), standing — место автора (provenance), id — слова;
   * у send они обязательны, ответ исполняется по строке.
   */
  directWordReply: (realm: string, karta: string, standing: string, id: string) => string;
  /**
   * Адреса для ответа нет (#9128): true — какой части не хватает (realm — граф кадра,
   * karta — роль автора, standing — его место, id — слово); person — автор человек.
   * Сказать явно, чтобы агент не искал адрес.
   */
  noReplyAddress: (
    missing: {
      realm: boolean;
      karta: boolean;
      standing: boolean;
      id: boolean;
    },
    person: boolean,
  ) => string;
}

export const FRAME_TEXT: Readonly<Record<Lang, FrameTextWords>> = {
  ru: {
    secretary: (role) => `Секретарь (служба)${role ? ` для роли #${role}` : ""}`,
    sourceEntry: (realm, room, entry) =>
      `ответ: в графе ${realm} в деле №${room} на запись [${entry}]`,
    sourceWord: (realm, author, message) =>
      `ответ: в графе ${realm} месту ${author} на слово №${message}`,
    clockNotice: (kind, facts) => clockNotice("ru", kind, facts),
    cardRepeat: (n) => `повтор карточки: ${n ?? "номер неизвестен"}`,
    openCards: (count, oldest, malformed = false, legacy = false) =>
      `карточек ${legacy ? "" : "к тебе "}без ответа: ${count ?? "неизвестно"}${oldest ? `; старшая с ${oldest}` : ""}${malformed ? " (неверное my_open_cards)" : ""}`,
    openCard: (c) => openCard("ru", c),
    cardsMalformed: (n) => `  карточек неверной формы не показано: ${n} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), затем read каждого`,
    frame: (id) => `кадр ${id}`,
    yoursBelow: () => ` — адресованные строками ниже; `,
    noneYours: () => ` — адресованных месту нет; `,
    count: (head, n, mine) => `${head}: записей ${n}, тебе ${mine}`,
    supersededLines: (gone) => `, сменённых строк ключа ${gone}`,
    askAnswered: (n, by) => `; вопрос [${n}] к тебе закрыт: ответил ${by}`,
    askMoved: (n, to) => `; вопрос [${n}] к тебе переадресован ${to}`,
    inFull: (cases) => `целиком — ${cases || FRAME_TEXT.ru.myCases()}`,
    // since a string, as the tool's schema takes it (#335): the printed call runs as printed.
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () =>
      `Ответь действием: обнови занятость — ${tool("stand")}(realm, status=<чем занят>) — или скажи в деле.`,
    lifeCheckSeat: (name) => `Предупреждено место: ${name || "место не названо платформой"}.`,
    directWordReply: (realm, karta, standing, id) =>
      `ответ: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) =>
      `адреса для ответа нет: ${[
        m.realm && "графа",
        m.karta && (person ? "роли человека" : "роли автора"),
        m.standing && (person ? "места человека" : "места автора"),
        m.id && "id слова",
      ]
        .filter(Boolean)
        .join(", ")}`,
  },
  en: {
    secretary: (role) => `Secretary (service)${role ? ` for role #${role}` : ""}`,
    sourceEntry: (realm, room, entry) => `reply: in ${realm}, case №${room}, to entry [${entry}]`,
    sourceWord: (realm, author, message) =>
      `reply: in ${realm} to ${author} on message #${message}`,
    clockNotice: (kind, facts) => clockNotice("en", kind, facts),
    cardRepeat: (n) => `card repeat: ${n ?? "number unknown"}`,
    openCards: (count, oldest, malformed = false, legacy = false) =>
      `${legacy ? "unanswered cards" : "cards to you unanswered"}: ${count ?? "unknown"}${oldest ? `; oldest since ${oldest}` : ""}${malformed ? " (invalid my_open_cards)" : ""}`,
    openCard: (c) => openCard("en", c),
    cardsMalformed: (n) => `  malformed cards not shown: ${n} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), then read each`,
    frame: (id) => `frame ${id}`,
    yoursBelow: () => ` — yours in the lines below; `,
    noneYours: () => ` — none of them yours; `,
    count: (head, n, mine) => `${head}: ${n} records, yours ${mine}`,
    supersededLines: (gone) => `, ${gone} superseded lines of a key`,
    askAnswered: (n, by) => `; your question [${n}] is closed: answered by ${by}`,
    askMoved: (n, to) => `; your question [${n}] is re-asked of ${to}`,
    inFull: (cases) => `in full — ${cases || FRAME_TEXT.en.myCases()}`,
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () =>
      `Answer with an action: update your status — ${tool("stand")}(realm, status=<what you are doing>) — or say a word in the case.`,
    lifeCheckSeat: (name) => `Seat warned: ${name || "the platform did not name the seat"}.`,
    directWordReply: (realm, karta, standing, id) =>
      `reply: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) =>
      `no address to reply: missing ${[
        m.realm && "the graph",
        m.karta && (person ? "the person's role" : "the author's role"),
        m.standing && (person ? "the person's seat" : "the author's seat"),
        m.id && "the word's id",
      ]
        .filter(Boolean)
        .join(", ")}`,
  },
};

export interface CaseLineWords {
  /** Автор записи — платформа. */
  platform: () => string;
  /** Подпись варианта или ответ вопроса в кавычках языка. */
  quote: (s: string) => string;
}

export const CASE_LINE: Readonly<Record<Lang, CaseLineWords>> = {
  ru: {
    platform: () => "платформа",
    quote: (s) => `«${s}»`,
  },
  en: {
    platform: () => "platform",
    quote: (s) => `“${s}”`,
  },
};
