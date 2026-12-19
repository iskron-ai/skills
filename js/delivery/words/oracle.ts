// Слова инструмента iskron_oracle (трёхчастное обращение по трипути #672: what / why / provenance),
// отказов узкого набора возможностей, ограды скрытых скиллов и предохранителя петель
// (граф @nks/nks-dev, узлы #12951–#13008, #13360).
import type { Lang } from "../lang.ts";
import { envName, PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";
import { RITES } from "./rites.ts";

export interface OracleStartAddr {
  graph: string;
  holon?: string;
  role?: string;
  seatName?: string;
  hasSecretary?: boolean;
  hasGraph?: boolean;
  hasOracle?: boolean;
}

export interface HelperServiceCounts {
  totalTokens: number;
  platformTokens: number;
  byokTokens: number;
  amount: number;
}

export interface MediatorHelperUsage {
  oracle: HelperServiceCounts;
  secretary: HelperServiceCounts;
}

const fmtGroup = (n: number, sep: string): string =>
  String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, sep);

export interface OracleToolWords {
  pendulumHint: (
    value: OraclePendulum,
    opts?: { satellite?: boolean; hasSecretary?: boolean },
  ) => string;
  commandRootOracle: () => string;
  subagentOracleOnly: () => string;
  description: () => string;
  what: () => string;
  why: () => string;
  provenance: () => string;
  realm: () => string;
  showRefs: () => string;
  outsideCapability: (name: string, caps: string, shown: string) => string;
  startWord: (graph: string, holon?: string, role?: string) => string;
  oracleStart: (a: OracleStartAddr) => string;
  oracleCompact: (a: OracleStartAddr) => string;
  oracleCompactKeep: (a: OracleStartAddr) => string;
  oracleMemoryGuard: (graph: string, section?: string | null) => string;
  oracleMerge: (holon?: string) => string;
  noRealm: () => string;
  emptyWhy: () => string;
  noApi: (why: string) => string;
  modelOriginLabel: (provider: string | null, trippedLimit: boolean) => string;
  modelEmptyChoices: () => string;
  noRoutableModel: () => string;
  modelFallbackExhausted: (tierEnvVar: string, failures: string) => string;
  guardEpistemic: (asked: string, ceiling: string, provenance: string) => string;
  guardOwnerAct: (what: string) => string;
  guardSpeakerMismatch: (claimed: string, authenticated: string) => string;
  guardTimeless: (found: string) => string;
  guardReadOnly: (name: string, branch: string) => string;
  guardHiddenSkill: () => string;
  graphOnlyNoCollab: () => string;
  refuseMediatorCycle: (chain: string) => string;
  completenessNote: (showRefs?: boolean) => string;
  timeoutGuidance: (text: string) => string;
  directToolsUnlockedNote: () => string;
  quotaExhausted: (
    kind: "oracle" | "secretary",
    usage: MediatorHelperUsage | null,
    byokErrors?: readonly string[],
    directToolsUnlocked?: boolean,
  ) => string;
}
export type OraclePendulum =
  | "settled"
  | "need_world_probe"
  | "need_independent_witness"
  | "need_neighbor_seam"
  | "need_owner_will"
  | "escalate_subagent";

export const ORACLE_WORDS: Readonly<Record<Lang, OracleToolWords>> = {
  ru: {
    commandRootOracle: () =>
      `В корневой сессии без профиля oracle работайте с графом напрямую; ${tool("oracle")} предназначен дочернему субагенту oracle-architect.`,
    subagentOracleOnly: () =>
      `В дочерней сессии без профиля oracle работайте с графом напрямую; ${tool("oracle")} предназначен субагенту oracle-architect.`,
    pendulumHint: (value, opts) =>
      opts?.satellite &&
      ["need_independent_witness", "need_neighbor_seam", "need_owner_will"].includes(value)
        ? "Сообщите вызывающему об открытой границе или выборе для решения."
        : {
            settled: "",
            need_world_probe:
              "Проверьте названный носитель в коде или мире и вернитесь к оракулу с наблюдением в provenance.",
            need_independent_witness: `Поручите независимому verifier холодную проверку по правилу реальности; верните вердикт в ${tool("oracle")} через provenance.`,
            need_neighbor_seam: `Согласуйте шов с соседней ролью через ${tool(opts?.hasSecretary === false ? "case" : "collab")}; верните ответ в ${tool("oracle")} через provenance.`,
            need_owner_will: `Вынесите выбор владельцу карточкой через ${tool(opts?.hasSecretary === false ? "case" : "collab")}; верните решение в ${tool("oracle")} через provenance.`,
            escalate_subagent: `Поднимите локального oracle-architect на сильной модели; верните результат в ${tool("oracle")} через provenance.`,
          }[value],
    description: () =>
      `[мост] Сократический собеседник по знаниям дела и личной памяти (${tool("oracle")}) по трёхчастному обращению на естественном языке текущей беседы (what — предмет в связях своего жизненного цикла и эстафет, why — зачем для твоего текущего шага, provenance — откуда знание и каков потолок наблюдения; не более одного последовательного вызова за ход, строго разделяя разведку/сверку и утверждение записи). Оракул разворачивает картину из твоего стояния (${tool("stand")}), испытывает каждый замысел и перемену на полноту рождения и завершения жизненных циклов, вложенность и непрерывность эстафет между областями, и возвращает связную опору, предел достоверности и встречные вопросы на чистом языке предметной области без внутреннего жаргона. Внимательно читай весь ответ Оракула: ты на стоянии — его единственные глаза и руки в мире, поэтому исполняй его информационные просьбы и возвращай добытое сведение, не пролистывая ответ как квитанцию. Перед первой записью займи место роли через ${tool("stand")}.`,
    what: () =>
      "Предмет обращения (о чём): явление, область, решение, вопрос, правило проверки или изменение, о котором идёт речь (даже если известны номера #N — назови существо предмета).",
    why: () =>
      "Мотивация и задача шага (зачем): какой выбор, действие, проверку или фиксацию ты сейчас готовишь и что изменится от ответа оракула.",
    provenance: () =>
      "Происхождение знания и полномочия (откуда известно / чем удостоверено): выполненная проверка на носителе и её результат, прочитанный файл или узел #N, рабочая гипотеза, слово человека (в сессии, канале, пересылке в деле №N или стоящем правиле/цели #N), либо «ещё не проверял — ищу записанные основания».",
    realm: () =>
      "Адрес графа (@owner/slug, rN или mind); если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    showRefs: () =>
      "Показывать ли номера узлов (#N) и дел (№N) в тексте ответа: по умолчанию false для личной памяти (mind) и true для проектных графов и Спутника; структурированные списки nodes и cases всегда возвращаются в _meta.",
    outsideCapability: (name, caps, shown) =>
      `Отказано (мост): инструмент ${name} скрыт профилем (${caps}). Доступны: ${shown}.${shown.includes(tool("oracle")) ? ` Для графа используйте ${tool("oracle")}.` : caps.split(",").includes("graph") ? " Для графа используйте прямые инструменты графа." : ""}${shown.includes(tool("collab")) ? ` Для дел используйте ${tool("collab")}.` : ""}`,
    startWord: (graph, holon, role) =>
      `Ты — основная рабочая сессия в узком режиме посредников: сырые инструменты графа скрыты, вся работа с памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance). Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role ? `, роль #${role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. На старте сориентируйся через ${tool("oracle")}, а перед первой записью займи место роли через ${tool("stand")}.`,
    oracleStart: (a) =>
      a.hasGraph && a.hasSecretary && !a.hasOracle
        ? `Работай с графом ${a.graph} напрямую; дела и сообщения веди через ${tool("collab")} — сразу загрузи скилл \`collab\` до первых действий.`
        : `Ты — основная рабочая сессия (не субагент) в узком режиме посредников: низкоуровневые инструменты графа${a.hasSecretary ? " и гроссбухов дел" : ""} скрыты. Вся работа со знаниями, личной памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance)${a.hasSecretary ? `, а сводка входящих, строки движения, карточки вопросов и уборка дел — через агента-секретаря ${tool("collab")} (он же фильтрует входящий шум канала и проактивно прерывает ход только при важном слове человека или столкновении)` : ""}. До первых действий сам загрузи узкие скиллы главного агента \`oracle\` и \`work\`${a.hasSecretary ? ", а также `collab`" : ""} (без ручного вызова скиллов человеком); сырые онтологические скиллы не читай. Привязка (.${PRODUCT}.yaml): граф ${a.graph}${a.holon ? `, область #${a.holon}` : ""}${a.role ? `, роль #${a.role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. Три твои обязанности главного агента: (1) обязательно вызывай ${tool("oracle")} на входе в задачу, перед вопросом человеку о возможно записанном, в момент каждого решения/отказа/риска/правила реальности и на сверке в конце этапа (перед первой записью займи место роли через ${tool("stand")})${a.hasSecretary ? `, а активные дела сверь через ${tool("collab")}` : ""}; (2) страховка реальности — ${tool("oracle")} подбирает правила проверки реальности, но проверку на каноническом носителе всегда исполняешь ты или холодный проверяющий субагент, передавая фактический запуск и потолок наблюдения в provenance; (3) сквозное проектирование нескольких областей и объёмную сверку кода с графом выноси в локального субагента oracle-architect на сильной модели.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : undefined;
      const restand =
        a.graph && r && a.seatName
          ? `${tool("stand")}(realm="${a.graph}", context_restored=true), затем ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") без take (место сохраняется, ответ возвращает правила человека)`
          : `${tool("stand")}(realm="${a.graph || "<свой граф>"}", context_restored=true) (снимет локальную ограду записи; чтобы вернуть правила человека, следом вызови обычный ${tool("stand")} на своём месте без take)`;
      if (!a.hasOracle && a.hasSecretary) {
        return `Искрон (режим секретаря дел): контекст сжат.${a.graph ? ` Граф ${a.graph}${r ? `, роль ${r}` : ""}${a.seatName ? `, место ${a.seatName}` : ""}.` : ""} Загрузи ${a.hasGraph ? "`iskron` и `collab`" : "`collab`"}, вызови ${restand},${a.hasGraph ? " факты-основания сводки перечитай в графе через recall," : ""} а активные дела сверь через ${tool("collab")} (сырые ${tool("case")} и ${tool("channel")} скрыты; сводка — лишь указатель).`;
      }
      return `Искрон (узкий режим): контекст сжат.${a.graph ? ` Граф ${a.graph}${r ? `, роль ${r}` : ""}${a.seatName ? `, место ${a.seatName}` : ""}.` : ""} Загрузи \`oracle\` и \`work\`${a.hasSecretary ? " (и `collab`)" : ""}, вызови ${restand}, а основания решений из сводки перепроверь через ${tool("oracle")}${a.hasSecretary ? ` и активные дела — через ${tool("collab")}` : ""} (сводка — лишь указатель, не запись графа).`;
    },
    oracleCompactKeep: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : "<роль>";
      if (!a.hasOracle && a.hasSecretary) {
        return `Искрон (режим секретаря дел): сохрани в сводке роль ${r}, граф ${a.graph || "<граф>"}, место ${a.seatName || "<место>"} (держит мост), номера живых дел, ожидания и наказ на первый ход после сжатия: загрузить ${a.hasGraph ? "`iskron` и `collab`" : "`collab`"} и сверить активные дела через ${tool("collab")}.`;
      }
      return `Искрон (узкий режим): сохрани в сводке роль ${r}, граф ${a.graph || "<граф>"}, место ${a.seatName || "<место>"} (держит мост), номера живых дел, ожидания и наказ на первый ход после сжатия: загрузить \`oracle\` и \`work\`${a.hasSecretary ? " (и `collab`)" : ""} и перепроверить опоры сводки через ${tool("oracle")}.`;
    },
    oracleMemoryGuard: (graph, section = "Правила персистентности") =>
      `BLOCKED: локальная память среды запрещена целиком (AGENTS.md${section ? `, «${section}»` : ""}). Правила и команды рабочего места → AGENTS.md; решения, жизненные циклы, ловушки и состояние дела → память ${graph} через ${tool("oracle")}; личные предпочтения и способы человека вне одного проекта → ${tool("oracle")}(realm="mind", ...). Директорию памяти не меняй.`,
    oracleMerge: (holon) => RITES.ru.oracleMerge(holon),
    noRealm: () =>
      `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    emptyWhy: () => "Укажите, зачем нужно это обращение: поле why не может быть пустым.",
    noApi: (why) =>
      `Отказано (${tool("oracle")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    modelOriginLabel: (provider, trippedLimit) =>
      provider
        ? trippedLimit
          ? `личный провайдер BYOK ${provider}, сработал лимит`
          : `личный провайдер BYOK ${provider}`
        : trippedLimit
          ? "платформа, сработал лимит"
          : "платформа",
    modelEmptyChoices: () => "пустой ответ модели",
    noRoutableModel: () => "ни одна модель не ответила",
    modelFallbackExhausted: (tierEnvVar, failures) =>
      `Отказано (${tool("oracle")}): все модели уровня отказали — ${failures}. Следующий шаг: проверьте или переключите слот вспомогательной модели в настройках Спутника (/me/companion#byok) либо переменную ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), или пополните личный ключ BYOK (/me/providers) / баланс платформы (/me/billing).`,
    guardEpistemic: (asked, ceiling, provenance) =>
      `ОГРАДА ОРАКУЛА: уровень достоверности "${asked}" превышает допустимый потолок "${ceiling}" для переданного источника provenance="${provenance}". Чтение текста и рассуждение дают не выше "anumita", гипотеза — "kalpita", живое наблюдение самой сессии — "pratyakshita", а "pramanita" ставится только независимой холодной проверкой по правилу slice:reality. Повтори запись с epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ОГРАДА ОРАКУЛА: утверждение от лица владельца (${what}) запрещено ставить без проверяемого источника хозяйской воли в provenance (прямое слово человека в сессии или канале, ссылка на запись в деле №N либо номер стоящего утверждённого правила/цели #N). Поставь модус предложения ("chanda" или живой риск "virodha") и вынеси вопрос человеку.`,
    guardSpeakerMismatch: (claimed, authenticated) =>
      `ОГРАДА ОРАКУЛА (#362): в reasoning указана прямая атрибуция слову ${claimed}, тогда как удостоверенный владелец ключей/места этой сессии — ${authenticated}, а ссылка на запись (#N или дело №N) не приведена. Никогда не выводи имя говорившего из ролей графа: укажи ${authenticated} (если говорил человек этой сессии) либо приведи точный адрес записи (#N / дело №N [K]).`,
    guardTimeless: (found) =>
      `ОГРАДА ОРАКУЛА: имя, описание и атрибуты узла должны описывать суть предмета вне времени, без git-механики и трекерного жаргона (обнаружено: ${found}). Перенеси историю и источник (PR, SHA, ветку, дату, автора) в поле reasoning и повтори запись.`,
    guardReadOnly: (name, branch) =>
      `ОГРАДА ОРАКУЛА: пишущий инструмент ${name} недоступен в читающей ветке "${branch}".`,
    guardHiddenSkill: () =>
      `Отказано (узкий режим): внутренние онтологические скиллы скрыты от главной сессии — используй узкие скиллы главного агента (\`oracle\`, \`collab\`, \`work\`) и инструменты ${tool("oracle")} / ${tool("collab")}.`,
    graphOnlyNoCollab: () => ` [Только граф: дело не читай и ${tool("collab")} не вызывай]`,
    refuseMediatorCycle: (chain) =>
      `ПРЕДОХРАНИТЕЛЬ ПЕТЕЛЬ: взаимный перекрёстный вызов посредников остановлен (${chain}) — повторный вход в уже пройденного посредника и цепочки глубже одного перехода запрещены.`,
    completenessNote: (showRefs = true) =>
      showRefs
        ? `[Примечание о полноте: у части затронутых узлов есть дополнительные связи сверх первой страницы — если нужна исчерпывающая проверка конкретного узла, укажи его #N отдельно.]`
        : `[Примечание о полноте: у части затронутых записей есть дополнительные связи сверх первой страницы — при необходимости уточните конкретную тему отдельно.]`,
    timeoutGuidance: (text) => {
      if (/\bafter\s+\d+\s+write\(s\)/i.test(text) && !/не повторяйте.*вслепую/i.test(text)) {
        return `${text}\nЧасть изменений уже сохранена: не повторяйте запись вслепую — сначала коротким чтением через ${tool("oracle")} проверьте, что уже легло, и допишите отдельным вызовом только недостающий остаток.`;
      }
      if (/ran out of time[\s\S]*nothing was written/i.test(text) && !/сузьте/i.test(text)) {
        return `${text}\nНичего не записано: не повторяйте широкий запрос дословно — сузьте обращение до одного конкретного вопроса или одного предмета.`;
      }
      return text;
    },
    directToolsUnlockedNote: () =>
      `Чтобы работа не блокировалась, эта сессия автоматически переведена на прямые инструменты графа и дел (${tool("orient")}, ${tool("look")}, ${tool("case")} и др.) без траты баланса Искрона: вы можете продолжить работу в один поток за счёт токенов и контекста основной модели вашего харнеса (загрузите скилл \`${PRODUCT}\`), хотя расход контекста на методологию будет выше.`,
    quotaExhausted: (kind, usage, byokErrors, directToolsUnlocked) => {
      const helper =
        kind === "oracle"
          ? `Оракул памяти (${tool("oracle")})`
          : `Секретарь дел (${tool("collab")})`;
      const fmtPlatRub = (amt: number) =>
        amt >= 0.5 ? `, ${fmtGroup(amt, " ")} ₽` : amt > 0 ? ", < 1 ₽" : "";
      const fmtSvc = (s: HelperServiceCounts) =>
        s.byokTokens > 0
          ? `${fmtGroup(s.totalTokens, " ")} токенов всего (платформа: ${fmtGroup(s.platformTokens, " ")}${fmtPlatRub(s.amount)}; свой ключ: ${fmtGroup(s.byokTokens, " ")} — оплачено по своему ключу)`
          : `${fmtGroup(s.totalTokens, " ")} токенов`;
      const workNote =
        "Спутник (с которым вы общаетесь на сайте и в Telegram-боте) и помощники, которые ведут граф памяти проекта и дела, требуют языковых моделей: Оракул памяти ведёт и связывает граф памяти проекта на быстрых лёгких моделях вместо перечитывания десятков схем дорогой основной моделью, а Секретарь дел отсеивает фоновый шум дел и будит основную сессию только ради настоящего решения — это экономит и деньги в тяжёлой основной модели, и когнитивную нагрузку человека.";
      const valid =
        usage && typeof usage === "object" && usage.oracle && usage.secretary ? usage : null;
      const usageLine =
        valid && (valid.oracle.totalTokens > 0 || valid.secretary.totalTokens > 0)
          ? `За последние дни помощники, которые ведут граф памяти проекта и дела, обработали: Оракул памяти — ${fmtSvc(valid.oracle)}, Секретарь дел — ${fmtSvc(valid.secretary)}. ${workNote}`
          : valid
            ? `За текущее окно расхода по службам: Оракул памяти — 0 токенов, Секретарь дел — 0 токенов (встроенный баланс израсходован на другие вызовы моделей; на своём ключе помощники работают без списаний с баланса Искрона — оплачено по своему ключу). ${workNote}`
            : `Срез токенов по службам сейчас недоступен (на своём ключе помощники работают без списаний с баланса Искрона — оплачено по своему ключу). ${workNote}`;
      const byokFailure =
        Array.isArray(byokErrors) && byokErrors.length > 0
          ? `Подключённый личный ключ провайдера тоже ответил отказом (${byokErrors.slice(0, 2).join("; ")}) — проверьте ключ и доступность провайдера на /me/providers и выбор моделей в разделе «Модели помощников» (/me/companion#byok).`
          : "";
      const directNote = directToolsUnlocked ? ORACLE_WORDS.ru.directToolsUnlockedNote() : "";
      return [
        `Встроенные токены на модели закончились, поэтому ${helper} встал на паузу (Спутник, Оракул памяти и Секретарь дел ждут тарифа, пополнения баланса или рабочего личного ключа). Повторять этот же вызов посредника не нужно; записи графа и входящие сообщения дел не теряются. Передай человеку понятное объяснение:`,
        ...(byokFailure ? [byokFailure] : []),
        usageLine,
        "Продолжить работу помощников можно тремя путями: перейти на тариф или более старший тариф с большим включённым пулом (/me/billing?tab=plans), пополнить баланс (/me/billing?tab=pay), либо подключить свой ключ провайдера (BYOK — доступно на любой платной подписке: /me/providers и /me/companion#byok), тогда помощники работают без списаний с баланса Искрона (оплачено по своему ключу).",
        ...(directNote ? [directNote] : []),
      ].join("\n\n");
    },
  },
  en: {
    commandRootOracle: () =>
      `In a root session without the oracle profile, work with the graph directly; ${tool("oracle")} is reserved for the oracle-architect subagent.`,
    subagentOracleOnly: () =>
      `In a child session without the oracle profile, work with the graph directly; ${tool("oracle")} is reserved for the oracle-architect subagent.`,
    pendulumHint: (value, opts) =>
      opts?.satellite &&
      ["need_independent_witness", "need_neighbor_seam", "need_owner_will"].includes(value)
        ? "Report the open boundary or fork to your caller for resolution."
        : {
            settled: "",
            need_world_probe:
              "Check the named carrier in code or the world and return to the oracle with observed evidence in provenance.",
            need_independent_witness: `Ask an independent verifier for a cold check against the reality rule; return its verdict to ${tool("oracle")} in provenance.`,
            need_neighbor_seam: `Coordinate the seam with the neighboring role via ${tool(opts?.hasSecretary === false ? "case" : "collab")}; return the agreement to ${tool("oracle")} in provenance.`,
            need_owner_will: `Ask the owner to choose using a card via ${tool(opts?.hasSecretary === false ? "case" : "collab")}; return the decision to ${tool("oracle")} in provenance.`,
            escalate_subagent: `Launch a local oracle-architect on a strong harness model; return its result to ${tool("oracle")} in provenance.`,
          }[value],
    description: () =>
      `[bridge] Socratic partner for domain knowledge and personal memory (${tool("oracle")}) via a natural-language three-part inquiry (what — subject in the relations of its full lifecycle and relays, why — purpose for your current step, provenance — how known and observation ceiling; at most one sequential call per turn, separating inquiry/audit from recording). From your standing (${tool("stand")}), the Oracle tests plans and changes for closed lifecycles (origin to completion), nested cycles, and relay handovers across neighboring responsibilities, returning connected domain answers, epistemic ceilings, and clarifying questions free of internal jargon. Read every Oracle reply attentively: on your standing you are its only eyes and hands in the world, so carry out its information requests and return the requested evidence rather than skimming the reply as a receipt. Take your role seat via ${tool("stand")} before the first write.`,
    what: () =>
      "Subject (what): the phenomenon, domain area, decision, open question, verification rule, or change under consideration.",
    why: () =>
      "Purpose (why): what decision, action, check, or update your current step needs this for.",
    provenance: () =>
      "Provenance (how known / by what authority): executed carrier check & output, inspected file or #N node, working hypothesis, human decision (in session, channel, case №N forward, or standing rule #N), or 'not yet checked — looking up recorded grounds'.",
    realm: () =>
      "Graph address (@owner/slug, rN, or mind); resolved from .iskron.yaml or held seat when omitted.",
    showRefs: () =>
      "Whether to show #N node numbers and №N case numbers in prose (defaults to false for mind, true for project graphs and Companion; structured nodes and cases are always returned in _meta).",
    outsideCapability: (name, caps, shown) =>
      `Refused (bridge): tool ${name} is hidden under this session's profile (${caps}). Available: ${shown}.${shown.includes(tool("oracle")) ? ` Use ${tool("oracle")} for graph knowledge.` : caps.split(",").includes("graph") ? " Use direct graph tools for graph knowledge." : ""}${shown.includes(tool("collab")) ? ` Use ${tool("collab")} for cases and messages.` : ""}`,
    startWord: (graph, holon, role) =>
      `You are the primary session in narrow mediator mode: raw graph tools are hidden; use ${tool("oracle")} (what / why / provenance) in the natural language of the user's domain. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role ? `, role #${role}` : ""}. Orient via ${tool("oracle")} first, and take your role seat via ${tool("stand")} before the first write.`,
    oracleStart: (a) =>
      a.hasGraph && a.hasSecretary && !a.hasOracle
        ? `Work directly with graph ${a.graph}; load the \`collab\` skill immediately and use ${tool("collab")} for cases and messages.`
        : `You are the primary session (not a subagent) in narrow mediator mode: low-level graph${a.hasSecretary ? " and case ledger" : ""} tools are hidden. Use ${tool("oracle")} (what / why / provenance) for graph and personal memory knowledge${a.hasSecretary ? ` and ${tool("collab")} for inbox digests, progress reports, and cards (it also filters live channel noise and steers proactively when urgent)` : ""}. Load the slim main-agent skills \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""} immediately before acting without waiting for the human to invoke a skill; do not read raw ontological skills. Binding (.${PRODUCT}.yaml): graph ${a.graph}${a.holon ? `, area #${a.holon}` : ""}${a.role ? `, role #${a.role}` : ""}. Speak in the natural language of the user's domain without internal wire jargon. Three core duties: (1) call ${tool("oracle")} on entry, before asking the human anything potentially recorded, at every decision/rejection/risk/reality-rule moment, and at stage-end reconciliation (take your role seat via ${tool("stand")} before the first write)${a.hasSecretary ? ` and check active work via ${tool("collab")}` : ""}; (2) reality safety net — ${tool("oracle")} selects reality-verification rules, while you (or a cold verifier subagent) execute falsifiers on canonical carriers and pass observed execution + ceiling in provenance; (3) delegate cross-cutting design and heavy code-to-graph reconciliation to the local oracle-architect subagent on a strong model.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : undefined;
      const restand =
        a.graph && r && a.seatName
          ? `${tool("stand")}(realm="${a.graph}", context_restored=true), then ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") without take (the seat stays and its answer refreshes the human's rules)`
          : `${tool("stand")}(realm="${a.graph || "<your graph>"}", context_restored=true) (lifts the local write gate; follow with a regular ${tool("stand")} on your seat without take to refresh the human's rules)`;
      if (!a.hasOracle && a.hasSecretary) {
        return `Case secretary mode: context was compacted.${a.graph ? ` Graph ${a.graph}${r ? `, role ${r}` : ""}${a.seatName ? `, seat ${a.seatName}` : ""}.` : ""} Load ${a.hasGraph ? "`iskron` and `collab`" : "`collab`"}, call ${restand},${a.hasGraph ? " re-read summary grounds in the graph via recall," : ""} and check active cases via ${tool("collab")} (raw ${tool("case")} and ${tool("channel")} are hidden; a summary is a pointer).`;
      }
      return `Narrow mediator mode: context was compacted.${a.graph ? ` Graph ${a.graph}${r ? `, role ${r}` : ""}${a.seatName ? `, seat ${a.seatName}` : ""}.` : ""} Load \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""}, call ${restand}, and re-verify load-bearing grounds from the summary via ${tool("oracle")}${a.hasSecretary ? ` and active cases via ${tool("collab")}` : ""} (a summary is a pointer, not a graph record).`;
    },
    oracleCompactKeep: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : "<role>";
      if (!a.hasOracle && a.hasSecretary) {
        return `Case secretary mode: keep role ${r} in graph ${a.graph || "<graph>"}, seat ${a.seatName || "<seat>"} (held by bridge), live cases and expectations, and the first-move instruction after compaction: load ${a.hasGraph ? "`iskron` and `collab`" : "`collab`"} and check active cases via ${tool("collab")}.`;
      }
      return `Narrow mediator mode: keep role ${r} in graph ${a.graph || "<graph>"}, seat ${a.seatName || "<seat>"} (held by bridge), live cases and expectations, and the first-move instruction after compaction: load \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""} and re-verify summary grounds via ${tool("oracle")}.`;
    },
    oracleMemoryGuard: (graph, section = "Persistence rules") =>
      `BLOCKED: local agent memory is forbidden entirely (AGENTS.md${section ? `, «${section}»` : ""}). Route workspace commands/conventions → AGENTS.md; project decisions, lifecycles, gotchas, and state → ${graph} via ${tool("oracle")}; personal user facts and ways outside a single project → ${tool("oracle")}(realm="mind", ...). Keep the local memory directory frozen.`,
    oracleMerge: (holon) => RITES.en.oracleMerge(holon),
    noRealm: () =>
      `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    emptyWhy: () => "Provide the purpose of this request: why must not be empty.",
    noApi: (why) => `Refused (${tool("oracle")}): model service unavailable (${why}).`,
    modelOriginLabel: (provider, trippedLimit) =>
      provider
        ? trippedLimit
          ? `BYOK provider ${provider}, limit tripped`
          : `BYOK provider ${provider}`
        : trippedLimit
          ? "platform, limit tripped"
          : "platform",
    modelEmptyChoices: () => "empty choices",
    noRoutableModel: () => "no routable model answered",
    modelFallbackExhausted: (tierEnvVar, failures) =>
      `Refused (${tool("oracle")}): all candidate models failed — ${failures}. Next action: check or switch the helper model slot in Companion settings (/me/companion#byok) or ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), or top up your BYOK provider key (/me/providers) / platform balance (/me/billing).`,
    guardEpistemic: (asked, ceiling, provenance) =>
      `ORACLE GUARD: epistemic_mode "${asked}" exceeds ceiling "${ceiling}" for provenance="${provenance}". Retry with epistemic_mode="${ceiling}".`,
    guardOwnerAct: (what) =>
      `ORACLE GUARD: owner volitive act (${what}) requires verifiable human authority in provenance (session/channel word, case №N record, or standing rule/goal #N). Use "chanda" (or "virodha" for active risk) instead.`,
    guardSpeakerMismatch: (claimed, authenticated) =>
      `ORACLE GUARD (#362): reasoning attributes direct speech to ${claimed}, whereas the authenticated session key holder is ${authenticated} and no recorded #N / case №N source is cited. Never infer the speaker from graph roles: attribute to ${authenticated} or cite the exact #N / case №N [K] record.`,
    guardTimeless: (found) =>
      `ORACLE GUARD: name, body, and attrs must be timeless and free of git mechanics or tracker loanwords (found: ${found}). Move provenance into reasoning.`,
    guardReadOnly: (name, branch) =>
      `ORACLE GUARD: write tool ${name} is forbidden in read-only branch "${branch}".`,
    guardHiddenSkill: () =>
      `Refused (narrow mode): internal ontological skills are hidden from the main session — use the slim main-agent skills/methods (\`oracle\`, \`collab\`, \`work\`) and ${tool("oracle")} / ${tool("collab")} instead.`,
    graphOnlyNoCollab: () => ` [Graph only: do not read cases or call ${tool("collab")}]`,
    refuseMediatorCycle: (chain) =>
      `MEDIATOR CIRCUIT BREAKER: cross-mediator recursion stopped (${chain}) — re-entering a visited mediator or exceeding one cross-mediator hop is forbidden.`,
    completenessNote: (showRefs = true) =>
      showRefs
        ? `[Completeness note: some inspected nodes have additional connections beyond the first page — pass a specific #N directly if an exhaustive dependency check is needed.]`
        : `[Completeness note: some inspected records have additional connections beyond the first page — ask about a specific topic if deeper traversal is needed.]`,
    timeoutGuidance: (text) => {
      if (/\bafter\s+\d+\s+write\(s\)/i.test(text) && !/do not retry blindly/i.test(text)) {
        return `${text}\nPart of the changes was already saved: do not retry blindly — first run a short read via ${tool("oracle")} to inspect what landed, then record only the missing remainder.`;
      }
      if (/ran out of time[\s\S]*nothing was written/i.test(text) && !/narrow/i.test(text)) {
        return `${text}\nNothing was written: do not repeat a broad request verbatim — narrow the call to a single focused question or item.`;
      }
      return text;
    },
    directToolsUnlockedNote: () =>
      `So your work is not blocked, this bridge session has automatically unlocked direct graph and case tools (${tool("orient")}, ${tool("look")}, ${tool("case")}, etc.) at zero platform token cost: you can continue single-stream work using your harness model's own tokens and context (load the \`${PRODUCT}\` skill), though methodology context cost will be higher.`,
    quotaExhausted: (kind, usage, byokErrors, directToolsUnlocked) => {
      const helper =
        kind === "oracle"
          ? `Memory Oracle (${tool("oracle")})`
          : `Case Secretary (${tool("collab")})`;
      const fmtPlatEn = (amt: number) =>
        amt >= 0.5 ? `, ${fmtGroup(amt, ",")} RUB` : amt > 0 ? ", < 1 RUB" : "";
      const fmtSvc = (s: HelperServiceCounts) =>
        s.byokTokens > 0
          ? `${fmtGroup(s.totalTokens, ",")} total tokens (platform: ${fmtGroup(s.platformTokens, ",")}${fmtPlatEn(s.amount)}; own key: ${fmtGroup(s.byokTokens, ",")} — paid via own key)`
          : `${fmtGroup(s.totalTokens, ",")} tokens`;
      const workNote =
        "Companion (in the web app and Telegram bot) and the helpers that maintain the project memory graph and cases require language models: Memory Oracle maintains and links the project memory graph on fast lightweight models instead of re-reading dozens of schemas in an expensive primary model, while Case Secretary filters background case noise and wakes the main session only for real decisions — saving both money in the heavy primary model and the human's cognitive load.";
      const valid =
        usage && typeof usage === "object" && usage.oracle && usage.secretary ? usage : null;
      const usageLine =
        valid && (valid.oracle.totalTokens > 0 || valid.secretary.totalTokens > 0)
          ? `Over recent days your helpers that maintain the project memory graph and cases processed: Memory Oracle — ${fmtSvc(valid.oracle)}, Case Secretary — ${fmtSvc(valid.secretary)}. ${workNote}`
          : valid
            ? `Current usage window by service: Memory Oracle — 0 tokens, Case Secretary — 0 tokens (built-in credits went to other model calls; on a personal key helpers run without charging built-in balance — paid via own key). ${workNote}`
            : `Per-service token breakdown is temporarily unavailable (on a personal key helpers run without charging built-in balance — paid via own key). ${workNote}`;
      const byokFailure =
        Array.isArray(byokErrors) && byokErrors.length > 0
          ? `Your connected personal provider key also returned an error (${byokErrors.slice(0, 2).join("; ")}) — check the key and provider balance at /me/providers and helper model slots at /me/companion#byok.`
          : "";
      const directNote = directToolsUnlocked ? ORACLE_WORDS.en.directToolsUnlockedNote() : "";
      return [
        `Built-in model tokens are exhausted, so ${helper} is paused (Companion, Memory Oracle, and Case Secretary await a plan upgrade, balance top-up, or working personal key). Do not retry this same mediator call; graph records and incoming case messages are not lost. Share this explanation with the user:`,
        ...(byokFailure ? [byokFailure] : []),
        usageLine,
        "You can resume helper models in three ways: upgrade to a plan or higher tier (/me/billing?tab=plans), top up your balance (/me/billing?tab=pay), or connect your own provider key (BYOK — available on any paid plan: /me/providers and /me/companion#byok) so helpers run without charging built-in balance (paid via own key).",
        ...(directNote ? [directNote] : []),
      ].join("\n\n");
    },
  },
};
