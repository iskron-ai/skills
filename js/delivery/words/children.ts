// Слова пульса дочерних единиц ведущего (граф @nks/nks-dev, узлы #14774, #14775): кто из
// поднятых от его имени упал, спит без будильника или не отпущен.
import type { Lang } from "../lang.ts";

export interface PulseUnit {
  kind: "fell" | "asleep" | "unreleased" | "retry" | "unclear";
  invite?: number;
  reason?: string;
  until?: string;
  thread?: string;
  title?: string;
  karta?: number;
  room?: string;
  key?: string;
  since: string;
}

export interface ChildrenWords {
  head: () => string;
  unit: (u: PulseUnit) => string;
  more: (n: number) => string;
  hand: () => string;
  status: (lead: string, units: string) => string;
}

const name = (u: PulseUnit, role: string): string =>
  [
    u.title && `«${u.title}»`,
    u.thread && `bb ${u.thread}`,
    !u.title && u.karta !== undefined && `${role} #${u.karta}`,
  ]
    .filter(Boolean)
    .join(", ");

export const CHILDREN: Readonly<Record<Lang, ChildrenWords>> = {
  ru: {
    head: () => "[iskron · твои дочерние единицы] Требуют твоей руки:",
    unit: (u) => {
      if (u.kind === "retry" || u.kind === "unclear")
        return `дело ${u.room}, зов [${u.invite}] — ${u.reason}. ${u.until ? `Мост проверит запуск до ${u.until}` : "Исход неясен, не дублируй зов"}`;
      const at = `с ${u.since}`;
      const work = u.room ? `, дело ${u.room}, ключ «${u.key ?? ""}»` : "";
      if (u.kind === "fell")
        return `упал: ${name(u, "роль")}${work} — ход кончился ошибкой, доля открыта, ${at}`;
      if (u.kind === "asleep")
        return `спит без будильника: ${name(u, "роль")}${work} — держит взятое и никого не ждёт, ${at}`;
      return `не отпущен: ${name(u, "роль")} — открыт под твоим тредом мимо зова роли, ход кончен, ${at}`;
    },
    more: (n) => `… и ещё ${n}`,
    hand: () =>
      "Упавшего и уснувшего подтолкни словом его месту или роли в его деле; неотпущенного прими и погаси (место, тред, дочернее дело), если поднял его ты: такой тред мог открыть и человек.",
    status: (lead, units) => `единицы ведущего ${lead}: ${units}`,
  },
  en: {
    head: () => "[iskron · your child units] These need your hand:",
    unit: (u) => {
      if (u.kind === "retry" || u.kind === "unclear")
        return `case ${u.room}, invite [${u.invite}] — ${u.reason}. ${u.until ? `The bridge checks until ${u.until}` : "Outcome unknown, do not repeat the call"}`;
      const at = `since ${u.since}`;
      const work = u.room ? `, case ${u.room}, key "${u.key ?? ""}"` : "";
      if (u.kind === "fell")
        return `fell: ${name(u, "role")}${work} — its turn ended in an error, its share is open, ${at}`;
      if (u.kind === "asleep")
        return `asleep with nothing to wake it: ${name(u, "role")}${work} — holds what it took and waits for nobody, ${at}`;
      return `not let go: ${name(u, "role")} — opened under your thread past a role's call, its turn is over, ${at}`;
    },
    more: (n) => `… and ${n} more`,
    hand: () =>
      "Nudge the fallen and the sleeping by a word to its seat or role in its case; accept the one not let go and put it out (seat, thread, child case) if you raised it: a person may have opened such a thread too.",
    status: (lead, units) => `units of lead ${lead}: ${units}`,
  },
};
