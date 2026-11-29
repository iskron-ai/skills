// Daemon-side handler for Antigravity hooks (graph @nks/nks-dev, node #11537).
// Matches every hook request strictly by the server-assigned standing_id UUID returned by that
// conversation's own stand tool call (never by seat name/key or directory): after a session
// ends, restarts, or another holder takes the same seat name, stale standing_ids stay unbound.
import { isAntigravityClient } from "../shared/clients.ts";
import { runIn } from "../shared/scope.ts";
import { type SeamHookRequest, type SeamHookResponse } from "../shared/seam.ts";
import { harnessName } from "./client.ts";
import { H } from "./holdstate.ts";
import { confirmHookStop, hookStoppedId, markHookHalts, takeHookStop } from "./orderhalt.ts";
import { extraPlaces } from "./places.ts";
import { type BridgeSession } from "./session.ts";
import { applyUsage } from "./usage.ts";

function sessionMatchesStandingId(engine: BridgeSession, standingId: string): boolean {
  if (!engine.scope) return false;
  return runIn(engine.scope, () => {
    if (!isAntigravityClient(harnessName())) return false;
    if (H.door?.standingId === standingId) return true;
    if (hookStoppedId() === standingId) return true;
    return extraPlaces().some((p) => p.door.standingId === standingId);
  });
}

function findSession(
  engines: Map<string, BridgeSession>,
  req: SeamHookRequest,
): BridgeSession | null {
  if (!Array.isArray(req.standing_ids) || !req.standing_ids.length) return null;
  for (const raw of req.standing_ids) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const sid = raw.trim();
    for (const engine of engines.values()) {
      if (sessionMatchesStandingId(engine, sid)) return engine;
    }
  }
  return null;
}

export function handleAgyHook(
  engines: Map<string, BridgeSession>,
  req: SeamHookRequest,
): SeamHookResponse {
  if (req.harness !== "antigravity") return { bound: false };
  const engine = findSession(engines, req);
  if (!engine?.scope) return { bound: false };
  return runIn(engine.scope, () => {
    const newlyActive = markHookHalts();
    if (req.event === "PreInvocation") {
      const stop = takeHookStop();
      if (stop) return { bound: true, stop };
      if (newlyActive) void applyUsage({}, true).catch(() => {});
      return { bound: true };
    }
    if (req.event === "PostInvocation" || req.event === "Stop") {
      if (req.event === "Stop") confirmHookStop(req.termination_reason);
      const params =
        req.usage && typeof req.usage === "object" && !Array.isArray(req.usage) ? req.usage : {};
      if (Object.keys(params).length || newlyActive) {
        // Fire-and-forget on the daemon loop: the hook never waits on network I/O (#11537).
        void applyUsage(params, newlyActive).catch(() => {});
        return { bound: true, usage_pushed: true };
      }
      return { bound: true, usage_pushed: false };
    }
    return { bound: true };
  });
}
