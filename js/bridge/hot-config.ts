// Live hot-reload of file-based PAT (<authDir>/token) and dynamic capability profiles
// (dev-oracle.json, workspace binding experimental, server-flow-mode.json) without restarting
// a running bridge process or daemon session (graph @nks/nks-dev, node #13250).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { devOracleCapabilities } from "../shared/dev-oracle.ts";
import { scoped, sessionCwd } from "../shared/scope.ts";
import { parseCapabilities, upstreamCapabilities } from "./capabilities.ts";
import { CFG, hasConfig } from "./config.ts";
import { onFlowModeChanged, scheduleServerFlowModeSync } from "./flow-mode-sync.ts";
import { emit as defaultEmit } from "./streams.ts";
import { notifyLocalToolsChanged } from "./toolsync.ts";
import { state } from "./transport.ts";
import { type CapabilityGroup, type JsonRpcMessage } from "./types.ts";

const patState = scoped(() => ({ file: "", stamp: "" }));
const watchers = new Set<() => void>();

export function registerHotConfigWatcher(fn: () => void): () => void {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}

function capKey(caps: Set<CapabilityGroup> | null | undefined): string {
  return caps ? [...caps].sort().join(",") : "";
}

export function refreshFilePat(): void {
  if (!hasConfig() || CFG.envPat || !CFG.authDir) return;
  const file = join(CFG.authDir, "token");
  try {
    const st = statSync(file);
    const stamp = `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
    if (patState.file === file && patState.stamp === stamp) return;
    patState.file = file;
    patState.stamp = stamp;
    const text = readFileSync(file, "utf8").trim();
    if (text) {
      CFG.pat = text;
      CFG.patSource = file;
    } else {
      CFG.pat = null;
      CFG.patSource = null;
    }
  } catch {
    const wasMissing = patState.file === file && patState.stamp === "missing";
    patState.file = file;
    patState.stamp = "missing";
    if (!wasMissing && CFG.pat !== null) {
      CFG.pat = null;
      CFG.patSource = null;
    }
  }
}

function refreshCapabilities(emit: (m: JsonRpcMessage) => void): boolean {
  if (CFG.satellite || CFG.tools || CFG.pinnedCapabilities) return false;
  const prevDownstream = capKey(CFG.capabilities);
  const prevUpstream = upstreamCapabilities(true);
  const devCaps = devOracleCapabilities(sessionCwd(), CFG.authDir, CFG.serverUrl);
  const nextCaps = devCaps ? parseCapabilities(devCaps) : null;
  const nextDownstream = capKey(nextCaps);
  if (prevDownstream === nextDownstream) return false;
  CFG.capabilities = nextCaps;
  const nextUpstream = upstreamCapabilities(true);
  if (prevUpstream !== nextUpstream && state.sessionId) {
    state.sessionId = null;
    state.standingSession = null;
    state.returned = null;
  }
  if (state.initParams) {
    notifyLocalToolsChanged(
      emit,
      `capability profile changed (${prevDownstream || "default"} -> ${nextDownstream || "default"})`,
    );
  }
  return true;
}

export function syncHotConfig(
  emit: (m: JsonRpcMessage) => void = defaultEmit,
  pollFlowMode = false,
): boolean {
  if (!hasConfig()) return false;
  refreshFilePat();
  if (pollFlowMode) scheduleServerFlowModeSync({ throttleMs: 30_000 });
  return refreshCapabilities(emit);
}

onFlowModeChanged(() => {
  syncHotConfig(defaultEmit, false);
  for (const fn of watchers) fn();
});
