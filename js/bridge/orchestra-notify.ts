// An incomplete tact is loud (graph @nks/nks-dev, node #8202): the graphs a tact did not read
// stand in status, and the role named at `on --notify` gets one channel word per change of
// that set — not one per tact; a set emptied again is a change too. No role named — status only.
// A word that did not go out is said in status and tried again by the next tact.
import { ORCHESTRA } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import type { OrchestraFlag } from "./orchestra-flag.ts";
import { noteNotified, tactStateOf } from "./orchestra-tact.ts";

/** Sends one word to a role in a graph; null — sent, else why not. */
export type Notify = (realm: string, karta: string, text: string) => Promise<string | null>;

export async function tellFailures(
  authDir: string,
  flag: OrchestraFlag,
  send?: Notify,
): Promise<void> {
  if (!flag.notify) return;
  const state = tactStateOf(authDir);
  const failed = state.failed ?? [];
  const key = [...new Set(failed.map((f) => f.realm))].sort().join(", ");
  if (key === (state.notified ?? "")) return;
  const target = /^(?:(@[^#\s]+)#)?(\d+)$/.exec(flag.notify);
  const realm = target?.[1] ?? flag.realms.find((r) => /^@[^/\s]+\/[^/\s]+$/.test(r));
  const text = words(ORCHESTRA).notice(failed.map((f) => `${f.realm} (${f.code})`).join(", "));
  let why: string | null = "notify_no_realm";
  if (target && realm) {
    try {
      why = send ? await send(realm, target[2], text) : "notify_unavailable";
    } catch (e) {
      why = (e as Error).message || "notify_failed";
    }
  }
  noteNotified(authDir, why ? { target: flag.notify, why } : { key });
}
