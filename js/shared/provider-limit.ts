// OpenCode's SessionStructuredError has no reset clock (#15091). A bounded pause,
// shared across plugin processes and the launcher, never extended by a replayed pulse.
import { createHash } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { seamRunDir } from "./seam-path.ts";

export const RATE_LIMIT = "provider.rate-limit";
export const LIMIT_MS = 5 * 60_000;
const marker = (dir: string, model: string) =>
  join(seamRunDir(dir), "opencode-limit-" + createHash("sha256").update(model).digest("hex"));

export function pauseModel(dir: string, model: string): number {
  const now = Date.now();
  if (model)
    try {
      mkdirSync(seamRunDir(dir), { recursive: true, mode: 0o700 });
      writeFileSync(marker(dir, model), "", { mode: 0o600 });
    } catch {
      // The failed session still pauses on a read-only home.
    }
  return now + LIMIT_MS;
}

export function limitedUntil(dir: string, harness: unknown, model: unknown): number {
  if (harness !== "opencode" || typeof model !== "string" || !model) return 0;
  try {
    const at = Math.floor(statSync(marker(dir, model)).mtimeMs);
    const now = Date.now();
    return at <= now && now < at + LIMIT_MS ? at + LIMIT_MS : 0;
  } catch {
    return 0;
  }
}
