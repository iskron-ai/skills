// The seat a headless run's own process registered (graph @nks/nks-dev, node #12904): the tape's
// pair spawned_for names a seat, but another seat may register with the same pair — so a claimed
// seat becomes the run's only when a live session of this daemon whose bridge lies in the run's
// own proven process tree holds it. Then it is the row's `standing_id`, with the composition the
// tape gave it; a claim never so held gets no stop order and is no seat of the run.
import { processState } from "./orchestra-dsh-proc.ts";
import { isHeadless } from "./orchestra-headless.ts";
import { treeOf } from "./orchestra-proc-tree.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import type { Run } from "./orchestra-runs.ts";

const OPEN = new Set<Run["state"]>(["launched", "no_seat", "refused", "raised", "stopping"]);

/** Bind each headless run's claimed seat held by a bridge of its own tree. True — a row moved. */
export async function bindOwnSeats(
  runs: Record<string, Run>,
  holders?: () => SeatHolder[],
): Promise<boolean> {
  let moved = false;
  for (const r of Object.values(runs)) {
    const claims = r.seat_claims;
    if (!claims || !r.dsh || !isHeadless(r.harness) || !OPEN.has(r.state) || !holders) continue;
    // Only a process proven ours and alive (#12752): a pid of another is never read as ours, and
    // a ps that did not answer proves nothing — the next pass reads again.
    if ((await processState(r)) !== "alive") continue;
    let list: SeatHolder[];
    try {
      list = holders();
    } catch {
      continue;
    }
    const tree = await treeOf(r.dsh.pid);
    if (!tree) continue;
    const held = list.find(
      (h) => tree.includes(h.pid) && h.ids?.some((id) => !!id && !!claims[id]),
    );
    const seat = held?.ids?.find((id) => !!id && !!claims[id]);
    if (!held || !seat) continue;
    const { n, rooms, sat, idle_due } = claims[seat];
    r.standing_id = seat;
    Object.assign(r, { n, rooms, ...(sat ? { sat } : {}) });
    if (idle_due) r.idle_due = true;
    else delete r.idle_due;
    delete r.seat_claims;
    if (r.state !== "raised" && r.state !== "stopping") r.state = "raised";
    moved = true;
  }
  return moved;
}
