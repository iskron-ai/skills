// (graph @nks/nks-dev, node #15410) Publish before sending. Concurrent attempts read the winner.
import { createHash } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { clientKey, isClientKey } from "../shared/client-key.ts";

const dirOf = (home: string): string => join(home, "operation-keys");
const nameOf = (identity: unknown[]): string =>
  createHash("sha256").update(JSON.stringify(identity)).digest("base64url");

/** The step was made; false — `code` says another process was first. */
function did(step: () => void, code: "ENOENT" | "EEXIST"): boolean {
  try {
    step();
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== code) throw e;
    return false;
  }
}

/**
 * The outcome of the operation sent under `key` is known: the next one of the same identity is
 * another, with its own key. Only that key goes: a late answer to it must not end the next
 * operation, already under way under another one.
 */
export function endOperation(home: string, key: string, ...identity: unknown[]): void {
  const path = join(dirOf(home), nameOf(identity));
  let kept = "";
  if (!did(() => (kept = readFileSync(path, "utf8")), "ENOENT") || kept !== key) return;
  // The file may be replaced since that read: what is moved aside is judged, not what was read.
  const aside = join(dirOf(home), `.end-${clientKey()}`);
  if (!did(() => renameSync(path, aside), "ENOENT")) return;
  if (readFileSync(aside, "utf8") !== key) did(() => linkSync(aside, path), "EEXIST");
  unlinkSync(aside);
}

export function operationKey(home: string, ...identity: unknown[]): string {
  const dir = dirOf(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, nameOf(identity));
  const key = clientKey();
  const tmp = join(dir, `.tmp-${key}`);
  let laid = false;
  try {
    // Again only when the winner's operation ended between losing to it and reading its key.
    for (;;) {
      let saved = "";
      if (did(() => (saved = readFileSync(path, "utf8")), "ENOENT")) {
        if (!isClientKey(saved)) throw new Error("invalid_saved_operation_key");
        return saved;
      }
      if (!laid) writeFileSync(tmp, key, { flag: "wx", mode: 0o600, flush: true });
      laid = true;
      if (did(() => linkSync(tmp, path), "EEXIST")) return key;
    }
  } finally {
    if (laid) unlinkSync(tmp);
  }
}
