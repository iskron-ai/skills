// Daemon-side handler for Antigravity hooks (graph @nks/nks-dev, node #11537).
// Maps conversationId -> live daemon session strictly by standing keys observed in that
// conversation's own stand tool responses (never by directory), feeds transcript usage into
// applyUsage(), activates hook-based halt confirmation, and returns pending stops to PreInvocation.
import { isAntigravityClient } from "../shared/clients.ts";
import { runIn } from "../shared/scope.ts";
import { type SeamHookRequest, type SeamHookResponse } from "../shared/seam.ts";
import { harnessName } from "./client.ts";
import { H } from "./holdstate.ts";
import { confirmHookStop, markHookHalts, takeHookStop } from "./orderhalt.ts";
import { extraPlaces } from "./places.ts";
import { type BridgeSession } from "./session.ts";
import { applyUsage } from "./usage.ts";

export interface AgyHookHost {
  handle(req: SeamHookRequest): SeamHookResponse;
  drop(sessionId: string): void;
}

function sessionMatchesKey(engine: BridgeSession, key: string): boolean {
  if (!engine.scope) return false;
  return runIn(engine.scope, () => {
    if (!isAntigravityClient(harnessName())) return false;
    if (H.currentKey === key || H.stopped.key === key) return true;
    return extraPlaces().some((p) => p.door.key === key);
  });
}

export function createAgyHookHost(engines: Map<string, BridgeSession>): AgyHookHost {
  /** conversationId -> daemon sessionId */
  const bindings = new Map<string, string>();

  function resolve(req: SeamHookRequest): { id: string; engine: BridgeSession } | null {
    const conv = typeof req.conversation_id === "string" ? req.conversation_id.trim() : "";
    if (!conv) return null;

    // Explicit standing keys from this conversation's own stand responses take priority.
    if (Array.isArray(req.standing_keys)) {
      for (const raw of req.standing_keys) {
        if (typeof raw !== "string" || !raw.trim()) continue;
        const key = raw.trim();
        for (const [id, engine] of engines) {
          if (sessionMatchesKey(engine, key)) {
            bindings.set(conv, id);
            return { id, engine };
          }
        }
      }
    }

    const boundId = bindings.get(conv);
    if (!boundId) return null;
    const engine = engines.get(boundId);
    if (!engine?.scope) {
      bindings.delete(conv);
      return null;
    }
    return { id: boundId, engine };
  }

  return {
    handle(req: SeamHookRequest): SeamHookResponse {
      if (req.harness !== "antigravity") return { bound: false };
      const target = resolve(req);
      if (!target?.engine.scope) return { bound: false };
      return runIn(target.engine.scope, () => {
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
            req.usage && typeof req.usage === "object" && !Array.isArray(req.usage)
              ? req.usage
              : {};
          if (Object.keys(params).length || newlyActive) {
            // Fire-and-forget on the daemon loop: the hook never waits on network I/O (#11537).
            void applyUsage(params, newlyActive).catch(() => {});
            return { bound: true, usage_pushed: true };
          }
          return { bound: true, usage_pushed: false };
        }
        return { bound: true };
      });
    },
    drop(sessionId: string): void {
      for (const [conv, id] of bindings) {
        if (id === sessionId) bindings.delete(conv);
      }
    },
  };
}
