// Skill corpus of a satellite seat (graph @nks/nks-dev, #12115): the plugin refuses a skill
// outside the satellite corpus in a satellite session; a root session loads any skill.
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { SATELLITE_SKILLS } from "../delivery/index.ts";
import { REPO } from "./built.mjs";
import { plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

test("every satellite corpus name is a skill of the set", () => {
  for (const s of SATELLITE_SKILLS)
    assert.ok(existsSync(join(REPO, "skills", s, "SKILL.md")), `no skill ${s}`);
});

test("a satellite session loads only the satellite corpus; a root loads any skill", async (t) => {
  const { fake, cwd } = await setup(t);
  fake.state.richTools = true;
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    {
      location: { directory: cwd },
      sessions: [
        { id: "root", location: { directory: cwd } },
        { id: "child", parentID: "root", location: { directory: cwd } },
      ],
    },
  );
  let n = 0;
  const load = async (sessionID, id) => {
    const call = { tool: "skill", sessionID, agent: "build", messageID: "m", id: `k${++n}` };
    for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb({ ...call, input: { id } });
  };
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "corpus-root" }, "root");
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931" }, "child");
    assert.ok(fake.state.capsHeaders.includes("graph,case"), "the child's bridge named graph,case");
    await assert.rejects(load("child", "establish-mcp"), /establish-mcp.*writing/s);
    await load("child", "writing");
    await load("root", "establish-mcp");
  } finally {
    await rec.stop();
  }
});
