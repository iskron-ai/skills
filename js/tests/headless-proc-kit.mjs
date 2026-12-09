// Stand-in harness processes for the headless stop probes (graph @nks/nks-dev, #12904, #12906):
// a root whose argv carries what the probe names, with one child leading a group of its own —
// the MCP server or a tool command; `stubborn` — the child pays no heed to SIGTERM.
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A ps first on PATH that refuses (exit 2) calls whose argv has `word` while its flag file
 * exists; the returned function removes the flag — ps answers again. */
export function brokenPs(t, word) {
  const bin = mkdtempSync(join(tmpdir(), "iskron-ps-"));
  const flag = join(bin, "refuse");
  writeFileSync(flag, "");
  writeFileSync(
    join(bin, "ps"),
    `#!/bin/sh\nif [ -e "${flag}" ]; then case " $* " in *"${word}"*) exit 2;; esac; fi\nexec /bin/ps "$@"\n`,
    { mode: 0o755 },
  );
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  });
  return () => unlinkSync(flag);
}

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
export const settle = (ms = 400) => new Promise((d) => setTimeout(d, ms));

/** The root's pid and its child's, both put down with the probe. */
export async function harness(t, args, { stubborn = false } = {}) {
  const body = stubborn
    ? "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"
    : "setInterval(()=>{},1000)";
  const inner = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(body)}],{detached:true,stdio:'ignore'}).pid`;
  const root = spawn(
    process.execPath,
    ["-e", `console.log(${inner}); setInterval(() => {}, 1000)`, "--", ...args],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const child = await new Promise((done) =>
    root.stdout.once("data", (b) => done(Number(String(b).trim()))),
  );
  // The stubborn child's SIGTERM handler is armed only once its code runs.
  if (stubborn) await settle(600);
  t.after(() => {
    for (const pid of [root.pid, child])
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
  });
  // The root's birth as the launch records it: a headless row names its process by the pair.
  const born = await birthOf(root.pid);
  // The child's too: a seat holder in the tree is named by its bridge's pair.
  return { root: root.pid, child, born, childBorn: await birthOf(child) };
}

/** The birth time of a pid as ps tells it (null — none). */
export const birthOf = (pid) =>
  new Promise((done) =>
    execFile("ps", ["-o", "lstart=", "-p", String(pid)], (e, out) =>
      done(e ? null : String(out).trim() || null),
    ),
  );

/** A headless row whose seat's stop was confirmed: the observer puts its process out. `born` —
 * the birth the launch recorded (a row without it has no pair to act by). */
export const stoppedRun = (pid, mark, harnessName = "pi", born) => ({
  harness: harnessName,
  standing_id: "seat-run",
  stop_outcome: "stopped",
  dsh: { pid, events: "/nonexistent", mark, ...(born ? { born } : {}) },
});
