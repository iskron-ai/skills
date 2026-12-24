// Whether a tree's commits past its base are already kept by a trunk (graph @nks/nks-dev, #11189):
// then removing the tree loses nothing. Read locally, never fetched; a Git refusal is "not kept".
import type { Git } from "./orchestra-tree-check.ts";
import type { RunTree } from "./orchestra-tree-types.ts";

const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
/** The trunk refs a tree's commits may already live in. */
const TRUNKS = ["refs/remotes/origin/main", "refs/heads/main"];

/** HEAD is an ancestor of a trunk — ancestry only. Patch equivalence is no proof: `git cherry`
 * does not see what a merge commit brings, and a squash merge stays kept, said, for the human
 * to decide (#11189). */
export async function savedInTrunk(
  tree: Pick<RunTree, "path">,
  head: string,
  execute: Git,
): Promise<boolean> {
  for (const trunk of TRUNKS) {
    const found = await execute(tree.path, ["rev-parse", "--verify", "-q", `${trunk}^{commit}`]);
    if (found.code !== 0 || !OID.test(found.out.trim())) continue;
    const kept = await execute(tree.path, ["merge-base", "--is-ancestor", head, trunk]);
    if (kept.code === 0) return true;
  }
  return false;
}

/** Whether a folder keeps nothing that only it has: no change uncommitted, HEAD in a trunk. A folder
 * git does not answer for is not known to be so. */
export async function savedAt(path: string, execute: Git): Promise<boolean> {
  const head = await execute(path, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const dirty = await execute(path, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (head.code !== 0 || dirty.code !== 0 || dirty.out.trim()) return false;
  return savedInTrunk({ path }, head.out.trim(), execute);
}
