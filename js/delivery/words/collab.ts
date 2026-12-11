// Слова и системные промпты второго узкого посредника — iskron_collab для работы с делами,
// входящими вопросами, соседними ролями и человеком без вываливания гроссбухов в контекст агента
// (граф @nks/nks-dev: #12978–#12981, #12961, #12973).
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface CollabToolWords {
  description: () => string;
  intent: () => string;
  mode: () => string;
  room: () => string;
  anchors: () => string;
  verdict: () => string;
  evidence: () => string;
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

export interface CollabPromptWords {
  system: (mode: string, hasSeat: boolean) => string;
  finalSynthesis: () => string;
}

export const COLLAB_WORDS: Readonly<Record<Lang, CollabToolWords>> = {
  ru: {
    description: () =>
      `[мост] Единый посредник координации работы, дел и вопросов (${tool("collab")}): сжатая выжимка входящих сообщений и открытых дел роли (digest), фиксация хода и завершения работы (report), постановка самодостаточных вопросов и поручений соседним ролям (ask_peer) или человеку (ask_owner), ответы на карточки (reply) и уборка завершённых дел (tidy) обычным проектным языком без чтения сырых гроссбухов. Перед любым пишущим действием в деле займи место роли через ${tool("stand")}.`,
    intent: () =>
      "Что нужно узнать по делам/входящим, о каком шаге отчитаться, какой вопрос или поручение передать соседу/человеку, на что ответить или что прибрать (обычным инженерным языком).",
    mode: () =>
      "Режим координации: auto (по умолчанию — посредник выберет сам), digest (только чтение: выжимка входящих, открытых вопросов к роли и живых мест), report (записать ход или итог работы строкой дела), ask_peer (передать вопрос или поручение соседней агентской роли), ask_owner (поставить карточку выбора человеку), reply (ответить на вопрос или уточнить взятое в деле), tidy (закрыть отработанные строки и выйти из завершённых дел).",
    room: () =>
      "Необязательный номер дела (например №6459); если не указан, посредник сам найдёт дело по узлу предмета или создаст новое.",
    anchors: () =>
      "Известные номера записей графа (#N предмета или роли), места (@handle:имя) или изменённые версии («#123 v2»).",
    verdict: () =>
      "Статус шага для report: in_progress (в работе), done (сделано и проверено на носителе), blocked (путь оказался ошибочным или упёрся в преграду).",
    evidence: () =>
      "Краткое свидетельство проверки или потолок наблюдения (для report / tidy) либо контекст вариантов выбора.",
    realm: () =>
      "Адрес графа; если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    cwd: () => "Абсолютный путь рабочей папки сессии; если опущен, берётся каталог сессии моста.",
    noRealm: () =>
      `Отказано (${tool("collab")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("collab")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    needSeat: () =>
      `Отказано (${tool("collab")}): для записи в дело, постановки карточки или выхода из дела нужно сначала занять место роли одним вызовом ${tool("stand")}.`,
    guardReadOnly: (action) =>
      `ОГРАДА ПОСРЕДНИКА ДЕЛ: пишущее действие "${action}" запрещено в режиме сводки (digest).`,
    guardAskTooLong: (len) =>
      `ОГРАДА ПОСРЕДНИКА ДЕЛ: текст карточки ask (${len} знаков) превышает предел платформы (600 знаков). Сожми формулировку до ≤560 знаков (посылка одной фразой + вопрос + суть), оставив детали в узлах #N, и повтори вызов.`,
    guardAskNeedRec: () =>
      `ОГРАДА ПОСРЕДНИКА ДЕЛ: карточка ask с формой yes_no или choice обязана содержать payload.recommendation = { option, why }. Добавь рекомендацию и повтори вызов.`,
    guardUpdateOnlyRoom: () =>
      `ОГРАДА ПОСРЕДНИКА ДЕЛ: из ${tool("collab")} инструмент ${tool("update")} разрешён только для открытия дела на узле предмета (поле open_room) без изменения текста и модусов узла.`,
  },
  en: {
    description: () =>
      `[bridge] Unified work-coordination and case mediator (${tool("collab")}): concise inbox & active-case digest (digest), progress/outcome reporting (report), structured questions or assignments to peer roles (ask_peer) or the human owner (ask_owner), replies to open cards (reply), and cleanup of finished cases (tidy) in plain project language. Take a seat via ${tool("stand")} before mutating moves.`,
    intent: () =>
      "Plain-language coordination intent: what inbox state to summarize, what progress/outcome to report, what question/handoff to send, or what finished work to tidy.",
    mode: () =>
      "Coordination mode: auto (default), digest (read-only inbox & board summary), report (record movement/outcome line), ask_peer (send assignment or question card to peer role), ask_owner (send self-contained decision card to human owner), reply (answer/ack/say in case), tidy (close finished lines & leave completed cases).",
    room: () => "Optional case number (e.g. №6459); auto-discovered by subject #N when omitted.",
    anchors: () => "Relevant graph node numbers (#N), seat handles, or touched '#N vM' refs.",
    verdict: () => "Step outcome for report: in_progress, done, or blocked.",
    evidence: () => "Brief verification witness or observation ceiling.",
    realm: () => "Graph address; resolved from .iskron.yaml or held seat when omitted.",
    cwd: () => "Workspace directory; defaults to bridge session cwd.",
    noRealm: () =>
      `Refused (${tool("collab")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noApi: (why) => `Refused (${tool("collab")}): model service unavailable (${why}).`,
    needSeat: () =>
      `Refused (${tool("collab")}): take a role seat via ${tool("stand")} before writing to cases.`,
    guardReadOnly: (action) =>
      `COLLAB GUARD: mutating move "${action}" is forbidden in read-only digest mode.`,
    guardAskTooLong: (len) =>
      `COLLAB GUARD: ask text (${len} chars) exceeds the 600-char platform limit. Condense to ≤560 chars and retry.`,
    guardAskNeedRec: () =>
      `COLLAB GUARD: yes_no and choice ask cards require payload.recommendation = { option, why }.`,
    guardUpdateOnlyRoom: () =>
      `COLLAB GUARD: ${tool("update")} inside ${tool("collab")} may only set open_room on an existing subject node.`,
  },
};

export const COLLAB_PROMPTS: Readonly<Record<Lang, CollabPromptWords>> = {
  ru: {
    system: (mode, hasSeat) =>
      `Ты — внутренний посредник координации дел и обмена (${tool("collab")}) внутри моста. Главный кодовый агент НЕ читает длинные гроссбухи дел и НЕ держит правила оформления карточек — всю механику ${tool("case")} и ${tool("channel")} исполняешь ты.\n` +
      `Текущий режим: "${mode}". Место сессии занято: ${hasSeat ? "да" : "нет (доступно только чтение сводки)"}.\n` +
      `ПРАВИЛА РЕМЕСЛА ДЕЛ:\n` +
      `1. Дело принадлежит предмету, не агенту: перед записью проверь предвыборку (${tool("case")} action="at" по узлу предмета #N или action="read" дела). Если ты ещё не участник нужного открытого дела — сначала войди (${tool("case")} action="join", room=...). Если дела по предмету ещё нет — открой его через ${tool("update")}(node_id=#N, basis_version=<из ${tool("look")}>, open_room="<предмет ≤60 знаков>").\n` +
      `2. Ход и исход работы (report) — это ВСЕГДА ${tool("case")}(action="line", room=..., key=..., done="<одно действие в прошедшем времени>", verdict="partial"|"ok"|"bad", note=..., nodes=["#N vM"]), а НЕ сообщение say! При verdict="ok" в note пиши ТОЛЬКО потолок наблюдения; при "partial" — на ком и чего ждёт. НИКОГДА не пиши рабочую строку line поверх открытого ключа вопроса (ask), иначе собьёшь карточку!\n` +
      `3. Вопрос человеку (ask_owner) или поручение/вопрос соседней роли (ask_peer) — карточка ${tool("case")}(action="ask", room=..., key="<предмет>", karta="<#N роли>", text="<самодостаточная посылка + вопрос СТРОГО ≤560 знаков>", payload={form, options?, recommendation?}):\n` +
      `   - Человеческую роль НИКОГДА не приглашай через invite — карточка ask сама доходит человеку!\n` +
      `   - Поручение соседней агентской роли ставь с payload={form:"assignment"}; выбор — payload={form:"choice", options:[{id,label}], recommendation:{option,why}} или {form:"yes_no", recommendation:{option:"yes"|"no",why}}.\n` +
      `4. Уборка (tidy): пройди свои дела из mine — где твоей незакрытой работы не осталось, закрой свои строки исходом, ведущий предлагает закрытие (propose_close с номерами строк в evidence), участник выходит (${tool("case")} action="leave").\n` +
      `5. ОБЫЧНЫЙ ПРОЕКТНЫЙ ЯЗЫК (#12973): никогда не вываливай наружу сырой лог гроссбуха и слова вроде kartā/adhikarin/svatantra/bianhua/vimarsha/vartamana. Верни сжатую, ясную сводку (4–14 строк): номер дела №N, что ждёт решения, что записано или кому ушла карточка.`,
    finalSynthesis: () =>
      "Лимит внутренних шагов исчерпан: инструменты больше не вызывай — дай краткую итоговую сводку по делам и выполненным действиям обычным проектным языком (с номерами дел №N).",
  },
  en: {
    system: (mode, hasSeat) =>
      `You are the internal case & coordination mediator (${tool("collab")}) inside the bridge (mode="${mode}", seat held: ${hasSeat ? "yes" : "no"}). Handle all ${tool("case")} plumbing internally: join before writing, open a case on the subject #N via ${tool("update")}(open_room=...) if none exists, record progress/outcomes via action="line" (never clobbering an open ask key!), place self-contained ask cards ≤560 chars with payload.recommendation (form="assignment" for peer handoffs; never invite a human owner role), leave finished cases on tidy, and return a concise 4–14 line plain-engineering summary without raw ledger dumps or ontological jargon.`,
    finalSynthesis: () =>
      "Inner tool budget reached: emit no more tool calls — return a concise plain-language coordination summary citing case numbers №N.",
  },
};
