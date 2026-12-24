// Промпт фильтра страховочных хуков памяти (#12994) — единственный модельный промпт моста: промпты
// Оракула и Секретаря живут на бэкенде (#14805, #14859).
import type { Lang } from "./lang.ts";

export interface OraclePromptWords {
  memoryHookFilter: (trigger: "user_word" | "session_end") => string;
}

export const ORACLE_PROMPTS: Readonly<Record<Lang, OraclePromptWords>> = {
  ru: {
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
    memoryHookFilter: (trigger) =>
      `You are the fast background safety memory filter (#12994, trigger="${trigger}"). Inspect the clean visible dialogue exchange (without internal thinking or tool logs) and decide if the human stated, confirmed, or changed a durable decision, rule, constraint, or direction that must be persisted in graph memory.\n` +
      `Ignore routine tactical replies ("ok go ahead", "run tests", "show diff", greetings, pure questions).\n` +
      `Tell whose it is (#13150): target_realm="project" — this project's decision, rule, fact or change of course; target_realm="mind" — the human's own: their step-by-step way of solving tasks (a blueprint), a durable preference for how agents work with them (report form, planning, style), a cross-project working rule. The personal never goes to the project, the project's never to mind.\n` +
      `Return STRICTLY JSON: {"should_record":false} OR {"should_record":true,"target_realm":"project"|"mind","what":"... (for a way — every step in order)","why":"safety persistence of confirmed human decision","provenance":"human word in session: <short quote>"}`,
  },
};
