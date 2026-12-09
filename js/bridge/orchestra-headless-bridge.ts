// Our bridge as a headless run's MCP server (graph @nks/nks-dev, node #12904): the daemon's own
// runtime and file, named to a harness that takes its MCP servers per run (Claude Code, Codex).
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** The runtime, the bridge file and the environment the runtime needs; null — no such file. */
export function ownBridge(): { node: string; bridge: string; env: Record<string, string> } | null {
  const bridge = resolve(process.argv[1] ?? "");
  if (!existsSync(bridge)) return null;
  return {
    node: process.execPath,
    bridge,
    env: process.versions.bun ? { BUN_BE_BUN: "1" } : {},
  };
}
