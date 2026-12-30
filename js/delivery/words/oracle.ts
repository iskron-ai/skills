// Слова инструмента iskron_oracle (трёхчастное обращение по трипути #672). Агенту — публичная
// форма intention / text / provenance (#15557); провод и движок остаются what / why (#12984).
// Здесь же отказы узкого набора возможностей, ограда скрытых скиллов и предохранитель петель
// (#12951–#13008).
import type { Lang } from "../lang.ts";
import { envName, PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface OracleStartAddr {
  graph: string;
  holon?: string;
  role?: string;
  seatName?: string;
  hasSecretary?: boolean;
  hasGraph?: boolean;
  hasOracle?: boolean;
}

export interface OracleToolWords {
  pendulumHint: (
    value: OraclePendulum,
    opts?: { satellite?: boolean; hasSecretary?: boolean },
  ) => string;
  commandRootOracle: () => string;
  subagentOracleOnly: () => string;
  description: () => string;
  /** The three questions of the call as the harness reads them (graph @nks/nks-dev, node #15557). */
  intention: () => string;
  text: () => string;
  provenance: () => string;
  realm: () => string;
  showRefs: () => string;
  outsideCapability: (name: string, caps: string, shown: string) => string;
  startWord: (graph: string, holon?: string, role?: string) => string;
  oracleStart: (a: OracleStartAddr) => string;
  oracleCompact: (a: OracleStartAddr) => string;
  noRealm: () => string;
  /** Neither intention nor why names the purpose of the call. */
  emptyIntention: () => string;
  /** One or two halves came, no whole pair; `given` lists the field names as they came. */
  partialPair: (given: string) => string;
  /** The client's idempotency_key is not of the agreed form (#15410); `name` — the tool. */
  badKey: (name: string) => string;
  /** Both pairs came and say different things. */
  conflictingPairs: () => string;
  /** The server does not list the Oracle's tool: nothing was sent. */
  noServer: () => string;
  modelOriginLabel: (provider: string | null, trippedLimit: boolean) => string;
  modelEmptyChoices: () => string;
  noRoutableModel: () => string;
  modelFallbackExhausted: (tierEnvVar: string, failures: string) => string;
  guardHiddenSkill: () => string;
  graphOnlyNoCollab: () => string;
  refuseMediatorCycle: (chain: string) => string;
  directToolsUnlockedNote: () => string;
  hiddenToolsNote: (hidden: string, open: string) => string;
  quotaExhausted: (o: {
    kind: "oracle" | "secretary";
    byokErrors?: readonly string[];
    unlocked: boolean;
    /** Said in this episode already: the agent gets one line, the human nothing more. */
    repeated: boolean;
  }) => string;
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
      `[мост] Спроси граф (${tool("oracle")}) о том, что нужно твоему шагу, — на естественном языке сессии, тремя частями: intention — чего ты хочешь добиться сейчас, text — с чем ты пришёл, provenance — откуда ты это знаешь; без фраз-паролей. Не более одного последовательного вызова за ход. Прочти ответ целиком, прежде чем действовать, и следующим вызовом верни то, что нашёл, и ответы на встречные вопросы Оракула. Речь к человеку веди на языке его предметной области. Перед первой записью займи место роли через ${tool("stand")}.`,
    intention: () =>
      "Чего ты хочешь добиться сейчас? Какое решение или следующий шаг зависит от ответа?",
    text: () =>
      "С чем ты пришёл? Передай сам вопрос, слова, наблюдение или материал. Сохрани условия, исключения и чужие цитаты. Можно своими словами, без номеров узлов и выбора операции.",
    provenance: () =>
      "Откуда ты это знаешь? Что видел сам, что прочитал или услышал, что предполагаешь? Для проверки назови источник, условия и результат. Если пока только ищешь, так и скажи.",
    realm: () =>
      "Адрес графа (@owner/slug, rN или mind); если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    showRefs: () =>
      "Показывать ли номера узлов (#N) и дел (№N) в тексте ответа: по умолчанию false для личной памяти (mind) и true для проектных графов и Спутника; структурированные списки nodes и cases всегда возвращаются в _meta.",
    outsideCapability: (name, caps, shown) =>
      `Отказано (мост): инструмент ${name} скрыт профилем (${caps}). Доступны: ${shown}.${shown.includes(tool("oracle")) ? ` Для графа используйте ${tool("oracle")}.` : caps.split(",").includes("graph") ? " Для графа используйте прямые инструменты графа." : ""}${shown.includes(tool("collab")) ? ` Для дел используйте ${tool("collab")}.` : ""}`,
    startWord: (graph, holon, role) =>
      `Ты — основная рабочая сессия в узком режиме посредников: сырые инструменты графа скрыты, вся работа с памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (intention / text / provenance). Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role ? `, роль #${role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. На старте сориентируйся через ${tool("oracle")}, а перед первой записью займи место роли через ${tool("stand")}.`,
    oracleStart: (a) =>
      a.hasGraph && a.hasOracle && a.hasSecretary
        ? `До действий исполни «Старт» двери iskron. Для графа ${a.graph}${a.holon ? `, область #${a.holon}` : ""}${a.role ? `, роль #${a.role}` : ""} загрузи \`oracle\`, \`work\` и \`collab\`. Знания запрашивай через ${tool("oracle")}, поручения и ответы веди через ${tool("collab")}.`
        : a.hasGraph && a.hasSecretary && !a.hasOracle
          ? `Работай с графом ${a.graph} напрямую; дела и сообщения веди через ${tool("collab")} — сразу загрузи скилл \`collab\` до первых действий.`
          : `Ты — основная рабочая сессия (не субагент) в узком режиме посредников: низкоуровневые инструменты графа${a.hasSecretary ? " и гроссбухов дел" : ""} скрыты. Вся работа со знаниями, личной памятью и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (intention / text / provenance)${a.hasSecretary ? `, а сводка входящих, строки движения, карточки вопросов и уборка дел — через агента-секретаря ${tool("collab")} (он же фильтрует входящий шум канала и проактивно прерывает ход только при важном слове человека или столкновении)` : ""}. До первых действий сам загрузи узкие скиллы главного агента \`oracle\` и \`work\`${a.hasSecretary ? ", а также `collab`" : ""} (без ручного вызова скиллов человеком); сырые онтологические скиллы не читай. Привязка (.${PRODUCT}.yaml): граф ${a.graph}${a.holon ? `, область #${a.holon}` : ""}${a.role ? `, роль #${a.role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. Три твои обязанности главного агента: (1) обязательно вызывай ${tool("oracle")} на входе в задачу, перед вопросом человеку о возможно записанном, в момент каждого решения/отказа/риска/правила реальности и на сверке в конце этапа (перед первой записью займи место роли через ${tool("stand")})${a.hasSecretary ? `, а активные дела сверь через ${tool("collab")}` : ""}; (2) страховка реальности — ${tool("oracle")} подбирает правила проверки реальности, но проверку на каноническом носителе всегда исполняешь ты или холодный проверяющий субагент, передавая фактический запуск и потолок наблюдения в provenance; (3) сквозное проектирование нескольких областей и объёмную сверку кода с графом выноси в локального субагента oracle-architect на сильной модели.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : undefined;
      const restand =
        a.graph && r && a.seatName
          ? `${tool("stand")}(realm="${a.graph}", context_restored=true), затем ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") без take (место сохраняется, ответ возвращает правила человека)`
          : `${tool("stand")}(realm="${a.graph || "<свой граф>"}", context_restored=true) (снимет локальную ограду записи; чтобы вернуть правила человека, следом вызови обычный ${tool("stand")} на своём месте без take)`;
      return `Искрон: контекст сжат.${a.graph ? ` Граф ${a.graph}${r ? `, роль ${r}` : ""}${a.seatName ? `, место ${a.seatName}` : ""}.` : ""} Загрузи \`oracle\` и \`work\`${a.hasSecretary ? " (и `collab`)" : ""}, вызови ${restand}, а основания решений из сводки перепроверь через ${tool("oracle")}${a.hasSecretary ? ` и активные дела — через ${tool("collab")}` : ""} (сводка — лишь указатель, не запись графа).`;
    },
    noRealm: () =>
      `Отказано (${tool("oracle")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    emptyIntention: () =>
      `Отказано (${tool("oracle")}): цель обращения не названа — заполните intention: чего вы хотите добиться сейчас (прежнее имя поля — why). Ничего не отправлено.`,
    partialPair: (given) =>
      `Отказано (${tool("oracle")}): неполная пара — пришли только ${given}. Нужна одна полная пара: intention и text (прежние имена — why и what). Ничего не отправлено.`,
    badKey: (name) =>
      `Отказано (${name}): idempotency_key не той формы — нужны k_ и 22 знака base64url (16 случайных байт). Поле можно не передавать вовсе: мост поставит свой ключ. Ничего не отправлено.`,
    conflictingPairs: () =>
      `Отказано (${tool("oracle")}): пришли поля обеих пар — intention/text и why/what, — и пары не совпадают. Оставьте одну полную пару. Ничего не отправлено.`,
    noServer: () =>
      `Отказано (${tool("oracle")}): сервер не предлагает Оракула, а на этой машине он не работает. Обращение не отправлено, ничего не записано; повтор не поможет — скажи об этом своему человеку.`,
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
    guardHiddenSkill: () =>
      `Отказано (узкий режим): внутренние онтологические скиллы скрыты от главной сессии — используй узкие скиллы главного агента (\`oracle\`, \`collab\`, \`work\`) и инструменты ${tool("oracle")} / ${tool("collab")}.`,
    graphOnlyNoCollab: () => ` [Только граф: дело не читай и ${tool("collab")} не вызывай]`,
    refuseMediatorCycle: (chain) =>
      `ПРЕДОХРАНИТЕЛЬ ПЕТЕЛЬ: взаимный перекрёстный вызов посредников остановлен (${chain}) — повторный вход в уже пройденного посредника и цепочки глубже одного перехода запрещены.`,
    directToolsUnlockedNote: () =>
      `Эта сессия переведена на прямые инструменты графа и дел (${tool("orient")}, ${tool("look")}, ${tool("case")} и др.): загрузи скилл \`${PRODUCT}\` и продолжай сам, баланс Искрона они не тратят. Если их нет в списке твоих инструментов — харнес его не перечитал: скажи человеку, что сессию нужно перезапустить.`,
    hiddenToolsNote: (hidden, open) =>
      `[мост] ${hidden} скрыты в этой сессии — не вызывай их. Открыты: ${open}. Если ничего не записано — сузь запрос и повтори тем же инструментом; если запись могла лечь — сначала прочти через него, что легло. Снова отказ — сообщи человеку или тому, кто поручил работу.`,
    quotaExhausted: ({ kind, byokErrors = [], unlocked, repeated }) => {
      const helper = kind === "oracle" ? "Оракул" : "Секретарь";
      const chosen = byokErrors.length
        ? `Выбранная человеком модель отказала: ${byokErrors.slice(0, 2).join("; ")}. Проверить ключ — /me/providers, выбор моделей — /me/companion#byok.`
        : "";
      if (repeated)
        return [
          `${helper} всё ещё на паузе: встроенные токены на модели закончились. Человеку это уже сказано — не повторяй ему и не повторяй вызов.`,
          chosen,
          unlocked
            ? `Работай прямыми инструментами (${tool("orient")}, ${tool("case")} и др.).`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
      return [
        chosen,
        `Встроенные токены на модели закончились: ${helper} на паузе, записи графа и сообщения дел целы. Вызов не повторяй; скажи человеку один раз и коротко: пополнить баланс — /me/billing?tab=pay, сменить тариф — /me/billing?tab=plans, подключить свой ключ (BYOK, на любой платной подписке) — /me/providers, выбрать модели помощников — /me/companion#byok.`,
        unlocked ? ORACLE_WORDS.ru.directToolsUnlockedNote() : "",
      ]
        .filter(Boolean)
        .join("\n\n");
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
      `[bridge] Ask the graph (${tool("oracle")}) what your step needs, in the session's natural language and in three parts: intention — what you want to achieve now, text — what you have come with, provenance — how you know it; no trigger passwords. At most one sequential call per turn. Read the whole answer before acting, and in your next call return what you found and your answers to the Oracle's counter-questions. Speak to the human in their domain language. Take a seat via ${tool("stand")} before the first write.`,
    intention: () =>
      "What do you want to achieve right now? Which decision or next step depends on the answer?",
    text: () =>
      "What have you come with? Pass the question itself, the words, the observation or the material. Keep the conditions, the exceptions and other people's quotes. Your own words are fine — no node numbers, no choice of operation.",
    provenance: () =>
      "How do you know this? What did you see yourself, what did you read or hear, what do you assume? For a check, name the source, the conditions and the result. If you are only looking so far, say so.",
    realm: () =>
      "Graph address (@owner/slug, rN, or mind); resolved from .iskron.yaml or held seat when omitted.",
    showRefs: () =>
      "Whether to show #N node numbers and №N case numbers in prose (defaults to false for mind, true for project graphs and Companion; structured nodes and cases are always returned in _meta).",
    outsideCapability: (name, caps, shown) =>
      `Refused (bridge): tool ${name} is hidden under this session's profile (${caps}). Available: ${shown}.${shown.includes(tool("oracle")) ? ` Use ${tool("oracle")} for graph knowledge.` : caps.split(",").includes("graph") ? " Use direct graph tools for graph knowledge." : ""}${shown.includes(tool("collab")) ? ` Use ${tool("collab")} for cases and messages.` : ""}`,
    startWord: (graph, holon, role) =>
      `You are the primary session in narrow mediator mode: raw graph tools are hidden; use ${tool("oracle")} (intention / text / provenance) in the natural language of the user's domain. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role ? `, role #${role}` : ""}. Orient via ${tool("oracle")} first, and take your role seat via ${tool("stand")} before the first write.`,
    oracleStart: (a) =>
      a.hasGraph && a.hasOracle && a.hasSecretary
        ? `Read the Start section of the iskron door. For ${a.graph}${a.holon ? `, area #${a.holon}` : ""}${a.role ? `, role #${a.role}` : ""}, load oracle, work and collab. Use ${tool("oracle")} for knowledge and ${tool("collab")} for coordination.`
        : a.hasGraph && a.hasSecretary && !a.hasOracle
          ? `Work directly with graph ${a.graph}; load the \`collab\` skill immediately and use ${tool("collab")} for cases and messages.`
          : `You are the primary session (not a subagent) in narrow mediator mode: low-level graph${a.hasSecretary ? " and case ledger" : ""} tools are hidden. Use ${tool("oracle")} (intention / text / provenance) for graph and personal memory knowledge${a.hasSecretary ? ` and ${tool("collab")} for inbox digests, progress reports, and cards (it also filters live channel noise and steers proactively when urgent)` : ""}. Load the slim main-agent skills \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""} immediately before acting without waiting for the human to invoke a skill; do not read raw ontological skills. Binding (.${PRODUCT}.yaml): graph ${a.graph}${a.holon ? `, area #${a.holon}` : ""}${a.role ? `, role #${a.role}` : ""}. Speak in the natural language of the user's domain without internal wire jargon. Three core duties: (1) call ${tool("oracle")} on entry, before asking the human anything potentially recorded, at every decision/rejection/risk/reality-rule moment, and at stage-end reconciliation (take your role seat via ${tool("stand")} before the first write)${a.hasSecretary ? ` and check active work via ${tool("collab")}` : ""}; (2) reality safety net — ${tool("oracle")} selects reality-verification rules, while you (or a cold verifier subagent) execute falsifiers on canonical carriers and pass observed execution + ceiling in provenance; (3) delegate cross-cutting design and heavy code-to-graph reconciliation to the local oracle-architect subagent on a strong model.`,
    oracleCompact: (a) => {
      const r = a.role ? `#${String(a.role).replace(/^#/, "")}` : undefined;
      const restand =
        a.graph && r && a.seatName
          ? `${tool("stand")}(realm="${a.graph}", context_restored=true), then ${tool("stand")}(realm="${a.graph}", karta="${r}", name="${a.seatName}") without take (the seat stays and its answer refreshes the human's rules)`
          : `${tool("stand")}(realm="${a.graph || "<your graph>"}", context_restored=true) (lifts the local write gate; follow with a regular ${tool("stand")} on your seat without take to refresh the human's rules)`;
      return `Context was compacted.${a.graph ? ` Graph ${a.graph}${r ? `, role ${r}` : ""}${a.seatName ? `, seat ${a.seatName}` : ""}.` : ""} Load \`oracle\` and \`work\`${a.hasSecretary ? " (and `collab`)" : ""}, call ${restand}, and re-verify load-bearing grounds from the summary via ${tool("oracle")}${a.hasSecretary ? ` and active cases via ${tool("collab")}` : ""} (a summary is a pointer, not a graph record).`;
    },
    noRealm: () =>
      `Refused (${tool("oracle")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    emptyIntention: () =>
      `Refused (${tool("oracle")}): the purpose of the request is not named — fill in intention: what you want to achieve now (the field's former name is why). Nothing was sent.`,
    partialPair: (given) =>
      `Refused (${tool("oracle")}): incomplete pair — only ${given} came. One full pair is needed: intention and text (the former names are why and what). Nothing was sent.`,
    badKey: (name) =>
      `Refused (${name}): idempotency_key has a wrong form — k_ and 22 base64url characters (16 random bytes) are needed. The field may be left out: the bridge sets its own key. Nothing was sent.`,
    conflictingPairs: () =>
      `Refused (${tool("oracle")}): fields of both pairs came — intention/text and why/what — and the pairs do not match. Keep one full pair. Nothing was sent.`,
    noServer: () =>
      `Refused (${tool("oracle")}): the server does not offer the Oracle, and it does not run on this machine. Nothing was sent or written; a retry will not help — tell your human.`,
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
    guardHiddenSkill: () =>
      `Refused (narrow mode): internal ontological skills are hidden from the main session — use the slim main-agent skills/methods (\`oracle\`, \`collab\`, \`work\`) and ${tool("oracle")} / ${tool("collab")} instead.`,
    graphOnlyNoCollab: () => ` [Graph only: do not read cases or call ${tool("collab")}]`,
    refuseMediatorCycle: (chain) =>
      `MEDIATOR CIRCUIT BREAKER: cross-mediator recursion stopped (${chain}) — re-entering a visited mediator or exceeding one cross-mediator hop is forbidden.`,
    directToolsUnlockedNote: () =>
      `This session is switched to direct graph and case tools (${tool("orient")}, ${tool("look")}, ${tool("case")}, etc.): load the \`${PRODUCT}\` skill and go on yourself, they spend no built-in balance. If they are not in your tool list, the harness has not reread it: tell the human to restart the session.`,
    hiddenToolsNote: (hidden, open) =>
      `[bridge] ${hidden}: hidden in this session — do not call them. Open here: ${open}. If nothing was written, narrow the request and retry with the same tool; if a write may have landed, first read through it what landed. Refused again — tell the human or whoever gave you the work.`,
    quotaExhausted: ({ kind, byokErrors = [], unlocked, repeated }) => {
      const helper = kind === "oracle" ? "Oracle" : "Secretary";
      const chosen = byokErrors.length
        ? `The model the human chose refused: ${byokErrors.slice(0, 2).join("; ")}. Check the key at /me/providers and the model choice at /me/companion#byok.`
        : "";
      if (repeated)
        return [
          `${helper} is still paused: built-in model tokens are exhausted. The human has been told — do not tell them again and do not repeat the call.`,
          chosen,
          unlocked ? `Work with the direct tools (${tool("orient")}, ${tool("case")}, etc.).` : "",
        ]
          .filter(Boolean)
          .join(" ");
      return [
        chosen,
        `Built-in model tokens are exhausted: ${helper} is paused, graph records and case messages are intact. Do not repeat the call; tell the human once and briefly: top up — /me/billing?tab=pay, change plan — /me/billing?tab=plans, connect an own key (BYOK, available on any paid plan) — /me/providers, choose helper models — /me/companion#byok.`,
        unlocked ? ORACLE_WORDS.en.directToolsUnlockedNote() : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    },
  },
};
