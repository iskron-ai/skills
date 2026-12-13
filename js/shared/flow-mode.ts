// Cached server-side flow_mode preference (<authDir>/server-flow-mode.json)
// synced non-blockingly from /me/companion (graph @nks/nks-dev, nodes #13171, #13173).
// Kept dependency-free and synchronous on read so standalone lifecycle hooks stay fast and small.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { envName, HOME_DIR } from "../delivery/product.ts";

export const SERVER_FLOW_MODE_FILE = "server-flow-mode.json";

export type ServerFlowMode = "mediated" | "classic";

export interface ServerFlowModeRecord {
  flow_mode: ServerFlowMode;
  server?: string;
  updated_at?: string;
}

const defaultAuthDir = (): string =>
  process.env[envName("BRIDGE_AUTH_DIR")]?.trim() || join(homedir(), HOME_DIR);

export function parseServerFlowMode(raw: unknown): ServerFlowMode | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.trim().toLowerCase();
  if (clean === "mediated" || clean === "classic") return clean;
  return undefined;
}

export function readServerFlowMode(authDir = defaultAuthDir()): ServerFlowMode | undefined {
  const file = join(authDir, SERVER_FLOW_MODE_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parseServerFlowMode((parsed as { flow_mode?: unknown }).flow_mode);
  } catch {
    return undefined;
  }
}

export function writeServerFlowMode(
  authDir: string,
  mode: ServerFlowMode,
  serverUrl?: string,
): void {
  try {
    mkdirSync(authDir, { recursive: true, mode: 0o700 });
    const dest = join(authDir, SERVER_FLOW_MODE_FILE);
    const nonce = Math.random().toString(36).slice(2, 8);
    const tmp = `${dest}.tmp-${process.pid}-${nonce}`;
    const payload: ServerFlowModeRecord = {
      flow_mode: mode,
      ...(serverUrl ? { server: serverUrl } : {}),
      updated_at: new Date().toISOString(),
    };
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, dest);
  } catch {
    /* non-fatal cache update */
  }
}
