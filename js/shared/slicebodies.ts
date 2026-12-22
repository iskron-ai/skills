// Whole bodies for the rows of a delivered slice (graph @nks/nks-dev, node #13631): a search row
// carries only the server's short fragment of the description, so the rule's point is lost.
// Each listed node is read by number and its fenced body rides the row, compacted under a budget.
// A node whose read fails keeps its fragment; a narrow profile without direct reads keeps all.
import { tool } from "../delivery/index.ts";
import type { MindCall } from "./mindslice.ts";

/** Rows read whole — beyond them the fragment stays and the foot points at the body read. */
export const BODY_ROWS = 20;
/** Characters of one body on its row. */
export const BODY_CHARS = 600;

/** The fenced body of a node card: between a line of ⟦ and a line of as many ⟧; none — null. */
export function fencedBody(card: string): string | null {
  const lines = card.split("\n");
  const open = lines.findIndex((l) => /^⟦+$/.test(l));
  if (open < 0) return null;
  const close = "⟧".repeat(lines[open].length);
  const end = lines.findIndex((l, i) => i > open && l === close);
  if (end < 0) return null;
  return lines.slice(open + 1, end).join("\n");
}

const compact = (s: string): string => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > BODY_CHARS ? `${t.slice(0, BODY_CHARS - 1)}\u2026` : t;
};

const ROW = /^( {2}.+ \(#(\d+)\))(?: \u2014 .*)?$/;

/** The same rows with each one's fragment replaced by its compacted whole body, where read. */
export async function withBodies(
  call: MindCall,
  realm: string,
  rows: readonly string[],
): Promise<string[]> {
  return Promise.all(
    rows.map(async (row, i) => {
      const m = ROW.exec(row);
      if (!m || i >= BODY_ROWS) return row;
      try {
        const got = await call(tool("look"), { realm, node_id: `#${m[2]}` });
        const body = got.isError ? null : fencedBody(got.text);
        return body?.trim() ? `${m[1]} \u2014 ${compact(body)}` : row;
      } catch {
        return row;
      }
    }),
  );
}
