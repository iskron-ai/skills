// The process tree of a headless run (graph @nks/nks-dev, nodes #12904, #12902, #12900): the
// harness leads no group the stop could put out — its MCP server and its tool commands live in
// groups of their own — so the run's processes are the harness and its descendants, read from
// the parent links at the moment of the stop.
import { execFile } from "node:child_process";

/** Every process's parent as ps tells it; null — not read. */
const parents = (): Promise<Map<number, number> | null> =>
  new Promise((done) =>
    execFile(
      "ps",
      ["-A", "-o", "pid=,ppid="],
      { windowsHide: true, timeout: 5_000, maxBuffer: 16 * 1024 * 1024 },
      (e, out) => {
        if (e) return done(null);
        const table = new Map<number, number>();
        for (const line of String(out).split("\n")) {
          const [pid, ppid] = line.trim().split(/\s+/).map(Number);
          if (Number.isSafeInteger(pid) && pid > 0 && Number.isSafeInteger(ppid))
            table.set(pid, ppid);
        }
        done(table.size ? table : null);
      },
    ),
  );

/** The root first, then its descendants; null — the table was not read. */
export async function treeOf(
  root: number,
  table: () => Promise<Map<number, number> | null> = parents,
): Promise<number[] | null> {
  const links = await table();
  if (!links) return null;
  const kids = new Map<number, number[]>();
  for (const [pid, ppid] of links) kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
  const tree = [root];
  for (let i = 0; i < tree.length; i++)
    for (const kid of kids.get(tree[i]) ?? []) if (!tree.includes(kid)) tree.push(kid);
  return tree;
}

/** SIGTERM to every process of the tree, the descendants before the root — each by its own
 * pid, never by group. False — the root was gone already. */
export function terminateTree(tree: number[]): boolean {
  for (const pid of tree.slice(1).reverse())
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      /* gone meanwhile */
    }
  try {
    process.kill(tree[0], "SIGTERM");
    return true;
  } catch {
    return false;
  }
}
