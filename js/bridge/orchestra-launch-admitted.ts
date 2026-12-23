// Launch only after the call, checkout and its tree pass the admission gates.
import { type NarrowBriefMode, ORCHESTRA, SPAWN_LINE } from "../delivery/index.ts";
import { devOracleCapabilities } from "../shared/dev-oracle.ts";
import { words } from "../shared/lang.ts";
import { narrowBriefMode } from "../shared/mediator-lifecycle.ts";
import { launchExec } from "./exec-launch.ts";
import { launchBb } from "./orchestra-bb-proc.ts";
import { launchBridged } from "./orchestra-headless-run.ts";
import type { Launcher } from "./orchestra-launchers.ts";
import { launchArgv, orcaLaunch } from "./orchestra-orca.ts";
import { bindTerminal } from "./orchestra-orca-bind.ts";
import { orcaSeesTree } from "./orchestra-orca-seen.ts";
import { homeLine, homeOf } from "./orchestra-raise-gates.ts";
import { orcaLocal } from "./orchestra-reap-absent.ts";
import { type Run, writeRuns } from "./orchestra-runs.ts";
import { unlaunched } from "./orchestra-unlaunched.ts";

/** Orca's terminal can fail to submit a longer one-line prompt (#9966). */
export const BRIEF_MAX = 220;

export function launchPrompt(run: Run, own: Launcher, narrow?: NarrowBriefMode): string {
  const home = !!homeOf(own, run.realm, run.karta);
  const pair = { invite: run.invite, room: run.room, ...(home ? { karta: run.karta } : {}) };
  return (
    `${SPAWN_LINE} ${JSON.stringify(pair)} ` +
    words(ORCHESTRA).brief(run.realm, run.karta, run.room, run.invite, narrow)
  );
}

export async function launchAdmitted(
  authDir: string,
  runs: Record<string, Run>,
  key: string,
  own: Launcher,
  gone?: { gone: boolean },
  bbProject?: string,
): Promise<string> {
  const run = runs[key];
  const { exec, dsh, headless, bb } = own.harnesses[run.harness];
  const bridged = dsh ?? headless;
  const narrow = narrowBriefMode(devOracleCapabilities(run.worktree, authDir));
  const prompt = launchPrompt(run, own, narrow);
  if (!exec && !bridged && !bb && prompt.length > BRIEF_MAX) return "brief_too_long";
  if (bb) return launchBb(authDir, runs, key, own, bb, bbProject ?? "", narrow);
  if (bridged)
    return launchBridged(
      authDir,
      runs,
      key,
      bridged,
      homeLine(own, run) + words(ORCHESTRA).dshBrief(run.realm, run.karta, run.room, narrow),
    );
  if (exec) {
    let outcome: string;
    try {
      outcome = await launchExec(authDir, runs, key, own.host, exec, prompt, undefined, gone);
    } catch {
      outcome = "exec_preflight_or_prepare_failed";
      if (run.exec) {
        run.state = "ambiguity";
        writeRuns(authDir, runs);
      }
    }
    if (!run.exec) {
      run.state = "ambiguity";
      run.why = outcome;
      writeRuns(authDir, runs);
    }
    return outcome;
  }
  writeRuns(authDir, runs);
  const unseen = await orcaSeesTree(run.worktree);
  if (unseen || gone?.gone) {
    const why = gone?.gone ? "caller_gone_before_launch" : (unseen ?? "orca_tree_unseen");
    return unlaunched(authDir, runs, key, why, undefined, why !== "caller_gone_before_launch");
  }
  const local = orcaLocal();
  const got = await orcaLaunch(launchArgv(run.harness, run.worktree, run.model, prompt));
  if (got.handle) run.terminal = got.handle;
  if (got.handle && local) run.orca_local = true;
  if (got.runtime) run.runtime = got.runtime;
  if (got.prompt) run.prompt = got.prompt;
  if (got.receipt) run.receipt = got.receipt;
  run.state = got.outcome === "ok" ? "launched" : "ambiguity";
  if (got.outcome === "failed") {
    run.why = got.why;
  } else if (got.why) run.why = got.why;
  await bindTerminal(run, got.handle, got.runtime);
  if (!run.tree?.incarnation) run.state = "ambiguity";
  writeRuns(authDir, runs);
  if (run.state === "ambiguity") return run.why ?? "launch_unverified";
  return got.outcome === "failed"
    ? (got.why ?? "launch_failed")
    : `launched${got.why ? ` (${got.why})` : ""}`;
}
