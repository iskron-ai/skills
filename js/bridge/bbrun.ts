// What the harness's environment says of the run behind this session (case №6388). bb raises
// `opencode acp` once per thread with BB_THREAD_ID; its model-catalogue refresh raises a short
// `opencode acp` without it (bb's daemon strips the variable) that makes no turn and is killed
// in seconds. The thread id is today's carrier of the harness session behind the process, not a
// contract: the target carrier is the daemon's binding (graph @nks/nks-dev, #6552).
import { envOf } from "../shared/scope.ts";

export const BB_THREAD_ENV = "BB_THREAD_ID";
export const ACP_CLIENT_ENV = "OPENCODE_CLIENT";

/** The bb thread the session runs for; null — not under bb. */
export const bbThread = (): string | null => envOf(BB_THREAD_ENV)?.trim() || null;

/**
 * An ACP run of OpenCode with no bb thread — bb's catalogue probe: it takes no seat (no return
 * from disk, no stand, no raw take), so it evicts none, and its death ends none.
 */
export const seatless = (): boolean => envOf(ACP_CLIENT_ENV)?.trim() === "acp" && !bbThread();
