// The start of a process the bridge raises itself (graph @nks/nks-dev, nodes #10777, #12904):
// detached in the run's tree, its output into the run's private files, the call's pair in the
// spawned-for environment variable and no raising consent. Its exit is recorded by pid.
import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";

import { envName, SPAWNED_FOR_ENV } from "../delivery/index.ts";
import { children, exits } from "./orchestra-dsh-proc.ts";
import type { Run } from "./orchestra-runs.ts";

/** The started process's pid; null — it did not start. */
export async function spawnOwn(
  run: Run,
  got: { bin: string; argv: string[]; events: string; stderr: string },
): Promise<number | null> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    [SPAWNED_FOR_ENV]: JSON.stringify({ invite: run.pair ?? run.invite, room: run.room }),
  };
  delete env[envName("ORCHESTRA")]; // the raised agent's bridge gets no raising consent
  const out = openSync(got.events, "a", 0o600),
    err = openSync(got.stderr, "a", 0o600);
  let child;
  try {
    child = spawn(got.bin, got.argv, {
      cwd: run.worktree,
      env,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", out, err],
    });
  } finally {
    closeSync(out);
    closeSync(err);
  }
  const started = await new Promise<number | null>((resolve) => {
    child.once("spawn", () => resolve(child.pid ?? null));
    child.once("error", () => resolve(null));
  });
  if (!started) return null;
  children.add(started);
  child.once("exit", (code, signal) => {
    children.delete(started);
    exits.set(started, code !== null ? String(code) : `${signal}`);
  });
  child.unref();
  return started;
}
