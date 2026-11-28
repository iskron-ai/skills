// Слова POST занятости: нудж обрезки (граф @nks/nks-dev, узлы #6729, #6730) и
// отказы статусного адреса.
import type { Lang } from "../lang.ts";

export interface StatusPostWords {
  /**
   * Обрезка строки (#289): известный мосту предел в знаках, срезанный хвост ("" — не
   * выводится) и слово сервера ("" — его нет).
   */
  trimmed: (limit: number, cut: string, message: string) => string;
  /** Поздний кадр сервера об этой строке — в ответ следующего вызова: обрезка или отказ. */
  serverTrimmed: (doing: string, limit: number | null, message: string) => string;
  serverRejected: (code: string, message: string) => string;
  noAnswer: (error: string) => string;
  /** body — тело ответа, может быть пустым. */
  gone: (body: string) => string;
  refused: (status: number, body: string) => string;
  /** The channel goes through the dispatcher and no subscription carries it now. */
  notSubscribed: () => string;
  /** A live subscription carries the channel, but the line names no seat of it. */
  seatUnnamed: () => string;
  /** Why the line did not go: its time limit passed while it waited its turn. */
  late: () => string;
}

export const STATUS_POST: Readonly<Record<Lang, StatusPostWords>> = {
  ru: {
    trimmed: (limit, cut, message) =>
      (message
        ? `строка обрезана сервером: ${message}; предел — ${limit} знаков`
        : `строка длиннее предела в ${limit} знаков и легла обрезанной`) +
      " (предел известен мосту, сервер его в ответе числом не назвал)" +
      (cut ? `; срезано: «${cut}»` : "") +
      "; переназови короче",
    serverTrimmed: (doing, limit, message) =>
      `[iskron-bridge] сервер обрезал строку занятости${limit ? ` до ${limit} знаков` : ""}: легла «${doing}»${message ? ` (${message})` : ""}; переназови короче`,
    serverRejected: (code, message) =>
      `[iskron-bridge] сервер отверг строку занятости: ${code || "без кода"}${message ? ` — ${message}` : ""}; строка не легла`,
    noAnswer: (error) => `Отказано (мост): статусный адрес не ответил — ${error}`,
    gone: (body) =>
      `Отказано (404) поверхностью: ${body || "без тела"} — этот адрес места больше не адресует: его мог повернуть connect другого держателя, а мог держать другой экземпляр моста той же сессии. Чей он теперь, мост отсюда не знает.`,
    refused: (status, body) => `Отказано (${status}) поверхностью: ${body || "без тела"}`,
    notSubscribed: () =>
      "Отказано (мост): канал идёт через диспетчер, а подписки на него сейчас нет — строка не ушла; старый адрес статуса мост зовёт только при откате на сокет",
    seatUnnamed: () =>
      "Отказано (мост): подписка на канал жива, но место строки не названо — на канале несколько мест, а id своего мост не знает; строка не ушла",
    late: () => "предел вышел, пока строка ждала очереди",
  },
  en: {
    trimmed: (limit, cut, message) =>
      (message
        ? `the server trimmed the line: ${message}; the limit is ${limit} characters`
        : `the line is longer than the limit of ${limit} characters and was laid trimmed`) +
      " (the bound the bridge knows; the server did not name it as a number)" +
      (cut ? `; cut off: «${cut}»` : "") +
      "; rename it shorter",
    serverTrimmed: (doing, limit, message) =>
      `[iskron-bridge] the server trimmed the busy line${limit ? ` to ${limit} characters` : ""}: laid «${doing}»${message ? ` (${message})` : ""}; rename it shorter`,
    serverRejected: (code, message) =>
      `[iskron-bridge] the server refused the busy line: ${code || "no code"}${message ? ` — ${message}` : ""}; the line was not laid`,
    noAnswer: (error) => `Refused (bridge): the status address did not answer — ${error}`,
    gone: (body) =>
      `Refused (404) by the surface: ${body || "no body"} — this seat address no longer addresses: another holder's connect may have turned it, or another instance of the same session's bridge may have held it. Whose it is now, the bridge cannot know from here.`,
    refused: (status, body) => `Refused (${status}) by the surface: ${body || "no body"}`,
    notSubscribed: () =>
      "Refused (bridge): the channel goes through the dispatcher and no subscription carries it now — the line did not go; the old status address is called only after falling back to a socket",
    seatUnnamed: () =>
      "Refused (bridge): the channel's subscription lives, but the line names no seat — the channel carries several and the bridge does not know its own id; the line did not go",
    late: () => "its limit passed in the turn",
  },
};
