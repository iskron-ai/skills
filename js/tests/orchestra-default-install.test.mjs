// The refusal given at the installation against the default of the daemon it lays (graph
// @nks/nks-dev, #14646, #14653): `install --no-orchestra` writes the same record as `orchestra
// off`, and neither the daemon, nor a repeated installation, nor an update switches it back on.
// The installed bridge and its daemon in an isolated home, with a substitute bb.
import assert from "node:assert/strict";

import { daemonDecides } from "./daemon-decides.mjs";
import { scene } from "./install-kit.mjs";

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
