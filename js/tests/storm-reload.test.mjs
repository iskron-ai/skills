import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { test } from "node:test";

import { setup } from "./ownseat-kit.mjs";
import { rootPlugin, writeAgents } from "./rootseat-kit.mjs";

// The rules stand in the request, not in the history (graph @nks/nks-dev, #14574): a plugin loaded
// anew has them no more. Its bridge gives them again by one read, however many requests follow; the
// sessions of one daemon share that read (#11351, agent-store.test.mjs).
test("after a plugin reload an existing root has its rules again, by one read", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "Правило", body: "Тело правила" }] } });
  const first = await rootPlugin(s, project);
  first.create("root");
  assert.match((await first.turn("root", "first")).system, /Тело правила/);
  await first.stop();
  const count = () =>
    s.fake.state.calls.filter(
      (c) => c.name === "iskron_search" && c.arguments?.attrs_filter === "slice:agents,ways",
    ).length;
  const before = count();
  assert.equal(before, 1);
  const next = await rootPlugin(s, project, {}, [{ id: "root" }]);
  try {
    for (const text of ["after reload", "and on"])
      assert.match((await next.turn("root", text)).system, /Тело правила/);
    assert.equal(count(), before + 1);
  } finally {
    await next.stop();
  }
});
