// The orchestrator's queues of a graph — doors of the cases area, /cases/v1 (graph
// @nks/nks-dev, nodes #12838, #12640; the doors #4951 invites and #6010 raised). The graph's own
// spelling rides the path, URL-encoded.
import { type Answer, areaRoot, ask, type Init, type Listed } from "./door.ts";

const realm = (base: string, r: string): string =>
  `${areaRoot(base, "cases")}/realms/${encodeURIComponent(r)}`;

/** GET /cases/v1/realms/{realm}/invites — the complete list of open invitations, not a tape. */
export function realmInvites(
  base: string,
  r: string,
  init: Init,
): Promise<Answer<Listed<unknown>>> {
  return ask(`${realm(base, r)}/invites`, "GET", init);
}

/** A raised tape read: ?limit ≤ 200 (#6010), from a cursor when there is one. */
export interface RaisedQuery {
  limit: number;
  since?: string | null;
}

/** GET /cases/v1/realms/{realm}/raised?limit=L[&since=C] — the raised tape from a cursor. */
export function realmRaised(
  base: string,
  r: string,
  q: RaisedQuery,
  init: Init,
): Promise<Answer<{ items?: unknown; cursor?: unknown }>> {
  const p = new URLSearchParams({ limit: String(q.limit) });
  if (q.since) p.set("since", q.since);
  return ask(`${realm(base, r)}/raised?${p}`, "GET", init);
}
