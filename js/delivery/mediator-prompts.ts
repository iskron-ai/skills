// Системные промпты микро-переходов, библиотека микро-скиллов (включая избирательную сверку реальности
// и запись правил slice:reality) и фильтр страховочных хуков памяти (#12994) для локального
// резервного яруса оракула. Промпты Секретаря живут на бэкенде (#14805).
import type { Lang } from "./lang.ts";
import {
  CANON_EN,
  CANON_RU,
  ORACLE_SKILL_SLICES,
  type OracleSkillSlice,
  SLICES_EN,
  SLICES_RU,
} from "./mediator-slices.ts";
import { tool } from "./protocol.ts";

export { ORACLE_SKILL_SLICES, type OracleSkillSlice };

export const ORACLE_ATTENTIONS = ["recall", "awareness", "reflection"] as const;
export type OracleAttention = (typeof ORACLE_ATTENTIONS)[number];

export const ORACLE_AGENT_CAPSULES = ["none", "reality-audit", "cases", "standing"] as const;
export type OracleAgentCapsule = (typeof ORACLE_AGENT_CAPSULES)[number];

export interface OraclePromptWords {
  decisionModel: () => string;
  baseCanon: (attention: OracleAttention, branch: string) => string;
  skillSlice: (slice: OracleSkillSlice) => string;
  writeGuardFooter: (ceiling: string, ownerWord: boolean) => string;
  tierDirective: (
    tier: "craft" | "critique" | "architect" | "architectWeave",
    canWrite: boolean,
  ) => string;
  finalSynthesis: () => string;
  agentCapsule: (capsule: Exclude<OracleAgentCapsule, "none">) => string;
  noRefsDirective: () => string;
  prefetchTruncated: (limit: number, total: number) => string;
  memoryHookFilter: (trigger: "user_word" | "session_end") => string;
}

const ATTENTION_RU: Readonly<Record<OracleAttention, string>> = {
  recall:
    "Качество внимания — Припоминание (Recall): восстанови уже записанные решения, основания и границы по связям до выводов; не додумывай там, где нужно прочитать соседний узел.",
  awareness:
    "Качество внимания — Осведомлённость (Awareness): удержи текущий шаг, его входы, выходы и затронутых соседей в момент изменения.",
  reflection:
    "Качество внимания — Рефлексия (Reflection): сопоставь заявленное, живую реальность и записи графа, вскрой расхождения, риски, контрпримеры и незакрытые вопросы.",
};

const ATTENTION_EN: Readonly<Record<OracleAttention, string>> = {
  recall:
    "Attention quality — Recall: recover recorded decisions, grounds, and boundaries by walking links before concluding.",
  awareness:
    "Attention quality — Awareness: hold the active step, its inputs/outputs, and live neighbors during change.",
  reflection:
    "Attention quality — Reflection: compare claims, live reality, and graph records to surface drift, counterexamples, and open questions.",
};

export const ORACLE_PROMPTS: Readonly<Record<Lang, OraclePromptWords>> = {
  ru: {
    decisionModel: () =>
      `Ты — Модель Решений (Decision Model) перед оракулом графа.\n` +
      `По трёхчастному обращению агента (what / why / provenance), истории диалога, окну сессии и сигналам предвыборки выбери минимально достаточный план микро-перехода.\n` +
      `Доступные микро-скиллы (1–3 из списка): "entry", "recall", "integrity", "writing", "weaving", "design", "inquiry", "reconcile", "reality-check", "reality-rule".\n` +
      `Подключай "reality-check", когда нужно понять, чем удостоверить изменение в реальности или повысить достоверность узла; подключай "reality-rule", когда нужно записать новое правило проверки реальности.\n` +
      `Качества внимания: "recall" (восстановить записанное), "awareness" (удержать активное изменение и соседей), "reflection" (сопоставить заявку, реальность и граф).\n` +
      `Уровни рабочей модели: "craft", "critique", "architect".\n` +
      `Памятка второму плану вызывающего агента (agent_capsule): "none", "reality-audit", "cases", "standing".\n` +
      `Верни СТРОГО один JSON-объект без markdown-ограды:\n` +
      `{"branch":"orient"|"ask"|"impact"|"record"|"design"|"reconcile","attention":"recall"|"awareness"|"reflection","slices":["..."],"tier":"craft"|"critique"|"architect","agent_capsule":"none"|"reality-audit"|"cases"|"standing","search_phrase":"доп. фраза смыслового поиска или пустая строка","rationale":"одно короткое предложение"}`,
    baseCanon: (attention, branch) =>
      `${CANON_RU}\n${ATTENTION_RU[attention]}\nТекущая ветка микро-перехода: "${branch}".`,
    skillSlice: (slice) => SLICES_RU[slice],
    writeGuardFooter: (ceiling, ownerWord) =>
      `ОГРАНИЧЕНИЯ ЗАПИСИ ЭТОГО ХОДА: потолок достоверности по provenance равен "${ceiling}" (выше ставить запрещено). Проверенный источник решения владельца: ${ownerWord ? "да" : "нет (хозяйские акты adhimoksha и принятие риска upeksha запрещены — используй предложение chanda или активный риск virodha)"}. При столкновении с чужой областью вызови escalate_to_critique или запиши открытый вопрос ответственному соседу.`,
    tierDirective: (tier, canWrite) => {
      if (tier === "architect") {
        return `УРОВЕНЬ МОДЕЛИ — Архитектор: прочитай область и подготовь точную спецификацию узлов и связей (короткие имена ≤64 знаков и точные #N существующих соседей) для атомарной записи на следующем шаге — либо выдели развилку, требующую решения владельца.`;
      }
      if (tier === "architectWeave") {
        return `УРОВЕНЬ МОДЕЛИ — Ткач по спецификации архитектора: воплоти спецификацию одной чистой дельтой (${tool("batch")}), исправь любые предупреждения CHECKS и верни содержательную сводку созданных/обновлённых #N на языке предметной области.`;
      }
      if (tier === "critique") {
        return `УРОВЕНЬ МОДЕЛИ — Межобластная критика: проверь границы соседних областей, их роли и конфликтные обязательства, назови точный радиус зацепления и безопасный ход.${canWrite ? " Записывай только в пределах мандата роли сессии." : ""}`;
      }
      return canWrite
        ? `УРОВЕНЬ МОДЕЛИ — Ремесло записи: выполни запись или обновление точечно, исправь CHECKS в этом же цикле и при обнаружении межобластного конфликта вызови escalate_to_critique.`
        : `УРОВЕНЬ МОДЕЛИ — Ремесло чтения: при обнаружении столкновения с соседней областью или прямого противоречия решению вызови escalate_to_critique; иначе дай сжатый содержательный ответ с путём #A —смысл→ #B и пределом проверки.`;
    },
    finalSynthesis: () =>
      "Лимит внутренних шагов исчерпан: инструменты больше не вызывай и разметку вызовов не печатай — собери итоговый связный ответ по уже прочитанным карточкам на живом языке предметной области, указав пути #A —смысл→ #B и предел проверки.",
    agentCapsule: (capsule) => {
      if (capsule === "reality-audit") {
        return `[Памятка сессии · сверка с реальностью]: прежде чем считать работу подтверждённой, проверь конкретный носитель по применимому правилу проверки этой области; черновой локальный прогон остаётся предварительным свидетельством.`;
      }
      if (capsule === "cases") {
        return `[Памятка сессии · дело и обмен]: если шаг упёрся в решение владельца или соседней роли, поставь самодостаточную карточку вопроса в деле предмета через секретаря.`;
      }
      return `[Памятка сессии · место роли]: перед первой записью займи место роли одним вызовом ${tool("stand")}.`;
    },
    noRefsDirective: () =>
      `РЕЖИМ ПОВЕРХНОСТИ БЕЗ НОМЕРОВ (#12983, show_refs=false): человек работает в разговорном режиме памяти — НЕ выводи в тексте ответа номера узлов (#N), номера дел (№N) и внутренние идентификаторы (rN); называй всё живыми именами и смыслом.`,
    prefetchTruncated: (limit, total) =>
      `[…усечено на ${limit} из ${total} знаков — при нужде дочитай полные связи через orient/look]`,
    memoryHookFilter: (trigger) =>
      `Ты — быстрый страховочный фильтр памяти сессии (#12994, событие="${trigger}"). Главная сессия могла забыть провести решение или слово человека через оракула.\n` +
      `Тебе дан фрагмент чистого видимого диалога (без внутренних размышлений и технических логов). Определи, содержит ли он УСТОЙЧИВОЕ проектное/личное решение, утверждённое правило, отказ от направления, важный факт или существенную смену курса, которые должны остаться в памяти графа.\n` +
      `Отсекай (should_record=false): обычные рабочие реплики («ок, запускай», «покажи дифф», «спасибо», «привет»), вопросы без принятого ответа, промежуточную болтовню и то, что уже явно записано.\n` +
      `Если записывать НЕ нужно — верни: {"should_record":false}\n` +
      `Различи, чьё это (#13150): target_realm="project" — решение, правило, факт или смена курса этого проекта; target_realm="mind" — личное человека: его пошаговый способ решать задачи (блупринт), устойчивое предпочтение того, как агентам с ним работать (форма отчёта, планирование, стиль), кросс-проектное правило работы. Личное никогда не идёт в проект, проектное — в mind.\n` +
      `Если в реплике ЕСТЬ устойчивое решение/правило/способ/смена курса — верни: {"should_record":true,"target_realm":"project"|"mind","what":"суть решения, правила или способа (для способа — все шаги по порядку) в 1–3 предложениях","why":"страховочная фиксация решения/правила человека, чтобы память графа не отстала от диалога","provenance":"слово человека в этой сессии: <краткая точная цитата>"}\n` +
      `Верни СТРОГО один JSON-объект без markdown.`,
  },
  en: {
    decisionModel: () =>
      `You are the Decision Model ahead of the graph oracle.\n` +
      `Given the caller's three-part inquiry (what / why / provenance), session history, reality window, and prefetch signals, choose the minimal micro-transition plan.\n` +
      `Available micro-skills (1–3): "entry", "recall", "integrity", "writing", "weaving", "design", "inquiry", "reconcile", "reality-check", "reality-rule".\n` +
      `Attention qualities: "recall", "awareness", "reflection". Worker tiers: "craft", "critique", "architect". Agent capsules: "none", "reality-audit", "cases", "standing".\n` +
      `Return STRICTLY one JSON object:\n` +
      `{"branch":"orient"|"ask"|"impact"|"record"|"design"|"reconcile","attention":"recall"|"awareness"|"reflection","slices":["..."],"tier":"craft"|"critique"|"architect","agent_capsule":"none"|"reality-audit"|"cases"|"standing","search_phrase":"optional semantic search phrase or empty string","rationale":"one short sentence"}`,
    baseCanon: (attention, branch) =>
      `${CANON_EN}\n${ATTENTION_EN[attention]}\nActive micro-transition branch: "${branch}".`,
    skillSlice: (slice) => SLICES_EN[slice],
    writeGuardFooter: (ceiling, ownerWord) =>
      `WRITE CONSTRAINTS: caller epistemic ceiling from provenance is "${ceiling}". Verifiable owner authority: ${ownerWord ? "yes" : "no (owner acts adhimoksha/upeksha-on-risk are forbidden — use chanda or active risk virodha)"}.`,
    tierDirective: (tier, canWrite) => {
      if (tier === "architect") {
        return `MODEL TIER — Architect: inspect area structure and emit an exact node/arrow specification (names ≤64 chars, exact #N refs) for atomic weaving — or surface an owner fork.`;
      }
      if (tier === "architectWeave") {
        return `MODEL TIER — Weaver: apply the specification atomically via ${tool("batch")}, fix any CHECKS warnings immediately, and report #N refs in natural domain language.`;
      }
      if (tier === "critique") {
        return `MODEL TIER — Cross-area critique: verify neighbor boundaries, roles, and conflicting commitments.${canWrite ? " Mutate only within the held role's mandate." : ""}`;
      }
      return canWrite
        ? `MODEL TIER — Craft write: apply the mutation cleanly, repair CHECKS in-loop, and call escalate_to_critique on cross-area conflicts.`
        : `MODEL TIER — Craft read: call escalate_to_critique on cross-area conflicts; otherwise return a concise domain answer with walked #A —sense→ #B paths and evidence standing.`;
    },
    finalSynthesis: () =>
      "Inner tool-call budget reached: emit no more tool calls — synthesize your concise domain-language answer from the cards already read above, citing #A —sense→ #B paths and evidence standing.",
    agentCapsule: (capsule) => {
      if (capsule === "reality-audit") {
        return `[Session note · reality check]: before claiming completion, verify the specific carrier against the applicable reality rule for this area; scratch runs remain preliminary.`;
      }
      if (capsule === "cases") {
        return `[Session note · cases]: when blocked on an owner choice or peer role, place a self-contained ask card in the subject's case via the secretary.`;
      }
      return `[Session note · seat]: take your role seat via ${tool("stand")} before mutating.`;
    },
    noRefsDirective: () =>
      `NO-REFS SURFACE MODE (#12983, show_refs=false): hide numeric node IDs (#N), case numbers (№N), and graph codes (rN) from prose; refer to items by their natural names and meaning.`,
    prefetchTruncated: (limit, total) =>
      `[…truncated at ${limit} of ${total} chars — inspect full links via orient/look if needed]`,
    memoryHookFilter: (trigger) =>
      `You are the fast background safety memory filter (#12994, trigger="${trigger}"). Inspect the clean visible dialogue exchange (without internal thinking or tool logs) and decide if the human stated, confirmed, or changed a durable decision, rule, constraint, or direction that must be persisted in graph memory.\n` +
      `Ignore routine tactical replies ("ok go ahead", "run tests", "show diff", greetings, pure questions).\n` +
      `Tell whose it is (#13150): target_realm="project" — this project's decision, rule, fact or change of course; target_realm="mind" — the human's own: their step-by-step way of solving tasks (a blueprint), a durable preference for how agents work with them (report form, planning, style), a cross-project working rule. The personal never goes to the project, the project's never to mind.\n` +
      `Return STRICTLY JSON: {"should_record":false} OR {"should_record":true,"target_realm":"project"|"mind","what":"... (for a way — every step in order)","why":"safety persistence of confirmed human decision","provenance":"human word in session: <short quote>"}`,
  },
};
