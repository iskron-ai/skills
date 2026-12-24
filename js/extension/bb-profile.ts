// The daemon persists run.bb before spawn. The thread id arrives after spawn, so on the
// first turn only the unique detached worktree may already be known (#14720, #13431).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Run } from "../bridge/orchestra-run-types.ts";
import { sameTreePath } from "../bridge/orchestra-tree-path.ts";
import { tool } from "../delivery/index.ts";
import { seamRunDir } from "../shared/seam-path.ts";
import { authDirFromEnv } from "../shared/standings.ts";

const expected = ["collab", "oracle", "stand"].map(tool);

export function checkBbTools(list: { name: string }[]): void {
  const names = list.map((t) => t.name);
  if (names.length !== expected.length || !expected.every((name) => names.includes(name)))
    throw new Error(`tools/list: ${names.join(", ")} ≠ ${expected.join(", ")}`);
}

export function bbProfile(cwd: string): Run["bb_capabilities"] {
  const thread = process.env.BB_THREAD_ID?.trim();
  if (!thread) return;
  const file = join(seamRunDir(authDirFromEnv()), "orchestra-runs.json");
  try {
    const { runs } = JSON.parse(readFileSync(file, "utf8")) as { runs: Record<string, Run> };
    const found = Object.values(runs).filter(
      (r) =>
        r.bb &&
        r.harness === "pi" &&
        ["preparing", "launched", "raised", "ambiguity", "dormant"].includes(r.state) &&
        (r.bb.thread ? r.bb.thread === thread : sameTreePath(r.worktree, cwd)),
    );
    if (found.length === 1 && found[0].bb_capabilities === "oracle,collab")
      return found[0].bb_capabilities;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return;
}
