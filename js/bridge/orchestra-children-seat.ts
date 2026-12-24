// The seat of a child thread ended by the bridge (graph @nks/nks-dev, #14778): taken off by the
// account's own key — its session is stopped, nobody would carry a stop order out.
import { revokeStanding } from "../shared/api/places.ts";
import { ORCHESTRA_SESSION_HEADER, ORCHESTRA_SESSION_ID } from "./orchestra-session.ts";

const TIMEOUT_MS = 10_000;

/** True — the seat is off the board, by this call or before it. */
export async function endSeat(
  base: string,
  token: string,
  realm: string,
  id: string,
): Promise<boolean> {
  try {
    const res = await revokeStanding(base, id, {
      headers: {
        authorization: `Bearer ${token}`,
        "x-nks-realm": realm,
        [ORCHESTRA_SESSION_HEADER]: ORCHESTRA_SESSION_ID,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok || res.status === 404 || res.status === 410;
  } catch {
    return false;
  }
}
