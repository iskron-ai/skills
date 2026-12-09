// The seat a headless run's own process registered (graph @nks/nks-dev, node #12904): the tape's
// pair spawned_for names a seat, but another seat may register with the same pair — so a claimed
// seat becomes the run's only when a live session of this daemon whose bridge lies in the run's
// own proven process tree holds it. Then it is the row's `standing_id`, with the composition the
// tape gave it; a claim never so held gets no stop order and is no seat of the run. The process
// and its tree are read as pairs (orchestra-proc-state.ts): the tree is taken only when its root
// is the run's very process, and a reading that is unknown binds nothing — the reason stands, the
// next pass reads again.
import { isHeadless } from "./orchestra-headless.ts";
import { runProcess } from "./orchestra-own-proof.ts";
import { PROC_IO, type ProcIo, subtreeOf } from "./orchestra-proc-state.ts";
import type { SeatHolder } from "./orchestra-reap-held.ts";
import type { Run } from "./orchestra-runs.ts";

const OPEN = new Set<Run["state"]>(["launched", "no_seat", "refused", "raised", "stopping"]);

/** Bind each headless run's claimed seat held by a bridge of its own tree. True — a row moved. */
export async function bindOwnSeats(
  runs: Record<string, Run>,
  holders?: () => SeatHolder[],
  io: ProcIo = PROC_IO,
): Promise<boolean> {
  let moved = false;
  for (const r of Object.values(runs)) {
    const claims = r.seat_claims;
    const d = r.dsh;
    if (!claims || !d || !isHeadless(r.harness) || !OPEN.has(r.state) || !holders) continue;
    const unknown = (why: string): void => {
      d.bind_unknown = why;
      moved = true;
    };
    const now = await runProcess(r, io);
    if ("unknown" in now) {
      unknown(`process_unknown ${now.unknown}`);
      continue;
    }
    if (!("alive" in now)) continue;
    let list: SeatHolder[];
    try {
      list = holders();
    } catch {
      unknown("seat_holders_unread");
      continue;
    }
    const sub = await subtreeOf(now.alive, io);
    if ("unknown" in sub) unknown(sub.unknown);
    if (!("tree" in sub)) continue;
    const pids = sub.tree.map((p) => p.pid);
    const held = list.find(
      (h) => pids.includes(h.pid) && h.ids?.some((id) => !!id && !!claims[id]),
    );
    const seat = held?.ids?.find((id) => !!id && !!claims[id]);
    if (!held || !seat) continue;
    const { n, rooms, sat, idle_due } = claims[seat];
    r.standing_id = seat;
    Object.assign(r, { n, rooms, ...(sat ? { sat } : {}) });
    if (idle_due) r.idle_due = true;
    else delete r.idle_due;
    delete r.seat_claims;
    delete d.bind_unknown;
    if (r.state !== "raised" && r.state !== "stopping") r.state = "raised";
    moved = true;
  }
  return moved;
}
