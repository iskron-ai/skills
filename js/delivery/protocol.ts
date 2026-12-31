// Имена протокола, которыми мост говорит с сервером, харнесом и своими плагинами
// (граф @nks/nks-dev, узлы #6809, #6815): выводятся из имени продукта, кроме ключей,
// которые подтверждает поверхность своего сервера (serverProtocol).
import type { Lang } from "./lang.ts";
import { BRIDGE_NAME, PRODUCT } from "./product.ts";

/** Префикс тулов сервера поставки. */
export const TOOL_PREFIX = `${PRODUCT}_`;
/** Имя тула сервера: `tool("stand")` — `iskron_stand`. */
export const tool = (name: string): string => `${TOOL_PREFIX}${name}`;

/** Метод плагин↔мост (OpenCode, pi): `method("resume")` — `iskron/resume`. */
export const method = (name: string): string => `${PRODUCT}/${name}`;

/** Логгеры уведомлений MCP: кадры канала и слово самого моста. */
export const LOGGERS = { channel: `${PRODUCT}-channel`, bridge: BRIDGE_NAME } as const;

/**
 * Метка продукта на кадре, который плагин вставляет в сессию (#6815 п. 3): кадры двух
 * поставок в одной сессии различимы, и агент отвечает тулами своей.
 */
export const FRAME_MARK = `[${PRODUCT}]`;

/** Начало шапки кадра, разложенного по секциям (shared/frame-layout.ts): она же метка поставки. */
export const LAYOUT_HEAD = `[${PRODUCT} · `;

/** Префикс внутренних id JSON-RPC моста и его клиентов — по нему мост узнаёт свои вызовы. */
export const ID_PREFIX = `${PRODUCT}-`;

/**
 * Ключ полей ответа, который мост объявляет серверу в `capabilities.experimental` —
 * из имени продукта, как прочие ключи протокола.
 */
export const STRUCTURED_CAPABILITY = `${PRODUCT}/structured`;

/**
 * Метка первой строки начального промпта с парой приглашения: строку без своей метки плагин
 * другой поставки в том же харнесе не трогает (граф @nks/nks-dev, #9959).
 */
export const SPAWN_LINE = `${PRODUCT}/spawned_for:`;

/**
 * Ключ `capabilities.experimental` клиента моста, который подтверждает исполнение стопа
 * харнесом методом `method("halted")` (плагин OpenCode): приказ останова ждёт его исхода.
 */
export const HALTS_CAPABILITY = `${PRODUCT}/halts`;

/**
 * Ключ `capabilities.experimental` ответа сервера на initialize, открытый заголовком стояния:
 * им поверхность nks-mcp 0.160.0 говорит, привязала ли она сессию этим заголовком
 * (`{ bound, opened?, … }`; граф @nks/nks-dev, узел #11403). Без заголовка ключа нет.
 */
export const STANDING_CAPABILITY = `${PRODUCT}/standing`;

/**
 * Ключ `capabilities.experimental` подсказки плана оракулу (граф @nks/nks-dev, узел #15819): мост
 * называет его в initialize, шлюз отвечает им же с `{ versions, maxBytes, maxDepth }`.
 */
export const ORACLE_PLAN_CAPABILITY = `${PRODUCT}/oracle-plan`;

/**
 * Ключи `_meta` ответа тула только для моста (граф @nks/nks-dev, узлы #6751, #7131): подсказки
 * ожидаемого хода и ходы, совершённые вызовом. Первый мост объявляет в `capabilities.experimental`
 * initialize — так сервер снимает побуждения из текста ответа; он же — поле кадра побудки,
 * несущее неснятые подсказки сессии клиентам места.
 */
export const HINTS_KEY = `${PRODUCT}/hints`;
export const DONE_KEY = `${PRODUCT}/done`;
/**
 * Ключ клиента моста (в этом выпуске — плагин OpenCode) в его initialize: «мои побудки закрываются
 * подсказками». Только мосту: серверный `HINTS_KEY` объявляет один мост — прежний мост
 * перешлёт этот ключ серверу, тот незнакомый ключ не замечает и побуждение оставляет в теле.
 */
export const HINTS_WAKE_KEY = `${PRODUCT}/hints-wake`;
/** Поле кадра от моста узкой сессии: тулы дел скрыты, подсказки зовут секретаря (#14848). */
export const COLLAB_KEY = `${PRODUCT}/collab`;

/**
 * Заголовок такта оркестратора (граф @nks/nks-dev, узел #14921): имя машины, режим без
 * подтверждений и версия моста на уже идущих запросах invites/raised — сервер отмечает живость.
 */
export const ORCHESTRA_HEADER = `X-${PRODUCT[0].toUpperCase()}${PRODUCT.slice(1)}-Orchestra`;
export const MODEL_HEALTH_HEADER = `X-${PRODUCT[0].toUpperCase()}${PRODUCT.slice(1)}-Model-Health`;

/**
 * Ключи протокола сервера, которые из имени продукта не выводятся: их значение
 * называет поверхность своего сервера (отказ api — `_meta[refusal]`).
 */
export const serverProtocol = {
  refusal: "iskron/refusal",
} as const;

/**
 * Язык прозы, который мост просит у сервера явно (`locale` места, `accept-language`), по
 * языку сессии; языка нет в таблице — решает умолчание сервера. Русский назван тоже:
 * умолчание у развёртываний разное (граф @nks/nks-dev, узел #7593).
 */
export const SERVER_LOCALE: Readonly<Partial<Record<Lang, string>>> = { ru: "ru", en: "en" };
