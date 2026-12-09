// Stand-in harness processes for the headless stop probes (graph @nks/nks-dev, #12904, #12906):
// a root whose argv carries what the probe names, with one child leading a group of its own —
// the MCP server or a tool command; `stubborn` — the child pays no heed to SIGTERM.
import { spawn } from "node:child_process";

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
  return { root: root.pid, child };
}

/** A headless row whose seat's stop was confirmed: the observer puts its process out. */
export const stoppedRun = (pid, mark, harnessName = "pi") => ({
  harness: harnessName,
  standing_id: "seat-run",
  stop_outcome: "stopped",
  dsh: { pid, events: "/nonexistent", mark },
});
