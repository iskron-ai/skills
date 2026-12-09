// The orchestrator takes the call before launch (graph @nks/nks-dev, nodes #12742, #12746): a
// journal entry of the case answering the invite itself (in_reply_to — the invite's number),
// written by the machine's account under the orchestrator's identity, not by a seat; only then
// the agent is launched. An api that does not take it yet (404/405/422, an unknown kind, no
// answer) does not hold the launch: the refusal goes to the journal and the launch goes as before.
import { postCaseEntry } from "../shared/api/cases.ts";
import { ORCHESTRA_SESSION_HEADER, ORCHESTRA_SESSION_ID } from "./orchestra-session.ts";
import { log } from "./streams.ts";

const TIMEOUT_MS = 5000;
export const TAKEN = "taken";

/**
 * Take the call of `room` by its invite number before the launch; never throws. The key of
 * repeat names the launcher: the same machine's repeat is one take, another machine's is not.
 */
export type Take = (room: string, invite: number, launcher: string) => Promise<void>;

export function takeCall(base: string, token: string): Take {
  return async (room, invite, launcher) => {
    const at = `case ${room} invite ${invite}`;
    const key = `${TAKEN}-${launcher}-${room}-${invite}`;
    try {
      const res = await postCaseEntry(
        base,
        room,
        { kind: TAKEN, client_id: key, in_reply_to: invite },
        {
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            [ORCHESTRA_SESSION_HEADER]: ORCHESTRA_SESSION_ID,
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (res.ok) return log(`${at}: taken before the launch`);
      const text = (await res.text().catch(() => "")).slice(0, 160);
      log(`${at}: the take refused by the api (${res.status} ${text}) — launched as before`);
    } catch (e) {
      log(`${at}: the take did not reach the api (${(e as Error).message}) — launched as before`);
    }
  };
}
