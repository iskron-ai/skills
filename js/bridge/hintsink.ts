// Whether the session's wake reaches an agent that shows the missed-hints block (graph
// @nks/nks-dev, node #6751; review of case №973): a door client of one of its seats that said so
// on attach (shared/hints.ts TAKES_HINTS), or a notified harness (pi, OpenCode) that declared the
// bridge-local key in its initialize (HINTS_WAKE_KEY), over a seat the session holds. Neither — an
// earlier client, no seat, no client: the hint stays in the tool reply (hints.ts takeHints).
import { HINTS_WAKE_KEY } from "../delivery/index.ts";
import { asked } from "../shared/fields.ts";
import { notifiedClient } from "./client.ts";
import { doors } from "./hold.ts";
import { state } from "./transport.ts";

export function wakeTakesHints(): boolean {
  const ds = doors();
  if (ds.some((d) => d.hintClients.size > 0)) return true;
  return ds.length > 0 && notifiedClient() && asked(state.initParams, HINTS_WAKE_KEY);
}
