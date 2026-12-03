// The skill corpus of a satellite seat (graph @nks/nks-dev, node #12115): a session whose bridge
// came up as a satellite opens its MCP session with graph,case only, and the skill tool refuses
// a skill outside the satellite corpus there — the same "execute.before" a refused write takes.
// A child of a root seated in this instance counts as one from its first call, before its own
// bridge exists: it will stand as that root's satellite. A root session loads any skill, as before.
import { SATELLITE_SKILLS, SKILL_CORPUS } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import type { Context } from "./plugin.ts";

const CORPUS = new Set(SATELLITE_SKILLS);

/** Whether a skill (by its id) is in the satellite corpus. */
export const inCorpus = (skill: string): boolean => CORPUS.has(skill);

/** The refusal of a skill load in a satellite session; allowed — null. */
export function corpusRefusal(skill: unknown, satellite: boolean): string | null {
  if (!satellite || typeof skill !== "string") return null;
  return CORPUS.has(skill) ? null : words(SKILL_CORPUS).refused(skill, SATELLITE_SKILLS.join(", "));
}

/** A satellite session: its bridge came up so, or it is a child of a root seated here. */
export function satelliteSessions(
  satellite: (session: string) => boolean,
  rootOf: (session: string) => Promise<string>,
  seated: (root: string) => boolean,
): (session: string) => Promise<boolean> {
  return async (s) => {
    if (satellite(s)) return true;
    const root = await rootOf(s).catch(() => s);
    return root !== s && seated(root);
  };
}

/** False — this OpenCode has no tool hooks, and a satellite loads any skill. */
export async function setupSkillCorpus(
  ctx: Context,
  satellite: (session: string) => Promise<boolean>,
): Promise<boolean> {
  const tool = (ctx as Partial<Pick<Context, "tool">>).tool;
  if (typeof tool?.hook !== "function") return false;
  await tool.hook("execute.before", async (t) => {
    if (t.tool !== "skill") return;
    const skill = (t.input as { id?: unknown } | null)?.id;
    if (typeof skill !== "string" || inCorpus(skill)) return;
    const refusal = corpusRefusal(skill, await satellite(String(t.sessionID)));
    if (refusal) throw new Error(refusal);
  });
  return true;
}
