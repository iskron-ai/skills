// One of two processes writing the same registry: node registry-writer.mjs <authDir> <name> <rows>
import { readRuns, writeRuns } from "../../bridge/orchestra-runs.ts";

const [dir, name, rows] = process.argv.slice(2);
process.stdout.write("ready\n");
await new Promise((resolve) => process.stdin.once("data", resolve));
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
