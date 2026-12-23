// The refusal given at the installation against the default of the daemon it lays (graph
// @nks/nks-dev, #14646, #14653): `install --no-orchestra` writes the same record as `orchestra
// off`, and neither the daemon, nor a repeated installation, nor an update switches it back on.
// The installed bridge and its daemon in an isolated home, with a substitute bb.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { envOf, scene, write } from "./install-kit.mjs";
import { NODE } from "./status-kit.mjs";

const FAKE_BB = join(dirname(fileURLToPath(import.meta.url)), "fake-bb.mjs");

/** The daemon of the installed bridge, alive long enough to decide; the flag it leaves. */
async function daemonDecides(s) {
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

scene("install --no-orchestra: refused for the daemon, a repeat and an update", async (s) => {
  const first = await s.install(["--no-orchestra"]);
  assert.equal(first.code, 0, first.all);
  const off = { on: false, realms: [] };
  assert.deepEqual(await daemonDecides(s), off);
  const again = await s.install();
  assert.equal(again.code, 0, again.all);
  await s.run(["update"], { file: s.bridge });
  assert.deepEqual(await daemonDecides(s), off);
});

scene(
  "install without the refusal decides nothing: the daemon switches on by default",
  async (s) => {
    const got = await s.install();
    assert.equal(got.code, 0, got.all);
    const flag = await daemonDecides(s);
    assert.deepEqual([flag?.on, flag?.consent?.by], [true, "default"]);
  },
);
