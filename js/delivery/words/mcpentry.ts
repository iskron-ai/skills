import type { Lang } from "../lang.ts";

export const MCP_ENTRY: Readonly<Record<Lang, { removed: (names: string) => string }>> = {
  en: {
    removed: (names) =>
      `MCP entries removed: ${names}. Use the delivery plugin as the single path to the graph.`,
  },
  ru: {
    removed: (names) =>
      `Записи MCP удалены: ${names}. Используй плагин поставки как единственный путь к графу.`,
  },
};
