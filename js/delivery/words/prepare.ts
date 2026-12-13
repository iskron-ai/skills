// Подкоманда prepare: подготовка репо шагом моста без модели (граф @nks/nks-dev, узлы #9319,
// #12949; форма привязки — #12877). Слова отказов, заготовки REALITY.md, хука старта и сообщения
// memory-guard (образец — skills/establish-mcp/references/hooks.md), и что осталось модели.
import type { Lang } from "../lang.ts";
import { type PrepareAddr, RITUAL_START } from "./ritualstart.ts";

export type { PrepareAddr };

/** Что осталось модели — по ключу пункта ответа. */
export type PrepareLeft =
  | "cover.graph"
  | "cover.holon"
  | "cover.agent_role"
  | "cover.contract"
  | "cover.flat"
  | "cover.repeat"
  | "cover.rituals"
  | "CLAUDE.md"
  | "hook.start"
  | "hook.guard"
  | "hook.push"
  | "hook.merge"
  | "opencode.rituals";

export interface PrepareWords {
  usage: () => string;
  badArg: (flag: string, value: string) => string;
  notRepo: (dir: string) => string;
  foreign: (file: string) => string;
  unparsed: (file: string) => string;
  /** Заготовка REALITY.md целиком; caseNo — номер дела выравнивания, если назван. */
  reality: (caseNo?: string) => string;
  /** Текст хука старта; в echo '…' его кладёт ядро, экранируя апострофы. */
  start: (a: PrepareAddr) => string;
  /**
   * Сообщение memory-guard; graph — rN обложки (полного адреса без сети нет); section — заголовок
   * раздела персистентности из AGENTS.md репо (#9351), null — не узнан (AGENTS.md без раздела),
   * не передан — раздел шаблона (хук репо, который пишет prepare по шаблону). layout — так же
   * подпись раскладки репо (дом ловушек, #9913): null — её нет, не передана — шаблонная.
   */
  guard: (graph: string, section?: string | null, layout?: string | null) => string;
  /** keys — названные дважды ключи обложки (cover.repeat) или незнакомые ритуалы (cover.rituals). */
  left: (item: PrepareLeft, keys?: string) => string;
  /** Стоящий хук-скрипт, который prepare не узнал как хук этого рода: своего рядом не пишет. */
  unread: (item: PrepareLeft, hook: string) => string;
  heavyAgents: (bytes: number, names: string[], stamp: boolean) => string;
  /** Метка строки текстового ответа: сделано, уже стояло, осталось модели. */
  head: (kind: "done" | "kept" | "left") => string;
}

// Ритуал, который репо держит своим, а несёт поставка: снять — переход контракта 39 (#9319);
// ветки иных родов (гейт мержа nks-mcp, #6688, риск #7601) переход оставляет.
const RITE_RU = (what: string, where: string): string =>
  `свой ${what} в ${where} — ритуалы несёт поставка, а при своём она молчит: сними его, а в скрипте с ветками иных родов — лишь ветку этого (справка references/hooks.md скилла establish-mcp)`;
const RITE_EN = (what: string, where: string): string =>
  `the repo's own ${what} in ${where} — the delivery carries the rituals and keeps silent beside its own: take it off, and in a script with branches of other kinds only this one's branch (establish-mcp skill, references/hooks.md)`;
const PLUGIN_RU =
  "свой плагин ритуалов в .opencode/plugins — ритуалы несёт поставка, а при нём она молчит: сними его, а если он несёт ветки иных родов (гейт мержа и подобное) — сними в нём лишь старт, пуш, мерж и memory-guard, остальное оставь файлом с именем без «ritual» (справка references/harness-surfaces.md скилла establish-mcp)";
const PLUGIN_EN =
  "the repo's own rituals plugin in .opencode/plugins — the delivery carries the rituals and keeps silent beside it: take it off, and if it carries branches of other kinds (a merge gate and the like) take off only start, push, merge and the memory guard and keep the rest in a file named without «ritual» (establish-mcp skill, references/harness-surfaces.md)";

export const PREPARE: Readonly<Record<Lang, PrepareWords>> = {
  ru: {
    usage: () =>
      "использование: prepare [--dir <папка>] [--graph <@owner/slug|rN>] [--holon N] [--agent-role N] [--mode repo|stealth|registry] [--ensure] [--roles] [--name <имя>] [--mute-onboard|--unmute-onboard] [--global] [--json] [--lang en|ru]\n",
    badArg: (flag, value) => `${flag}: «${value}» — не та форма; справка — prepare --help`,
    notRepo: (dir) => `${dir} — каталог не существует: готовить нечего, ничего не записано`,
    foreign: (file) =>
      `${file} несёт обложку другой поставки — смену поставки решает человек, ничего не записано`,
    unparsed: (file) => `${file} не разбирается — ничего не записано`,
    reality: (caseNo) =>
      `# Reality — против чего проверяется заявка\n\nНосители ещё не установлены${caseNo ? `; дело выравнивания №${caseNo}` : ""}. До их установления поведенческие заявки не принимаются.\n`,
    start: (a) => RITUAL_START.ru.start(a),
    guard: (g, s, l) => RITUAL_START.ru.guard(g, s, l),
    left: (item, keys) =>
      ({
        "cover.repeat": `ключ ${keys} стоит во фронтматтере AGENTS.md дважды — строгий YAML его отвергает, AGENTS.md не тронут: оставь одно значение и повтори prepare`,
        "cover.rituals": `ритуал ${keys} в поле rituals: обложки поставка не знает — он ничего не включает; её ритуалы: start push merge guard turn. Исправь имя или сними его`,
        "cover.graph": "граф не назван — --graph rN (iskron_realm action=list), скилл onboarding",
        "cover.holon":
          "контур не назван — --holon N: поиск контура по атрибуту repository или его заведение",
        "cover.agent_role":
          "роль не названа — --agent-role N: стюард контура (iskron_search steward_of) или её заведение",
        "cover.contract": "контракт не назван — --contract N последним вызовом прогона (Шаг 7)",
        "cover.flat":
          "прежняя плоская обложка стоит рядом с блоком — слоты-суждения перенеси в «Проект», плоские ключи сними",
        "CLAUDE.md":
          "CLAUDE.md — свой файл, не указатель: содержимое влей в AGENTS.md и замени указателем (Шаг 7)",
        "hook.start": RITE_RU("хук старта", ".claude/settings.json"),
        "hook.guard": "memory-guard ждёт графа в обложке — повтори prepare с --graph",
        "hook.push": RITE_RU("хук пуша", ".claude/settings.json"),
        "hook.merge": RITE_RU("хук мержа", ".claude/settings.json"),
        "opencode.rituals": PLUGIN_RU,
      })[item],
    unread: (item, hook) =>
      item === "hook.guard"
        ? `стоит «${hook}», и prepare не узнал, memory-guard ли это, — своего рядом не поставил: прочти скрипт; это он — ничего не делай, нет — сверь со справкой references/hooks.md скилла establish-mcp`
        : `стоит «${hook}», и prepare не узнал, хук старта ли это: прочти скрипт; это он — сними (старт несёт поставка, а при своём она молчит), нет — ничего не делай`,
    heavyAgents: (bytes, names, stamp) =>
      `${bytes} байт; имён сырых инструментов: ${names.length}; встроены ${[...names, ...(stamp ? ["штамп iskronify"] : [])].join(", ")}. Проверь сокращение для узкого профиля: skills/iskron/references/repo-setup.md; файл не изменён`,
    head: (kind) => ({ done: "сделано", kept: "уже стоит", left: "модели" })[kind],
  },
  en: {
    usage: () =>
      "usage: prepare [--dir <folder>] [--graph <@owner/slug|rN>] [--holon N] [--agent-role N] [--mode repo|stealth|registry] [--ensure] [--roles] [--name <name>] [--mute-onboard|--unmute-onboard] [--global] [--json] [--lang en|ru]\n",
    badArg: (flag, value) => `${flag}: "${value}" is not the right form; see prepare --help`,
    notRepo: (dir) => `${dir} is not an existing directory: nothing to prepare, nothing written`,
    foreign: (file) =>
      `${file} carries another delivery's cover — switching deliveries is the person's call, nothing written`,
    unparsed: (file) => `${file} does not parse — nothing written`,
    reality: (caseNo) =>
      `# Reality — what a claim is checked against\n\nCarriers are not established yet${caseNo ? `; alignment case №${caseNo}` : ""}. Until they are, behavioral claims are not accepted.\n`,
    start: (a) => RITUAL_START.en.start(a),
    guard: (g, s, l) => RITUAL_START.en.guard(g, s, l),
    left: (item, keys) =>
      ({
        "cover.repeat": `the key ${keys} stands twice in the front matter of AGENTS.md — strict YAML refuses it, AGENTS.md is untouched: keep one value and run prepare again`,
        "cover.rituals": `the delivery knows no ritual ${keys} in the cover's rituals: field — it switches nothing on; its rituals: start push merge guard turn. Fix the name or drop it`,
        "cover.graph": "no graph named — --graph rN (iskron_realm action=list), onboarding skill",
        "cover.holon":
          "no holon named — --holon N: find the holon by its repository attribute or create it",
        "cover.agent_role":
          "no role named — --agent-role N: the holon's steward (iskron_search steward_of) or create it",
        "cover.contract": "no contract named — --contract N in the run's last call (Step 7)",
        "cover.flat":
          "the former flat cover stands beside the block — move judgment slots into «Project», drop the flat keys",
        "CLAUDE.md":
          "CLAUDE.md is a file of its own, not a pointer: merge its content into AGENTS.md and replace it with the pointer (Step 7)",
        "hook.start": RITE_EN("start hook", ".claude/settings.json"),
        "hook.guard":
          "memory-guard waits for a graph in the cover — run prepare again with --graph",
        "hook.push": RITE_EN("push hook", ".claude/settings.json"),
        "hook.merge": RITE_EN("merge hook", ".claude/settings.json"),
        "opencode.rituals": PLUGIN_EN,
      })[item],
    unread: (item, hook) =>
      item === "hook.guard"
        ? `"${hook}" stands, and prepare could not tell whether it is the memory-guard — none of its own was put beside it: read the script; if it is, do nothing, if not, check establish-mcp skill (references/hooks.md)`
        : `"${hook}" stands, and prepare could not tell whether it is the start hook: read the script; if it is, take it off (the delivery carries the start and keeps silent beside its own), if not, do nothing`,
    heavyAgents: (bytes, names, stamp) =>
      `${bytes} bytes; ${names.length} raw tool names; inlines ${[...names, ...(stamp ? ["old contract stamp"] : [])].join(", ")}. Review the narrow-profile reduction guide: skills/iskron/references/repo-setup.md; file unchanged`,
    head: (kind) => ({ done: "done", kept: "already there", left: "for the model" })[kind],
  },
};
