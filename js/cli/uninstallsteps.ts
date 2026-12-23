// The steps of `uninstall` (#14570, @nks/nks-dev): one thing taken away at a time, under the home
// writer's lock, and told; bytes the person changed stay.
import { lstatSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { errorMessage } from "../bridge/errors.ts";
import { asWriter, record } from "../bridge/homewriter.ts";
import { removeSkills } from "../bridge/skilllay.ts";
import { homeBridgePath } from "../shared/home.ts";
import { type PathEdit } from "../shared/homeledger.ts";
import { skillLedgerPath } from "../shared/skillledger.ts";
import { iw, type Reporter } from "./installsay.ts";
import { dropBlock } from "./shellpath.ts";
import { dropDir, powershell, readUserPath, type RunScript, writeUserPath } from "./winpath.ts";

export type Outcome = "removed" | "edited" | "absent";

/** Takes one thing away and tells of it; false — it could not. */
export async function take(
  say: Reporter,
  part: string,
  path: string,
  how: () => Outcome,
): Promise<boolean> {
  try {
    const got = await asWriter(how);
    if (got === "absent") return true;
    say.event("step", `${part}.${got}`, { path });
    say.words(got === "removed" ? iw().removed(path) : iw().edited(path));
    return true;
  } catch (e) {
    say.event("step", `${part}.failed`, { path, needs: "person" });
    say.words(iw().notRemoved(path, errorMessage(e)));
    return false;
  }
}

export function dropPathEdit(edit: PathEdit, run: RunScript = powershell): Outcome {
  let got: Outcome = "absent";
  if (edit.kind === "shell") got = dropBlock(edit, (file) => rmSync(file));
  else {
    const now = readUserPath(run);
    const next = now && dropDir(now, edit.dir);
    if (now && next !== now) {
      writeUserPath(now, next?.value || !edit.made ? next : null, run);
      got = "removed";
    }
  }
  const key = JSON.stringify(edit);
  record((l) => void (l.path = l.path.filter((e) => JSON.stringify(e) !== key)));
  return got;
}

export async function takeSkills(say: Reporter): Promise<boolean> {
  try {
    const { root, removed, edited } = await removeSkills();
    if (removed.length) {
      say.event("step", "skills.removed", { path: root });
      say.words(iw().removed(`${root} — ${removed.join(", ")}`));
    }
    for (const name of edited) {
      say.event("step", "skills.edited", { path: join(root, name) });
      say.words(iw().edited(join(root, name)));
    }
    return true;
  } catch (e) {
    say.event("step", "skills.failed", { path: skillLedgerPath(), needs: "person" });
    say.words(iw().notRemoved(skillLedgerPath(), errorMessage(e)));
    return false;
  }
}

/** The sign-in and the state: everything of the home but a bridge file that is the person's. */
export function purgeHome(): Outcome {
  const bridge = homeBridgePath();
  const home = dirname(bridge);
  const kept = lstatSync(bridge, { throwIfNoEntry: false }) ? bridge : null;
  for (const name of readdirSync(home))
    if (join(home, name) !== kept) rmSync(join(home, name), { recursive: true, force: true });
  if (!kept) rmdirSync(home);
  return "removed";
}

/** Directories nothing is left in; `levels` — how many up. */
export function emptyDirs(dir: string, levels: number): void {
  try {
    for (let at = dir; levels > 0; levels--, at = dirname(at)) rmdirSync(at);
  } catch {
    /* something of the person's is there, or nothing was */
  }
}
