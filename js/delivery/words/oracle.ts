// Слова инструмента iskron_oracle, отказов узкого набора возможностей и стартового слова
// для сессии в режиме capability oracle (граф @nks/nks-dev, узлы #12951–#12956).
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
}

export const ORACLE_PATTERNS = {
  inspectOnly: /^(?:покажи|открой|прочти|read|show|inspect)?\s*#?\d+(?:\s*,\s*#?\d+)*\s*$/i,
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
} as const;

export const ORACLE_WORDS: Readonly<Record<Lang, OracleToolWords>> = {
  ru: {
    description: () =>
      `[мост] Единая предметная дверь к графу (${tool("oracle")}): ориентировка в контуре, поиск оснований и прошлых решений с путём по связям, проверка межконтурного зацепления, проектирование и прямая запись фактов, решений, рисков и вопросов без ручной работы с онтологией. Мост сам передаёт оракулу историю вашего диалога в этой сессии, привязку .${PRODUCT}.yaml, занятое место, хвост транскрипта сессии и состояние git-дерева, маршрутизирует ход по дереву решений между бесмодельным чтением и уровнями моделей прокси (Flash / Terra / Sol / Opus) и сам проверяет целостность записи (CHECKS). Перед первой записью займи место через ${tool("stand")}.`,
    intent: () =>
      "Предметный запрос своими словами: что нужно узнать, проверить на последствия, спроектировать, свести с кодом или записать в граф (без онтологических терминов).",
    mode: () =>
      "Режим хода: auto (маршрутизатор выберет сам), orient (вход и карта контура/роли), ask (поиск записанных решений и оснований с путём по связям), impact (кого заденет изменение и чьи границы пересечёт), record (прямая запись факта, решения, риска или вопроса), design (обратное проектирование переходов и рисков от цели), reconcile (сверка кода и диффа с узлами графа), inspect (бесмодельное чтение карточек #N из anchors за 0 токенов).",
    basis: () =>
      "Основание для записи (record / design / reconcile): observed (наблюдено исполнением или замером на носителе — назови его в evidence), inferred (выведено чтением кода, графа или рассуждением; потолок anumita), hypothesis (рабочая гипотеза или допущение; потолок kalpita), owner_word (прямое решение владельца в этой сессии — приведи его в evidence).",
    evidence: () =>
      "Носитель и свидетельство: файл:строка, команда и её наблюдённый вывод, номер дела №N или прямое слово человека.",
    anchors: () =>
      "Известные номера узлов (#N), файлы или дела (№N), от которых отталкивается запрос.",
    realm: () =>
      "Адрес графа (@owner/slug или rN); если опущен, берётся из привязки рабочей папки или занятого места.",
    cwd: () => "Абсолютный путь рабочей папки сессии; если опущен, берётся каталог сессии моста.",
    outsideCapability: (name, caps, shown) =>
      `Отказано (мост): инструмент ${name} скрыт набором возможностей этой сессии (${caps}). Доступны: ${shown}. Для любого чтения, поиска, проверки зацепления, проектирования и записи в граф обращайся к ${tool("oracle")} предметным языком.`,
    startWord: (graph, holon, role) =>
      `Режим оракула графа (--capabilities oracle): сырые инструменты графа скрыты, вся работа с графом идёт через ${tool("oracle")} (загрузи скилл \`oracle\`, если доступен). Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, контур #${holon}` : ""}${role ? `, роль #${role}` : ""}. На старте сориентируйся через ${tool("oracle")}(mode="orient"), а перед первой записью в граф или дело займи место одним вызовом ${tool("stand")}.`,
    noRealm: () =>
      `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("oracle")}): прокси моделей недоступен (${why}). Проверь грант моста или займи место через ${tool("stand")}.`,
    guardEpistemic: (asked, ceiling, basis) =>
      `ОГРАДА ОРАКУЛА: эпистемический модус "${asked}" превышает потолок "${ceiling}" для заявленного вызывающим агентом основания basis="${basis}". Чтение кода и рассуждение дают не выше "anumita", гипотеза — "kalpita", а "pramanita" требует независимой холодной приёмки. Повтори запись с честным epistemic_mode="${ceiling}" (или ниже).`,
    guardOwnerAct: (what) =>
      `ОГРАДА ОРАКУЛА: волевой акт владельца (${what}) запрещено ставить от лица агентской сессии без явного basis="owner_word" и приведённого слова человека в evidence. Поставь модус предложения ("chanda" для замысла/принципа, "virodha" для живого риска) и верни развилку на решение владельцу.`,
    guardTimeless: (found) =>
      `ОГРАДА ОРАКУЛА: тело, имя и attrs узла обязаны быть вневременными и без git-механики или заимствованного трекерного жаргона (обнаружено: ${found}). Перенеси провенанс (PR, SHA, ветку, автора, дату) в поле reasoning вызова и повтори запись чистым тезисом.`,
    guardReadOnly: (name, branch) =>
      `ОГРАДА ОРАКУЛА: пишущий инструмент ${name} недоступен в читающей ветке "${branch}".`,
  },
  en: {
    description: () =>
      `[bridge] Unified domain gateway to the graph (${tool("oracle")}): orient in the bound holon, recall recorded decisions and grounds with walked paths, check cross-holon blast radius, design mechanisms, and record facts, decisions, risks, and questions directly without raw ontological plumbing. The bridge automatically supplies session dialogue history, .${PRODUCT}.yaml binding, held seat, harness transcript tail, and git working-tree status, routes across proxy model tiers (Flash / Terra / Sol / Opus), and verifies CHECKS internally. Before the first write, take a seat via ${tool("stand")}.`,
    intent: () =>
      "Domain request in plain prose: what you want to learn, trace for impact, design, reconcile with code, or record in the graph.",
    mode: () =>
      "Transition mode: auto (router decides), orient (holon/role map), ask (recall decisions & grounds with walked path), impact (blast radius & neighbor stewards), record (direct write of fact, decision, risk, or question), design (backward-chained transitions & risks), reconcile (align graph with code diff), inspect (0-token read of #N cards from anchors).",
    basis: () =>
      "Epistemic/volitive basis for writes: observed (witnessed by execution on a carrier named in evidence), inferred (derived from reading code/graph; ceiling anumita), hypothesis (ceiling kalpita), owner_word (explicit human owner decision quoted in evidence).",
    evidence: () =>
      "Carrier and witness: file:line, executed command and observed output, case №N, or direct human word.",
    anchors: () =>
      "Known node numbers (#N), file paths, or case numbers (№N) relevant to this call.",
    realm: () =>
      "Graph address (@owner/slug or rN); when omitted, resolved from workspace binding or held seat.",
    cwd: () =>
      "Absolute working directory of the session; when omitted, uses the bridge session cwd.",
    outsideCapability: (name, caps, shown) =>
      `Refused (bridge): tool ${name} is hidden under this session's capability set (${caps}). Available: ${shown}. Use ${tool("oracle")} in domain language for all graph reads, traces, designs, and writes.`,
    startWord: (graph, holon, role) =>
      `Graph oracle mode (--capabilities oracle): raw graph tools are hidden; all graph interaction goes through ${tool("oracle")} (load the \`oracle\` skill if available). Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, holon #${holon}` : ""}${role ? `, role #${role}` : ""}. Orient via ${tool("oracle")}(mode="orient") at start, and take a seat with ${tool("stand")} before the first write.`,
    noRealm: () =>
      `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml binding, or held seat.`,
    noApi: (why) =>
      `Refused (${tool("oracle")}): model proxy unavailable (${why}). Check the bridge grant or take a seat via ${tool("stand")}.`,
    guardEpistemic: (asked, ceiling, basis) =>
      `ORACLE GUARD: epistemic_mode "${asked}" exceeds ceiling "${ceiling}" for caller basis="${basis}". Reading code/prose yields at most "anumita", hypothesis yields "kalpita", and "pramanita" requires independent cold verification. Retry with epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ORACLE GUARD: owner volitive act (${what}) cannot be stamped without explicit basis="owner_word" and quoted evidence. Use proposal volition ("chanda", or "virodha" for active risk) and return a domain fork for the human owner.`,
    guardTimeless: (found) =>
      `ORACLE GUARD: node name, body, and attrs must be timeless and free of git mechanics or tracker loanwords (found: ${found}). Move provenance (PR, SHA, branch, date) into the call's reasoning field and retry.`,
    guardReadOnly: (name, branch) =>
      `ORACLE GUARD: write tool ${name} is forbidden in read-only branch "${branch}".`,
  },
};
