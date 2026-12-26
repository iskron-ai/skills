#!/usr/bin/env node
// What a run of the suites left alive (graph @nks/nks-dev, #14902). A run is told by the mark
// run-tests.mjs puts into its environment: daemons, stand-ins and their children inherit it
// wherever their files lie, and no other run, tree or home daemon carries it.
// ps answers with the environment on macOS and Linux; on Windows nothing is looked for.
//
// Run as a program it is the runner's guard: `node scripts/test-leftovers.mjs <run>` waits for its
// stdin to close — the runner's end, whatever ended it — and puts down what the run left.
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Not an ISKRON_* name: the probes of a clean machine strip those from what they start.
export const RUN_ENV = "PROBES_RUN_ID";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const ps = (...args) =>
  execFileSync("ps", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });

function commandOf(pid) {
  try {
    return ps("-ww", "-o", "command=", "-p", String(pid)).trim();
  } catch {
    return "(gone)";
  }
}

/** The pids of the run's living processes. A ps that fails throws: no answer is not «none left». */
export function pidsOf(run) {
  if (process.platform === "win32") return [];
  return ps("axeww", "-o", "pid=,stat=,command=")
    .split("\n")
    .filter((l) => l.includes(`${RUN_ENV}=${run}`))
    .map((l) => l.trim().split(/\s+/, 2))
    .filter(([pid, stat]) => Number(pid) !== process.pid && !stat.startsWith("Z"))
    .map(([pid]) => Number(pid));
}

/** The run's processes put down, in rounds — a dying one may have started another — at most `ms`;
 * those that ended by themselves within `grace` are not counted. The command lines of the killed
 * come back, without their environment. */
export async function putDownRun(run, { grace = 0, ms = 10_000 } = {}) {
  let left = pidsOf(run);
  for (const end = Date.now() + grace; left.length && Date.now() < end; left = pidsOf(run))
    await pause(200);
  const killed = new Map();
  for (const end = Date.now() + ms; left.length && Date.now() < end; left = pidsOf(run)) {
    for (const pid of left) {
      if (!killed.has(pid)) killed.set(pid, commandOf(pid));
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
    await pause(100);
  }
  return [...killed].map(([pid, command]) => `${pid} ${command}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const run = process.argv[2];
  if (!run) process.exit(2);
  process.stdin.resume();
  process.stdin.once("close", () => void putDownRun(run));
}
