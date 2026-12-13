// Слова подачи правил человека из mind в ход (ядро shared/mindslice.ts, граф @nks/nks-dev, узлы
// #9817, #9816; риски #9818 — утечка, #9819 — объём). Каждое слово начинается меткой `mark`:
// по ней блок находят в ответе iskron_stand.
import type { Lang } from "../lang.ts";

export interface MindSliceWords {
  /** Начало каждого слова подачи. */
  mark: () => string;
  /** Шапка блока строк: сколько правил подано. */
  head: (n: number) => string;
  /**
   * Хвост блока: где тело; cut — выдача упёрлась в limit, offset — следующая страница; narrow —
   * узкий профиль оракула без сырых тулов графа: тело и шаги способа — через оракула (#13150).
   */
  foot: (cut: boolean, offset: number, narrow?: boolean) => string;
  empty: () => string;
  /** Личная память не готова: readiness говорит personal_mind missing (нет графа или карты человека). */
  absent: () => string;
  /** Readiness не назвал признака своего графа: mind не читается. */
  unknown: () => string;
  /** Отказ readiness или поиска; why — его проза. */
  unread: (why: string) => string;
  /** Повторный stand того же держания: правила уже поданы этой сессии, не перечитываются (#12076). */
  repeated: () => string;
}

const RU_MARK = "Искрон · личное человека:";
const EN_MARK = "Iskron · the human's own:";
const LOOK = 'iskron_look(realm="mind", node_id="#N")';
const NEXT = (offset: number) =>
  `iskron_search(realm="mind", q="", attrs_filter="slice:agents,ways", offset=${offset})`;
const ORACLE_RU =
  'iskron_oracle(realm="mind", what="<имя правила или способа>: полное описание и все шаги способа", why=<зачем>, provenance=<основание>)';
const ORACLE_EN =
  'iskron_oracle(realm="mind", what="<rule or way name>: the full description and every step of the way", why=<why>, provenance=<basis>)';
const NEXT_RU =
  'следующую страницу среза agents,ways — через тот же iskron_oracle(realm="mind", …)';
const NEXT_EN =
  'the next page of the slice agents,ways — through the same iskron_oracle(realm="mind", …)';

export const MIND_SLICE: Readonly<Record<Lang, MindSliceWords>> = {
  ru: {
    mark: () => RU_MARK,
    head: (n) =>
      `${RU_MARK} его правила работы с агентами (mind, срез agents,ways; ${n}). Держи их ниже правил проекта. Личное: в дело правило приводи, только когда оно описывает это дело; в брифы, PR, граф проекта и коммиты не переносится.`,
    foot: (cut, offset, narrow) =>
      narrow
        ? `Тело правила и все шаги способа — ${ORACLE_RU}.` +
          (cut ? ` Подана первая страница; дальше — ${NEXT_RU}.` : "")
        : `Тело правила — ${LOOK}.` +
          (cut ? ` Подана первая страница; дальше — ${NEXT(offset)}.` : ""),
    empty: () => `${RU_MARK} в mind нет правил среза agents,ways.`,
    absent: () =>
      `${RU_MARK} личная память не готова (нет своего графа mind или карты человека) — правила не поданы.`,
    unknown: () =>
      `${RU_MARK} свой граф mind не подтверждён (iskron_me readiness) — срез правил не прочитан, работа идёт без него.`,
    unread: (why) => `${RU_MARK} срез правил из mind не прочитан (${why}) — работа идёт без него.`,
    repeated: () =>
      `${RU_MARK} правила работы с агентами уже поданы выше в этой сессии (то же держание места). После сжатия контекста — iskron_stand(realm=<свой граф>, context_restored=true): ответ подаст их заново.`,
  },
  en: {
    mark: () => EN_MARK,
    head: (n) =>
      `${EN_MARK} their rules for working with agents (mind, slice agents,ways; ${n}). Keep them below the project's rules. Personal: cite a rule in a case only when it describes that case; it never goes into briefs, PRs, the project's graph or commits.`,
    foot: (cut, offset, narrow) =>
      narrow
        ? `A rule's body and every step of a way — ${ORACLE_EN}.` +
          (cut ? ` This is the first page; the rest — ${NEXT_EN}.` : "")
        : `A rule's body — ${LOOK}.` +
          (cut ? ` This is the first page; the rest — ${NEXT(offset)}.` : ""),
    empty: () => `${EN_MARK} mind holds no rules of the slice agents,ways.`,
    absent: () =>
      `${EN_MARK} personal memory is not ready (no own mind graph or no card of the human) — no rules given.`,
    unknown: () =>
      `${EN_MARK} no own mind graph confirmed (iskron_me readiness) — the rules slice was not read; the work goes on without it.`,
    unread: (why) =>
      `${EN_MARK} the rules slice of mind was not read (${why}) — the work goes on without it.`,
    repeated: () =>
      `${EN_MARK} their rules for working with agents were given above in this session (the same hold of the seat). After a context compaction — iskron_stand(realm=<your graph>, context_restored=true): its answer gives them again.`,
  },
};
