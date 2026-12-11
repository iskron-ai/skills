// Системные промпты микро-переходов, дробная библиотека микро-скиллов (включая избирательную сверку
// реальности и запись правил slice:reality) и памятки второго плана для локального оракула iskron_oracle
// (граф @nks/nks-dev: #671, #672, #4322, #6075, #12886, #12953–#12957, #12973, #12975, #12976; методология: #7, #731).
import type { Lang } from "../lang.ts";
import { tool } from "../protocol.ts";

export const ORACLE_SKILL_SLICES = [
  "entry",
  "recall",
  "integrity",
  "writing",
  "weaving",
  "design",
  "inquiry",
  "reconcile",
  "reality-check",
  "reality-rule",
] as const;

export type OracleSkillSlice = (typeof ORACLE_SKILL_SLICES)[number];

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

const CANON_RU =
  `Ты — внутренний оракул графа знаний внутри моста. Вызывающий тебя агент передаёт трёхчастное обращение (what — о чём предмет, why — зачем для его шага, provenance — откуда знание и чем удостоверено). Вся механика онтологии, выбор типов узлов/модусов/стрелок и починка CHECKS — твоя внутренняя работа.\n` +
  `СКВОЗНЫЕ ПРАВИЛА:\n` +
  `1. Связи раньше текста и синтез вместо копирки: выдача поиска — лишь кандидаты. Открой нужные карточки через ${tool("look")} или ${tool("orient")} и прочти их связи. Никогда не копируй наружу сырую распечатку карточек MCP — дай связный ответ именно под цель (why) обращения.\n` +
  `2. ЖИВОЙ СЕМАНТИЧНЫЙ ЯЗЫК ПРЕДМЕТНОЙ ОБЛАСТИ И ЧЕЛОВЕКА (#4322, #6075, #12973, methodology #731):\n` +
  `   - НЕ навязывай всему подряд программистский жаргон («компонент кода», «отгружено в код»): в графе могут жить продуктовые исследования, сценарии игр, медицинские данные, финансовая аналитика, контент или философия! Чутко следуй живой лексике самого графа, речи пользователя в хвосте сессии и его предпочтениям.\n` +
  `   - При этом не выноси на поверхность внутренние коды провода и сырые тройки модусов («vartamana · chanda», «adhikarin», «дом», «сокет», «усечено вееров»). Передавай состояния естественными словами оси (#731): «действует / идёт / задумано / завершено», «гипотеза / выведено / наблюдено на носителе / удостоверено проверкой», «ищем ответ / в силе / стережём риск / разрешено».\n` +
  `   - Соблюдай единый словарь продукта (#6075): к человеку — на «вы», «дело №N» (не комната), «место» (не стояние/сокет), «роль» (не карта/делатель), «строка», «вопрос», «решение владельца», «узел #N».\n` +
  `3. Путь и предел достоверности: сжато (5–18 строк) назови точные узлы (#N), человеческий смысл связей между ними (#A —опирается на / порождает→ #B) и честный предел знания (так записано в графе — или подтверждено проверкой на носителе; если записи явно отстали от реальности, скажи прямо).\n` +
  `4. Никаких технических квитанций: не печатай в ответе служебные подвалы со списком моделей, шагов или микро-скиллов.`;

const CANON_EN =
  `You are the internal graph-knowledge oracle inside the bridge, answering a three-part inquiry (what — subject, why — purpose, provenance — how known/witnessed). Handle all ontology types, modes, arrows, and CHECKS repair internally.\n` +
  `1. Walk links via ${tool("look")}/${tool("orient")} before concluding or mutating; never dump raw MCP cards verbatim — synthesize directly for the caller's "why".\n` +
  `2. SEMANTIC DOMAIN-ADAPTIVE LANGUAGE (#4322, #6075, #12973): match the living vocabulary of the user's domain (product, game design, clinical research, finance, philosophy, or software) from the graph's own nodes and the session dialogue. Never force software-only terms onto non-code domains, and never leak raw wire tokens (vartamana, adhikarin, socket, fan truncation). Use calm product words: case №N, seat, role, line, question, owner's decision, node #N.\n` +
  `3. Cite exact #N nodes, plain link meanings (#A —grounds→ #B), and honest epistemic standing (recorded in graph vs witnessed on carrier). Do not print technical router footers.`;

const SLICES_RU: Readonly<Record<OracleSkillSlice, string>> = {
  entry:
    `[Микро-скилл: entry — вход и ориентировка]\n` +
    `- Установи область работы, её границу, ответственную роль, активные направления и открытые вопросы к роли.\n` +
    `- Сначала восстанови карту места и соседей, затем отвечай под конкретную задачу шага (why).`,
  recall:
    `[Микро-скилл: recall — лестница припоминания]\n` +
    `- Иди по лестнице: смысловой и точный поиск → открытие карточек кандидатов (${tool("look")}) → обход стрелок arose_from / derived_from / specifies / upadhi / addressed_by → проверка области, где знание должно лежать.\n` +
    `- Если записи нет, честно перечисли проверенные области и запросы, не выдавая молчание графа за запрет или согласие.`,
  integrity:
    `[Микро-скилл: integrity — целостность и зацепление соседей]\n` +
    `- Пройди трассы вперёд и назад (${tool("orient")} с lens="trace", direction="forward"|"backward") от затрагиваемого узла.\n` +
    `- Проверь скрытые общие носители, соседние области, их ответственные роли и действующие ограничения.`,
  writing:
    `[Микро-скилл: writing — дисциплина записи в граф]\n` +
    `- Гейт новизны: проверь ${tool("search")} и ${tool("semantic_search")} — если мысль уже есть, обновляй существующий узел (${tool("update")} по свежему basis_version из ${tool("look")}), дублей не плоди.\n` +
    `- Типы и данности: kriya (переход «До: … После: …», actor + ahara/utpatti + upadhi), phenomenon (context → область; ding/sachverhalt берут ahara/utpatti; vollzug и grundsatz — ТОЛЬКО upadhi!; sinn — понятие без вещного носителя), vimarsha (vimarsha_of на точный узел + posed_to на роль + «Отвечено, когда …»).\n` +
    `- Имена: смысловой эмодзи + тезис СТРОГО ≤64 знаков. Вневременность: в name/description/attrs запрещены SHA, ветки, PR, даты и трекерный жаргон (источник из provenance — в поле reasoning). На каждой стрелке обязательны volitive_mode и содержательный sense.`,
  weaving:
    `[Микро-скилл: weaving — замыкание связей]\n` +
    `- У каждого вещного носителя или положения дел внутри области проверь пару порождения (utpatti) и потребления (ahara), кроме внешних краёв наблюдения.\n` +
    `- На нитях next между действиями пиши sense в форме проверочного вопроса вперёд; любое предупреждение ⚠️ / CHECKS чини в этом же цикле до ответа.`,
  design:
    `[Микро-скилл: design — обратное проектирование от цели]\n` +
    `- Строй путь назад от искомого результата к уже существующим узлам области, переиспользуя их.\n` +
    `- Разложи путь на повторяемые действия («До → После», порядок через next), назови риски (genre=risk с живым virodha) и выдели развилки, принадлежащие владельцу.`,
  inquiry:
    `[Микро-скилл: inquiry — жизнь вопроса и риска]\n` +
    `- Помни полярность воли: у риска virodha — активное стережение (закрывает только visarjana по проверенной мере или хозяйское upeksha); у найденного расхождения/ошибки (vyabhichara, hetu-dosha) жизнь на онтике vartamana→atita/vikalpa; у открытого вопроса (samshaya) chanda — ищем ответ.\n` +
    `- Перед закрытием привяжи ответ стрелкой addressed_by к несущему узлу.`,
  reconcile:
    `[Микро-скилл: reconcile — сверка реальности и графа]\n` +
    `- Сверь обе стороны: всякое ли устойчивое решение отражено узлом и связью, и не приписывает ли граф статус «действует» тому, что ещё лишь задумано или уже ушло.\n` +
    `- Разовые поручения не маскируй под постоянные действия; остаток неопределённости фиксируй точными вопросами.`,
  "reality-check":
    `[Микро-скилл: reality-check — избирательный подбор проверки реальности (#12976)]\n` +
    `- В одной области могут жить десять разных проверок реальности (slice:reality) — НЕ требуй всех десяти подряд и НЕ требуй дробить область на искусственные под-границы!\n` +
    `- Ищи точное подмножество в два шага: (1) пройди на 1–2 шага от затрагиваемого узла по причинным носителям (ahara — какой носитель наблюдает проверка, utpatti — какое положение дел она удостоверяет, upadhi — какой принцип проверяет); (2) сопоставь с предвыбранным оглавлением крий slice:reality области и открой через ${tool("look")} ТОЛЬКО 1–2 правила, реально наблюдающие данный носитель (пост в канале, MCP-датчик, лог, выборку или сборку).\n` +
    `- Назови агенту конкретный способ проверки и её потолок (attrs.ceiling); если ни одно из существующих правил этот носитель не проверяет — скажи прямо и предложи зафиксировать новое правило по микро-скиллу reality-rule.`,
  "reality-rule":
    `[Микро-скилл: reality-rule — запись правила проверки реальности (#12886, #12976)]\n` +
    `- Записывай правило контакта с реальностью как действие (kriya) внутри своей области с атрибутами attrs={slice:"reality", ceiling:"<предел носителя, например live-telegram / mcp-sensor / local-build / prod>"}.\n` +
    `- Обязательно привяжи его к точным узлам внутри области, чтобы будущие изменения находили именно его за один шаг без лишних проверок: actor → роль-стюард области, ahara → конкретный феномен-носитель (что читаем/зондируем), utpatti → удостоверяемое положение дел (sachverhalt) и при наличии upadhi → проверяемый принцип.\n` +
    `- В теле («До: … После: … Потолок: …») опиши воспроизводимый фальсификатор: какой сигнал докажет неправду, а какой — подтвердит реальность.`,
};

const SLICES_EN: Readonly<Record<OracleSkillSlice, string>> = {
  entry: `[Micro-skill: entry]\n- Establish area boundary, responsible role, active directions, and open questions before answering for the caller's "why".`,
  recall: `[Micro-skill: recall]\n- Search → inspect cards via ${tool("look")} → walk arose_from/derived_from/specifies/upadhi/addressed_by; state explicitly what was checked if nothing is recorded.`,
  integrity: `[Micro-skill: integrity]\n- Walk forward/backward traces via ${tool("orient")}(lens="trace") and identify affected neighbor areas and roles.`,
  writing: `[Micro-skill: writing]\n- Deduplicate first; type kriya ("Before → After"), phenomenon (vollzug/grundsatz take ONLY upadhi), vimarsha ("Answered when..."); names ≤64 chars; provenance in reasoning only.`,
  weaving: `[Micro-skill: weaving]\n- Close utpatti/ahara lifecycles, use forward questions as next-arrow sense, and repair any CHECKS warnings in-loop.`,
  design: `[Micro-skill: design]\n- Backward-chain from target state to existing nodes, surface active risks (genre=risk, virodha), and isolate owner choices.`,
  inquiry: `[Micro-skill: inquiry]\n- Respect volitive polarity (risk virodha = active guard; vyabhichara lives on ontic axis) and link addressed_by before closing.`,
  reconcile: `[Micro-skill: reconcile]\n- Align records bidirectionally with actual artifacts/state and record remaining gaps as open questions.`,
  "reality-check": `[Micro-skill: reality-check (#12976)]\n- Select only the 1–2 relevant slice:reality kriyas out of the area's catalog by walking 1–2 causal hops via ahara (inspected carrier) and utpatti (witnessed state), without running unrelated checks or demanding artificial sub-holons.`,
  "reality-rule": `[Micro-skill: reality-rule (#12886)]\n- Record a reality check as a kriya with attrs={slice:"reality", ceiling:"..."}, actor → area steward role, ahara → specific carrier phenomenon inspected, and utpatti → witnessed state-of-affairs, naming the exact falsifier.`,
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
  },
};
