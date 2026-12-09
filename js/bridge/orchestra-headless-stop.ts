// The stop of a headless run's process (graph @nks/nks-dev, nodes #12904, #12906, #7522): its
// tree captured with birth times — the harness proven ours by the caller — and each captured pid
// signalled only while it is still the process captured (orchestra-proc-tree.ts). A tree not read
// is no tree to signal: nothing is sent and the reason stands. A signal sent is not a stop done:
// `terminated` stands only once every captured pid is gone, read again after the signal. What
// survives SIGTERM past the grace — Codex's and agy's tool commands are left as orphans by their
// harness (#12906) — gets SIGKILL, with whatever it started since: no orphan stays.
import { envName } from "../delivery/index.ts";
import {
  type Birth,
  captureTree,
  type Proc,
  readBirth,
  signalTree,
} from "./orchestra-proc-tree.ts";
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

/** What the stop reads and does — given apart for the probes of exact readings. */
export interface StopIo {
  birth: (pid: number) => Promise<Birth>;
  capture: (root: number) => Promise<Proc[] | null>;
  kill: (pid: number, signal: NodeJS.Signals) => void;
}
const IO: StopIo = {
  birth: readBirth,
  capture: (root) => captureTree(root),
  kill: (pid, s) => process.kill(pid, s),
};

/** One captured process: pid and birth together — never the pid alone (#12752). */
const same = (a: Proc, b: Proc): boolean => a.pid === b.pid && a.born === b.born;

/** The signalled tree read again: every captured process gone — no process on its pid with its
 * birth (another birth there means the captured one is gone) — the stop is done. True — done.
 * Past the grace, the survivors and their present descendants get SIGKILL once. */
export async function confirmStop(r: Run, now = Date.now(), io: StopIo = IO): Promise<boolean> {
  const d = r.dsh;
  if (!d?.signalled) return false;
  if (d.terminated) return true;
  const alive: Proc[] = [];
  for (const p of d.signalled.tree) {
    const b = await io.birth(p.pid);
    // A ps that did not answer is no "gone": the stop is not done, the next reading decides.
    if ("unread" in b) {
      d.confirm_unread = `${p.pid} ${b.unread}`;
      return false;
    }
    if ("born" in b && b.born === p.born) alive.push(p);
  }
  delete d.confirm_unread;
  if (!alive.length) {
    d.terminated = d.signalled.why;
    return true;
  }
  if (!d.forced && now - Date.parse(d.signalled.at) >= FORCE_MS) await escalate(d, alive, now, io);
  return false;
}

/** SIGKILL to the survivors and what each started since: each survivor's subtree snapshotted
 * again, and taken only when its root reads born as captured — a pid that changed owner is
 * another process, nothing of it is signalled (recorded in `forced.skipped`). */
async function escalate(
  d: NonNullable<Run["dsh"]>,
  alive: Proc[],
  now: number,
  io: StopIo,
): Promise<void> {
  const kill: Proc[] = [];
  const skipped: number[] = [];
  for (const p of alive) {
    const sub = await io.capture(p.pid);
    if (!sub?.length || sub[0].born !== p.born) {
      skipped.push(p.pid);
      continue;
    }
    for (const q of sub) if (!kill.some((k) => same(k, q))) kill.push(q);
  }
  // What escalation found joins the set whose end confirms the stop — by pid and birth: a new
  // process on a reused pid is another member, tracked by its own birth.
  const signalled = d.signalled;
  if (signalled)
    for (const q of kill) if (!signalled.tree.some((t) => same(t, q))) signalled.tree.push(q);
  const got = await signalTree(kill, "SIGKILL", io);
  d.forced = {
    at: new Date(now).toISOString(),
    pids: got.sent,
    ...(skipped.length ? { skipped } : {}),
  };
  if (got.failed.length) d.signal_failed = got.failed.join(", ");
}
