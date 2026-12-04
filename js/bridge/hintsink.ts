// Whether the session's wake reaches an agent that shows the missed-hints block (graph
// @nks/nks-dev, node #6751; review of case №973): a door client of one of its seats that said so
// on attach (shared/hints.ts TAKES_HINTS), or a notified harness (pi, OpenCode) that declared the
// bridge-local key in its initialize (HINTS_WAKE_KEY), over a seat the session holds — one of them
// is the session's reader (hints.ts chosenReader). Neither — an earlier client, no seat, no
// client: the hint stays in the tool reply (hints.ts takeHints).
import { HINTS_WAKE_KEY } from "../delivery/index.ts";
import { asked } from "../shared/fields.ts";
import { notifiedClient } from "./client.ts";
import { chosenReader, notifyReadsBy } from "./hints.ts";
import { doors } from "./hold.ts";
import { state } from "./transport.ts";

notifyReadsBy(
  () => doors().length > 0 && notifiedClient() && asked(state.initParams, HINTS_WAKE_KEY),
);

export const wakeTakesHints = (): boolean => doors().length > 0 && chosenReader() !== null;
