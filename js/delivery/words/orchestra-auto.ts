// Localized auto-continuation and due-alarm prompts for dormant orchestrator runs (#15067, #6633).
import type { Lang } from "../lang.ts";
import type { NarrowBriefMode } from "./orchestra.ts";

export interface OrchestraAutoWords {
  unfinishedContinue: (
    room: string,
    key: string,
    attempt: number,
    narrowMode?: NarrowBriefMode,
  ) => string;
  dueContinue: (room: string, key: string, narrowMode?: NarrowBriefMode) => string;
  stalledSignal: (key: string, attempts: number) => string;
}

const narrowRu = (mode?: NarrowBriefMode): string =>
  mode
    ? ` (узкий режим: скиллы ${mode === "graph_collab" ? "collab" : mode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})`
    : "";

const narrowEn = (mode?: NarrowBriefMode): string =>
  mode
    ? ` (narrow mode: skills ${mode === "graph_collab" ? "collab" : mode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})`
    : "";

export const ORCHESTRA_AUTO: Record<Lang, OrchestraAutoWords> = {
  ru: {
    unfinishedContinue: (room, key, attempt, narrowMode) =>
      `Автопродолжение хода (попытка ${attempt}): в деле ${room} осталась открытая строка «${key}» (partial) без исходящего вопроса ask, живого дочернего дела и срока due${narrowRu(narrowMode)}. Доделай работу до исхода ok/bad либо поставь ask / due.`,
    dueContinue: (room, key, narrowMode) =>
      `Будильник due: в деле ${room} наступил срок по строке «${key}»${narrowRu(narrowMode)}. Встань на прежнее место, проверь состояние и доведи строку до исхода ok/bad либо обнови срок due.`,
    stalledSignal: (key, attempts) =>
      `Остановка хода (unfinished_turn_stalled): после ${attempts} автопродолжений строка «${key}» осталась в partial без ask, дочернего дела и срока due.`,
  },
  en: {
    unfinishedContinue: (room, key, attempt, narrowMode) =>
      `Auto-continuation (attempt ${attempt}): case ${room} still has open partial line "${key}" with no outgoing ask, open child case, or due timer${narrowEn(narrowMode)}. Finish the work to ok/bad or post an ask / due.`,
    dueContinue: (room, key, narrowMode) =>
      `Due alarm: the due timer for line "${key}" in case ${room} has elapsed${narrowEn(narrowMode)}. Take your same seat, check progress, and finish the line to ok/bad or update due.`,
    stalledSignal: (key, attempts) =>
      `Turn stalled (unfinished_turn_stalled): after ${attempts} auto-continuations, line "${key}" remains partial with no ask, open child case, or due timer.`,
  },
};
