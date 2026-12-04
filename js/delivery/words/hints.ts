// Слова блока пропущенных подсказок в побудке места (shared/hints.ts; граф @nks/nks-dev, #6751).
import type { Lang } from "../lang.ts";

export interface HintWords {
  /** Заголовок блока: подсказки, чей ход после них ещё не сделан. */
  head: () => string;
  /** Строка узлов подсказки — куда идти. */
  nodes: (list: string) => string;
}

export const HINTS: Readonly<Record<Lang, HintWords>> = {
  ru: {
    head: () => "Пропущенные подсказки — ход по ним ещё не сделан:",
    nodes: (list) => `  узлы: ${list}`,
  },
  en: {
    head: () => "Missed hints — their move is not made yet:",
    nodes: (list) => `  nodes: ${list}`,
  },
};
