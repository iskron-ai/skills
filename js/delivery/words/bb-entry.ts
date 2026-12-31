// BB's OpenCode plugin receives the record itself (#14753).
import { tool } from "../protocol.ts";
import {
  HEADLESS_CONTINUITY_EN,
  HEADLESS_CONTINUITY_RU,
  type NarrowBriefMode,
  SENT_EN,
  SENT_RU,
} from "./orchestra.ts";

const reader = (mode?: NarrowBriefMode) => tool(mode && mode !== "oracle_case" ? "collab" : "case");

const skills = (mode: NarrowBriefMode) =>
  mode === "oracle_collab"
    ? "oracle, work, collab"
    : mode === "oracle_case"
      ? "oracle, work"
      : "collab";

export const BB_ENTRY = {
  ru: (room: string, n: number, mode?: NarrowBriefMode) =>
    SENT_RU(
      `Продолжение зова${mode ? ` (скиллы ${skills(mode)})` : ""}: проверь место через ${tool("stand")}. Используй уведомление о записи [${n}] в деле ${room}. Если после возврата места полного текста нет, сразу дочитай запись из истории через ${reader(mode)}. Доведи свою долю до исхода по точному имени ключа.${mode ? ` ${HEADLESS_CONTINUITY_RU}` : ""}`,
    ),
  en: (room: string, n: number, mode?: NarrowBriefMode) =>
    SENT_EN(
      `Call continuation${mode ? ` (skills ${skills(mode)})` : ""}: check your seat via ${tool("stand")}. Use the notification for entry [${n}] in case ${room}. If the full text is missing after your seat returns, immediately retrieve the entry from history via ${reader(mode)}. Record the outcome on the exact named key.${mode ? ` ${HEADLESS_CONTINUITY_EN}` : ""}`,
    ),
};
