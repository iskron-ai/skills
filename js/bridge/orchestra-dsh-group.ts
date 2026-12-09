// Whether a dsh run's process still serves another live session (graph @nks/nks-dev, nodes
// #12817, #12719): one harness process may carry many sessions, so the stop of the run's seat
// puts the process out only when no bridge inside its group stands another seat. What is not
// read keeps the process — the session alone stopped. A headless harness leads no group (#12904):
// its run's processes are its tree, and a bridge inside the tree is what counts — by its pair,
// the holders read before and after the tree in agreement (orchestra-tree-holders.ts).
import { execFile } from "node:child_process";

import { isHeadless } from "./orchestra-headless.ts";
import { PROC_IO, type ProcIo } from "./orchestra-proc-state.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import type { Run } from "./orchestra-runs.ts";
import { treeHolders } from "./orchestra-tree-holders.ts";

/** The process group of a pid as ps tells it; null — no such process; undefined — not read. */
const groupOf = (pid: number): Promise<number | null | undefined> =>
  new Promise((done) =>
    execFile(
      "ps",
      ["-o", "pgid=", "-p", String(pid)],
      { windowsHide: true, timeout: 5_000 },
      (e, out) => {
        const n = Number(String(out).trim());
        if (e) return done(e.code === 1 && !String(out).trim() ? null : undefined);
        done(Number.isInteger(n) && n > 0 ? n : undefined);
      },
    ),
  );

/** Why the run's process group must not be put out: a live session of this daemon whose bridge
 * lies in the group stands a seat other than the run's (a seat of unknown id counts as
 * another), or that was not read; null — the process serves no other session. */
export async function servesOther(
  r: Run,
  holders: () => SeatHolder[],
  group: (pid: number) => Promise<number | null | undefined> = groupOf,
  io: ProcIo = PROC_IO,
): Promise<string | null> {
  if (!r.dsh) return null;
  const own = new Set([r.standing_id, ...(r.dormant?.seats ?? [])].filter((s) => !!s));
  const ownOnly = (h: SeatHolder): boolean => !!h.ids && h.ids.every((id) => !!id && own.has(id));
  if (isHeadless(r.harness)) {
    // The run's tree by its very process and the holders in it by their pairs, read before and
    // after the tree in agreement (R1); a reading that failed or disagreed keeps the process (R2).
    const born = r.dsh.born;
    if (!born) return "process_birth_unrecorded";
    const th = await treeHolders({ pid: r.dsh.pid, born }, holders, io);
    if ("unknown" in th) return th.unknown;
    if (!("tree" in th)) return "process_changed";
    const other = th.held.find((h) => !ownOnly(h));
    return other ? `serves_other_session ${other.pid}` : null;
  }
  let list: SeatHolder[];
  try {
    list = holders();
  } catch {
    return "seat_holders_unread";
  }
  for (const h of list) {
    if (ownOnly(h)) continue;
    const g = await group(h.pid);
    if (g === undefined) return `process_group_unread ${h.pid}`;
    if (g === r.dsh.pid) return `serves_other_session ${h.pid}`;
  }
  return null;
}
