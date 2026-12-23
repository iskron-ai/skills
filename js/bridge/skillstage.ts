// Replacing one skill directory (#14570, @nks/nks-dev): the new tree is written whole beside
// the shared root and checked against the release's tree hash, then two renames put it in
// place. What stood there is judged once more after it was moved away, so an edit made at the
// last moment comes back untouched. A break leaves the stage; the next writer clears it.
import { randomBytes } from "node:crypto";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { treeOf } from "../shared/skilltree.ts";
import { type SkillManifest } from "./skillcatchup-manifest.ts";

const PREFIX = ".skill-stage-";
const stands = (path: string): boolean => !!lstatSync(path, { throwIfNoEntry: false });

/** Stages of writers that broke off: a skill moved away and not replaced returns to its place. */
export function clearStages(root: string): void {
  const base = dirname(root);
  if (!stands(base)) return;
  for (const stage of readdirSync(base).filter((n) => n.startsWith(PREFIX))) {
    const old = join(base, stage, "old");
    if (stands(old))
      for (const name of readdirSync(old))
        if (!stands(join(root, name))) renameSync(join(old, name), join(root, name));
    rmSync(join(base, stage), { recursive: true, force: true });
  }
}

export function newStage(root: string): string {
  const stage = join(dirname(root), PREFIX + randomBytes(6).toString("hex"));
  mkdirSync(stage, { recursive: true });
  return stage;
}

/** Write the release's files of a skill into the stage; the tree must be the release's. */
export function stageSkill(
  stage: string,
  name: string,
  manifest: SkillManifest,
  bytes: ReadonlyMap<string, Buffer>,
): string {
  const at = join(stage, "new");
  for (const path of filesOf(manifest, name)) {
    const body = bytes.get(path);
    if (!body) throw new Error(`file_missing: ${path}`);
    const file = join(at, ...path.split("/"));
    mkdirSync(dirname(file), { recursive: true });
    const mode = manifest.executable.includes(path) ? 0o755 : 0o644;
    writeFileSync(file, body, { mode, flush: true });
  }
  const dir = join(at, name);
  if (treeOf(dir) !== manifest.hashes[name]) throw new Error(`staged_tree_mismatch: ${name}`);
  return dir;
}

export const filesOf = (manifest: SkillManifest, name: string): string[] =>
  Object.keys(manifest.files).filter((p) => p.startsWith(`${name}/`));

/** A copy of a standing skill for a harness that cannot take a link. */
export function stageCopy(stage: string, from: string): string {
  const to = join(stage, `copy-${randomBytes(6).toString("hex")}`);
  cpSync(from, to, { recursive: true });
  return to;
}

/**
 * Put `fresh` (null — nothing: a removal) where `dest` stands. `ours` — the trees that may be
 * taken away; false — other bytes stood there, and they stand there still. `park` — where it is
 * moved meanwhile: only "old" is returned to the shared root after a break.
 */
export function swap(
  stage: string,
  dest: string,
  fresh: string | null,
  ours: (string | undefined)[],
  park: "old" | "copies" = "old",
): boolean {
  mkdirSync(join(stage, park), { recursive: true });
  const old = join(stage, park, dest.split(/[\\/]/).at(-1) ?? "");
  const had = stands(dest);
  if (had) {
    rmSync(old, { recursive: true, force: true });
    renameSync(dest, old);
    const tree = treeOf(old);
    if (!tree || !ours.includes(tree)) {
      renameSync(old, dest);
      return false;
    }
  }
  try {
    if (fresh) renameSync(fresh, dest);
  } catch (e) {
    if (had) renameSync(old, dest);
    throw e;
  }
  rmSync(old, { recursive: true, force: true });
  return true;
}
