// The daemon of an installed bridge (install-kit.mjs), alive long enough to decide about the
// orchestrator on a machine with a substitute bb (graph @nks/nks-dev, #14646).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { envOf, write } from "./install-kit.mjs";
import { NODE } from "./status-kit.mjs";

const FAKE_BB = join(dirname(fileURLToPath(import.meta.url)), "fake-bb.mjs");

/** The daemon of the installed bridge, alive long enough to decide; the flag it leaves. */
export async function daemonDecides(s) {
  const bb = s.at("bb");
  write(bb, `#!/bin/sh\nexec "${NODE}" "${FAKE_BB}" "$@"\n`);
  chmodSync(bb, 0o755);
  const env = envOf(s, { ISKRON_ORCHESTRA_DEFAULT: "1", ISKRON_BRIDGE_NO_UPDATE: "1", BB_CLI: bb });
  delete env.ISKRON_ORCHESTRA;
  const dir = s.at(".iskron-bridge");
  const child = spawn(NODE, [s.bridge, "daemon", "--auth-dir", dir], { env, stdio: "ignore" });
  const ended = new Promise((r) => child.once("exit", r));
  const log = join(dir, "run", "daemon.log");
  try {
    for (let i = 0; !(existsSync(log) && / listening /.test(readFileSync(log, "utf8"))); i++) {
      assert.ok(i < 150, "the daemon did not rise");
      await new Promise((r) => setTimeout(r, 100));
    }
    await new Promise((r) => setTimeout(r, 1500));
  } finally {
    child.kill("SIGKILL");
    await ended;
  }
  const flag = join(dir, "run", "orchestra.json");
  return existsSync(flag) ? JSON.parse(readFileSync(flag, "utf8")) : null;
}
