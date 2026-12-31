// Claude Code as the plan's harness (graph @nks/nks-dev, nodes #15812, #12900): one printed turn
// with no tools, MCP servers, customizations or saved session. The person's text goes by stdin
// alone — an argument is seen by every process of the machine.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  bareModel,
  harnessHome,
  loginDue,
  parsed,
  type PlanAdapter,
} from "./oracle-plan-adapter.ts";
import { PLAN_SYSTEM } from "./oracle-plan-prompt.ts";

const home = (): ReturnType<typeof harnessHome> => harnessHome("CLAUDE_CONFIG_DIR", ".claude");

/** The sign-in lying as a file; null — none there. */
function fileLogin(): { claudeAiOauth?: { expiresAt?: unknown } } | null {
  try {
    return JSON.parse(readFileSync(join(home().dir, ".credentials.json"), "utf8")) as object | null;
  } catch {
    return null;
  }
}

/**
 * Under the launch's empty HOME Claude finds a sign-in kept as a file only by the directory's name
 * (#15895). A named directory also changes the entry it looks up in the macOS keychain, so the usual
 * one is named only when the file is there.
 */
const homeEnv = (): Record<string, string> =>
  home().named || fileLogin() ? { CLAUDE_CONFIG_DIR: home().dir } : {};

/**
 * The named directory brings the person's settings along, and an address in them would take the text
 * past the connection `auth status` tells, --safe-mode or not (observed on 2.1.355). Both commands
 * read none of them, so what is asked about is what the text goes to.
 */
const NO_SETTINGS = ["--setting-sources", ""];

const argv = (id: string, effort: string | null): string[] => [
  ...NO_SETTINGS,
  "-p",
  "--output-format",
  "json",
  "--model",
  id,
  ...(effort ? ["--effort", effort] : []),
  "--tools",
  "",
  "--strict-mcp-config",
  "--safe-mode",
  "--no-session-persistence",
  "--permission-mode",
  "dontAsk",
  "--system-prompt",
  PLAN_SYSTEM,
];

export const claudePlan: PlanAdapter = {
  provider: (model) => (bareModel(model) ? "anthropic" : null),
  async route(provider, shell) {
    if (provider !== "anthropic") return null;
    const status = { file: "claude", argv: [...NO_SETTINGS, "auth", "status"], env: homeEnv() };
    const said = parsed(await shell.exec(status)) as {
      loggedIn?: unknown;
      authMethod?: unknown;
      apiProvider?: unknown;
    } | null;
    if (said?.loggedIn !== true) return null;
    const via = String(said.authMethod);
    const endpoint = said.apiProvider === "firstParty" ? "default" : String(said.apiProvider);
    const subscription = via === "claude.ai";
    // A sign-in in the keychain does not show its end: that launch is not held back.
    const login = subscription ? fileLogin()?.claudeAiOauth : null;
    const due = login ? loginDue(login.expiresAt) : null;
    return due ?? { provider, home: home().named, via, endpoint, subscription };
  },
  async ask(model, prompt, shell) {
    const name = bareModel(model);
    if (!name) return null;
    const out = await shell.exec({
      file: "claude",
      argv: argv(name.id, name.effort),
      input: prompt,
      env: homeEnv(),
    });
    const row = parsed(out) as Record<string, unknown> | null;
    const clean = row?.type === "result" && row.is_error === false;
    return clean && typeof row.result === "string" ? row.result : null;
  },
};
