// No prose, prompts or unvalidated service fields (#15112, graph @nks/nks-dev).
import type { Observation } from "./place-journal-store.ts";
type Place = {
  address: string;
  role: string;
  realm: string;
  server: string;
  parent: string | null;
};
export function include(p: Place, o: Observation, list: () => Place[]): boolean | null {
  const owner = o.observer.split(":")[0] + ":";
  if (p.server !== o.server || !p.address.startsWith(owner) || (o.role && p.role !== o.role))
    return false;
  const seen = new Set<string>();
  let current = p;
  while (true) {
    if (current.address === o.observer || current.parent === o.observer) return false;
    if (current.parent === "") return true;
    if (!current.parent || seen.has(current.address)) return null;
    seen.add(current.address);
    const matches = list().filter(
      (x) => x.address === current.parent && x.realm === p.realm && x.server === p.server,
    );
    if (matches.length !== 1 || !matches[0]) return null;
    current = matches[0];
  }
}

const branches = new Set(
  "read write orient lookup survey woven asserted absence refusal refused settled".split(" "),
);
const reasons = new Set("timeout network http_5xx unreadable cancelled".split(" "));
function refs(value: unknown, realm: string) {
  if (!Array.isArray(value)) return;
  return value
    .slice(0, 100)
    .flatMap((r) =>
      r?.realm === realm && Number.isSafeInteger(r.seq) && r.seq > 0 ? [r.seq] : [],
    );
}
export function service(meta: Record<string, unknown> | undefined, realm: string) {
  const branch =
    typeof meta?.branch === "string" && branches.has(meta.branch) ? meta.branch : undefined;
  const reason =
    typeof meta?.reason === "string" && reasons.has(meta.reason) ? meta.reason : undefined;
  const steps = Number.isSafeInteger(meta?.steps) ? meta?.steps : undefined;
  return {
    branch,
    reason,
    steps,
    nodes: refs(meta?.nodes, realm),
    cases: refs(meta?.cases, realm),
  };
}
