// Refusals confirmed by the API survive a daemon handover (graph @nks/nks-dev, node #13086).
import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { seamRunDir } from "../shared/seam-entrance.ts";
import { log } from "./streams.ts";

type Entry = { code: string; at: number; entryId?: number };
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 10000;
const file = (authDir: string): string => join(seamRunDir(authDir), "orchestra-refusals.json");

function read(authDir: string): Record<string, Entry> {
  try {
    const data: unknown = JSON.parse(readFileSync(file(authDir), "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid");
    const cutoff = Date.now() - MAX_AGE;
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, value]) =>
          value &&
          typeof value === "object" &&
          typeof value.code === "string" &&
          typeof value.at === "number" &&
          value.at >= cutoff,
      ),
    ) as Record<string, Entry>;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    log(`orchestra refusal registry unreadable; treating it as empty: ${String(e)}`);
    return {};
  }
}

export const namedRefusal = (authDir: string, key: string): Entry | null =>
  read(authDir)[key] ?? null;

export function rememberRefusal(
  authDir: string,
  key: string,
  code: string,
  entryId?: number,
): void {
  const rows = read(authDir);
  rows[key] = { code, at: Date.now(), ...(entryId === undefined ? {} : { entryId }) };
  const merged = { ...rows, ...read(authDir), [key]: rows[key] };
  const kept = Object.fromEntries(
    Object.entries(merged)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_ENTRIES),
  );
  const dir = seamRunDir(authDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${file(authDir)}.${randomUUID()}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(kept) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    renameSync(tmp, file(authDir));
  } catch (e) {
    unlinkSync(tmp);
    throw e;
  }
  if (process.platform !== "win32") {
    const directory = openSync(dir, "r");
    try {
      fsyncSync(directory);
    } finally {
      closeSync(directory);
    }
  }
}
