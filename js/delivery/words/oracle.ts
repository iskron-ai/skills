// Слова инструмента iskron_oracle, отказов узкого набора возможностей, санитайзера словаря
// и ограды скрытых скиллов (граф @nks/nks-dev, узлы #12951–#12956, #12972–#12975).
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface OracleToolWords {
  description: () => string;
  intent: () => string;
  mode: () => string;
  basis: () => string;
  evidence: () => string;
  anchors: () => string;
  realm: () => string;
  cwd: () => string;
  outsideCapability: (name: string, caps: string, shown: string) => string;
  startWord: (graph: string, holon?: string, role?: string) => string;
  noRealm: () => string;
  noApi: (why: string) => string;
  guardEpistemic: (asked: string, ceiling: string, basis: string) => string;
  guardOwnerAct: (what: string) => string;
  guardTimeless: (found: string) => string;
  guardReadOnly: (name: string, branch: string) => string;
  guardHiddenSkill: () => string;
  completenessNote: () => string;
}

export const ORACLE_PATTERNS = {
  orient: /\b(?:сориентир|ориентир|обзор|карт[ауы]|что в контуре|очередь роли|orient|overview)\b/i,
  impact:
    /\b(?:кого заденет|что сломается|последств|радиус|потребител|интеграци|трасс[ауы]|impact|blast radius|consumers)\b/i,
  design:
    /\b(?:спроектир|архитектур|продумай|разложи переходы|жизненный цикл|обратный ход|design|architect)\b/i,
  reconcile:
    /\b(?:сведи|сверь код|сверка с кодом|отдай долги|приведи граф в порядок|reconcile|align with code)\b/i,
  record:
    /\b(?:запиши|зафиксируй|добавь в граф|создай узел|положи в граф|обнови узел|поставь вопрос|поставь риск|record|persist|write to graph)\b/i,
  conflict: /\b(?:контртезис|противореч|чужой контур|конфликт с|сломает сосед)\b/i,
  truncatedPage: /(?:…\s*ещё\s+\d+|Ещё\s+\d+\s+совпаден|\+\s*ещё\s+\d+)/i,
} as const;

const RAW_MODE_TRIPLE_RE =
  /\s*[([](?:(?:kalpita|anumita|pratyakshita|pramanita|badhita|праманита|пратьякшита|прутьякшита|анумита|калпита)\s*[·/]\s*)?(?:vartamana|anagata|atita|vikalpa|nashta|вартамана|анагата|атита)\s*[·/]\s*(?:chanda|ic+h*a|adhimoksha|upeksha|virodha|visarjana|чханда|иччха|адхимокша|упекша|виродха|висарджана)[)\]]/gi;

const RAW_ROLE_TAG_RE =
  /\s*[([](?:adhikarin|svatantra|pratibimba|agantuka|адхикарин|сватантр[аы])[)\]]/gi;

/** Strip leaked ontological mode triples and role tags from mediator prose (#12973). */
export function sanitizeMediatorProse(text: string): string {
  return text.replace(RAW_MODE_TRIPLE_RE, "").replace(RAW_ROLE_TAG_RE, "").trim();
}

export const ORACLE_WORDS: Readonly<Record<Lang, OracleToolWords>> = {
  ru: {
    description: () =>
      `[мост] Единая предметная дверь к знаниям и структуре проекта в графе (${tool("oracle")}): ориентировка в области репозитория, поиск прошлых решений и их оснований, проверка зацепления соседних компонентов, проектирование и прямая запись фактов, решений, рисков и открытых вопросов обычным проектным языком (без ручной работы с онтологией). Мост автоматически прикладывает историю вашего диалога в этой сессии, привязку .${PRODUCT}.yaml, занятое место, хвост транскрипта сессии и состояние git-дерева, подбирает нужные микро-скиллы и сам проверяет целостность записей. Перед первой записью займи место роли через ${tool("stand")}.`,
    intent: () =>
      "Предметный запрос обычным инженерным языком: что нужно узнать, проверить на последствия, спроектировать, сверить с кодом или записать (даже если известны номера #N — сформулируй вопрос по существу, оракул синтезирует ответ по всем якорям).",
    mode: () =>
      "Режим хода: auto (по умолчанию — модель решений выберет сама), orient (обзор области репозитория и задач роли), ask (поиск решений, состояний и оснований по связям), impact (кого заденет изменение и какие соседние области пересечёт), record (запись факта, решения, риска, правила проверки или вопроса), design (проектирование механизма и рисков от цели), reconcile (сверка кода и состояния боя с записями графа).",
    basis: () =>
      "Основание для записи (record / design / reconcile): observed (наблюдено реальным исполнением или проверкой на носителе — укажи его в evidence), inferred (выведено чтением кода, графа или рассуждением), hypothesis (рабочая гипотеза или предложение), owner_word (решение человека: прямое слово в сессии/канале, проверяемая пересылка или #N стоящего утверждённого правила/цели в evidence).",
    evidence: () =>
      "Носитель и свидетельство: команда и её вывод, лог, внешний MCP-источник, ссылка на запись дела №N или #N стоящего правила/цели.",
    anchors: () =>
      "Известные номера записей (#N), пути файлов или номера дел (№N), к которым относится запрос (оракул прочитает и синтезирует их все).",
    realm: () =>
      "Адрес графа; если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    cwd: () => "Абсолютный путь рабочей папки сессии; если опущен, берётся каталог сессии моста.",
    outsideCapability: (name, caps, shown) =>
      `Отказано (мост): низкоуровневый инструмент ${name} скрыт узким профилем этой сессии (${caps}). Доступны: ${shown}. Для работы со знаниями и структурой проекта используй ${tool("oracle")}, а для дел и обмена — ${tool("collab")} (если включён).`,
    startWord: (graph, holon, role) =>
      `Ты — основная рабочая сессия репозитория в узком режиме посредников (--capabilities oracle): сырые инструменты графа скрыты, вся работа со структурой и памятью проекта идёт через ${tool("oracle")}. Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role ? `, роль #${role}` : ""}. Говори с человеком обычным инженерным языком без онтологических терминов. На старте сориентируйся через ${tool("oracle")}, а перед первой записью займи место роли через ${tool("stand")}.`,
    noRealm: () =>
      `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("oracle")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    guardEpistemic: (asked, ceiling, basis) =>
      `ОГРАДА ОРАКУЛА: уровень достоверности "${asked}" превышает допустимый потолок "${ceiling}" для основания basis="${basis}". Чтение файлов и рассуждение дают не выше "anumita", гипотеза — "kalpita", а "pramanita" ставится только независимой холодной проверкой по правилу slice:reality. Повтори запись с epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ОГРАДА ОРАКУЛА: утверждение от лица владельца (${what}) запрещено ставить без явного basis="owner_word" и проверяемого источника воли в evidence (прямое слово в сессии/канале, ссылка на запись человека или #N утверждённого правила/цели). Поставь статус предложения ("chanda" или живой риск "virodha") и вынеси вопрос человеку.`,
    guardTimeless: (found) =>
      `ОГРАДА ОРАКУЛА: имя, описание и атрибуты записи должны описывать суть предмета вне времени, без git-механики и трекерного жаргона (обнаружено: ${found}). Перенеси историю (PR, SHA, ветку, дату, автора) в поле reasoning и повтори запись.`,
    guardReadOnly: (name, branch) =>
      `ОГРАДА ОРАКУЛА: пишущий инструмент ${name} недоступен в читающей ветке "${branch}".`,
    guardHiddenSkill: () =>
      `Отказано (узкий режим): внутренние онтологические скиллы и их справки не предназначены для чтения главной сессией — не обходи изоляцию через файловую систему. Задай свой предметный вопрос напрямую через ${tool("oracle")} (по проекту и графу) или ${tool("collab")} (по делам и вопросам).`,
    completenessNote: () =>
      `[Примечание о полноте: у части затронутых записей в графе есть дополнительные связи сверх прочитанной страницы — если нужна исчерпывающая проверка всех зависимостей конкретного узла, запроси его отдельно по #N.]`,
  },
  en: {
    description: () =>
      `[bridge] Unified domain gateway to project knowledge in the graph (${tool("oracle")}): orient in the repo area, recall past decisions and grounds, check blast radius across neighbor areas, design mechanisms, and record facts, decisions, risks, and open questions in plain engineering prose. Before the first write, take a seat via ${tool("stand")}.`,
    intent: () =>
      "Domain request in plain engineering prose: what you need to learn, verify, design, reconcile with code, or record.",
    mode: () =>
      "Transition mode: auto (default — router chooses), orient (area & role overview), ask (recall decisions & grounds), impact (blast radius & neighbor owners), record (persist fact, decision, risk, reality rule, or question), design (backward-chained mechanism & risks), reconcile (align records with code & live state).",
    basis: () =>
      "Basis for writes: observed (witnessed by execution/probe named in evidence), inferred (derived from reading code/records), hypothesis, owner_word (human decision from session, channel, linked forward, or #N standing rule/goal in evidence).",
    evidence: () =>
      "Carrier and witness: executed command & output, log, external MCP source, case record №N, or #N standing rule.",
    anchors: () =>
      "Known record numbers (#N), file paths, or case numbers (№N) relevant to this request (all will be read and synthesized).",
    realm: () => "Graph address; when omitted, resolved from .iskron.yaml or held seat.",
    cwd: () => "Absolute workspace directory; when omitted, uses the bridge session cwd.",
    outsideCapability: (name, caps, shown) =>
      `Refused (bridge): low-level tool ${name} is hidden under this session's narrow profile (${caps}). Available: ${shown}. Use ${tool("oracle")} for project knowledge and ${tool("collab")} for cases and coordination.`,
    startWord: (graph, holon, role) =>
      `You are the primary workspace session running in narrow mediator mode (--capabilities oracle): raw graph tools are hidden; use ${tool("oracle")} for all project graph reads and writes in plain engineering language. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role ? `, role #${role}` : ""}. Orient via ${tool("oracle")} first, and take your role seat via ${tool("stand")} before the first write.`,
    noRealm: () =>
      `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noApi: (why) => `Refused (${tool("oracle")}): model service unavailable (${why}).`,
    guardEpistemic: (asked, ceiling, basis) =>
      `ORACLE GUARD: epistemic_mode "${asked}" exceeds ceiling "${ceiling}" for basis="${basis}". Retry with epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ORACLE GUARD: owner volitive act (${what}) requires basis="owner_word" and verifiable authority evidence. Use "chanda" (or "virodha" for active risk) instead.`,
    guardTimeless: (found) =>
      `ORACLE GUARD: name, body, and attrs must be timeless and free of git mechanics or tracker loanwords (found: ${found}). Move provenance into reasoning.`,
    guardReadOnly: (name, branch) =>
      `ORACLE GUARD: write tool ${name} is forbidden in read-only branch "${branch}".`,
    guardHiddenSkill: () =>
      `Refused (narrow mode): internal ontological skills must not be read directly by the main session. Ask ${tool("oracle")} or ${tool("collab")} in plain domain language instead.`,
    completenessNote: () =>
      `[Completeness note: some inspected records have additional connections beyond the first page — query a specific #N directly if an exhaustive dependency check is needed.]`,
  },
};
