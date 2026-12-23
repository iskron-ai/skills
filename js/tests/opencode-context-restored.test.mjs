import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { test } from "node:test";

import { setup } from "./ownseat-kit.mjs";
import { rootPlugin, writeAgents } from "./rootseat-kit.mjs";

test("compaction arms the next MCP request with context restoration", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ richTools: true });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    await oc.turn("root", "go");
    const before = s.fake.state.mcpRequests.length;
    await oc.compact("root");
    // The rules come from the bridge's store: the first request is the agent's own.
    await oc.turn("root", "after compaction", () => [
      { tool: "iskron_channel", input: { action: "list", realm: "@nks/nks-dev" } },
    ]);
    const requests = s.fake.state.mcpRequests.slice(before);
    assert.equal(requests[0]?.restored, "1", JSON.stringify(requests));
  } finally {
    await oc.stop();
  }
});
