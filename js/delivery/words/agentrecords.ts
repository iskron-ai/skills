// Слова подачи записей для агентов по этапам (граф @nks/nks-dev, узлы #14574, #14597): шапка
// называет этап, запись идёт целиком, остаток ждёт следующего слова моста.
import type { Lang } from "../lang.ts";
import { tool } from "../protocol.ts";
import type { Stage } from "../stages.ts";

export interface AgentRecordsWords {
  /** Начало каждого слова подачи: по нему блок находят в ответе занятия места. */
  mark: () => string;
  head: (stage: Stage, n: number) => string;
  /** Записи личного графа: их не переносят в общее. */
  personal: () => string;
  /** Этапы впереди, у которых есть записи: промах узнавания перестаёт быть немым (#14820). */
  ahead: (stages: string, read: string) => string;
  aheadStage: (stage: Stage, n: number) => string;
  /** Как прочесть их самому: контур папки, контуры выше, личный граф; сессия без тулов графа. */
  readSelf: (realm: string, holon: string, stage: Stage) => string;
  readAbove: (holons: string) => string;
  readMind: (realm: string) => string;
  readNarrow: () => string;
  /** Не вошедшее в предел ответа: придёт следующим словом. */
  left: (n: number) => string;
  /** Запись длиннее самого широкого слова: её не режут, а называют. */
  tooLong: (node: string, kb: string) => string;
  /** Первый вызов этапа не исполнен: прочти и повтори. */
  halted: () => string;
  /** Записи правки приходят после неё. */
  after: () => string;
  /** Харнес остановить вызов не даёт: слово пришло после действия. */
  late: () => string;
  /** Источники, которых граф не отдал: мост прочтёт их к следующему слову. */
  unread: (holons: string, mind: boolean) => string;
  /** Мост не ответил на вопрос плагина о правилах запуска: старше его или не отвечает. */
  noAnswer: () => string;
  /** Своего графа mind у человека нет: дверь заводит его на старте. */
  absent: () => string;
  /** Правила запуска уже поданы этой сессии. */
  repeated: () => string;
}

const RU: Record<Stage, string> = {
  start: "запуск сессии",
  branch: "создание ветки или рабочего дерева",
  edit: "правка файлов",
  push: "пуш и открытие PR",
  merge: "влитие и выпуск",
  human: "вопрос или сообщение человеку",
  subagent: "запуск субагента",
  verify: "проверка сделанного",
  finish: "конец работы",
};
const EN: Record<Stage, string> = {
  start: "session start",
  branch: "creating a branch or a work tree",
  edit: "editing files",
  push: "pushing and opening a PR",
  merge: "merging and releasing",
  human: "a question or a message to a human",
  subagent: "launching a subagent",
  verify: "checking what was done",
  finish: "end of the work",
};

/** Вызов, которым агент читает записи этапа сам. */
const search = (realm: string, holon: string, stage: Stage): string =>
  `${tool("search")}(realm="${realm}", q="", context_holon="${holon}", attrs_filter="slice:agents;stage:${stage}")`;

export const AGENT_RECORDS: Readonly<Record<Lang, AgentRecordsWords>> = {
  ru: {
    mark: () => "Искрон · правила",
    head: (stage, n) => `Искрон · правила этапа: ${RU[stage]} (${n}).`,
    personal: () =>
      "Дальше — личные правила твоего человека: они ниже правил проекта и не переносятся в брифы, PR, граф проекта и коммиты.",
    ahead: (stages, read) =>
      `Искрон · правила есть и у других этапов: ${stages}. Мост принесёт их с первым таким действием. Не принёс — ${read}.`,
    aheadStage: (stage, n) => `${stage} — ${RU[stage]} (${n})`,
    readSelf: (realm, holon, stage) =>
      `найди сам: ${search(realm, holon, stage)} — поиск даёт номера, текст каждой записи прочти целиком через ${tool("look")}`,
    readAbove: (holons) => `так же контуры ${holons}`,
    readMind: (realm) => `личные — realm="${realm}" без context_holon`,
    readNarrow: () => `спроси о правилах этого этапа через ${tool("oracle")}`,
    left: (n) => `Ещё записей этого этапа: ${n} — придут со следующим словом моста.`,
    tooLong: (node, kb) =>
      `Текст этого правила (${kb} КБ) длиннее ответа моста и здесь не приведён: до работы прочти узел ${node} целиком.`,
    halted: () => "Вызов не исполнен: прочти правила выше и повтори его. Второй раз он пройдёт.",
    after: () => "Правка уже сделана: сверь её с правилами выше.",
    late: () => "Действие уже сделано: сверь его с правилами выше и поправь, если разошлось.",
    unread: (holons, mind) =>
      `Искрон · правила не прочитаны: ${[holons && `контур ${holons}`, mind && "личный граф человека"].filter(Boolean).join(", ")} — мост прочтёт их к следующему слову, работа идёт без них.`,
    noAnswer: () =>
      "Искрон: мост не отдал правил проекта и человека. Скажи об этом человеку: мост, вероятно, старше плагина — нужны обновление (`node ~/.iskron-bridge/iskron-bridge.mjs update`) и перезапуск сессии. До того правила проекта прочти в графе сам: записи с признаком `slice:agents` в контуре `holon` из `.iskron.yaml`.",
    absent: () =>
      "Искрон · правила человека: личная память не готова (нет своего графа mind) — личных правил нет.",
    repeated: () =>
      "Искрон · правила запуска уже поданы выше в этой сессии. После сжатия контекста они придут снова сами.",
  },
  en: {
    mark: () => "Iskron · rules",
    head: (stage, n) => `Iskron · rules of the stage: ${EN[stage]} (${n}).`,
    personal: () =>
      "Next — your human's personal rules: they rank below the project's and never go into briefs, PRs, the project's graph or commits.",
    ahead: (stages, read) =>
      `Iskron · rules stand for other stages too: ${stages}. The bridge brings them with the first such action. If it did not — ${read}.`,
    aheadStage: (stage, n) => `${stage} — ${EN[stage]} (${n})`,
    readSelf: (realm, holon, stage) =>
      `find them yourself: ${search(realm, holon, stage)} — the search gives the numbers, read the text of each record whole with ${tool("look")}`,
    readAbove: (holons) => `the same for the holons ${holons}`,
    readMind: (realm) => `the personal ones — realm="${realm}" without context_holon`,
    readNarrow: () => `ask ${tool("oracle")} for the rules of that stage`,
    left: (n) => `More records of this stage: ${n} — they come with the bridge's next word.`,
    tooLong: (node, kb) =>
      `The text of this rule (${kb} KB) is longer than an answer of the bridge and is not given here: read the node ${node} whole before the work.`,
    halted: () =>
      "The call was not made: read the rules above and repeat it. It will pass next time.",
    after: () => "The edit is already made: check it against the rules above.",
    late: () =>
      "The action is already done: check it against the rules above and mend what differs.",
    unread: (holons, mind) =>
      `Iskron · rules not read: ${[holons && `holon ${holons}`, mind && "the human's own graph"].filter(Boolean).join(", ")} — the bridge reads them for its next word; the work goes on without them.`,
    noAnswer: () =>
      "Iskron: the bridge gave no rules of the project and the human. Tell the human: the bridge is probably older than the plugin — an update (`node ~/.iskron-bridge/iskron-bridge.mjs update`) and a restart of the session are needed. Until then read the project's rules in the graph yourself: the records marked `slice:agents` in the `holon` of `.iskron.yaml`.",
    absent: () =>
      "Iskron · rules of the human: personal memory is not ready (no own mind graph) — no personal rules.",
    repeated: () =>
      "Iskron · rules of the start were given above in this session. After a context compaction they come again by themselves.",
  },
};
