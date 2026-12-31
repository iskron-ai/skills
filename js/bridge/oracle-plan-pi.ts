// pi as the plan's harness (graph @nks/nks-dev, node #15812): one printed turn with no tools,
// extensions, skills, context files or saved session.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { envOf } from "../shared/scope.ts";
import { modelName, parsed, type PlanAdapter } from "./oracle-plan-adapter.ts";
import { PLAN_SYSTEM } from "./oracle-plan-prompt.ts";

const BARE = [
  "--no-session",
  "--no-tools",
  "--no-extensions",
  "--no-mcp",
  "--no-skills",
  "--no-prompt-templates",
  "--no-themes",
  "--no-context-files",
  "--no-approve",
  "--offline",
];

const agentDir = (): string => envOf("PI_CODING_AGENT_DIR") || join(homedir(), ".pi", "agent");

/** The provider's address where the person changed it in pi's own model list. */
function endpoint(provider: string): string {
  let text: string | null = null;
  try {
    text = readFileSync(join(agentDir(), "models.json"), "utf8");
  } catch {
    /* no list of the person's own */
  }
  const list = parsed(text) as { providers?: Record<string, { baseUrl?: unknown }> } | null;
  const url = list?.providers?.[provider]?.baseUrl;
  return typeof url === "string" ? url : "default";
}

export const piPlan: PlanAdapter = {
  provider: (model) => modelName(model)?.provider ?? null,
  async route(provider, shell) {
    const said = parsed(
      await shell.exec({
        file: "pi",
        argv: ["auth", "check", "--provider", provider, "--json", "--no-refresh"],
        env: { PI_CODING_AGENT_DIR: agentDir() },
      }),
    ) as { status?: unknown; authType?: unknown } | null;
    if (said?.status !== "ready") return null;
    const via = String(said.authType);
    return { provider, via, endpoint: endpoint(provider), subscription: via === "oauth" };
  },
  async ask(model, prompt, shell) {
    const name = modelName(model);
    if (!name) return null;
    return shell.exec({
      file: "pi",
      argv: [
        "-p",
        "--mode",
        "text",
        "--model",
        `${name.provider}/${name.id}`,
        ...(name.effort ? ["--thinking", name.effort] : []),
        ...BARE,
        "--system-prompt",
        PLAN_SYSTEM,
      ],
      input: prompt,
      env: { PI_CODING_AGENT_DIR: agentDir() },
    });
  },
};
