// Слова ритуалов поставки (граф @nks/nks-dev, узел #9319, раздел РИТУАЛЫ): напоминания пуша и
// мержа, которые хуки плагина Claude Code и модуль ритуалов плагина OpenCode дописывают к
// исходу вызова, и слово раннего входа онбординга (#8018); разделы — заголовки AGENTS.md репо,
// узнанные по роду (patterns/sections.ts, #9351), не узнан — AGENTS.md без раздела. Слово старта и отказ memory-guard — PREPARE (одни слова на хук репо и поставку).
import type { Lang } from "../lang.ts";

export interface RiteWords {
  /** Заголовок раздела, на который ссылаются слова: стоит в теле AGENTS.md — язык слов ритуалов. */
  lifecycle: () => string;
  /** Пуш открыл или обновил PR; check — заголовок самопроверки этапа в AGENTS.md репо, если узнан (#9351). */
  push: (check?: string) => string;
  /**
   * Повторный пуш в ветку с открытым PR: отгрузки нет — самопроверка дельты, ревью раз на готовую
   * пачку, одной строкой; check — как у push.
   */
  again: (check?: string) => string;
  /**
   * Мерж форжи слил PR, ствол подтянут или пуш ушёл в ствол; holon — фокус-контур обложки, если
   * назван; heads — заголовки жизненного цикла и мержа в AGENTS.md репо, какие узнаны (#9351).
   */
  merge: (holon?: string, ...heads: (string | undefined)[]) => string;
  /** Старт, когда обложка называет только граф: контура и роли ещё нет — онбординг не окончен. */
  early: (graph: string) => string;
}

/** Заголовки AGENTS.md как стоят, в кавычках, через запятую; ни одного — пусто. */
const cite = (heads: (string | undefined)[]): string =>
  heads
    .filter(Boolean)
    .map((h) => `«${h}»`)
    .join(", ");

export const RITES: Readonly<Record<Lang, RiteWords>> = {
  ru: {
    lifecycle: () => "Жизненный цикл сессии",
    push: (check) =>
      `[iskron] пуш — не отгрузка. Исполни самопроверку и правила ревью/PR по AGENTS.md${check ? `, «${check}»` : ""}.`,
    again: (check) =>
      `[iskron] повторный пуш — не отгрузка: самопроверка дельты${check ? ` («${check}»)` : " по AGENTS.md"}; ревью — раз на готовую пачку.`,
    merge: (holon, ...heads) =>
      `[iskron] мерж: исполни акты после мержа по AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}${holon ? `; контур #${holon}` : ""}.`,
    early: (graph) =>
      `[iskron] граф ${graph}; контура и роли нет. Продолжи iskronify, «Первый граф», с недостающего шага; номера не выдумывай.`,
  },
  en: {
    lifecycle: () => "Session lifecycle",
    push: (check) =>
      `[iskron] a push ships nothing: self-check the diff, a vocabulary pass over the PR text; review — once per ready batch (AGENTS.md${check ? `, «${check}» and the review section` : ""}). Shipping is the merge.`,
    again: (check) =>
      `[iskron] a repeated push ships nothing new: self-check the delta${check ? ` («${check}»)` : " (AGENTS.md)"}; review — once per ready batch.`,
    merge: (holon, ...heads) =>
      `[iskron] merge — the after-merge acts of AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}: weave ${holon ? `holon #${holon}` : "the holon"}, advance the map, modes by evidence, close along the axis, reconcile, vocabulary pass; feedback reflection — if AGENTS.md calls for it; work by reference from an agent — only the transformation seed and the delivery modes.`,
    early: (graph) =>
      `[iskron] the AGENTS.md cover names graph ${graph}, with no holon and agent role in it yet — continue the onboarding: the «First graph» branch of the iskronify skill, from the missing step; do not invent holon or role numbers.`,
  },
};
