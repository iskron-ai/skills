// Слова раскладки кадра по секциям (ядро shared/frame-layout.ts; граф @nks/nks-dev, #14555).
import type { Lang } from "../lang.ts";
import { tool } from "../protocol.ts";

export interface VimarshaFacts {
  seq: number;
  realm: string;
  version: number | null;
  name: string;
  /** true — вопрос поставлен роли; false — изменён. */
  posed: boolean;
}

export interface FrameLayoutWords {
  /** Секция слов человека и вопросов, ждущих ответа. */
  urgent: () => string;
  /** Секция системных побудок: одна шапка на все фрагменты (#14710). */
  platform: () => string;
  /** Секция прочего адресованного месту. */
  yours: () => string;
  /** Строка неадресованного: cases — куски backgroundCase через запятую; подсказка чтения — одна на пачку (#14590), read — вместо обычной. */
  background: (cases: string, read?: string) => string;
  backgroundCase: (label: string, n: number, since: number | null) => string;
  /** Метка реального усечения: сколько знаков не вошло и откуда читать историю дела. */
  cut: (rest: number, since: number | null) => string;
  /** Вопрос, которого в свежем снимке карточек уже нет. */
  askSettled: () => string;
  vimarsha: (v: VimarshaFacts) => string;
}

export const FRAME_LAYOUT: Readonly<Record<Lang, FrameLayoutWords>> = {
  ru: {
    urgent: () => "⚡ Человек / ждёт ответа",
    platform: () => "🔔 Платформа — побудка",
    yours: () => "📬 Тебе в делах",
    background: (cases, read = `${tool("case")}(action="history", room, since)`) =>
      `🔇 фоном (тебе 0): ${cases} — дочитать: ${read}`,
    backgroundCase: (label, n, since) =>
      `${label} +${n}${since === null ? "" : ` (since ${since})`}`,
    cut: (rest, since) => `… [+${rest} зн.${since === null ? "" : `, since=${since}`}]`,
    askSettled: () => "(ответа уже не ждёт)",
    vimarsha: (v) =>
      `❔ вимарша #${v.seq}${v.name ? ` «${v.name}»` : ""} (${v.realm}${v.version === null ? "" : `, v${v.version}`}) ${v.posed ? "поставлена твоей роли" : "изменена"}`,
  },
  en: {
    urgent: () => "⚡ Human / awaits an answer",
    platform: () => "🔔 Platform — wake-up",
    yours: () => "📬 To you in cases",
    background: (cases, read = `${tool("case")}(action="history", room, since)`) =>
      `🔇 background (yours 0): ${cases} — to read: ${read}`,
    backgroundCase: (label, n, since) =>
      `${label} +${n}${since === null ? "" : ` (since ${since})`}`,
    cut: (rest, since) => `… [+${rest} chars${since === null ? "" : `, since=${since}`}]`,
    askSettled: () => "(no longer awaits an answer)",
    vimarsha: (v) =>
      `❔ vimarsha #${v.seq}${v.name ? ` “${v.name}”` : ""} (${v.realm}${v.version === null ? "" : `, v${v.version}`}) ${v.posed ? "posed to your role" : "changed"}`,
  },
};
