// A disk without hard links, and a neighbour on it (file-lock-nolinks.test.mjs).
//   node file-lock-kit.mjs <lock> — takes the lock, says what it got, holds it until stdin ends.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

/** Every hard link is refused from here on; the return puts the disk back. */
export function withoutLinks(over = {}) {
  const real = { ...fs };
  Object.assign(fs, over, {
    linkSync: () => {
      throw Object.assign(new Error("no hard links on this disk"), { code: "EPERM" });
    },
  });
  syncBuiltinESMExports();
  return () => {
    for (const name of ["linkSync", ...Object.keys(over)]) fs[name] = real[name];
    syncBuiltinESMExports();
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  withoutLinks();
  const { takeFileLock } = await import("../shared/seam-entrance.ts");
  const lock = takeFileLock(process.argv[2], 60_000);
  const got = { held: lock.held, owned: lock.held && lock.owned() };
  fs.writeFileSync(`${process.argv[2]}.neighbour`, JSON.stringify(got));
  process.stdin.on("end", () => {
    if (lock.held) lock.release();
    process.exit(0);
  });
  process.stdin.resume();
}
