// Narrowing by agent mode, as agent configuration — not by satellite session (graph @nks/nks-dev,
// #12115; architect #2270): every agent of mode `subagent` gets, at load, permissions that deny the
// delivery's skills whose groups file names a group beyond graph,case, and the settings-group
// tools; the user's own skills stay as the agent had them; `primary` and `all` agents get only an
// allow on the settings action — an `all` agent run as a satellite is narrowed only by the
// server's graph,case on its satellite bridge.
// Observed on OpenCode 2.4.3 (scratch serve, scripted provider): the skill tool asks
// `skill` with the skill id as its resource; an agent's later rule wins over its earlier `*`; a
// plugin tool is checked only when it names an action in `options.permission`, and an agent
// denied that action does not get the tool at all. A wider `allow` in the project's or user's
// configuration still overrides an agent's deny.
import { SETTINGS_PERMISSION, SETTINGS_SKILLS, tool } from "../delivery/index.ts";
import { SETTINGS_TOOLS } from "../shared/toolgroups.ts";
import type { Context } from "./plugin.ts";

interface Rule {
  action: string;
  resource: string;
  effect: "allow" | "deny" | "ask";
}

/** A subagent-mode agent's rules, laid after its own: the later rule wins. */
export const SUBAGENT_RULES: readonly Rule[] = [
  ...SETTINGS_SKILLS.map((id): Rule => ({ action: "skill", resource: id, effect: "deny" })),
  { action: SETTINGS_PERMISSION, resource: "*", effect: "deny" },
];

/**
 * A primary or all agent's one rule: its settings tools stay unchecked as before the tools named
 * the action — a user's ask-by-default policy does not start asking the root.
 */
export const ROOT_RULE: Rule = { action: SETTINGS_PERMISSION, resource: "*", effect: "allow" };

const SETTINGS = new Set(SETTINGS_TOOLS.map((n) => tool(n)));
const same = (a: Rule, b: Rule): boolean =>
  a.action === b.action && a.resource === b.resource && a.effect === b.effect;
/** The list already ends with these rules, in order. */
const closes = (have: readonly Rule[], add: readonly Rule[]): boolean =>
  have.length >= add.length && add.every((r, i) => same(have[have.length - add.length + i], r));

/** False — this OpenCode has no agent or tool transform: subagents keep every skill and tool. */
export async function setupSubagentLimits(ctx: Context): Promise<boolean> {
  const { agent, tool: tools } = ctx as Partial<Pick<Context, "agent" | "tool">>;
  if (typeof agent?.transform !== "function" || typeof tools?.transform !== "function")
    return false;
  // The settings tools name their action; the tools half laid them earlier (tools.ts).
  await tools.transform((editor) => {
    for (const t of editor.list())
      if (SETTINGS.has(t.id) || SETTINGS.has(t.name))
        editor.update(t.id ?? t.name, (x) => {
          x.options = { ...(x.options ?? {}), permission: SETTINGS_PERMISSION };
        });
  });
  await agent.transform((editor) => {
    for (const a of editor.list())
      editor.update(String(a.id), (x) => {
        // The user's rules are never taken out; a replay that finds ours already closing the list
        // adds nothing.
        const have = (x.permissions ?? []) as Rule[];
        const add = a.mode === "subagent" ? SUBAGENT_RULES : [ROOT_RULE];
        if (closes(have, add)) return;
        x.permissions = [...have, ...add.map((r) => ({ ...r }))];
      });
  });
  return true;
}
