// Outgoing surface of the local oracle engine under show_refs=false (#13536): every prose string,
// on every path, through sanitizeMediatorProse. Opaque ids and structured NodeRef objects stay.
import { sanitizeMediatorProse } from "../delivery/index.ts";

const OPAQUE_KEY_RE = /(?:Id|Ids|_id)$/;

const isNodeRef = (v: object): boolean =>
  typeof (v as { seq?: unknown }).seq === "number" &&
  typeof (v as { realm?: unknown }).realm === "string";

function walk(v: unknown, key: string | undefined): unknown {
  if (typeof v === "string")
    return key && OPAQUE_KEY_RE.test(key) ? v : sanitizeMediatorProse(v, false);
  if (Array.isArray(v)) return v.map((x) => walk(x, key));
  if (!v || typeof v !== "object" || isNodeRef(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
}

export const engineSurfaceStructured = <T>(value: T, showRefs: boolean): T =>
  showRefs ? value : (walk(value, undefined) as T);
