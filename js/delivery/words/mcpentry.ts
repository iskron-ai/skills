import type { Lang } from "../lang.ts";

export const MCP_ENTRY: Readonly<
  Record<Lang, { removed: (names: string) => string; kept: () => string }>
> = {
  en: {
    removed: (names) =>
      `Iskron MCP entries ${names} are switched off in this OpenCode session: the one path to the graph is the delivery plugin. The config file still holds them — remove them there (the bridge's doctor names the file).`,
    kept: () =>
      "Iskron: the plugin's bridge answered without graph tools — Iskron MCP entries of the config stay on as the path to the graph.",
  },
  ru: {
    removed: (names) =>
      `Записи MCP Искрона ${names} в этой сессии OpenCode отключены: путь к графу один — плагин поставки. В файле конфига они остались — уберите их оттуда (файл назовёт doctor моста).`,
    kept: () =>
      "Искрон: мост плагина ответил без тулов графа — записи MCP Искрона из конфига остаются путём к графу.",
  },
};
