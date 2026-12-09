// The stop of a headless run's process (graph @nks/nks-dev, nodes #12904, #12906, #7522): its
// tree captured with birth times — the harness proven ours by the caller — and each captured pid
// signalled only while it is still the process captured (orchestra-proc-tree.ts).
import { birthOf, captureTree, signalTree } from "./orchestra-proc-tree.ts";
import type { Run } from "./orchestra-runs.ts";

export async function stopTree(r: Run, why: string): Promise<void> {
  const d = r.dsh;
  if (!d) return;
  const born = (await birthOf(d.pid)) ?? "";
  const tree = (await captureTree(d.pid)) ?? [{ pid: d.pid, born }];
  // The root captured must be the process proven ours (#12752).
  if (!tree.length || (d.born && tree[0].born !== d.born)) return;
  const got = await signalTree(tree, "SIGTERM");
  if (got.sent.includes(d.pid)) d.terminated = why;
}
