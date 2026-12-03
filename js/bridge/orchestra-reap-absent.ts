// A live row of an Orca launch whose terminal Orca no longer knows (graph @nks/nks-dev, #11685,
// #7513): the client went with the terminal and no seat stands in it on this daemon — the tact
// ends the row, said, and it no longer holds its launcher's limit. Only Orca's own refusal of
// `terminal show` naming the handle unknown (the read the close path already makes) proves the
// absence; an Orca that does not answer proves nothing and the row stays. No client exit is
// claimed: the tree keeps its own proofs. A native exec run is never ended here: its session
// lives on the shared server, not in the terminal, and only the halt path ends it (#9256).
import { ORCHESTRA } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { run } from "./orchestra-orca.ts";
import { answerCode } from "./orchestra-orca-answer.ts";
import { type Held, noHeld } from "./orchestra-reap-held.ts";
import type { Run, RunState } from "./orchestra-runs.ts";

export const TERMINAL_ABSENT = "terminal_absent";
/** The live states a launch that once had a terminal may be stuck in; a launched row within its
 * window is expireLaunches', a preparing one has no terminal yet. */
const STUCK: readonly RunState[] = ["ambiguity", "raised", "stopping"];

/** Whether Orca said it has no such terminal. */
export type Absent = (handle: string) => Promise<boolean>;

/** Orca's refusal of the handle as unknown; any other answer or none is no proof. Observed on
 * 16-m3 (#11685): a dead run's handle, an invented one and a malformed one all exit 1 with
 * error.code `terminal_handle_stale` from the local runtime, a live one answers ok. The code also
 * means "issued by another, paired server" — the orchestrator asks the local Orca only (no
 * --environment), and runtime ids differ across Orca restarts while terminals survive them, so
 * stale from the local CLI means gone, whatever runtime the row recorded (#11685). A not-found
 * code is kept as the same word. */
const ABSENT = /^terminal_handle_stale$|_not_found$/;
export const orcaTerminalAbsent: Absent = async (handle) => {
  const r = await run(["terminal", "show", "--terminal", handle, "--json"], 5_000);
  return typeof r.code === "number" && r.code !== 0 && ABSENT.test(answerCode(r.out) ?? "");
};

export async function endAbsent(
  runs: Record<string, Run>,
  gone?: { gone: boolean },
  absent: Absent = orcaTerminalAbsent,
  held: Held = noHeld,
): Promise<string[]> {
  const said: string[] = [];
  for (const r of Object.values(runs)) {
    if (!STUCK.includes(r.state) || r.dsh || r.exec || !r.terminal) continue;
    if (gone?.gone) break;
    // The daemon's own word first: a seat standing in the terminal, or not known, asks no Orca —
    // whatever the server said of the call's seat.
    if ((await held(r.terminal)) !== null) continue;
    if (!(await absent(r.terminal))) continue;
    r.state = "ended";
    r.why = TERMINAL_ABSENT;
    r.closed ??= TERMINAL_ABSENT;
    r.reaped ??= TERMINAL_ABSENT;
    const why = `${TERMINAL_ABSENT} (${r.seat_ended ? "seat_ended" : "seat_not_held"}), ended`;
    said.push(words(ORCHESTRA).leadRow(r.realm, r.room, r.invite, why));
  }
  return said;
}
