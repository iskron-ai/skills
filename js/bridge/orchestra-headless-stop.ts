// The stop of a headless run's process (graph @nks/nks-dev, nodes #12904, #12906, #7522): its
// tree captured with birth times — the harness proven ours by the caller — and each captured pid
// signalled only while it is still the process captured (orchestra-proc-tree.ts). A tree not read
// is no tree to signal: nothing is sent and the reason stands. A signal sent is not a stop done:
// `terminated` stands only once every captured pid is gone, read again after the signal.
import { birthOf, captureTree, signalTree } from "./orchestra-proc-tree.ts";
import type { Run } from "./orchestra-runs.ts";

export async function stopTree(r: Run, why: string): Promise<void> {
  const d = r.dsh;
  if (!d) return;
  const tree = await captureTree(d.pid);
  if (!tree) {
    d.spared = "process_tree_unread";
    return;
  }
  // The root captured must be the process proven ours (#12752); gone — the exit decides.
  if (!tree.length || (d.born && tree[0].born !== d.born)) return;
  const got = await signalTree(tree, "SIGTERM");
  d.signalled = { why, at: new Date().toISOString(), tree };
  if (got.failed.length) d.signal_failed = got.failed.join(", ");
  else delete d.signal_failed;
  await confirmStop(r);
}

/** The signalled tree read again: every captured pid gone — the stop is done. True — done. */
export async function confirmStop(r: Run): Promise<boolean> {
  const d = r.dsh;
  if (!d?.signalled) return false;
  if (d.terminated) return true;
  for (const p of d.signalled.tree) if ((await birthOf(p.pid)) === p.born) return false;
  d.terminated = d.signalled.why;
  return true;
}
