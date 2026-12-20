// How a sleeping dsh run is retired (graph @nks/nks-dev, nodes #5042, #5041, #10995 v15; case
// №6685, the owner's word of 20.12): as a live raised agent — the orchestrator counts no wakes and
// judges no "open share". The platform counts the seat's composition (cases, its own open lines,
// unanswered questions to it) on its own wakes of the seat and, after it stayed empty across them,
// writes "to stop" (cause idle_due) on the raised tape; then the orchestrator re-reads the tape
// and orders the seat to stop with composition_empty (orchestra-quench.ts). Besides that, only an
// explicit stop order on the seat or the agent's own leave ends the sleep; no window, no closed
// case, no answered ask does. Every word to the seat or its role wakes it.
import type { Run } from "./orchestra-runs.ts";

/** The runs retired by the platform's composition signal while they sleep: the bridge's own dsh. */
export const caseLed = (r: Run): boolean => r.harness === "dsh" && !!r.dsh;
