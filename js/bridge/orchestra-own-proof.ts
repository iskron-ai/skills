// Whether the process a run names is the run's own (graph @nks/nks-dev, nodes #10777, #12752,
// #12904), read through the one result of orchestra-proc-state.ts: a child this daemon started
// (its birth recorded on the row the first time it reads), or the pair (pid, birth) the launch
// recorded whose command line carries what is unique to the run — dsh's model overlay, a headless
// launch's mark as the whole token after its marker flag. A headless row without its birth has
// no pair to prove: unknown, never acted on. A ps that did not answer is unknown, never gone.
import { execFile } from "node:child_process";

import { HEADLESS, isHeadless } from "./orchestra-headless.ts";
import { PROC_IO, type ProcIo, type ProcState, stateOf } from "./orchestra-proc-state.ts";
import type { Run } from "./orchestra-runs.ts";

/** Exits this process saw, by pid: a restarted daemon finds the pid gone instead. */
export const exits = new Map<number, string>();
/** Children this process started and has not yet seen exit. */
export const children = new Set<number>();

type Command = { command: string } | { gone: true } | { unread: string };

const readCommand = (pid: number): Promise<Command> =>
  new Promise((done) =>
    execFile(
      "ps",
      ["-o", "command=", "-p", String(pid)],
      { windowsHide: true, timeout: 5_000 },
      (e, out) => {
        const text = String(out ?? "");
        if (!e) return done(text.trim() ? { command: text } : { gone: true });
        if (e.code === 1 && !text.trim()) return done({ gone: true });
        done({
          unread: e.killed || e.signal ? "ps_timeout" : `ps_exit_${String(e.code ?? "unknown")}`,
        });
      },
    ),
  );

/** The run's own process now: alive (its pair), gone (exited, or the pid is another's), or
 * unknown with the reason. */
export async function runProcess(r: Run, io: ProcIo = PROC_IO): Promise<ProcState> {
  const d = r.dsh;
  if (!d || exits.has(d.pid)) return { gone: true };
  const harness = r.harness;
  const flag = isHeadless(harness) ? HEADLESS[harness].markFlag : null;
  if (children.has(d.pid)) {
    // Our own child, not yet reaped: its pid names no one else. The birth joins the row once read;
    // until then a headless run has no pair to act by (R2) — dsh keeps its reading: alive.
    if (!d.born) {
      const b = await io.birth(d.pid);
      if ("born" in b) d.born = b.born;
      else if (flag) return { unknown: "unread" in b ? b.unread : "birth_unread" };
    }
    return { alive: { pid: d.pid, born: d.born ?? "" } };
  }
  if (flag && !d.born) return { unknown: "birth_unrecorded" };
  if (d.born) {
    const now = await stateOf({ pid: d.pid, born: d.born }, io);
    if (!("alive" in now)) return now;
  }
  const mark = flag ? d.mark : d.model;
  if (!mark) return { gone: true };
  const c = await readCommand(d.pid);
  if ("unread" in c) return { unknown: c.unread };
  if (!("command" in c)) return { gone: true };
  const tokens = c.command.trim().split(/\s+/);
  const ours = flag
    ? tokens.some((t, i) => t === flag && tokens[i + 1] === mark)
    : c.command.includes(mark);
  return ours ? { alive: { pid: d.pid, born: d.born ?? "" } } : { gone: true };
}
