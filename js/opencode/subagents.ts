// The satellite's narrowing as agent configuration (graph @nks/nks-dev, #12115; architect #2270):
// every agent of mode `subagent` gets, at load, permissions that deny the skill tool outside the
// satellite corpus and the settings-group tools; `primary` and `all` agents stay as they are.
// Observed on OpenCode 2.4.3 (scratch serve, scripted provider): the skill tool asks
// `skill` with the skill id as its resource; an agent's later rule wins over its earlier `*`; a
// plugin tool is checked only when it names an action in `options.permission`, and an agent
// denied that action does not get the tool at all. A wider `allow` in the project's or user's
// configuration still overrides an agent's deny.
import { SATELLITE_SKILLS, SETTINGS_PERMISSION, tool } from "../delivery/index.ts";
import { SETTINGS_TOOLS } from "../shared/toolgroups.ts";
import type { Context } from "./plugin.ts";

interface Rule {
  action: string;
  resource: string;
  effect: "allow" | "deny" | "ask";
}

/** A subagent-mode agent's rules, laid after its own: the later rule wins. */
export const SUBAGENT_RULES: readonly Rule[] = [
  { action: "skill", resource: "*", effect: "deny" },
  ...SATELLITE_SKILLS.map((id): Rule => ({ action: "skill", resource: id, effect: "allow" })),
  { action: SETTINGS_PERMISSION, resource: "*", effect: "deny" },
];

const SETTINGS = new Set(SETTINGS_TOOLS.map((n) => tool(n)));
const ours = (r: Rule): boolean =>
  SUBAGENT_RULES.some((s) => s.action === r.action && s.resource === r.resource);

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
      if (a.mode === "subagent")
        editor.update(String(a.id), (x) => {
          const own = (x.permissions ?? []).filter((r) => !ours(r as Rule));
          x.permissions = [...own, ...SUBAGENT_RULES.map((r) => ({ ...r }))];
        });
  });
  return true;
}
