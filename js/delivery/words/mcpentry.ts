import type { Lang } from "../lang.ts";

export const MCP_ENTRY: Readonly<
  Record<
    Lang,
    {
      removed: (names: string) => string;
      kept: () => string;
      lost: () => string;
      reloadFailed: (message: string) => string;
    }
  >
> = {
  en: {
    removed: (names) =>
      `Iskron MCP entries ${names} are switched off in this OpenCode session: the one path to the graph is the delivery plugin. The config file still holds them — remove them there (the bridge's doctor names the file).`,
    kept: () =>
      "Iskron: the plugin's bridge answered without graph tools — Iskron MCP entries of the config stay on as the path to the graph.",
    lost: () =>
      "Iskron: the bridge's catalogue lost the graph tools — the server lists none now. The path to the graph stays the bridge: the switched-off MCP entries reach the same server and would only add a second transport.",
    reloadFailed: (message) =>
      `Iskron: the reload of MCP entries failed (${message}) — the Iskron MCP entries of the config are still on beside the plugin's bridge; the next fresh tool list of the bridge tries again.`,
  },
  ru: {
    removed: (names) =>
      `Записи MCP Искрона ${names} в этой сессии OpenCode отключены: путь к графу один — плагин поставки. В файле конфига они остались — уберите их оттуда (файл назовёт doctor моста).`,
    kept: () =>
      "Искрон: мост плагина ответил без тулов графа — записи MCP Искрона из конфига остаются путём к графу.",
    lost: () =>
      "Искрон: каталог моста потерял тулы графа — сервер их сейчас не перечисляет. Путь к графу остаётся мостом: отключённые записи MCP смотрят на тот же сервер и добавили бы лишь второй транспорт.",
    reloadFailed: (message) =>
      `Искрон: перечитка записей MCP не удалась (${message}) — записи MCP Искрона из конфига всё ещё включены рядом с мостом плагина; следующий свежий список тулов моста попробует снова.`,
  },
};
