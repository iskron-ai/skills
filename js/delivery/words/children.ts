// Слова пульса дочерних единиц ведущего (граф @nks/nks-dev, узлы #14774, #14775, #14778): кто из
// поднятых от его имени упал, спит без будильника или не отпущен.
import type { Lang } from "../lang.ts";

export interface PulseUnit {
  kind: "fell" | "asleep" | "unreleased";
  thread?: string;
  title?: string;
  karta?: number;
  room?: string;
  key?: string;
  since: string;
  /** Отчего мост не кончил единицу сам. */
  kept?: string;
}

export interface ChildrenWords {
  head: () => string;
  unit: (u: PulseUnit) => string;
  more: (n: number) => string;
  hand: () => string;
  /** command — команда, печатающая весь пульс. */
  whole: (command: string) => string;
  status: (lead: string, units: string) => string;
  ended: (thread: string, title: string) => string;
}

const name = (u: PulseUnit, role: string): string =>
  [
    u.title && `«${u.title}»`,
    u.thread && `bb ${u.thread}`,
    !u.title && u.karta !== undefined && `${role} #${u.karta}`,
  ]
    .filter(Boolean)
    .join(", ");

const KEPT_RU: Record<string, string> = {
  holds: "место держит дело, строку или вопрос",
  tree: "в дереве несохранённая или неслитая правка",
  opener: "не видно, агент его поднял или человек",
  error: "ход кончился ошибкой",
  wanted: "ждёт ответа человека, закреплён или с очередью",
  seat: "место не прочитано",
  bb: "bb не остановил или не заархивировал",
};
const KEPT_EN: Record<string, string> = {
  holds: "its seat holds a case, a line or a question",
  tree: "unsaved or unmerged work in its tree",
  opener: "no trace whether an agent or a person opened it",
  error: "its turn ended in an error",
  wanted: "awaits a person's answer, pinned, or has a queue",
  seat: "its seat was not read",
  bb: "bb did not stop or archive it",
};
const kept = (why: string | undefined, all: Record<string, string>): string =>
  why ? ` (${all[why] ?? why})` : "";

export const CHILDREN: Readonly<Record<Lang, ChildrenWords>> = {
  ru: {
    head: () => "[iskron · твои дочерние единицы] Требуют твоей руки:",
    unit: (u) => {
      const at = `с ${u.since}`;
      const work = u.room ? `, дело ${u.room}, ключ «${u.key ?? ""}»` : "";
      if (u.kind === "fell")
        return `упал: ${name(u, "роль")}${work} — ход кончился ошибкой, доля открыта, ${at}`;
      if (u.kind === "asleep")
        return `спит без будильника: ${name(u, "роль")}${work} — держит взятое и никого не ждёт, ${at}`;
      return `не отпущен: ${name(u, "роль")} — поднят мимо зова, ход кончен, ${at}${kept(u.kept, KEPT_RU)}`;
    },
    more: (n) => `… и ещё ${n}`,
    hand: () =>
      "Упавшего и уснувшего подтолкни словом его месту или роли в его деле; неотпущенного прими и погаси (место, тред, дочернее дело).",
    whole: (command) => `Весь пульс: ${command}`,
    status: (lead, units) => `единицы ведущего ${lead}: ${units}`,
    ended: (thread, title) => `чистый ручной тред ${thread} «${title}» кончен: ведущий ушёл`,
  },
  en: {
    head: () => "[iskron · your child units] These need your hand:",
    unit: (u) => {
      const at = `since ${u.since}`;
      const work = u.room ? `, case ${u.room}, key "${u.key ?? ""}"` : "";
      if (u.kind === "fell")
        return `fell: ${name(u, "role")}${work} — its turn ended in an error, its share is open, ${at}`;
      if (u.kind === "asleep")
        return `asleep with nothing to wake it: ${name(u, "role")}${work} — holds what it took and waits for nobody, ${at}`;
      return `not let go: ${name(u, "role")} — raised past a role's call, its turn is over, ${at}${kept(u.kept, KEPT_EN)}`;
    },
    more: (n) => `… and ${n} more`,
    hand: () =>
      "Nudge the fallen and the sleeping by a word to its seat or role in its case; accept the one not let go and put it out (seat, thread, child case).",
    whole: (command) => `The whole pulse: ${command}`,
    status: (lead, units) => `units of lead ${lead}: ${units}`,
    ended: (thread, title) => `clean thread ${thread} "${title}" ended: its lead is gone`,
  },
};
