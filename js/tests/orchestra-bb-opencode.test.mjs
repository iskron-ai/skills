// #14720 for OpenCode, as orchestra-bb-pi.test.mjs for pi: the bb CLI (#13430) and the OpenCode
// host (opencode-kit.mjs) are stand-ins; the plugin's thin bridge goes through the daemon that
// raised the launch, and the root's seat is the one that daemon binds to the run (#13212).
import assert from "node:assert/strict";
import { realpathSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite, REALM } from "./dsh-kit.mjs";
import { plugin, REAL_BRIDGE, realBridgesExited, SANDBOX, until } from "./opencode-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

for (const temporary of [false, true])
  test(`bb opencode: ${temporary ? "temporary" : "repository"} invite narrows the root through the machine's daemon and binds its seat`, async (t) => {
    const o = await bb(t);
    o.fake.state.structured = true;
    o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
    o.fake.state.tools = [
      "orient",
      "look",
      "case",
      "channel",
      "me",
      "stand",
      "oracle",
      "collab",
    ].map((s) => ({ name: `iskron_${s}`, description: s, inputSchema: { type: "object" } }));
    const call = invite(1, { ...CALL, capabilities: "oracle,collab" });
    if (temporary) delete call.payload.holon;
    await o.queue([call]);
    assert.match((await o.step()).out, /invite 1: launched/);
    const run = o.run(1);
    if (temporary) {
      assert.equal(dirname(run.worktree), realpathSync("/tmp"));
      t.after(() => rmSync(run.worktree, { recursive: true, force: true }));
    }
    const saved = process.env.ISKRON_BRIDGE_AUTH_DIR;
    process.env.ISKRON_BRIDGE_AUTH_DIR = o.dir;
    const location = { directory: run.worktree };
    let rec;
    try {
      rec = await plugin(
        {
          BB_THREAD_ID: run.bb.thread,
          ISKRON_BRIDGE_PATH: REAL_BRIDGE,
          ISKRON_BRIDGE_NO_UPDATE: "1",
        },
        { location, sessions: [{ id: "root", location }] },
      );
      await until(() => rec.tools().has("iskron_collab"), "the root's profile", 10_000);
      assert.match(rec.said(), /through the machine's bridge daemon/);
      await rec.call("iskron_stand", { realm: REALM, karta: "931" }, "root");
      // The daemon lays the seat onto the row in its tact's order, after the stand's answer.
      await o.until(1, (r) => !!r.standing_id);
      // The children's reads land after the root's own list, by a second bridge (#13267).
      await until(() => rec.tools().has("iskron_look"), "the children's reads", 20_000);
      await assert.rejects(
        rec.call("iskron_look", { realm: REALM, node_id: "#1" }, "root"),
        /oracle,collab/,
      );
    } finally {
      await rec?.stop();
      await realBridgesExited();
      process.env.ISKRON_BRIDGE_AUTH_DIR = saved;
    }
  });
