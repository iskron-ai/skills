// The one measure of who is raised, and the pass it gives (graph @nks/nks-dev, nodes #14646,
// #14655). Every way an agent's process or thread is made — bb, Orca, exec, the bridge's own — asks
// for a LaunchPass, and a pass is made only here: `passNew` for an agent that was not there, by
// the scope of the present consent; `passOn` for the return to a session that already ran. A new
// branch that launches does not compile without one of them.
import { authorOf, sameAccount } from "./orchestra-account.ts";
import type { Launchers } from "./orchestra-launcher-types.ts";
import type { Run } from "./orchestra-runs.ts";

declare const passed: unique symbol;
export interface LaunchPass {
  readonly [passed]: true;
}
const PASS = {} as LaunchPass;

/** The graphs a new agent is raised in while only the default switched the orchestrator on, in
 * full addresses; null — the person's word: the whole boundary, a card's callers and all. */
export type DefaultScope = string[] | null;

export async function defaultScope(
  named: string[],
  roots: string[] | null,
  canon: (name: string) => Promise<string | null>,
): Promise<DefaultScope> {
  if (!roots) return null;
  const full = await Promise.all(roots.map((r) => (r.startsWith("@") ? r : canon(r))));
  return [...named, ...full.filter((r): r is string => !!r)];
}

export const OUTSIDE_DEFAULT = "outside_default";
/** No root agent of the person's lives in the call's graph: nobody new there by the default. */
export const outsideDefault = (row: { realm?: unknown }, scope: DefaultScope): boolean =>
  !!scope && !scope.includes(String(row.realm));

/** An agent that was not there: a call's first launch, and its repeat when the first never began.
 * By the default — in the person's living graphs, by their own account alone. */
export function passNew(
  row: Record<string, unknown>,
  ls: Launchers,
  scope: DefaultScope,
): { pass: LaunchPass } | { code: string } {
  if (outsideDefault(row, scope)) return { code: OUTSIDE_DEFAULT };
  if (scope) {
    const author = authorOf(row);
    const self = { id: ls.accountId ?? "", handle: ls.account };
    if (!author || sameAccount(author, self) !== true) return { code: "caller_not_allowed" };
  }
  return { pass: PASS };
}

/** The return to a session already raised here, given for its row's sleep alone. No scope cuts it:
 * the agent was raised under the measure of its time and is led to its end. */
export const passOn = (_sleep: NonNullable<Run["dormant"]>): LaunchPass => PASS;
