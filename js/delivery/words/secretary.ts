// Слова поверхности агента-секретаря дел и потока сообщений (iskron_collab; граф @nks/nks-dev: #12978–#12987, #13260).
import type { Lang } from "../lang.ts";
import { envName, PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export interface SecretaryToolWords {
  description: () => string;
  what: () => string;
  why: () => string;
  provenance: () => string;
  realm: () => string;
  room: () => string;
  showRefs: () => string;
  noRealm: () => string;
  noApi: (why: string) => string;
  modelFallbackExhausted: (tierEnvVar: string, failures: string) => string;
  needSeat: () => string;
  guardAskTooLong: (len: number) => string;
  guardAskNeedRec: () => string;
  guardLineBadFormat: () => string;
  guardLineBadVerdict: (verdict: string) => string;
  guardLinePastDue: (due: string) => string;
  guardAnswerTooLong: (bytes: number) => string;
  guardTakeNeedRestatement: () => string;
  guardUnrequestedClose: () => string;
  guardWithdrawKeyMismatch: (seq: string, expectedKey: string, actualKey: string) => string;
  zeroMutationRefusal: (errors: string, joinedRoom?: string) => string;
  guardNumericKey: (key: string) => string;
  guardHistoryUnbounded: () => string;
  guardInviteHuman: () => string;
  guardUpdateOnlyRoom: () => string;
  guardChannelAction: (action: string) => string;
  guardChannelSendTarget: () => string;
}

export const SECRETARY_WORDS: Readonly<Record<Lang, SecretaryToolWords>> = {
  ru: {
    description: () =>
      `[мост] Агент-секретарь гроссбуха дел и координации (${tool("collab")}; methodology #744, #850, #865): дело — гроссбух переходов состояния («[что было] [что сделал] = вердикт»), а не чат-комната агентов. Экранирует сессию от фонового шума канала (steer только при слове человека или срочном столкновении) и по естественному запросу на языке сессии (what / why / provenance, без кодовых фраз-паролей) ведёт сводку гроссбуха (общий кэш состояния дела, где у каждого именованного ключа один ответственный держатель; обновляй и закрывай точные именованные ключи сводки без перечитывания всей истории и никогда не ставь числовой номер записи [N] ключом), передачу ответственности строго карточкой assignment (ask → answer(take) с пересказом взятого объёма своими словами → ack, никогда через свободный say), четыре движения строки (взял / изменил / путь ошибочен / сделано — вердикты строго по наблюдённому исходу с потолком наблюдения на ok, без «старался» и «без перемен») и разделение сводки хода с оценкой обстановки (факты против допущений kalpita с признаком фальсификации и запасной веткой). Перед записью займи место через ${tool("stand")}.`,
    what: () =>
      "Что нужно сделать или узнать по гроссбуху дел на естественном языке сессии: прочитать сводку гроссбуха и открытые именованные ключи, записать движение строки (взял / изменил / путь ошибочен / сделано) по точному имени темы/ключа, передать или принять поручение assignment (пересказав объём своими словами), поставить карточку решения владельцу, отделить сводку хода от оценки обстановки или прибрать завершённые дела.",
    why: () =>
      "Контекст текущей работы и ожиданий: над чем сейчас идёт работа, чего и от кого ждёт шаг или зачем нужна сводка.",
    provenance: () =>
      "Свидетельство проверки на носителе и её потолок (при отчёте об итоге или закрытии дела) либо варианты выбора и обоснованная рекомендация (при постановке карточки владельцу или соседу).",
    realm: () =>
      "Адрес графа (@owner/slug, rN или mind); если опущен, берётся автоматически из .iskron.yaml рабочей папки или занятого места.",
    room: () =>
      "Необязательный номер дела (например №6466 или 6466); если опущен, секретарь сам найдёт дело по узлу предмета или откроет новое.",
    showRefs: () =>
      "Показывать ли номера дел (№N) и узлов (#N) в тексте ответа: по умолчанию false для личной памяти (mind) и true для проектных графов и Спутника; списки cases и nodes всегда возвращаются в _meta.",
    noRealm: () =>
      `Отказано (${tool("collab")}): граф не определён ни параметром realm, ни файлом .${PRODUCT}.yaml рабочей папки, ни занятым местом.`,
    noApi: (why) =>
      `Отказано (${tool("collab")}): сервис моделей недоступен (${why}). Проверь авторизацию моста или займи место через ${tool("stand")}.`,
    modelFallbackExhausted: (tierEnvVar, failures) =>
      `Отказано (${tool("collab")}): все модели уровня отказали — ${failures}. Следующий шаг: проверьте или переключите слот вспомогательной модели в настройках Спутника (/me/companion#byok) либо переменную ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), или пополните личный ключ BYOK (/me/providers) / баланс платформы (/me/billing).`,
    needSeat: () =>
      `Отказано (${tool("collab")}): для записи в дело, постановки карточки или выхода из дела сначала займи место роли одним вызовом ${tool("stand")}.`,
    guardAskTooLong: (len) =>
      `ОГРАДА СЕКРЕТАРЯ: текст карточки ask (${len} знаков) превышает предел платформы (600 знаков). Сожми формулировку до ≤560 знаков (посылка одной фразой + вопрос + суть), оставив подробности в узлах #N, и повтори вызов.`,
    guardAskNeedRec: () =>
      `ОГРАДА СЕКРЕТАРЯ: карточка ask с формой yes_no или choice обязана содержать payload.recommendation = { option, why }. Добавь рекомендацию и повтори вызов.`,
    guardLineBadFormat: () =>
      `ОГРАДА СЕКРЕТАРЯ: поле done рабочей строки line должно быть содержательной фразой о сделанном шаге (8–190 знаков, без переводов строк, без «;» и не одним словом-вердиктом вроде "partial"/"ok"). Сожми формулировку шага до ≤190 знаков и повтори вызов.`,
    guardLineBadVerdict: (verdict) =>
      `ОГРАДА СЕКРЕТАРЯ: недопустимый verdict="${verdict}". Используй строго одно из кодовых значений контура: "ok" | "partial" | "bad" | "moved".`,
    guardLinePastDue: (due) =>
      `ОГРАДА СЕКРЕТАРЯ: срок due="${due}" должен быть валидной меткой RFC 3339 строго в будущем (UTC) либо опущен.`,
    guardAnswerTooLong: (bytes) =>
      `ОГРАДА СЕКРЕТАРЯ: текст ответа answer (${bytes} байт UTF-8) превышает предел контура (400 байт UTF-8, ~180 русских знаков). Сожми ТОЛЬКО собственный смысл ответа до ≤380 байт без подстановки постороннего текста сессии и повтори вызов.`,
    guardTakeNeedRestatement: () =>
      `ОГРАДА СЕКРЕТАРЯ: ответ answer с choice="take" обязан содержать краткий пересказ взятого объёма и способа проверки своими словами (12–380 байт UTF-8), а не однословную заглушку.`,
    guardUnrequestedClose: () =>
      `ОГРАДА СЕКРЕТАРЯ: действие propose_close запрещено, когда вызывающий не просил закрыть или прибрать завершённое дело (#368). Выполни только запрошенное действие.`,
    guardWithdrawKeyMismatch: (seq, expectedKey, actualKey) =>
      `ОГРАДА СЕКРЕТАРЯ (#13387): строка line с withdraws=${seq} обязана писаться строго на собственный ключ снимаемой карточки «${expectedKey}» (передан чужой ключ «${actualKey}»). Снимай карточку [${seq}] на её ключе «${expectedKey}», а рабочую строку другого ключа пиши отдельным вызовом без withdraws.`,
    zeroMutationRefusal: (errors, joinedRoom) =>
      `Отказано (${tool("collab")}): запрошенная запись в дело не выполнена — контур или ограда отклонили вызов (${errors}).${joinedRoom ? ` Вход join в дело ${joinedRoom} уже выполнен — повторно звать join не нужно, исправь и повтори только само действие.` : ""}`,
    guardNumericKey: (key) =>
      `ОГРАДА СЕКРЕТАРЯ: поле key ("${key}") не может быть голым номером записи [N]. Поле key обязано быть смысловым именем темы предмета из сводки гроссбуха (${tool("case")} action="read"); передай имя темы и повтори вызов.`,
    guardHistoryUnbounded: () =>
      `ОГРАДА СЕКРЕТАРЯ: вызов ${tool("case")}(action="history") с from_start=true или без положительного since / нечислового именованного key перечитывает всю историю дела с начала. Используй action="read" (сводку гроссбуха) либо узкий добор с положительным since или смысловым key конкретной темы без from_start.`,
    guardInviteHuman: () =>
      `ОГРАДА СЕКРЕТАРЯ: человеческую роль или "me" никогда не зовут через invite — человеку ставь только карточку ask на номер его роли (у него приёмник в Телеграме/окне, строка «слушает» на доске ему не нужна).`,
    guardUpdateOnlyRoom: () =>
      `ОГРАДА СЕКРЕТАРЯ: из ${tool("collab")} инструмент ${tool("update")} разрешён только для открытия дела на узле предмета (поле open_room) без правки текста и модусов узла.`,
    guardChannelAction: (action) =>
      `ОГРАДА СЕКРЕТАРЯ: из ${tool("collab")} у инструмента ${tool("channel")} разрешены только чтение доски (action="list") и односторонний ответ собственному человеку или его Спутнику (action="send"); действие "${action || "(пусто)"}" запрещено — управление местами ведёт ${tool("stand")}, а обмен с агентами идёт через дела.`,
    guardChannelSendTarget: () =>
      `ОГРАДА СЕКРЕТАРЯ: односторонний ${tool("channel")}(action="send") из ${tool("collab")} разрешён только на подтверждённое место-приёмник собственного человека сессии (@handle) или его Спутника (@handle:companion*); отправка другим людям, другим агентам мимо дел или без подтверждённого @handle владельца запрещена.`,
  },
  en: {
    description: () =>
      `[bridge] Agent-secretary for the case ledger and coordination (${tool("collab")}; methodology #744, #850, #865): a case is a ledger of state transitions ("[what stood] [what was done] = verdict"), not an agent chat room. Shields the main session from channel noise (steering only on human words or urgent collisions) and from natural-language what / why / provenance (no mode parameter, no trigger passwords) manages the ledger summary as the shared state cache (one accountable holder per named theme key — update/close exact named keys rather than re-reading full history, and never pass numeric [N] entry IDs as a key), transfers responsibility strictly via assignment cards (ask → answer(take) restating scope in own words → ack, never via free say), records the four ledger movements (took / changed / path wrong / done — verdicts strictly on observed outcomes with observation ceiling on ok, never effort or "no changes"), and separates movement summaries from situation assessments (verified facts vs kalpita assumptions with falsification sign & fallback branch). Take a seat via ${tool("stand")} before mutating moves.`,
    what: () =>
      "What to do or read in the case ledger in natural session language: read ledger summary & named theme keys, record one of the four movements (took / changed / path wrong / done) on an exact named key, send or accept an assignment card (restating scope in own words), place an owner decision card, separate movement summary from situation assessment, or tidy finished cases.",
    why: () => "Context of active work, expectations, or why this coordination move is needed.",
    provenance: () =>
      "Carrier verification witness and ceiling (for outcome lines/cleanup) or option trade-offs and recommendation (for decision cards).",
    realm: () =>
      "Graph address (@owner/slug, rN, or mind); resolved from .iskron.yaml or held seat when omitted.",
    room: () => "Optional case number (e.g. №6466); auto-discovered by subject #N when omitted.",
    showRefs: () =>
      "Whether to show №N case numbers and #N node numbers in prose (defaults to false for mind, true for project graphs and Companion; structured cases and nodes are always in _meta).",
    noRealm: () =>
      `Refused (${tool("collab")}): graph is not named by realm, .${PRODUCT}.yaml, or held seat.`,
    noApi: (why) => `Refused (${tool("collab")}): model service unavailable (${why}).`,
    modelFallbackExhausted: (tierEnvVar, failures) =>
      `Refused (${tool("collab")}): all candidate models failed — ${failures}. Next action: check or switch the helper model slot in Companion settings (/me/companion#byok) or ${tierEnvVar} (${envName("ORACLE_MODEL_")}*), or top up your BYOK provider key (/me/providers) / platform balance (/me/billing).`,
    needSeat: () =>
      `Refused (${tool("collab")}): take a role seat via ${tool("stand")} before writing to cases.`,
    guardAskTooLong: (len) =>
      `SECRETARY GUARD: ask text (${len} chars) exceeds the 600-char limit. Condense to ≤560 chars and retry.`,
    guardAskNeedRec: () =>
      `SECRETARY GUARD: yes_no and choice ask cards require payload.recommendation with option and why.`,
    guardLineBadFormat: () =>
      `SECRETARY GUARD: line.done must be a meaningful single clause of 8–190 chars without newlines, semicolons, or one-word verdict stubs ("partial"/"ok"). Condense to ≤190 chars and retry.`,
    guardLineBadVerdict: (verdict) =>
      `SECRETARY GUARD: invalid verdict="${verdict}". Must be strictly one of "ok" | "partial" | "bad" | "moved".`,
    guardLinePastDue: (due) =>
      `SECRETARY GUARD: line.due="${due}" must be a valid RFC 3339 timestamp strictly in the future (UTC) or omitted.`,
    guardAnswerTooLong: (bytes) =>
      `SECRETARY GUARD: answer.text (${bytes} UTF-8 bytes) exceeds the 400-byte server limit. Condense ONLY the answer's own meaning to ≤380 UTF-8 bytes without pasting unrelated session text and retry.`,
    guardTakeNeedRestatement: () =>
      `SECRETARY GUARD: answer with choice="take" must restate the accepted scope and verification in your own words (12–380 UTF-8 bytes), not a one-word stub.`,
    guardUnrequestedClose: () =>
      `SECRETARY GUARD: propose_close is forbidden when the caller did not ask to close or tidy a finished case (#368).`,
    guardWithdrawKeyMismatch: (seq, expectedKey, actualKey) =>
      `SECRETARY GUARD (#13387): line with withdraws=${seq} must use [${seq}]'s exact own key "${expectedKey}" (got "${actualKey}"). Withdraw [${seq}] on "${expectedKey}" and write other work keys separately.`,
    zeroMutationRefusal: (errors, joinedRoom) =>
      `Refused (${tool("collab")}): the requested case write did not land (${errors}).${joinedRoom ? ` Entry (join) into case ${joinedRoom} already succeeded — do not repeat join; retry only the failed action.` : ""}`,
    guardNumericKey: (key) =>
      `SECRETARY GUARD: field key ("${key}") cannot be a bare entry number [N]. Field key must be a meaningful subject theme name from the case ledger summary (${tool("case")} action="read"); pass the theme name and retry.`,
    guardHistoryUnbounded: () =>
      `SECRETARY GUARD: ${tool("case")}(action="history") with from_start=true or without a positive since / non-numeric named key re-reads the entire case history from the start. Use action="read" (ledger summary) or a narrow fetch with a positive since cursor or semantic theme key without from_start.`,
    guardInviteHuman: () =>
      `SECRETARY GUARD: never call invite on human roles or karta="me" — place an ask card directly on the human's role #N.`,
    guardUpdateOnlyRoom: () =>
      `SECRETARY GUARD: ${tool("update")} inside ${tool("collab")} may only set open_room on an existing subject node.`,
    guardChannelAction: (action) =>
      `SECRETARY GUARD: inside ${tool("collab")}, ${tool("channel")} permits only action="list" and one-way action="send" to the session's own human or their Companion (action="${action || "(empty)"}" is forbidden — manage seats via ${tool("stand")} and coordinate with agents in cases).`,
    guardChannelSendTarget: () =>
      `SECRETARY GUARD: one-way ${tool("channel")}(action="send") inside ${tool("collab")} is permitted only to the confirmed receiver of the session's own human (@handle) or their Companion (@handle:companion*); direct sends to other humans, peer agents outside cases, or without a confirmed account @handle are forbidden.`,
  },
};
