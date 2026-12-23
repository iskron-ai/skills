// The calls this machine has judged as not its own to raise (graph @nks/nks-dev, node #14681): by
// the role's kind, by the choice of a description, by the default's measure, or named to another
// machine. Such a call may hang in the queue for days; for its sake alone the timer's tact reads
// mind once per window, so that the person's edit of a description still reaches it. A wait for a
// slot, an unread role, a refusal the case has not taken yet are no judgements. The daemon's
// memory alone: every raising tact judges all hanging calls anew.
import { envName, ORCHESTRA } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { inheritCall, platformCall } from "./orchestra-inherit.ts";
import { refusable } from "./orchestra-refuse.ts";
import { type Run, runKey } from "./orchestra-runs.ts";

type Row = Record<string, unknown>;
type Runs = Record<string, Run>;

const REREAD_MS = Number(process.env[envName("ORCHESTRA_REREAD_MS")]) || 10 * 60_000;

interface Page {
  at: number;
  /** By the call's key: the row as it was judged, and its code; null — passed by in silence. */
  calls: Map<string, { form: string; code: string | null }>;
}
const pages = new Map<string, Page>();

const keyOf = (row: Row): string => runKey(String(row.realm), String(row.room), Number(row.invite));

/** What the judgement rests on: the call itself, and for the platform's call our own runs. Our
 * refusal of it is no change of the call. */
function formOf(row: Row, runs: Runs): string {
  const { refusals: _refusals, ...call } = row;
  const heir = platformCall(row) ? inheritCall(row, runs) : null;
  return JSON.stringify([call, heir && ("code" in heir ? heir.code : heir.row.launcher)]);
}

/** A raising tact begins: what it judges takes the place of what was judged before. `told` — the
 * case holds this refusal. */
export function judging(
  authDir: string,
  runs: Runs,
  told: (row: Row, code: string) => boolean,
): (row: Row, code: string, silent: boolean) => void {
  const calls: Page["calls"] = new Map();
  pages.set(authDir, { at: Date.now(), calls });
  return (row, code, silent) => {
    if (code.endsWith("_elsewhere") || (refusable(code) && (silent || told(row, code))))
      calls.set(keyOf(row), { form: formOf(row, runs), code: silent ? null : code });
  };
}

const verdict = (authDir: string, row: Row, runs: Runs): { code: string | null } | undefined => {
  const known = pages.get(authDir)?.calls.get(keyOf(row));
  return known?.form === formOf(row, runs) ? known : undefined;
};

/** Whether these calls ask for the descriptions: one is new, or the window of the judged is over. */
export const unjudged = (authDir: string, calls: Row[], runs: Runs, now = Date.now()): boolean =>
  calls.some((row) => !verdict(authDir, row, runs)) ||
  (calls.length > 0 && now - (pages.get(authDir)?.at ?? 0) >= REREAD_MS);

/** Mind did not answer: for the judged calls it is asked again a window later, not at every tact. */
export function rereadLater(authDir: string): void {
  const page = pages.get(authDir);
  if (page) page.at = Date.now();
}

/** The judged calls' rows in a tact that read nothing: said as they were, for status. */
export const judgedRows = (authDir: string, calls: Row[], runs: Runs): string[] =>
  calls.flatMap((row) => {
    const code = verdict(authDir, row, runs)?.code;
    if (!code) return [];
    const w = words(ORCHESTRA);
    const why = refusable(code) ? w.caseRefusedAlready(code) : code;
    return [w.leadRow(String(row.realm), String(row.room), Number(row.invite), why)];
  });
