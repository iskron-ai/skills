// The seat's model follows the harness (graph @nks/feedback, node #334): the model is fixed by the
// stand call, while the harness's usage tick names the session's model as it is now. A changed
// one goes to the seat by PATCH /standings/{id} {"model": …} — the call modelclear.ts makes with
// null (api 0.123.0) — not by register: under the dispatcher the numbers ride the tact and
// register is not replayed for them. Accepted — the next registers name it too. One PATCH per
// seat in flight: a newer model waits and replaces an older waiting one, so a late answer of an
// earlier model never ends the seat on it.
import { apiBase } from "../shared/channel.ts";
import { namedFetch } from "../shared/http.ts";
import { scoped } from "../shared/scope.ts";
import { standingIdIn } from "./hold.ts";
import { H } from "./holdstate.ts";
import { headers, TIMEOUT_MS } from "./orderack.ts";
import { rememberModel, seatModel, seatModelOf } from "./placefields.ts";
import { apiRealm } from "./realms.ts";
import { log } from "./streams.ts";

const S = scoped(() => ({ inFlight: new Set<string>(), next: new Map<string, string>() }));

async function patch(id: string, url: string, realm: string, model: string): Promise<void> {
  try {
    const res = await namedFetch(`${apiBase(url)}/standings/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { ...headers(), "x-nks-realm": apiRealm(realm) },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) rememberModel(model);
    else log(`seat model ${model} not set: ${res.status}`);
  } catch (e) {
    log(`seat model ${model} not set: ${(e as Error).message}`);
  }
}

/** The usage tick's model against the seat's: a change is patched onto the seat, in order. */
export async function followSeatModel(model: unknown, realm: string): Promise<void> {
  const want = seatModelOf(model);
  const id = standingIdIn(realm);
  const url = H.currentUrl;
  if (!want || !id || !url) return;
  S.next.set(id, want);
  if (S.inFlight.has(id)) return; // the one in flight sends the latest after it
  S.inFlight.add(id);
  try {
    for (let m = S.next.get(id); m; m = S.next.get(id)) {
      S.next.delete(id);
      if (m !== seatModel()) await patch(id, url, realm, m);
    }
  } finally {
    S.inFlight.delete(id);
  }
}
