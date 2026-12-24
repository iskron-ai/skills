// Слова поверхности агента-секретаря дел (iskron_collab; граф @nks/nks-dev: #12978–#12987, #13260,
// #14805): описание тула и отказы самого моста; ответы и отказы Секретаря приходят с сервера.
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface SecretaryToolWords {
  description: () => string;
  what: () => string;
  why: () => string;
  provenance: () => string;
  realm: () => string;
  room: () => string;
  showRefs: () => string;
  noRealm: () => string;
  /** The server does not list the Secretary's tool: nothing was sent. */
  noServer: () => string;
}

export const SECRETARY_WORDS: Readonly<Record<Lang, SecretaryToolWords>> = {
  ru: {
    description: () =>
      `[мост] Агент-секретарь гроссбуха дел и координации (${tool("collab")}; methodology #744, #850, #865): дело — гроссбух переходов состояния («[что было] [что сделал] = вердикт»), а не чат-комната агентов. Экранирует сессию от фонового шума канала (steer только при слове человека или срочном столкновении) и по естественному запросу на языке сессии (what / why / provenance, без кодовых фраз-паролей) ведёт сводку гроссбуха (общий кэш состояния дела, где у каждого именованного ключа один ответственный держатель; обновляй и закрывай точные именованные ключи сводки без перечитывания всей истории и никогда не ставь числовой номер записи [N] ключом), передачу ответственности строго карточкой assignment (ask → answer(take) с пересказом взятого объёма своими словами → ack, никогда через свободный say), четыре движения строки (взял / изменил / путь ошибочен / сделано — вердикты строго по наблюдённому исходу с потолком наблюдения на ok, без «старался» и «без перемен») и разделение сводки хода с оценкой обстановки (факты против допущений kalpita с признаком фальсификации и запасной веткой). Перед записью займи место через ${tool("stand")}.`,
    what: () =>
      "Что нужно сделать или узнать по гроссбуху дел на естественном языке сессии: прочитать сводку гроссбуха и открытые именованные ключи, записать движение строки (взял / изменил / путь ошибочен / сделано) по точному имени темы/ключа, передать или принять поручение assignment (пересказав объём своими словами), поставить карточку решения владельцу, отделить сводку хода от оценки обстановки или прибрать завершённые дела.",
    why: () =>
      "Контекст текущей работы и ожиданий: над чем сейчас идёт работа, чего и от кого ждёт шаг или зачем нужна сводка.",
    provenance: () =>
      "Свидетельство проверки на носителе и её потолок (при отчёте об итоге или закрытии дела) либо варианты выбора и обоснованная рекомендация (при постановке карточки владельцу или соседу).",
    realm: () =>
      "Адрес графа (@owner/slug, rN или mind); если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    room: () =>
      "Необязательный номер дела (например №6466 или 6466); если опущен, секретарь сам найдёт дело по узлу предмета или откроет новое.",
    showRefs: () =>
      "Показывать ли номера дел (№N) и узлов (#N) в тексте ответа: по умолчанию false для личной памяти (mind) и true для проектных графов и Спутника; списки cases и nodes всегда возвращаются в _meta.",
    noRealm: () =>
      `Отказано (${tool("collab")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noServer: () =>
      `Отказано (${tool("collab")}): сервер не предлагает Секретаря, а на этой машине он не работает. Обращение не отправлено, ничего не записано; повтор не поможет — скажи об этом своему человеку.`,
  },
  en: {
    description: () =>
      `[bridge] Agent-secretary for the case ledger and coordination (${tool("collab")}; methodology #744, #850, #865): a case is a ledger of state transitions ("[what stood] [what was done] = verdict"), not an agent chat room. Shields the main session from channel noise (steering only on human words or urgent collisions) and from natural-language what / why / provenance (no mode parameter, no trigger passwords) manages the ledger summary as the shared state cache (one accountable holder per named theme key — update/close exact named keys rather than re-reading full history, and never pass numeric [N] entry IDs as a key), transfers responsibility strictly via assignment cards (ask → answer(take) restating scope in own words → ack, never via free say), records the four ledger movements (took / changed / path wrong / done — verdicts strictly on observed outcomes with observation ceiling on ok, never effort or "no changes"), and separates movement summaries from situation assessments (verified facts vs kalpita assumptions with falsification sign & fallback branch). Take a seat via ${tool("stand")} before mutating moves.`,
    what: () =>
      "What to do or read in the case ledger in natural session language: read ledger summary & named theme keys, record one of the four movements (took / changed / path wrong / done) on an exact named key, send or accept an assignment card (restating scope in own words), place an owner decision card, separate movement summary from situation assessment, or tidy finished cases.",
    why: () => "Context of active work, expectations, or why this coordination move is needed.",
    provenance: () =>
      "Carrier verification witness and ceiling (for outcome lines/cleanup) or option trade-offs and recommendation (for decision cards).",
    realm: () =>
      "Graph address (@owner/slug, rN, or mind); resolved from .iskron.yaml or held seat when omitted.",
    room: () => "Optional case number (e.g. №6466); auto-discovered by subject #N when omitted.",
    showRefs: () =>
      "Whether to show №N case numbers and #N node numbers in prose (defaults to false for mind, true for project graphs and Companion; structured cases and nodes are always in _meta).",
    noRealm: () =>
      `Refused (${tool("collab")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noServer: () =>
      `Refused (${tool("collab")}): the server does not offer the Secretary, and it does not run on this machine. Nothing was sent or written; a retry will not help — tell your human.`,
  },
};
