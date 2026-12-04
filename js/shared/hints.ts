// Missed hints in a seat's wake (graph @nks/nks-dev, nodes #6751, #7131): the server marks a
// hint of an expected move in a tool reply's `_meta`, the bridge keeps the session's open ones
// and stamps them on the frames it hands its seat's clients (bridge/hints.ts); every wake text —
// a lone frame (frameToText) or a batch (underCounts) — closes with one block of them.
// Keys of `need` and `done` are opaque: compared as strings, never parsed.
import { HINTS, HINTS_KEY } from "../delivery/index.ts";
import type { Frame } from "./channel.ts";
import { words } from "./lang.ts";

export interface Hint {
  id: string;
  kind: string;
  /** Alternatives: any of them in a later `done` of the session clears the hint. */
  need: string[];
  text: string;
  nodes: string[];
}

/** A hint's text past this is cut: the block rides a wake, not a page. */
const TEXT_MAX = 600;
const NODES_MAX = 12;

const str = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";

/**
 * One hint of the known shape. `kind` is opaque — weave, search, address, enact, decompose,
 * thread and kinds to come all pass alike; a hint no `done` could clear (no `need`) is not kept.
 */
function hintOf(v: unknown): Hint | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const h = v as Record<string, unknown>;
  const id = str(h.id);
  const text = str(h.text).trim();
  const list = (x: unknown): string[] => (Array.isArray(x) ? x.map(str).filter(Boolean) : []);
  const need = list(h.need);
  if (!id || !text || !need.length) return null;
  const cut = [...text];
  return {
    id,
    kind: str(h.kind),
    need,
    text: cut.length > TEXT_MAX ? cut.slice(0, TEXT_MAX).join("") + "…" : text,
    nodes: list(h.nodes).slice(0, NODES_MAX),
  };
}

/** Hints of the known shape, once per id (the last wins); anything else dropped. */
export function hintsOf(v: unknown): Hint[] {
  const by = new Map<string, Hint>();
  for (const h of Array.isArray(v) ? v : []) {
    const got = hintOf(h);
    if (got) by.set(got.id, got);
  }
  return [...by.values()];
}

/** Keys of a `done`: strings only. */
export const doneOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && !!k) : [];

const node = (n: string): string => (/^\d+$/.test(n) ? `#${n}` : n);

/**
 * The hint block of an output: the hints of its latest message frame — the bridge stamps the
 * session's open set at each frame's arrival, so the latest is the current one; "" — none.
 */
export function hintsText(frames: readonly (Frame | null | undefined)[]): string {
  const last = [...frames].reverse().find((f) => f?.type === "message");
  const hints = last ? hintsOf(last[HINTS_KEY]) : [];
  if (!hints.length) return "";
  const W = words(HINTS);
  const lines = [W.head()];
  for (const h of hints) {
    lines.push(`— ${h.text}`);
    if (h.nodes.length) lines.push(W.nodes(h.nodes.map(node).join(", ")));
  }
  return lines.join("\n");
}

/** A hint block stands in `text` already: one per output. */
export const hasHints = (text: string): boolean =>
  `\n${text}\n`.includes(`\n${words(HINTS).head()}\n`);
