// Reproducible caches may go before an ended tree's content is judged (graph @nks/nks-dev, #11189).
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { directory, type Git, git } from "./orchestra-tree-check.ts";
import type { RunTree } from "./orchestra-tree-types.ts";

export const REPRODUCIBLE_BUILD_DIRS = [
  "target",
  "node_modules",
  ".next",
  "dist",
  ".turbo",
  ".mastra",
  ".parcel-cache",
  ".vite",
] as const;

/** Only ignored, entirely untracked canonical directories at depth 1–2 are disposable. */
export async function evictReproducibleBuildCaches(
  tree: RunTree,
  current: () => boolean,
  execute: Git = git,
): Promise<void> {
  const names: ReadonlySet<string> = new Set(REPRODUCIBLE_BUILD_DIRS);
  const candidates: [string, string][] = [];
  let top: string[];
  try {
    top = readdirSync(tree.path);
  } catch {
    return;
  }
  for (const entry of top) {
    const abs = join(tree.path, entry);
    if (names.has(entry)) candidates.push([entry, abs]);
    else if (!entry.startsWith(".") && directory(abs)) {
      let children: string[];
      try {
        children = readdirSync(abs);
      } catch {
        continue;
      }
      for (const child of children)
        if (names.has(child)) candidates.push([`${entry}/${child}`, join(abs, child)]);
    }
  }
  for (const [rel, abs] of candidates) {
    if (!current()) return;
    if (!directory(abs)) continue;
    if ((await execute(tree.path, ["check-ignore", "-q", "--", rel])).code !== 0) continue;
    const tracked = await execute(tree.path, ["ls-files", "--", rel]);
    if (tracked.code !== 0 || tracked.out.trim() !== "") continue;
    const unignored = await execute(tree.path, [
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "--",
      rel,
    ]);
    if (unignored.code !== 0 || unignored.out.trim() !== "") continue;
    if (!current()) return;
    try {
      rmSync(abs, { recursive: true, force: true });
    } catch {
      /* treeContent judges whatever remains on disk */
    }
  }
}
