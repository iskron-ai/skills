// DeepSeek Harness as the plan's harness (graph @nks/nks-dev, node #15841): the person's headless
// profile under an overlay that switches off every row but the few a bare turn needs. The rows are
// read from the composed profile, so a plugin the person added is off too: tools, skills, project
// instructions, MCP, telemetry and the stored session all go with their rows.
import { homedir } from "node:os";
import { join } from "node:path";

import { envOf } from "../shared/scope.ts";
import { modelName, type PlanAdapter } from "./oracle-plan-adapter.ts";
import { PLAN_SYSTEM } from "./oracle-plan-prompt.ts";
import { type PlanShell } from "./oracle-plan-run.ts";

/** Observed on dsh 0.2.2-rc.1: without any of these the turn does not start. */
const KEPT = new Set([
  "timer",
  "llm",
  "session",
  "typert",
  "agent",
  "agent-default-model",
  "credentials",
  "llm-pi-ai",
  "llm-deepseek",
  "session-projection",
  "tools",
  "tool-executor-native",
  "system-prompt",
  "agent-loop",
  "headless-startup",
  "headless-runner",
]);

const home = (): Record<string, string> => ({
  DSH_HOME: envOf("DSH_HOME") || join(homedir(), ".dsh"),
});

const profile = (shell: PlanShell): Promise<string | null> =>
  shell.exec({ file: "dsh", argv: ["--profile", "headless", "--dump-config"], env: home() });

const rowsOf = (dump: string): string[] =>
  [...dump.matchAll(/^- id: (.+)$/gm)].map((m) => m[1].trim().replace(/^(['"])(.*)\1$/, "$2"));

/** The composed row's own lines. */
const rowText = (dump: string, id: string): string =>
  dump.split(/^(?=- id: )/m).find((row) => row.startsWith(`- id: ${id}\n`)) ?? "";

/** The provider's address in the composed profile; null — the profile has no such provider. */
function endpoint(dump: string, provider: string): string | null {
  const lines = rowText(dump, "llm-pi-ai").split("\n");
  const at = lines.findIndex((l) => /^ {6}\S/.test(l) && l.trim() === `${provider}:`);
  if (at < 0) return provider === "deepseek" && rowText(dump, "llm-deepseek") ? "default" : null;
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => /^ {0,6}\S/.test(l));
  const own = end < 0 ? rest : rest.slice(0, end);
  const url = own.map((l) => /^ {8}baseURL: (.+)$/.exec(l)?.[1]).find(Boolean);
  return url?.replace(/^(['"])(.*)\1$/, "$2") ?? "default";
}

export const dshPlan: PlanAdapter = {
  provider: (model) => modelName(model)?.provider ?? null,
  async route(provider, shell) {
    const address = endpoint((await profile(shell)) ?? "", provider);
    // dsh shows no sign of a subscription: only the person's word stands for one.
    if (!address) return null;
    return { provider, via: "profile", endpoint: address, subscription: false };
  },
  async ask(model, prompt, shell) {
    const name = modelName(model);
    const dump = name && (await profile(shell));
    if (!name || !dump) return null;
    const overlay = [
      ...rowsOf(dump)
        .filter((id) => !KEPT.has(id))
        .map((id) => ({ id, disabled: true })),
      {
        id: "agent-default-model",
        config: {
          provider: name.provider,
          model: name.id,
          ...(name.effort ? { reasoningEffort: name.effort } : {}),
        },
      },
      { id: "system-prompt", config: { personaPrefix: PLAN_SYSTEM } },
    ];
    // JSON is YAML, and dsh reads the overlay as YAML.
    const patch = shell.file("dsh-overlay.yml", JSON.stringify(overlay));
    return shell.exec({
      file: "dsh",
      argv: ["--profile", "headless", "--patch", patch],
      input: prompt,
      env: home(),
    });
  },
};
