// One of two processes writing the same registry: node registry-writer.mjs <authDir> <name> <rows>
// STOP_IN_WRITE=read|rename — the process stops itself (SIGSTOP) inside its first write, its lock
// held: right after the registry was read, or right before the file replaces it; the probe
// continues it.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

import { readRuns, writeRuns } from "../../bridge/orchestra-runs.ts";

const [dir, name, rows] = process.argv.slice(2);
process.stdout.write("ready\n");
await new Promise((resolve) => process.stdin.once("data", resolve));
if (process.env.STOP_IN_WRITE === "rename") {
  const rename = fs.renameSync;
  let stopped = false;
  fs.renameSync = (from, to) => {
    if (String(to).endsWith("orchestra-runs.json") && !stopped) {
      stopped = true;
      process.kill(process.pid, "SIGSTOP");
    }
    return rename(from, to);
  };
  syncBuiltinESMExports();
}
if (process.env.STOP_IN_WRITE === "read") {
  const read = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (path, ...rest) => {
    const got = read(path, ...rest);
    if (String(path).endsWith("orchestra-runs.json") && ++reads === 2)
      process.kill(process.pid, "SIGSTOP");
    return got;
  };
  syncBuiltinESMExports();
}
for (let i = 0; i < Number(rows); i++) {
  const runs = readRuns(dir);
  runs[`${name}-${i}`] = {
    realm: "@nks/nks-dev",
    room: name,
    invite: i,
    karta: 931,
    state: "launched",
    at: new Date().toISOString(),
  };
  writeRuns(dir, runs);
}
process.exit(0);
