import type { Lang } from "../lang.ts";

export const SESSION_CHANGE: Readonly<
  Record<Lang, { changed: (oldId: string, newId: string) => string }>
> = {
  en: {
    changed: (oldId, newId) =>
      `MCP session changed (${oldId} → ${newId}). Reads in the old session do not count for the write guard; reread the node before changing it.`,
  },
  ru: {
    changed: (oldId, newId) =>
      `Сессия MCP сменилась (${oldId} → ${newId}). Чтения старой сессии не учитываются оградой записи; перечитай узел перед изменением.`,
  },
};
