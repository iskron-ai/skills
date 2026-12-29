// (graph @nks/nks-dev, node #15410) Publish before sending. Concurrent attempts read the winner.
import { createHash } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { clientKey, isClientKey } from "../shared/client-key.ts";

const dirOf = (home: string): string => join(home, "operation-keys");
const nameOf = (identity: unknown[]): string =>
  createHash("sha256").update(JSON.stringify(identity)).digest("base64url");

/** The operation's outcome is known: the next one of the same identity is another, with its own key. */
export function endOperation(home: string, ...identity: unknown[]): void {
  try {
    unlinkSync(join(dirOf(home), nameOf(identity)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

export function operationKey(home: string, ...identity: unknown[]): string {
  const dir = dirOf(home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, nameOf(identity));
  const read = () => {
    const key = readFileSync(path, "utf8");
    if (!isClientKey(key)) throw new Error("invalid_saved_operation_key");
    return key;
  };
  try {
    return read();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const key = clientKey();
  const tmp = join(dir, `.tmp-${key}`);
  writeFileSync(tmp, key, { flag: "wx", mode: 0o600, flush: true });
  try {
    linkSync(tmp, path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  } finally {
    unlinkSync(tmp);
  }
  return read();
}
