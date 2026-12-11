// Слова инструмента iskron_oracle (трёхчастное обращение по трипути #672: what / why / provenance),
// отказов узкого набора возможностей, санитайзера сырых кодов и ограды скрытых скиллов
// (граф @nks/nks-dev, узлы #672, #4322, #6075, #12951–#12956, #12972–#12976).
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface OracleToolWords {
  description: () => string;
  what: () => string;
  why: () => string;
  provenance: () => string;
  mode: () => string;
  anchors: () => string;
  realm: () => string;
  cwd: () => string;
  outsideCapability: (name: string, caps: string, shown: string) => string;
  startWord: (graph: string, holon?: string, role?: string) => string;
  noRealm: () => string;
  noApi: (why: string) => string;
  guardEpistemic: (asked: string, ceiling: string, provenance: string) => string;
  guardOwnerAct: (what: string) => string;
  guardTimeless: (found: string) => string;
  guardReadOnly: (name: string, branch: string) => string;
  guardHiddenSkill: () => string;
  completenessNote: () => string;
}

export const ORACLE_PATTERNS = {
  orient: /\b(?:сориентир|ориентир|обзор|карт[ауы]|что в области|очередь роли|orient|overview)\b/i,
  impact:
    /\b(?:кого заденет|что сломается|последств|радиус|потребител|интеграци|трасс[ауы]|impact|blast radius|consumers)\b/i,
  design:
    /\b(?:спроектир|архитектур|продумай|разложи переходы|жизненный цикл|обратный ход|design|architect)\b/i,
  reconcile:
    /\b(?:сведи|сверь|сверка|отдай долги|приведи в порядок|reconcile|align with reality)\b/i,
  record:
    /\b(?:запиши|зафиксируй|добавь в граф|создай узел|положи в граф|обнови узел|поставь вопрос|поставь риск|правило проверки|record|persist|write to graph)\b/i,
  realityQuery:
    /\b(?:проверк[аиу] реальност|критери[йи] реальност|фальсификатор|slice:reality|reality[- ]audit|чем проверить|удостовер)\b/i,
  realityRuleWrite:
    /\b(?:правил[оа] проверки реальност|запиши проверку реальност|нов[ыйуюое] slice:reality|record reality rule)\b/i,
  conflict: /\b(?:контртезис|противореч|чуж[аяой] област|чужой контур|конфликт с|сломает сосед)\b/i,
  truncatedPage: /(?:…\s*ещё\s+\d+|Ещё\s+\d+\s+совпаден|\+\s*ещё\s+\d+)/i,
  hypothesisProvenance:
    /\b(?:гипотез|предполож|догадк|ещё не проверял|не проверен|ищу основан|чернов[аяой]|hypothesis|unverified|not yet checked|guess)\b/i,
  ownerProvenance:
    /(?:слов[оа] (?:человека|владельца|пользователя)|пользователь сказал|владелец решил|в чате сессии|в канале|пересла[лн]|правил[оа]\s*#\d+|цел[ьи]\s*#\d+|дел[оеа]\s*№?\s*\d+|owner(?:'s)? word|human said|standing rule)/i,
  observedProvenance:
    /(?:прогнал|прогон|запустил|выполнил|тест[ыа]?\s+прош|вывод команды|жив[ойоеым]\s+(?:прогон|стенд|ответ)|опубликован|лог[аеи]?[:\s]|датчик|observed|executed|ran\s+|exit\s*0|tests?\s+pass|http\s*200|witnessed)/i,
  coldVerifiedProvenance:
    /(?:холодн[ыйаяое]\s+проверяющ|независим[ыйаяое]\s+верификатор|cold[-_ ]verifier)\b[\s\S]*#\d+/i,
} as const;

const RAW_MODE_TRIPLE_RE =
  /\s*[([](?:(?:kalpita|anumita|pratyakshita|pramanita|badhita|праманита|пратьякшита|прутьякшита|анумита|калпита)\s*[·/]\s*)?(?:vartamana|anagata|atita|vikalpa|nashta|вартамана|анагата|атита)\s*[·/]\s*(?:chanda|ic+h*a|adhimoksha|upeksha|virodha|visarjana|чханда|иччха|адхимокша|упекша|виродха|висарджана)[)\]]/gi;

const RAW_ROLE_TAG_RE =
  /\s*[([](?:adhikarin|svatantra|pratibimba|agantuka|адхикарин|сватантр[аы])[)\]]/gi;

/** Strip leaked bracketed wire mode triples and role codes from mediator prose (#12973). */
export function sanitizeMediatorProse(text: string): string {
  return text.replace(RAW_MODE_TRIPLE_RE, "").replace(RAW_ROLE_TAG_RE, "").trim();
}

export const ORACLE_WORDS: Readonly<Record<Lang, OracleToolWords>> = {
  ru: {
    description: () =>
      `[мост] Единая смысловая дверь к знаниям и структуре графа (${tool("oracle")}) по трёхчастному обращению (what — о чём, why — зачем для твоего шага, provenance — откуда знание или чем проверено): ориентировка в области работы, поиск прошлых решений и оснований, проверка затронутых соседей, избирательный подбор и запись правил проверки реальности, проектирование и запись знаний без ручной работы с онтологией. Мост сам прикладывает историю диалога сессии, привязку .${PRODUCT}.yaml, занятое место и окно текущей работы, подбирает нужные микро-скиллы и отдаёт чистый ответ на живом языке предметной области и пользователя. Перед первой записью займи место роли через ${tool("stand")}.`,
    what: () =>
      "Предмет обращения (о чём): явление, область, решение, вопрос, правило проверки или изменение, о котором идёт речь (даже если известны номера #N — назови существо предмета).",
    why: () =>
      "Мотивация и задача шага (зачем): какой выбор, действие, проверку или фиксацию ты сейчас готовишь и что изменится от ответа оракула.",
    provenance: () =>
      "Происхождение знания и полномочия (откуда известно / чем удостоверено): выполненная проверка на носителе и её результат, прочитанный файл или узел #N, рабочая гипотеза, слово человека (в сессии, канале, пересылке в деле №N или стоящем правиле/цели #N), либо «ещё не проверял — ищу записанные основания».",
    mode: () =>
      "Режим хода: auto (по умолчанию — модель решений выберет сама), orient (обзор области и открытых вопросов роли), ask (поиск решений, состояний и оснований по связям), impact (кого заденет изменение), record (запись факта, решения, риска, правила проверки реальности или вопроса), design (проектирование от цели и рисков), reconcile (сверка реальности и артефактов с графом).",
    anchors: () =>
      "Известные номера узлов (#N), пути файлов или номера дел (№N), к которым относится обращение (оракул прочитает и синтезирует их все).",
    realm: () =>
      "Адрес графа; если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    cwd: () => "Абсолютный путь рабочей папки сессии; если опущен, берётся каталог сессии моста.",
    outsideCapability: (name, caps, shown) =>
      `Отказано (мост): низкоуровневый инструмент ${name} скрыт узким профилем этой сессии (${caps}). Доступны: ${shown}. Для работы со знаниями графа используй ${tool("oracle")}, а для дел, входящих и карточек — ${tool("secretary")} (если включён).`,
    startWord: (graph, holon, role) =>
      `Ты — основная рабочая сессия в узком режиме посредников (--capabilities oracle): сырые инструменты графа скрыты, вся работа с памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance). Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role ? `, роль #${role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. На старте сориентируйся через ${tool("oracle")}, а перед первой записью займи место роли через ${tool("stand")}.`,
    noRealm: () =>
      `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("oracle")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    guardEpistemic: (asked, ceiling, provenance) =>
      `ОГРАДА ОРАКУЛА: уровень достоверности "${asked}" превышает допустимый потолок "${ceiling}" для переданного источника provenance="${provenance}". Чтение текста и рассуждение дают не выше "anumita", гипотеза — "kalpita", живое наблюдение самой сессии — "pratyakshita", а "pramanita" ставится только независимой холодной проверкой по правилу slice:reality. Повтори запись с epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ОГРАДА ОРАКУЛА: утверждение от лица владельца (${what}) запрещено ставить без проверяемого источника хозяйской воли в provenance (прямое слово человека в сессии или канале, ссылка на запись в деле №N либо номер стоящего утверждённого правила/цели #N). Поставь модус предложения ("chanda" или живой риск "virodha") и вынеси вопрос человеку.`,
    guardTimeless: (found) =>
      `ОГРАДА ОРАКУЛА: имя, описание и атрибуты узла должны описывать суть предмета вне времени, без git-механики и трекерного жаргона (обнаружено: ${found}). Перенеси историю и источник (PR, SHA, ветку, дату, автора) в поле reasoning и повтори запись.`,
    guardReadOnly: (name, branch) =>
      `ОГРАДА ОРАКУЛА: пишущий инструмент ${name} недоступен в читающей ветке "${branch}".`,
    guardHiddenSkill: () =>
      `Отказано (узкий режим): внутренние онтологические скиллы не предназначены для прямого чтения главной сессией — не обходи изоляцию через файловую систему. Обратись к ${tool("oracle")} (по знаниям графа) или ${tool("secretary")} (по делам и сообщениям).`,
    completenessNote: () =>
      `[Примечание о полноте: у части затронутых узлов есть дополнительные связи сверх первой страницы — если нужна исчерпывающая проверка конкретного узла, укажи его #N отдельно.]`,
  },
  en: {
    description: () =>
      `[bridge] Unified semantic gateway to graph knowledge (${tool("oracle")}) via a three-part inquiry (what — subject, why — purpose for your current step, provenance — how it is known or witnessed): orient, recall decisions and grounds, inspect impact, select or record reality-verification rules, design, and record knowledge in the living language of the user's domain. Take a seat via ${tool("stand")} before the first write.`,
    what: () =>
      "Subject (what): the phenomenon, domain area, decision, open question, verification rule, or change under consideration.",
    why: () =>
      "Purpose (why): what decision, action, check, or update your current step needs this for.",
    provenance: () =>
      "Provenance (how known / by what authority): executed carrier check & output, inspected file or #N node, working hypothesis, human decision (in session, channel, case №N forward, or standing rule #N), or 'not yet checked — looking up recorded grounds'.",
    mode: () =>
      "Transition mode: auto (default — router chooses), orient, ask, impact, record, design, reconcile.",
    anchors: () =>
      "Known node numbers (#N), file paths, or case numbers (№N) relevant to this inquiry.",
    realm: () => "Graph address; resolved from .iskron.yaml or held seat when omitted.",
    cwd: () => "Workspace directory; defaults to bridge session cwd.",
    outsideCapability: (name, caps, shown) =>
      `Refused (bridge): low-level tool ${name} is hidden under this session's narrow profile (${caps}). Available: ${shown}. Use ${tool("oracle")} for graph knowledge and ${tool("secretary")} for cases and messages.`,
    startWord: (graph, holon, role) =>
      `You are the primary session in narrow mediator mode (--capabilities oracle): raw graph tools are hidden; use ${tool("oracle")} (what / why / provenance) in the natural language of the user's domain. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role ? `, role #${role}` : ""}. Orient via ${tool("oracle")} first, and take your role seat via ${tool("stand")} before the first write.`,
    noRealm: () =>
      `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noApi: (why) => `Refused (${tool("oracle")}): model service unavailable (${why}).`,
    guardEpistemic: (asked, ceiling, provenance) =>
      `ORACLE GUARD: epistemic_mode "${asked}" exceeds ceiling "${ceiling}" for provenance="${provenance}". Retry with epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ORACLE GUARD: owner volitive act (${what}) requires verifiable human authority in provenance (session/channel word, case №N record, or standing rule/goal #N). Use "chanda" (or "virodha" for active risk) instead.`,
    guardTimeless: (found) =>
      `ORACLE GUARD: name, body, and attrs must be timeless and free of git mechanics or tracker loanwords (found: ${found}). Move provenance into reasoning.`,
    guardReadOnly: (name, branch) =>
      `ORACLE GUARD: write tool ${name} is forbidden in read-only branch "${branch}".`,
    guardHiddenSkill: () =>
      `Refused (narrow mode): internal ontological skills must not be read directly by the main session. Ask ${tool("oracle")} or ${tool("secretary")} instead.`,
    completenessNote: () =>
      `[Completeness note: some inspected nodes have additional connections beyond the first page — pass a specific #N directly if an exhaustive dependency check is needed.]`,
  },
};
