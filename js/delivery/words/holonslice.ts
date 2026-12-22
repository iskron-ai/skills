// Слова подачи правил холона репозитория и его крий приёмки slice:reality (граф @nks/nks-dev,
// узлы #13631, #12886): контур из .iskron.yaml говорит сессии свои нормы и чем принимается работа.
import type { Lang } from "../lang.ts";

export interface HolonSliceWords {
  mark: () => string;
  rules: (realm: string, holon: string, n: number) => string;
  unmarked: (realm: string, holon: string) => string;
  checks: (realm: string, holon: string, n: number) => string;
  foot: (realm: string, holon: string, cut: boolean, narrow?: boolean) => string;
}

const RU_MARK = "Искрон · контур репозитория:";
const EN_MARK = "Iskron · repository holon:";

export const HOLON_SLICE: Readonly<Record<Lang, HolonSliceWords>> = {
  ru: {
    mark: () => RU_MARK,
    rules: (realm, holon, n) =>
      `${RU_MARK} правила контура (${realm}, #${holon}; ${n}). Держи их наравне с AGENTS.md этого репозитория и выше стандартов графа и личных правил mind.`,
    unmarked: (realm, holon) =>
      `${RU_MARK} в контуре нет помеченных правил (${realm}, #${holon}): принципы в нём есть, метки attrs.slice="agents" нет ни на одном. Правила для агента помечает стюард контура.`,
    checks: (realm, holon, n) =>
      `${RU_MARK} приёмка контура — крии slice:reality (${realm}, #${holon}; ${n}). Заявку о поведении принимай прогоном такой крии на её носителе, не перечитыванием.`,
    foot: (realm, holon, cut, narrow = false) =>
      (narrow
        ? `Тело — iskron_oracle(realm="${realm}", what="узел #N контура #${holon}: полный текст", why="применить правило или приёмку контура", provenance="срез контура при входе").`
        : `Тело — iskron_look(realm="${realm}", node_id="#N").`) +
      (cut ? ` Подана первая страница; остальное — в контуре #${holon}.` : ""),
  },
  en: {
    mark: () => EN_MARK,
    rules: (realm, holon, n) =>
      `${EN_MARK} holon rules (${realm}, #${holon}; ${n}). Keep them on par with this repository's AGENTS.md and above graph standards and personal mind rules.`,
    unmarked: (realm, holon) =>
      `${EN_MARK} no marked rules in the holon (${realm}, #${holon}): it holds principles, none carries attrs.slice="agents". The holon's steward marks the rules meant for agents.`,
    checks: (realm, holon, n) =>
      `${EN_MARK} holon acceptance — slice:reality kriyas (${realm}, #${holon}; ${n}). Accept a behaviour claim by running such a kriya on its carrier, not by rereading.`,
    foot: (realm, holon, cut, narrow = false) =>
      (narrow
        ? `A body — iskron_oracle(realm="${realm}", what="node #N of holon #${holon}: full text", why="apply the holon's rule or acceptance", provenance="holon slice at entry").`
        : `A body — iskron_look(realm="${realm}", node_id="#N").`) +
      (cut ? ` This is the first page; the rest lives in holon #${holon}.` : ""),
  },
};
