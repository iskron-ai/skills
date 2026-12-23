// A bb launch that failed after its call was taken (graph @nks/nks-dev, #13826): the queue no
// longer hands the call out, so the row itself is what a later tact launches again. A failed
// `bb thread spawn` may still have made its thread (a lost answer): bb's own list is asked for the
// launch's tree or title first — a thread found is adopted, an unread list launches nothing. After
// LAUNCH_TRIES failures, or near the api's own return of an unseated take as a new call (10 min,
// #12746), the row is refused: its tree goes, its slot is free, the case is told (refuseTaken).
// Only a lost answer whose list never reads stays in ambiguity, as a spawn timeout does.
import { ORCHESTRA } from "../delivery/index.ts";
import { devOracleCapabilities } from "../shared/dev-oracle.ts";
import { words } from "../shared/lang.ts";
import { narrowBriefMode } from "../shared/mediator-lifecycle.ts";
import { bbProjects, bbReady, bbRun } from "./orchestra-bb.ts";
import { bbTitle, LAUNCH_TRIES, launchBb, unlaunchedBb } from "./orchestra-bb-proc.ts";
import type { Launchers } from "./orchestra-launcher-types.ts";
import { type Run, writeRuns } from "./orchestra-runs.ts";
import type { Take } from "./orchestra-take.ts";
import { readyTree } from "./orchestra-tree-check.ts";
import { removeUnlaunched } from "./orchestra-tree-drop.ts";
import { sameTreePath } from "./orchestra-tree-path.ts";

/** No launch past this from the take: the api hands an unseated take out anew after 10 min. */
const TAKE_MS = 8 * 60_000;

/** A row whose launch definitely stands still: `bb` is written before every spawn. */
const waiting = (r: Run): boolean => r.state === "preparing" && !!r.relaunch && !r.bb;

/** The launch's thread by its own tree or title: its id, null — none, or an unread list's code. */
async function madeThread(bin: string, r: Run): Promise<{ id: string | null } | { code: string }> {
  const res = await bbRun(
    bin,
    ["thread", "list", "--include-hidden", "--include-archived", "--json"],
    undefined,
    10_000,
  );
  try {
    const list = res.code === 0 ? (JSON.parse(res.out) as unknown) : null;
    if (!Array.isArray(list)) return { code: "bb_threads_unreadable" };
    const found = (list as { id?: unknown; title?: unknown; environmentPath?: unknown }[]).find(
      (t) =>
        t.title === bbTitle(r) ||
        (typeof t.environmentPath === "string" && sameTreePath(t.environmentPath, r.worktree)),
    );
    return { id: typeof found?.id === "string" ? found.id : null };
  } catch {
    return { code: "bb_threads_unreadable" };
  }
}

async function refuseRun(
  authDir: string,
  runs: Record<string, Run>,
  key: string,
  why: string,
): Promise<string> {
  const r = runs[key];
  r.state = "refused";
  r.why = why;
  writeRuns(authDir, runs);
  const kept = await removeUnlaunched(authDir, runs, key);
  if (r.tree) {
    r.tree.state = kept ? "retained" : "removed";
    if (kept) r.tree.why = kept;
  }
  writeRuns(authDir, runs);
  return kept ? `${why}, ${kept}` : why;
}

async function relaunch(
  authDir: string,
  runs: Record<string, Run>,
  key: string,
  ls: Launchers,
  take: Take,
): Promise<string> {
  const r = runs[key];
  const past = r.relaunch ?? { fails: 0, project: "", taken: r.at };
  const own = ls.own.get(r.launcher);
  const spec = own?.harnesses[r.harness]?.bb;
  const over = past.fails >= LAUNCH_TRIES || Date.now() - Date.parse(past.taken) > TAKE_MS;
  const last = r.why ?? "bb_spawn_failed";
  const failed = (code: string): Promise<string> | string => {
    if (!over) return unlaunchedBb(authDir, runs, key, code);
    if (!past.unsure) return refuseRun(authDir, runs, key, last);
    r.state = "ambiguity";
    writeRuns(authDir, runs);
    return `${last}, bb_threads_unreadable`;
  };
  if (!own || !spec) return failed(own ? "harness_not_offered" : "launcher_unknown");
  const br = await bbReady(spec);
  if ("code" in br) return failed(br.code);
  const made = await madeThread(br.bin, r);
  if ("code" in made) return failed(made.code);
  if (made.id) {
    const at = new Date().toISOString();
    r.bb = {
      provider: spec.provider,
      project: past.project,
      ...(spec.bin ? { bin: spec.bin } : {}),
      thread: made.id,
      dispatched_at: at,
    };
    r.at = at;
    r.state = "launched";
    delete r.why;
    delete r.relaunch;
    writeRuns(authDir, runs);
    return "launched (bb_thread_found)";
  }
  delete past.unsure; // bb's own list says there is no thread
  writeRuns(authDir, runs);
  if (over) return refuseRun(authDir, runs, key, last);
  const projects = await bbProjects(br.bin);
  if (typeof projects === "string") return failed(projects);
  const source = r.tree?.source ?? "";
  const project = projects.projectOf(source, r.repository);
  if (!project) return failed("bb_project_missing");
  if (!(await readyTree(authDir, key, r, source)))
    return refuseRun(authDir, runs, key, "tree_identity_unverified");
  // Taken again by the same account it is the same take; a call closed, withdrawn or joined since
  // is refused here, and nothing is launched for it.
  const notOurs = await take(r.realm, r.room, r.invite);
  if (notOurs) return refuseRun(authDir, runs, key, notOurs);
  r.at = new Date().toISOString();
  const narrow = narrowBriefMode(devOracleCapabilities(r.worktree, authDir));
  return launchBb(authDir, runs, key, own, spec, project, narrow);
}

/** The tact's turn of the launches that failed after their take, before any new call. */
export async function relaunchBb(
  authDir: string,
  runs: Record<string, Run>,
  ls: Launchers,
  take: Take,
  led: readonly string[],
  gone?: { gone: boolean },
): Promise<string[]> {
  const said: string[] = [];
  for (const [key, r] of Object.entries(runs)) {
    if (!waiting(r) || !led.includes(r.realm)) continue;
    if (gone?.gone) break;
    const what = await relaunch(authDir, runs, key, ls, take);
    said.push(words(ORCHESTRA).leadRow(r.realm, r.room, r.invite, what));
  }
  return said;
}
