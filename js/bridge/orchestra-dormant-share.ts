// Rejudge a sleeping bb/OpenCode run only after a non-waking page (#14725).
import { type CaseEntry, readCaseHistory } from "./orchestra-case-read.ts";
import { judgeShare, shareJudgment } from "./orchestra-case-share.ts";
import { caseLed } from "./orchestra-dsh-cases.ts";
import { callSeats } from "./orchestra-dsh-reinvite.ts";
import { readRuns, type Run, runIdentity } from "./orchestra-runs.ts";

export const pageConsumed = (entries: CaseEntry[], cursor: number): boolean =>
  cursor >= Math.max(0, ...entries.map((e) => e.n));

/** A 409 standing_required under advance=false is an API defect, not an ordinary refusal. */
export const readErrorWhy = (e: unknown): string =>
  (e as Error).message === "api_defect_standing_required"
    ? "dormant_read_error:api_defect_standing_required"
    : "dormant_read_error";

/** A pending entry judgment is retried before reading the wake page. */
export async function pendingDormantShare(base: string, token: string, r: Run): Promise<boolean> {
  const sleep = r.dormant;
  if (!sleep?.share_pending) return true;
  if (caseLed(r)) judgeShare(r, true, "retired only by the platform's composition signal");
  else {
    const history = await readCaseHistory(base, token, r.room);
    const karta = history.entries.find((e) => e.n === r.invite)?.to_karta_node_id;
    const share = shareJudgment(history.entries, sleep.seats ?? [], karta ?? sleep.karta);
    judgeShare(r, share.open, share.why);
    if (!share.open) {
      endWithoutShare(r);
      return false;
    }
  }
  r.dormant = { ...sleep, share_pending: false };
  return true;
}

function endWithoutShare(r: Run): void {
  r.why = "dormant_no_open_share";
  if (r.dormant?.exit_from) {
    r.state = r.dormant.exit_from;
    delete r.dormant;
  } else r.state = "ended";
}

export async function rejudgeDormantShare(
  authDir: string,
  base: string,
  token: string,
  key: string,
  r: Run,
  gone?: { gone: boolean },
): Promise<"open" | "ended" | "superseded"> {
  const history = await readCaseHistory(base, token, r.room);
  const share = shareJudgment(history.entries, callSeats(r), r.dormant?.karta);
  const latest = readRuns(authDir)[key];
  if (
    gone?.gone ||
    !latest ||
    latest.state !== "dormant" ||
    latest.foreign_stop ||
    r.foreign_stop ||
    runIdentity(latest) !== runIdentity(r)
  )
    return "superseded";
  judgeShare(r, share.open, share.why);
  if (share.open) return "open";
  endWithoutShare(r);
  return "ended";
}
