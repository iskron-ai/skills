// The stop of a headless run's process (graph @nks/nks-dev, nodes #12904, #12906, #7522): its
// tree captured with birth times — the harness proven ours by the caller — and each captured pid
// signalled only while it is still the process captured (orchestra-proc-tree.ts). A tree not read
// is no tree to signal: nothing is sent and the reason stands. A signal sent is not a stop done:
// `terminated` stands only once every captured pid is gone, read again after the signal. What
// survives SIGTERM past the grace — Codex's and agy's tool commands are left as orphans by their
// harness (#12906) — gets SIGKILL, with whatever it started since: no orphan stays.
import { envName } from "../delivery/index.ts";
import { birthOf, captureTree, type Proc, signalTree } from "./orchestra-proc-tree.ts";
import type { Run } from "./orchestra-runs.ts";

/** The grace between SIGTERM and SIGKILL of a run's tree (#7522). */
export const FORCE_MS = Number(process.env[envName("ORDER_FORCE_MS")]) || 10_000;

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

/** The signalled tree read again: every captured pid gone — the stop is done. True — done.
 * Past the grace, the survivors and their present descendants get SIGKILL once. */
export async function confirmStop(r: Run, now = Date.now()): Promise<boolean> {
  const d = r.dsh;
  if (!d?.signalled) return false;
  if (d.terminated) return true;
  const alive: Proc[] = [];
  for (const p of d.signalled.tree) if ((await birthOf(p.pid)) === p.born) alive.push(p);
  if (!alive.length) {
    d.terminated = d.signalled.why;
    return true;
  }
  if (!d.forced && now - Date.parse(d.signalled.at) >= FORCE_MS) {
    const kill = [...alive];
    for (const p of alive)
      for (const q of (await captureTree(p.pid)) ?? [])
        if (!kill.some((k) => k.pid === q.pid)) kill.push(q);
    const got = await signalTree(kill, "SIGKILL");
    d.forced = { at: new Date(now).toISOString(), pids: got.sent };
    if (got.failed.length) d.signal_failed = got.failed.join(", ");
  }
  return false;
}
