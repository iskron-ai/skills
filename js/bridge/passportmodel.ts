// The seat's model follows the harness (graph @nks/feedback, node #334): the model is fixed by the
// stand call, while the harness's usage tick names the session's model as it is now. A changed
// one goes to the seat by PATCH /standings/{id} {"model": …} — the call modelclear.ts makes with
// null (api 0.123.0) — not by register: under the dispatcher the numbers ride the tact and
// register is not replayed for them. Accepted — the next registers name it too.
import { apiBase } from "../shared/channel.ts";
import { namedFetch } from "../shared/http.ts";
import { scoped } from "../shared/scope.ts";
import { standingIdIn } from "./hold.ts";
import { H } from "./holdstate.ts";
import { headers, TIMEOUT_MS } from "./orderack.ts";
import { rememberModel, seatModel, seatModelOf } from "./placefields.ts";
import { apiRealm } from "./realms.ts";
import { log } from "./streams.ts";

const S = scoped(() => ({ sending: "" }));

/** The usage tick's model against the seat's: a change is patched onto the seat, once in flight. */
export async function followSeatModel(model: unknown, realm: string): Promise<void> {
  const next = seatModelOf(model);
  if (!next || next === seatModel() || next === S.sending) return;
  const id = standingIdIn(realm);
  const url = H.currentUrl;
  if (!id || !url) return;
  S.sending = next;
  try {
    const res = await namedFetch(`${apiBase(url)}/standings/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { ...headers(), "x-nks-realm": apiRealm(realm) },
      body: JSON.stringify({ model: next }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) rememberModel(next);
    else log(`seat model ${next} not set: ${res.status}`);
  } catch (e) {
    log(`seat model ${next} not set: ${(e as Error).message}`);
  } finally {
    S.sending = "";
  }
}
