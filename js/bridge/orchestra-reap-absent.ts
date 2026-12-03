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

/** The local Orca's refusal of the handle as stale; any other answer or none is no proof.
 * Observed on 16-m3 (#11685): `terminal show --environment local` of a dead run's handle, an
 * invented one and a malformed one all exit 1 with error.code `terminal_handle_stale`, a live
 * one answers ok. The code also means "issued by another, paired server": the ask names the
 * local Orca itself, and none is made while the environment would point the CLI at a paired one
 * (#9966). Runtime ids differ across Orca restarts while terminals survive them, so stale from
 * the local Orca means gone, whatever runtime the row recorded (#11685). */
export const orcaTerminalAbsent: Absent = async (handle) => {
  const r = await run(
    ["terminal", "show", "--terminal", handle, "--environment", "local", "--json"],
    5_000,
  );
  return (
    typeof r.code === "number" && r.code !== 0 && answerCode(r.out) === "terminal_handle_stale"
  );
};

/** Variables by which the Orca CLI targets a paired server instead of the local one (#9966). */
const PAIRED = ["ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE"];
/** Orca asks one tact makes here; the rest wait for the next tact. */
export const ASKS_PER_TACT = 4;
/** The turn each row was last asked about in this daemon — the least recently asked go first,
 * so live rows asked every tact never starve the rows behind them. */
const asked = new Map<string, number>();
let turn = 0;

export async function endAbsent(
  runs: Record<string, Run>,
  gone?: { gone: boolean },
  absent: Absent = orcaTerminalAbsent,
  held: Held = noHeld,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const said: string[] = [];
  if (PAIRED.some((k) => env[k])) return said;
  const due = Object.entries(runs)
    .filter(([, r]) => STUCK.includes(r.state) && !r.dsh && !r.exec)
    .sort(([a], [b]) => (asked.get(a) ?? 0) - (asked.get(b) ?? 0));
  let asks = 0;
  for (const [key, r] of due) {
    const terminal = r.terminal;
    if (!terminal) continue;
    if (gone?.gone || asks >= ASKS_PER_TACT) break;
    // The daemon's own word first: a seat standing in the terminal, or not known, asks no Orca —
    // whatever the server said of the call's seat.
    if ((await held(terminal)) !== null) continue;
    asks++;
    asked.set(key, ++turn);
    if (!(await absent(terminal))) continue;
    r.state = "ended";
    r.why = TERMINAL_ABSENT;
    r.closed ??= TERMINAL_ABSENT;
    r.reaped ??= TERMINAL_ABSENT;
    const why = `${TERMINAL_ABSENT} (${r.seat_ended ? "seat_ended" : "seat_not_held"}), ended`;
    said.push(words(ORCHESTRA).leadRow(r.realm, r.room, r.invite, why));
  }
  return said;
}
