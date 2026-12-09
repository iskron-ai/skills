// Our bridge as a headless run's MCP server (graph @nks/nks-dev, node #12904): the daemon's own
// runtime and file, named to a harness that takes its MCP servers per run (Claude Code, Codex),
// with the environment the bridge needs to find this very daemon — its auth dir, which a daemon
// started with --auth-dir does not share with the home (review round 2, finding 8).
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { envName } from "../delivery/index.ts";

/** The variable that names a bridge's auth dir — the daemon it joins. */
export const AUTH_DIR_ENV = envName("BRIDGE_AUTH_DIR");

/** The runtime and the bridge file as `ready` finds them; null — no such file. */
export function ownBridge(): { node: string; bridge: string } | null {
  const bridge = resolve(process.argv[1] ?? "");
  return existsSync(bridge) ? { node: process.execPath, bridge } : null;
}

/** The bridge entry's environment: the daemon's auth dir, and what the runtime needs. */
export const bridgeEnv = (authDir: string): Record<string, string> => ({
  [AUTH_DIR_ENV]: authDir,
  ...(process.versions.bun ? { BUN_BE_BUN: "1" } : {}),
});
