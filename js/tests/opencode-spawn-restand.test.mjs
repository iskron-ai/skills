// A repeated iskron_stand on the auto-seated launch (graph @nks/nks-dev, #13942, #9970): the plugin
// took the seat at the session's start with its spawned_for pair; an old local ritual made the model
// call iskron_stand again with status, model and the same pair. The plugin passed the pair on, the
// busy line's answer carried no register receipt, and the receipt check threw out of the tool —
// the turn died as the provider's internal error. Now the busy line goes without the pair, and a
// refused receipt is the call's own result (isError), never a throw. Real plugin and bridges
// (rootseat-kit.mjs) against the fake server; ISKRON_OPENCODE_PLUGIN aims it at an older build.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { test } from "node:test";

import { launchEnv, noPairEcho } from "./fake-addresses.mjs";
import { setup } from "./ownseat-kit.mjs";
import { COVER, rootPlugin, writeAgents } from "./rootseat-kit.mjs";

const pair = { invite: 7, room: 1317 };

test(
  "#13942: a stand with status and model and the same pair after the auto-seat goes without the pair and asks no launch receipt",
  { timeout: 90_000 },
  async (t) => {
    const s = await setup(t);
    const project = realpathSync(s.cwd);
    writeAgents(project, COVER);
    s.fake.state.structured = true;
    s.fake.state.futureArgs.iskron_channel = ["spawned_for"];
    s.fake.state.futureArgs.iskron_stand = ["spawned_for"];
    const oc = await rootPlugin(s, project);
    try {
      oc.create("spawn-root", { emit: false });
      await oc.turn("spawn-root", `iskron/spawned_for: ${launchEnv(pair)}\nhello`);
      const r = await oc.turn("spawn-root", "next", () => [
        {
          tool: "iskron_stand",
          input: {
            realm: "nks-dev",
            status: "работаю по делу",
            model: "anthropic/claude-opus-5-6",
            spawned_for: pair,
          },
        },
      ]);
      const [call] = r.calls;
      // Whatever the bridge answers the call itself, no launch receipt is demanded of it.
      const said = `${call.error ?? ""}${call.content ?? ""}`;
      assert.doesNotMatch(said, /не подтвердил spawned_for|did not confirm spawned_for/, said);
      // The session lives on: its next turn runs and its seat still holds.
      const next = await oc.turn("spawn-root", "after");
      assert.ok(next, "the next turn ran");
    } finally {
      await oc.stop();
    }
  },
);

// The receipt refused before the seat was claimed is remembered; every later taking call of the
// session is refused by it — as the call's result with isError, never a throw out of the tool.
test(
  "#13942: a launch whose receipt was refused refuses later stand and connect as results, never throws",
  { timeout: 90_000 },
  async (t) => {
    const s = await setup(t);
    const project = realpathSync(s.cwd);
    writeAgents(project, COVER);
    s.fake.state.registerFields = noPairEcho; // register never echoes the pair: the receipt is refused
    s.fake.state.richTools = true; // iskron_channel listed: its connect is a taking call too
    s.fake.state.futureArgs.iskron_channel = ["spawned_for"];
    const oc = await rootPlugin(s, project);
    try {
      oc.create("spawn-bad", { emit: false });
      await assert.rejects(oc.turn("spawn-bad", `iskron/spawned_for: ${launchEnv(pair)}\nhello`));
      const ctx = { sessionID: "spawn-bad", agent: "build", messageID: "m-x", id: "c-x" };
      for (const [tool, input] of [
        ["iskron_stand", { realm: "nks-dev", karta: "931" }],
        ["iskron_channel", { realm: "nks-dev", action: "connect" }],
      ]) {
        const t = oc.tools().get(tool);
        assert.ok(t, `${tool} listed: ${[...oc.tools().keys()].join(", ")}`);
        const out = await t.execute(input, ctx).catch((e) => ({ thrown: e.message }));
        assert.equal(out.thrown, undefined, `${tool} threw: ${out.thrown}`);
        assert.equal(out.isError, true, `${tool}: ${JSON.stringify(out)}`);
        assert.match(String(out.content), /spawned_for|Подъём не подтверждён/, out.content);
      }
    } finally {
      await oc.stop();
    }
  },
);
