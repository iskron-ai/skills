// Слово отказа спутнику в туле корня (группа settings, #12111).
import type { Lang } from "../lang.ts";

export interface SatelliteToolWords {
  refused: (tool: string) => string;
}

export const SATELLITE_TOOLS: Readonly<Record<Lang, SatelliteToolWords>> = {
  ru: {
    refused: (tool) =>
      `Отказано (плагин): ${tool} — тул корня (группа settings), а у места-спутника только graph,case. Нужное из settings — словом запустившему.`,
  },
  en: {
    refused: (tool) =>
      `Refused (plugin): ${tool} is a root's tool (group settings); a satellite seat has graph,case only. Ask the launcher for what settings gives.`,
  },
};
