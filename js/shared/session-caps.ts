import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { envName, HOME_DIR } from "../delivery/product.ts";

const cache = new Map<string, string>();
const auth = (dir?: string) =>
  dir ?? (process.env[envName("BRIDGE_AUTH_DIR")]?.trim() || join(homedir(), HOME_DIR));
const file = (dir?: string) => join(auth(dir), "run", "session-caps.json");
function read(dir?: string): Record<string, string> {
  try {
    const data: unknown = JSON.parse(readFileSync(file(dir), "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === "string"));
  } catch {
    return {};
  }
}
export function latchSessionCapabilities(id: string, caps: string, dir?: string): void {
  const key = `${file(dir)}:${id}`;
  cache.set(key, caps);
  try {
    const entries = read(dir);
    delete entries[id];
    entries[id] = caps;
    mkdirSync(join(auth(dir), "run"), { recursive: true, mode: 0o700 });
    const target = file(dir);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-200))), {
      mode: 0o600,
    });
    renameSync(tmp, target);
  } catch {
    // Keep the process-local value when persistence is unavailable.
  }
}
export function resolveSessionCapabilities(
  id: string | undefined,
  fallback: () => string | undefined,
  dir?: string,
  opts: { isStart: boolean } = { isStart: false },
): string | undefined {
  if (!id?.trim()) return fallback();
  const value = cache.get(`${file(dir)}:${id}`) ?? read(dir)[id];
  if (value) return value === "raw" ? undefined : value;
  const caps = opts.isStart ? fallback() : undefined;
  latchSessionCapabilities(id, caps ?? "raw", dir);
  return caps;
}
