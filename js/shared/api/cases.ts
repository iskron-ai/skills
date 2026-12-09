// The cases area of the api, /cases/v1: a case's own status and its journal (graph
// @nks/nks-dev, nodes #12838, #12640). The page form is the api holder's (#48 in the graph's
// case). The orchestrator's queues of a graph are doors of this area too — orchestra.ts.
import { type Answer, areaRoot, ask, type Init } from "./door.ts";

const room = (base: string, id: string): string =>
  `${areaRoot(base, "cases")}/rooms/${encodeURIComponent(id)}`;

/** A history read: both of the holder's read parameters always present, advance=false. */
export interface HistoryQuery {
  since: number;
  limit: number;
}

/** One journal page: items and the cursor of the last covered entry. */
export interface HistoryPage {
  items?: unknown;
  cursor?: unknown;
  numbering?: unknown;
}

/** A refusal's rule rides the body. */
export interface Refusal {
  errors?: { rule?: unknown }[];
}

/** GET /cases/v1/rooms/{id}/history?since=N&limit=L&advance=false — the cursor does not move. */
export function caseHistory(
  base: string,
  id: string,
  q: HistoryQuery,
  init: Init,
): Promise<Answer<HistoryPage & Refusal>> {
  return ask(
    `${room(base, id)}/history?since=${q.since}&limit=${q.limit}&advance=false`,
    "GET",
    init,
  );
}

/** GET /cases/v1/rooms/{id} — the case with its status. */
export function caseOf(base: string, id: string, init: Init): Promise<Answer<unknown>> {
  return ask(room(base, id), "GET", init);
}
