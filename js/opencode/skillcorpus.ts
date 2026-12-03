// The skill corpus of a satellite seat (graph @nks/nks-dev, node #12115): a session whose bridge
// came up as a satellite opens its MCP session with graph,case only, and the skill tool refuses
// a skill outside the satellite corpus there — the same "execute.before" a refused write takes.
// A root session loads any skill, as before.
import { SATELLITE_SKILLS, SKILL_CORPUS } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import type { Context } from "./plugin.ts";

const CORPUS = new Set(SATELLITE_SKILLS);

/** The refusal of a skill load in a satellite session; allowed — null. */
export function corpusRefusal(skill: unknown, satellite: boolean): string | null {
  if (!satellite || typeof skill !== "string") return null;
  return CORPUS.has(skill) ? null : words(SKILL_CORPUS).refused(skill, SATELLITE_SKILLS.join(", "));
}

/** False — this OpenCode has no tool hooks, and a satellite loads any skill. */
export async function setupSkillCorpus(
  ctx: Context,
  satellite: (session: string) => boolean,
): Promise<boolean> {
  const tool = (ctx as Partial<Pick<Context, "tool">>).tool;
  if (typeof tool?.hook !== "function") return false;
  await tool.hook("execute.before", (t) => {
    if (t.tool !== "skill") return;
    const skill = (t.input as { id?: unknown } | null)?.id;
    const refusal = corpusRefusal(skill, satellite(String(t.sessionID)));
    if (refusal) throw new Error(refusal);
  });
  return true;
}
