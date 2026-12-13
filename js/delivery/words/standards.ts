// Слова подачи кодовых стандартов рабочего графа (контур kind:standards, граф @nks/nks-dev,
// узлы #12880, #12887): подаются выше личных правил mind и ниже явных правил репозитория.
import type { Lang } from "../lang.ts";

export interface StandardsSliceWords {
  mark: () => string;
  head: (realm: string, holon: string, n: number) => string;
  foot: (realm: string, holon: string, cut: boolean, offset: number, narrow?: boolean) => string;
}

const RU_MARK = "Искрон · стандарты графа:";
const EN_MARK = "Iskron · graph standards:";

export const STANDARDS_SLICE: Readonly<Record<Lang, StandardsSliceWords>> = {
  ru: {
    mark: () => RU_MARK,
    head: (realm, holon, n) =>
      `${RU_MARK} общие нормы кода и инженерии (${realm}, контур #${holon}; ${n}). Держи их ниже явных правил и линтеров самого репозитория и выше личных предпочтений mind.`,
    foot: (realm, holon, cut, offset, narrow = false) =>
      narrow
        ? `Тело нормы — iskron_oracle(realm="${realm}", what="норма #N из контура стандартов #${holon}: полный текст и примеры", why="применить стандарт графа к задаче", provenance="срез стандартов графа при входе").` +
          (cut
            ? ` Подана первая страница; дальше — iskron_oracle(realm="${realm}", what="остальные нормы из контура стандартов #${holon} после первых ${offset}", why="проверить применимые стандарты графа", provenance="первая страница среза стандартов графа").`
            : "")
        : `Тело нормы — iskron_look(realm="${realm}", node_id="#N").` +
          (cut
            ? ` Подана первая страница; дальше — iskron_search(realm="${realm}", q="", context_holon="#${holon}", offset=${offset}).`
            : ""),
  },
  en: {
    mark: () => EN_MARK,
    head: (realm, holon, n) =>
      `${EN_MARK} shared coding and engineering standards (${realm}, holon #${holon}; ${n}). Keep them below the repository's own explicit rules and linters, and above personal mind preferences.`,
    foot: (realm, holon, cut, offset, narrow = false) =>
      narrow
        ? `A standard's body — iskron_oracle(realm="${realm}", what="standard #N from standards holon #${holon}: full text and examples", why="apply the graph standard to the task", provenance="delivered graph standards slice").` +
          (cut
            ? ` This is the first page; the rest — iskron_oracle(realm="${realm}", what="remaining standards in holon #${holon} past the first ${offset}", why="check applicable graph standards", provenance="first page of graph standards slice").`
            : "")
        : `A standard's body — iskron_look(realm="${realm}", node_id="#N").` +
          (cut
            ? ` This is the first page; the rest — iskron_search(realm="${realm}", q="", context_holon="#${holon}", offset=${offset}).`
            : ""),
  },
};
