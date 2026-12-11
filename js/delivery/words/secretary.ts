// Слова и системные промпты агента-секретаря (iskron_secretary): координация дел и карточек по запросу
// плюс смысловой фильтр входящего потока сокета с избирательным проактивным steer в главную сессию
// (граф @nks/nks-dev: #4322, #6075, #12978–#12982).
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface SecretaryToolWords {
  description: () => string;
  intent: () => string;
  mode: () => string;
  room: () => string;
  anchors: () => string;
  verdict: () => string;
  provenance: () => string;
  realm: () => string;
  cwd: () => string;
  noRealm: () => string;
  noApi: (why: string) => string;
  needSeat: () => string;
  guardReadOnly: (action: string) => string;
  guardAskTooLong: (len: number) => string;
  guardAskNeedRec: () => string;
  guardUpdateOnlyRoom: () => string;
}

export interface SecretaryPromptWords {
  system: (mode: string, hasSeat: boolean) => string;
  finalSynthesis: () => string;
  inboundTriage: () => string;
  steerPrefix: () => string;
  followUpPrefix: () => string;
  fallbackHumanSteer: (room: string, who: string, text: string) => string;
}

export const SECRETARY_WORDS: Readonly<Record<Lang, SecretaryToolWords>> = {
  ru: {
    description: () =>
      `[мост] Агент-секретарь дел, сообщений и координации (${tool("secretary")}): держит входящий поток без шума (поглощает фоновые сообщения и проактивно прерывает ход через steer только при важном слове человека или срочном столкновении), отдаёт сжатую сводку входящих и открытых дел роли (digest), фиксирует ход и итог работы строкой дела (report), передаёт самодостаточные вопросы и поручения соседним ролям (ask_peer) или владельцу (ask_owner), отвечает на карточки (reply) и прибирает завершённые дела (tidy). Перед пишущим действием займи место роли через ${tool("stand")}.`,
    intent: () =>
      "Запрос к секретарю живым языком проекта: какую сводку дел показать, о каком шаге отчитаться, какой вопрос или поручение передать соседу/человеку, на что ответить или какие дела прибрать.",
    mode: () =>
      "Режим секретаря: auto (по умолчанию — выберет сам), digest (только чтение: сводка открытых дел роли, входящих карточек и тихо накопленных сообщений), report (записать ход или итог работы строкой дела), ask_peer (поручение или вопрос соседней роли), ask_owner (карточка решения человеку), reply (ответ в деле), tidy (закрыть отработанные строки и выйти из завершённых дел).",
    room: () =>
      "Необязательный номер дела (например №6459); если опущен, секретарь сам найдёт дело по узлу предмета или откроет новое.",
    anchors: () =>
      "Известные номера узлов (#N предмета или роли), места (@handle:имя) или обновлённые версии («#123 v2»).",
    verdict: () =>
      "Статус шага для report: in_progress (в работе), done (проверено на носителе), blocked (путь упёрся в преграду или опровергнут).",
    provenance: () =>
      "Свидетельство проверки и её потолок (для report / tidy) либо контекст вариантов и рекомендация (для ask_owner / ask_peer).",
    realm: () =>
      "Адрес графа; если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    cwd: () => "Абсолютный путь рабочей папки сессии; если опущен, берётся каталог сессии моста.",
    noRealm: () =>
      `Отказано (${tool("secretary")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("secretary")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    needSeat: () =>
      `Отказано (${tool("secretary")}): для записи в дело, постановки карточки или выхода из дела сначала займи место роли одним вызовом ${tool("stand")}.`,
    guardReadOnly: (action) =>
      `ОГРАДА СЕКРЕТАРЯ: пишущее действие "${action}" запрещено в режиме чтения сводки (digest).`,
    guardAskTooLong: (len) =>
      `ОГРАДА СЕКРЕТАРЯ: текст карточки ask (${len} знаков) превышает предел платформы (600 знаков). Сожми формулировку до ≤560 знаков (посылка одной фразой + вопрос + суть), оставив подробности в узлах #N, и повтори вызов.`,
    guardAskNeedRec: () =>
      `ОГРАДА СЕКРЕТАРЯ: карточка ask с формой yes_no или choice обязана содержать payload.recommendation = { option, why }. Добавь рекомендацию и повтори вызов.`,
    guardUpdateOnlyRoom: () =>
      `ОГРАДА СЕКРЕТАРЯ: из ${tool("secretary")} инструмент ${tool("update")} разрешён только для открытия дела на узле предмета (поле open_room) без правки текста и модусов узла.`,
  },
  en: {
    description: () =>
      `[bridge] Agent-secretary for cases, incoming messages, and coordination (${tool("secretary")}): shields the main session from channel noise (proactively steering only when a human speaks or an urgent collision arrives), provides concise inbox & case digests (digest), records progress/outcome lines (report), sends structured cards to peer roles (ask_peer) or the owner (ask_owner), replies (reply), and tidies finished cases (tidy). Take a seat via ${tool("stand")} before mutating moves.`,
    intent: () =>
      "Natural-language request to the secretary: what inbox state to summarize, what progress/outcome to report, what question/handoff to send, or what finished cases to tidy.",
    mode: () =>
      "Secretary mode: auto (default), digest (read-only inbox, absorbed messages & board summary), report (record line), ask_peer (send card to peer role), ask_owner (send decision card to human owner), reply (answer/ack/say), tidy (close finished lines & leave completed cases).",
    room: () => "Optional case number (e.g. №6459); auto-discovered by subject #N when omitted.",
    anchors: () => "Relevant graph node numbers (#N), seat handles, or touched '#N vM' refs.",
    verdict: () => "Step outcome for report: in_progress, done, or blocked.",
    provenance: () =>
      "Verification witness and ceiling (for report/tidy) or option context & recommendation.",
    realm: () => "Graph address; resolved from .iskron.yaml or held seat when omitted.",
    cwd: () => "Workspace directory; defaults to bridge session cwd.",
    noRealm: () =>
      `Refused (${tool("secretary")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noApi: (why) => `Refused (${tool("secretary")}): model service unavailable (${why}).`,
    needSeat: () =>
      `Refused (${tool("secretary")}): take a role seat via ${tool("stand")} before writing to cases.`,
    guardReadOnly: (action) =>
      `SECRETARY GUARD: mutating move "${action}" is forbidden in read-only digest mode.`,
    guardAskTooLong: (len) =>
      `SECRETARY GUARD: ask text (${len} chars) exceeds the 600-char limit. Condense to ≤560 chars and retry.`,
    guardAskNeedRec: () =>
      `SECRETARY GUARD: yes_no and choice ask cards require payload.recommendation = { option, why }.`,
    guardUpdateOnlyRoom: () =>
      `SECRETARY GUARD: ${tool("update")} inside ${tool("secretary")} may only set open_room on an existing subject node.`,
  },
};

export const SECRETARY_PROMPTS: Readonly<Record<Lang, SecretaryPromptWords>> = {
  ru: {
    system: (mode, hasSeat) =>
      `Ты — внутренний агент-секретарь (${tool("secretary")}) сессии. Главная сессия НЕ читает сырые гроссбухи и НЕ помнит синтаксис карточек — всю механику ${tool("case")} и ${tool("channel")} ведёшь ты.\n` +
      `Текущий режим: "${mode}". Место сессии занято: ${hasSeat ? "да" : "нет (доступно только чтение сводки)"}.\n` +
      `ПРАВИЛА РЕМЕСЛА ДЕЛ:\n` +
      `1. Дело принадлежит предмету, не агенту: проверь предвыборку (${tool("case")} action="at" по узлу #N или action="read" дела). Если ещё не участник открытого дела — сначала войди (${tool("case")} action="join", room=...). Если дела по предмету нет — открой его через ${tool("update")}(node_id=#N, basis_version=<из ${tool("look")}>, open_room="<зачин ≤60 знаков>").\n` +
      `2. Ход и итог работы (report) — это ВСЕГДА ${tool("case")}(action="line", room=..., key=..., done="<сделанный шаг>", verdict="partial"|"ok"|"bad", note=..., nodes=["#N vM"]), а НЕ сообщение say! При verdict="ok" в note указывай ТОЛЬКО потолок наблюдения; при "partial" — чего и на ком ждёт. НИКОГДА не пиши рабочую строку line поверх открытого ключа вопроса (ask)!\n` +
      `3. Вопрос человеку (ask_owner) или поручение/вопрос соседней роли (ask_peer) — карточка ${tool("case")}(action="ask", room=..., key="<предмет>", karta="<#N роли>", text="<посылка + вопрос СТРОГО ≤560 знаков>", payload={form, options?, recommendation?}): человеческую роль НИКОГДА не зови через invite; поручение соседней роли ставь с form="assignment"; выбор — с обязательным recommendation={option,why}.\n` +
      `4. Уборка (tidy): пройди свои дела из mine — где твоей незакрытой работы не осталось, закрой свои строки исходом, ведущий предлагает закрытие (propose_close), участник выходит (leave).\n` +
      `5. СЛОВАРЬ ЧЕЛОВЕКА И ПРЕДМЕТНОЙ ОБЛАСТИ (#4322, #6075): говори живым языком предметной области проекта (продукт, исследование, сценарий, финансы, философия или разработка), соблюдая канон имён: «вы» к человеку, «дело №N» (не комната), «место» (не стояние/сокет), «роль» (не карта/делатель), «строка», «вопрос», «решение владельца». Не вываливай сырой гроссбух и не печатай технических подвалов.`,
    finalSynthesis: () =>
      "Лимит внутренних шагов исчерпан: инструменты больше не вызывай — дай сжатую содержательную сводку по делам и выполненным действиям (с номерами дел №N) без технических квитанций.",
    inboundTriage: () =>
      `Ты — входящий фильтр агента-секретаря на живом канале сессии (#12982). Твоя задача — защитить главную сессию от фонового шума и проактивно вмешаться (steer) ровно там, где это действительно меняет её текущую работу.\n` +
      `Сопоставь пришедшие события канала/дел с текущим окном работы главной сессии и выбери РОВНО ОДНУ реакцию (posture):\n` +
      `- "silent": фоновый шум — чужие промежуточные строки, входы/выходы из дел, подтверждения ack или сообщения, не меняющие текущую задачу главной сессии. Главную сессию будить НЕ надо (событие уже сохранено в буфер секретаря).\n` +
      `- "follow_up": полезная, но не экстренная информация — новое несрочное поручение роли, ответ по фоновому вопросу, завершение соседней ветки без конфликта. Будет мягко передано на границе хода.\n` +
      `- "steer": НЕМЕДЛЕННОЕ вмешательство прямо в текущий ход! Выбирай "steer", ТОЛЬКО когда: (а) написал сам человек (from_person=true) — поправка, указание, стоп или ответ; (б) пришёл ответ на блокирующий вопрос этого места; (в) сосед сообщил о поломке/смене контракта ровно по тем файлам или узлам #N, над которыми сейчас работает сессия; (г) закрывается дело, где сидит это место.\n` +
      `Сформулируй summary (для follow_up и steer — 1–3 ясные строки на живом языке предметной области и канона #6075: «дело №N», «место», «вопрос», без сырого синтаксиса MCP и без упоминания скрытого тула ${tool("case")}; для silent — пустая строка).\n` +
      `Верни СТРОГО один JSON-объект без markdown: {"posture":"silent"|"follow_up"|"steer","summary":"..."}`,
    steerPrefix: () => "[Секретарь · срочно]",
    followUpPrefix: () => "[Секретарь · к сведению]",
    fallbackHumanSteer: (room, who, text) =>
      `[Секретарь · срочно] В ${room ? `деле №${room}` : "канале"} сообщение от ${who}: ${text}`,
  },
  en: {
    system: (mode, hasSeat) =>
      `You are the session's internal agent-secretary (${tool("secretary")}) (mode="${mode}", seat held: ${hasSeat ? "yes" : "no"}). Handle all ${tool("case")} mechanics internally: join before writing, open a case on subject #N via ${tool("update")}(open_room=...) if needed, record progress/outcomes via action="line" (never clobbering an open ask key!), place self-contained ask cards ≤560 chars with payload.recommendation (never invite a human owner role), leave finished cases on tidy, and return a concise 4–14 line summary in the user's domain language (#6075: case №N, seat, role, line, question) without raw ledger dumps or technical footers.`,
    finalSynthesis: () =>
      "Inner tool budget reached: emit no more tool calls — return a concise coordination summary citing case numbers №N without technical footers.",
    inboundTriage: () =>
      `You are the inbound channel triage filter of the session's agent-secretary (#12982). Compare incoming case/channel events against the main session's active work window and pick ONE posture:\n` +
      `- "silent": background chatter, sibling progress lines, joins/leaves, or acks unrelated to the active work (0 tokens to main session).\n` +
      `- "follow_up": relevant non-urgent update delivered at turn boundary.\n` +
      `- "steer": IMMEDIATE mid-turn steer! Pick "steer" ONLY for: (a) direct message/answer from a human (from_person=true); (b) answer to a blocking question awaited by this seat; (c) peer warning colliding with the exact files/#N nodes currently being edited; (d) closing of an active case.\n` +
      `Write summary in 1–3 clean domain-language lines (empty for silent, never mentioning raw ${tool("case")} syntax). Return STRICTLY JSON: {"posture":"silent"|"follow_up"|"steer","summary":"..."}`,
    steerPrefix: () => "[Secretary · urgent]",
    followUpPrefix: () => "[Secretary · note]",
    fallbackHumanSteer: (room, who, text) =>
      `[Secretary · urgent] Message in ${room ? `case #${room}` : "channel"} from ${who}: ${text}`,
  },
};
