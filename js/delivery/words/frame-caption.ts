// Слова строки-подписи кадра (ядро shared/frame-caption.ts; граф @nks/nks-dev, #14767).
import type { Lang } from "../lang.ts";

type Said = (who: string) => string;

export interface FrameCaptionWords {
  /** Подпись целиком: дело, событие, сколько адресованного ещё. */
  line: (place: string, event: string, more: number) => string;
  place: (room: string, zachin: string) => string;
  human: () => string;
  /** Слово вне дела: человека или делателя. */
  word: Said;
  wake: () => string;
  counts: (n: number) => string;
  vimarsha: (seq: string) => string;
  /** Запись дела по её роду; незнакомый род — просто запись. */
  record: (kind: string, who: string) => string;
}

const by =
  (what: string, tail = ""): Said =>
  (who) =>
    [what, who && ` — ${who}`, tail && `, ${tail}`].join("");

type Kinds = Readonly<Record<string, Said>> & { other: Said };

const RU: Kinds = {
  said: by("слово"),
  body: by("слово"),
  ask: by("вопрос", "ждёт ответа"),
  answer: by("ответ"),
  ack: by("ответ принят"),
  retract: by("ответ отозван"),
  invite: by("приглашение в дело"),
  withdraw: by("приглашение отозвано"),
  closing: by("предложено закрыть дело"),
  closed: by("дело закрыто"),
  objection: by("возражение против закрытия"),
  late_objection: by("позднее возражение"),
  progress: by("ход поручения"),
  left: by("участник вышел"),
  other: by("запись дела"),
};

const EN: Kinds = {
  said: by("word"),
  body: by("word"),
  ask: by("question", "awaits an answer"),
  answer: by("answer"),
  ack: by("answer accepted"),
  retract: by("answer taken back"),
  invite: by("invitation to the case"),
  withdraw: by("invitation withdrawn"),
  closing: by("closing proposed"),
  closed: by("case closed"),
  objection: by("objection to closing"),
  late_objection: by("late objection"),
  progress: by("progress of an errand"),
  left: by("a participant left"),
  other: by("case record"),
};

const recordOf = (kinds: Kinds, kind: string, who: string): string =>
  (Object.hasOwn(kinds, kind) ? kinds[kind] : kinds.other)(who);

export const FRAME_CAPTION: Readonly<Record<Lang, FrameCaptionWords>> = {
  ru: {
    line: (place, event, more) =>
      `Искрон · ${[place, event].filter(Boolean).join(" · ")}${more > 0 ? ` · и ещё ${more}` : ""}`,
    place: (room, zachin) => `дело №${room}${zachin ? ` «${zachin}»` : ""}`,
    human: () => "человек",
    word: by("слово"),
    wake: () => "побудка платформы",
    counts: (n) => `новых записей в делах: ${n}`,
    vimarsha: (seq) => `вопрос графа #${seq}`,
    record: (kind, who) => recordOf(RU, kind, who),
  },
  en: {
    line: (place, event, more) =>
      `Iskron · ${[place, event].filter(Boolean).join(" · ")}${more > 0 ? ` · and ${more} more` : ""}`,
    place: (room, zachin) => `case №${room}${zachin ? ` “${zachin}”` : ""}`,
    human: () => "a person",
    word: by("word"),
    wake: () => "platform wake-up",
    counts: (n) => `new case records: ${n}`,
    vimarsha: (seq) => `graph question #${seq}`,
    record: (kind, who) => recordOf(EN, kind, who),
  },
};
