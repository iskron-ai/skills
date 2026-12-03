// Слово отказа загрузке скилла вне корпуса места-спутника (#12115).
import type { Lang } from "../lang.ts";

export interface SkillCorpusWords {
  /** corpus — имена корпуса через запятую. */
  refused: (skill: string, corpus: string) => string;
}

export const SKILL_CORPUS: Readonly<Record<Lang, SkillCorpusWords>> = {
  ru: {
    refused: (skill, corpus) =>
      `Скилл ${skill} не грузится на месте-спутнике (группы graph,case). Корпус спутника: ${corpus}.`,
  },
  en: {
    refused: (skill, corpus) =>
      `Skill ${skill} does not load on a satellite seat (groups graph,case). The satellite corpus: ${corpus}.`,
  },
};
