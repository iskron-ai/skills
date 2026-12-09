// Leaf words for the startup ritual and memory-guard (graph @nks/nks-dev, nodes #9319, #12883),
// separated from the heavy `prepare` CLI dictionary so standalone hook bundles stay lean.
import type { Lang } from "../lang.ts";

/** Addresses named by the startup ritual word; graph is always present. */
export interface PrepareAddr {
  graph: string;
  holon?: string;
  role?: string;
}

export interface RitualStartWords {
  start: (a: PrepareAddr) => string;
  hubStart: () => string;
  guard: (graph: string, section?: string | null, layout?: string | null) => string;
}

export const RITUAL_START: Readonly<Record<Lang, RitualStartWords>> = {
  ru: {
    start: ({ graph, holon, role }) =>
      `До действий исполни «Старт» двери iskron до готовности. Привязка (.iskron.yaml): граф ${graph}${holon ? `, контур #${holon}` : ""}${role ? `, роль #${role}` : ""}. Своё место повторно не занимай; субагент пишет только своим мостом-спутником.`,
    hubStart: () =>
      `До действий исполни «Старт» двери iskron в режиме папки-штаба (.iskron.yaml: graph: '*'): личный срез mind, обзор графов (iskron_realm), дел и агентов (iskron_channel realm="*"). Онбординг папки не предлагай.`,
    guard: (graph, section = "Правила персистентности", layout = "Раскладка") =>
      `BLOCKED: локальная память запрещена целиком (AGENTS.md${section ? `, «${section}»` : ""}). Правила/команды/свойства кода репо → AGENTS.md; ловушки → ${layout === "Раскладка" ? "дом по «Раскладке»" : layout ? `дом по «${layout}»` : "их дом по AGENTS.md"}; смысл кода и состояние проекта → ${graph === "*" ? "целевой проектный граф" : `граф ${graph}`}; личное вне проекта, включая факты машины → minding. Полный маршрут — в AGENTS.md; директорию памяти не меняй.`,
  },
  en: {
    start: ({ graph, holon, role }) =>
      `Read the Start section of the iskron door before acting and finish it as readiness, not reading. Addresses are the .iskron.yaml binding: graph ${graph}${holon ? `, focus holon #${holon}` : ""}${role ? `, agent role #${role}` : ""}. Standing on watch or before the first write to the graph or a case, one call: iskron_stand; a reading session takes no seat. start <graph> <role> <case №N> enters that case; a subagent stands on its own satellite bridge (iskron_stand with satellite_of) and does not write to the graph on the bridge of its caller.`,
    hubStart: () =>
      `Run the Start section of the iskron door in HQ mode (.iskron.yaml: graph: '*'): read mind, sweep graphs (iskron_realm), cases and live agents (iskron_channel realm="*"). Do not invite folder onboarding.`,
    guard: (graph, section = "Persistence rules", layout = "Layout") =>
      `BLOCKED: local agent memory is forbidden entirely, by directory (AGENTS.md${section ? `, «${section}»` : ""}). Route the fact: repo conventions, rituals, commands and code properties → AGENTS.md; gotchas → ${layout === "Layout" ? "their home by «Layout» (GOTCHAS.md or the graph)" : layout ? `their home by «${layout}»` : "their home named in AGENTS.md"}; the meaning of code (decisions, grounds), project state, servers and dated duties → ${graph === "*" ? "the target project graph" : `the graph ${graph}`}; a fact of the user outside the project, machine facts included → personal memory through minding. This memory-guard keeps the directory frozen.`,
  },
};
