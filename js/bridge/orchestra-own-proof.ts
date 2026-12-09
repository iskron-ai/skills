// Whether the process a run names is the run's own (graph @nks/nks-dev, nodes #10777, #12752,
// #12904): a child this daemon started, or a pid born when the launch recorded it whose command
// line carries what is unique to the run — dsh's model overlay, a headless launch's mark as the
// whole token after its marker flag. A ps that did not answer proves neither way: it is told
// apart from a pid that is gone, so no stop is taken for done on a failed reading.
import { execFile } from "node:child_process";

import { HEADLESS, isHeadless } from "./orchestra-headless.ts";
import { readBirth } from "./orchestra-proc-tree.ts";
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

/** "ours" — proven ours and alive; "not" — gone, or another process; unread — ps did not tell. */
export type Own = "ours" | "not" | { unread: string };

export async function ownState(r: Run): Promise<Own> {
  const d = r.dsh;
  if (!d || exits.has(d.pid)) return "not";
  // A row that carries the birth time: a pid born at another time is another process (#12752).
  if (d.born) {
    const b = await readBirth(d.pid);
    if ("unread" in b) return b;
    if (!("born" in b) || b.born !== d.born) return "not";
  }
  if (children.has(d.pid)) return "ours";
  const mark = isHeadless(r.harness) ? d.mark : d.model;
  if (!mark) return "not";
  const c = await readCommand(d.pid);
  if ("unread" in c) return c;
  if (!("command" in c)) return "not";
  if (!isHeadless(r.harness)) return c.command.includes(mark) ? "ours" : "not";
  const tokens = c.command.trim().split(/\s+/);
  const flag = HEADLESS[r.harness].markFlag;
  return tokens.some((t, i) => t === flag && tokens[i + 1] === mark) ? "ours" : "not";
}
