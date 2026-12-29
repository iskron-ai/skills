// #14720: the bb CLI (#13430) and pi host (#4701) are stand-ins. The daemon, extension and its thin bridge
// run the shipped protocol against fake NKS in the worktree chosen by the adapter.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE, BUILT_EXTENSION } from "./built.mjs";
import { invite, REALM } from "./dsh-kit.mjs";
import { seatName } from "./fake-seat.mjs";

test("bb pi: one invite pins the brief, the three tools and a seat on the same daemon", async (t) => {
  const o = await bb(t);
  o.describe((body) => {
    body.harnesses.pi = body.harnesses.opencode;
  });
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.tools = ["orient", "look", "case", "channel", "me", "stand", "oracle", "collab"].map(
    (s) => ({
      name: "iskron_" + s,
      description: s,
      inputSchema: { type: "object" },
    }),
  );
  // The machine's held seat as the bridge writes it, its server named: a narrow session has no
  // settings tools and learns the graph's rN from the api found by that record (#12111, #15405).
  const hold = join(o.dir, "standings", "probe-1.hold");
  const held = JSON.parse(readFileSync(hold, "utf8"));
  writeFileSync(hold, JSON.stringify({ ...held, server: `${o.fake.base}/mcp` }));
  await o.queue([invite(1, { ...CALL, harness: "pi", capabilities: "oracle,collab" })]);
  const result = await o.step();
  assert.match(result.out, /invite 1: launched/);
  const run = o.run(1);
  assert.equal(run.bb_capabilities, "oracle,collab");
  assert.match(o.spawns()[0].prompt, /iskron_collab/);
  const cwd = process.cwd();
  const saved = process.env;
  process.env = {
    ...saved,
    HOME: o.dir,
    BB_THREAD_ID: run.bb.thread,
    ISKRON_BRIDGE_AUTH_DIR: o.dir,
    ISKRON_BRIDGE_PATH: saved.ISKRON_BRIDGE_PATH || BUILT_BRIDGE,
  };
  process.chdir(run.worktree);
  const handlers = {},
    tools = new Map(),
    notes = [];
  const ctx = { cwd: run.worktree, hasUI: true, ui: { notify: (s) => notes.push(s) } };
  try {
    const factory = (await import(process.env.ISKRON_EXTENSION || BUILT_EXTENSION)).default;
    factory({
      on: (event, fn) => (handlers[event] ??= []).push(fn),
      registerTool: (spec) => tools.set(spec.name, spec),
      registerFlag: () => {},
      getFlag: () => undefined,
      getActiveTools: () => [...tools.keys()],
      setActiveTools: () => {},
    });
    for (const fn of handlers.session_start) await fn({}, ctx);
    assert.deepEqual(
      [...tools.keys()].sort(),
      ["iskron_collab", "iskron_oracle", "iskron_stand"],
      notes.join("\n"),
    );
    const seat = await tools
      .get("iskron_stand")
      .execute("call", { realm: REALM, karta: "931" }, undefined, undefined, ctx);
    const id = seatName(seat.details.structuredContent?.seats?.[0]);
    assert.ok(id, JSON.stringify(seat.content));
    // The daemon lays the seat onto the row in its tact's order, after the stand's answer.
    await o.until(1, (r) => r.standing_id === id);
  } finally {
    for (const fn of handlers.session_shutdown ?? []) await fn({}, ctx);
    process.chdir(cwd);
    process.env = saved;
  }
});
