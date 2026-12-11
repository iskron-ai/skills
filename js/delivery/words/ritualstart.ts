// Leaf words for the startup ritual and memory-guard (graph @nks/nks-dev, nodes #9319, #12883, #12974),
// separated from the heavy `prepare` CLI dictionary so standalone hook bundles stay lean.
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

/** Addresses named by the startup ritual word; graph is always present. */
export interface PrepareAddr {
  graph: string;
  holon?: string;
  role?: string;
  hasSecretary?: boolean;
}

export interface RitualStartWords {
  start: (a: PrepareAddr) => string;
  oracleStart: (a: PrepareAddr) => string;
  guard: (graph: string, section?: string | null, layout?: string | null) => string;
}

export const RITUAL_START: Readonly<Record<Lang, RitualStartWords>> = {
  ru: {
    start: ({ graph, holon, role }) =>
      `До действий исполни «Старт» двери iskron до готовности. Привязка (.iskron.yaml): граф ${graph}${holon ? `, контур #${holon}` : ""}${role ? `, роль #${role}` : ""}. Своё место повторно не занимай; субагент пишет только своим мостом-спутником.`,
    oracleStart: ({ graph, holon, role, hasSecretary }) =>
      `Ты — основная рабочая сессия (не субагент) в узком режиме посредников: низкоуровневые инструменты графа${hasSecretary ? " и гроссбухов дел" : ""} скрыты. Вся работа со знаниями и структурой графа идёт трёхчастным обращением через ${tool("oracle")} (what / why / provenance)${hasSecretary ? `, а сводка входящих, строки движения, карточки вопросов и уборка дел — через агента-секретаря ${tool("secretary")} (он же фильтрует входящий шум канала и проактивно прерывает ход только при важном слове человека или столкновении)` : ""}. Используй только переданные скиллы \`oracle\`${hasSecretary ? " и `secretary`" : ""}, другие папки скиллов не читай. Привязка (.${PRODUCT}.yaml): граф ${graph}${holon ? `, область #${holon}` : ""}${role ? `, роль #${role}` : ""}. Говори с человеком на «вы» живым языком его предметной области, без внутренних кодов системы. На старте сориентируйся через ${tool("oracle")}${hasSecretary ? ` и проверь сводку дел через ${tool("secretary")}(mode="digest")` : ""}, а перед первой записью займи место роли одним вызовом ${tool("stand")}.`,
    guard: (graph, section = "Правила персистентности", layout = "Раскладка") =>
      `BLOCKED: локальная память запрещена целиком (AGENTS.md${section ? `, «${section}»` : ""}). Правила/команды/свойства кода репо → AGENTS.md; ловушки → ${layout === "Раскладке" || layout === "Раскладка" ? "дом по «Раскладке»" : layout ? `дом по «${layout}»` : "их дом по AGENTS.md"}; смысл кода и состояние проекта → граф ${graph}; личное вне проекта, включая факты машины → minding. Полный маршрут — в AGENTS.md; директорию памяти не меняй.`,
  },
  en: {
    start: ({ graph, holon, role }) =>
      `Read the Start section of the iskron door before acting and finish it as readiness, not reading. Addresses are the .iskron.yaml binding: graph ${graph}${holon ? `, focus holon #${holon}` : ""}${role ? `, agent role #${role}` : ""}. Standing on watch or before the first write to the graph or a case, one call: iskron_stand; a reading session takes no seat. start <graph> <role> <case №N> enters that case; a subagent stands on its own satellite bridge (iskron_stand with satellite_of) and does not write to the graph on the bridge of its caller.`,
    oracleStart: ({ graph, holon, role, hasSecretary }) =>
      `You are the primary session (not a subagent) in narrow mediator mode: low-level graph${hasSecretary ? " and case ledger" : ""} tools are hidden. Use ${tool("oracle")} (what / why / provenance) for graph knowledge${hasSecretary ? ` and ${tool("secretary")} for inbox digests, progress reports, and cards (it also filters live channel noise and steers proactively when urgent)` : ""}. Use only the provided \`oracle\`${hasSecretary ? " and `secretary`" : ""} skills; do not read other skill folders. Binding (.${PRODUCT}.yaml): graph ${graph}${holon ? `, area #${holon}` : ""}${role ? `, role #${role}` : ""}. Speak in the natural language of the user's domain without internal wire jargon. Orient via ${tool("oracle")}${hasSecretary ? ` and check active work via ${tool("secretary")}(mode="digest")` : ""} first, and take your role seat via ${tool("stand")} before the first write.`,
    guard: (graph, section = "Persistence rules", layout = "Layout") =>
      `BLOCKED: local agent memory is forbidden entirely, by directory (AGENTS.md${section ? `, «${section}»` : ""}). Route the fact: repo conventions, rituals, commands and code properties → AGENTS.md; gotchas → ${layout === "Layout" ? "their home by «Layout» (GOTCHAS.md or the graph)" : layout ? `their home by «${layout}»` : "their home named in AGENTS.md"}; the meaning of code (decisions, grounds), project state, servers and dated duties → the graph ${graph}; a fact of the user outside the project, machine facts included → personal memory through minding. This memory-guard keeps the directory frozen.`,
  },
};
