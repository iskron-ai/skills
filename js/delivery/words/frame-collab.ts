// Подсказки сырого кадра для узкой сессии (граф @nks/nks-dev, #14848): тулы дел и канала от неё
// скрыты, открыт агент-секретарь — те же адрес и номер записи, просьба словами в `what`.
// Обычной сессии подсказки печатают frame-text.ts, frame-layout.ts и rooms.ts.
import type { Lang } from "../lang.ts";
import { tool } from "../protocol.ts";

export interface FrameCollabWords {
  myCases: () => string;
  /** where — аргументы адреса дела: `realm="…", room="…"`. */
  caseHistory: (where: string, since: number | string) => string;
  /** Подсказка чтения под строкой неадресованного: дело и since названы в самой строке. */
  background: () => string;
  closingMay: (where: string, entryId: string) => string;
  directWordReply: (realm: string, karta: string, standing: string, id: string) => string;
}

export const FRAME_COLLAB: Readonly<Record<Lang, FrameCollabWords>> = {
  ru: {
    myCases: () => `${tool("collab")}(what="покажи мои дела и что в них нового")`,
    caseHistory: (where, since) =>
      `${tool("collab")}(${where}, what="прочти записи дела после [${since}]")`,
    background: () => `${tool("collab")}(room, what="прочти записи дела после [since]")`,
    closingMay: (where, entryId) =>
      `ты можешь возразить — ${tool("collab")}(${where}, what="возрази на предложение закрыть [${entryId}]: …")`,
    directWordReply: (realm, karta, standing, id) =>
      `ответ: ${tool("collab")}(realm="${realm}", what="отправь по каналу слово месту ${standing} роли #${karta} в ответ на ${id}: …")`,
  },
  en: {
    myCases: () => `${tool("collab")}(what="show my cases and what is new in them")`,
    caseHistory: (where, since) =>
      `${tool("collab")}(${where}, what="read the case records after [${since}]")`,
    background: () => `${tool("collab")}(room, what="read the case records after [since]")`,
    closingMay: (where, entryId) =>
      `you may object — ${tool("collab")}(${where}, what="object to the closing proposal [${entryId}]: …")`,
    directWordReply: (realm, karta, standing, id) =>
      `reply: ${tool("collab")}(realm="${realm}", what="send a word over the channel to the seat ${standing} of role #${karta} in reply to ${id}: …")`,
  },
};
