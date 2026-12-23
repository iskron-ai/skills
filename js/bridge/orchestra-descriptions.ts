// The launcher descriptions within one tact (graph @nks/nks-dev, nodes #14681, #11351): the bridge
// reads the person's mind when the tact has a use for them, never by the clock. Read fresh, at most
// once per tact, whoever needs them first — a call, a launch to go again, a refusal to name, a
// slept run a word has woken; the registration rides on every such reading (orchestra-autoreg.ts).
import { ORCHESTRA } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { registerDefaults } from "./orchestra-autoreg.ts";
import { type Launchers, readLaunchers } from "./orchestra-launchers.ts";
import type { DefaultScope } from "./orchestra-pass.ts";
import { callTurn } from "./orchestra-raise.ts";
import { untold } from "./orchestra-refuse.ts";
import { waiting } from "./orchestra-relaunch-admit.ts";
import type { Run } from "./orchestra-runs.ts";

/** `said` — the tact's lines: what was registered and which descriptions are refused. */
export function descriptions(
  authDir: string,
  mcpUrl: string,
  token: string,
  said: string[],
): () => Promise<Launchers> {
  let reading: Promise<Launchers> | undefined;
  const read = async (): Promise<Launchers> => {
    const ls = await readLaunchers(mcpUrl, token);
    said.push(...(await registerDefaults(authDir, mcpUrl, token, ls)));
    for (const r of ls.refused)
      said.push(words(ORCHESTRA).leadDescription(r.what, r.code, r.nodes?.join(", ")));
    return ls;
  };
  return () => (reading ??= read());
}

/** Whether the queue or the rows ask for the descriptions before any slept run is looked at. */
export const wanted = (
  start: Record<string, unknown>[],
  runs: Record<string, Run>,
  scope: DefaultScope,
  led: readonly string[],
): boolean =>
  start.some((row) => callTurn(row, runs, scope) === "raise") ||
  Object.values(runs).some((r) => waiting(r) || untold(r, led) !== null);
