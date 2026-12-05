import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { test } from "node:test";

import { setup } from "./ownseat-kit.mjs";
import { rootPlugin, writeAgents } from "./rootseat-kit.mjs";

// Sanitized from the OpenCode 2.4.3 LAB recording; context is inserted between these events.
const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/opencode-243-execution.json", import.meta.url)),
);
const execution = (type, sessionID) => ({
  ...(recorded.find((event) => event.type === `session.execution.${type}`) ?? {
    type: `session.execution.${type}`,
  }),
  created: Date.now() + 1,
  data: { sessionID },
});

test("the plugin's initial slice and a later stand share the holder's delivery mark", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "UniqueRule", text: "Detail" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    oc.emit(execution("started", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    const first = await oc.turn("root", "go");
    assert.ok(first.system.includes("UniqueRule"), first.system);
    oc.emit(execution("succeeded", "other"));
    oc.emit(execution("succeeded", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    const second = await oc.turn("root", "again");
    assert.ok(!second.system.includes("UniqueRule"), second.system);
    const next = await oc.turn("root", "stand elsewhere", () => [
      { tool: "iskron_stand", input: { realm: "@nks/drugoy", karta: 48, name: "other" } },
    ]);
    assert.equal(next.calls[0]?.error, undefined);
    assert.ok(
      !JSON.stringify(next.calls[0]?.content).includes("UniqueRule"),
      JSON.stringify(next.calls),
    );
  } finally {
    await oc.stop();
  }
});

test("an errored assistant does not consume the inserted slice", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "UniqueRule", text: "Detail" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    oc.emit(execution("started", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    const first = await oc.turn("root", "go");
    assert.ok(first.system.includes("UniqueRule"), first.system);
    oc.emit(execution("failed", "root"));
    oc.emit({ type: "session.idle", data: { sessionID: "root" } });
    await new Promise((resolve) => setImmediate(resolve));
    const next = await oc.turn("root", "next");
    assert.ok(next.system.includes("UniqueRule"), next.system);
  } finally {
    await oc.stop();
  }
});

test("a prepared but interrupted prompt does not consume the slice", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "UniqueRule", text: "Detail" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    await oc.promptLost("root", "interrupted");
    const next = await oc.turn("root", "next");
    assert.ok(next.system.includes("UniqueRule"), next.system);
  } finally {
    await oc.stop();
  }
});

test("compaction arms the next MCP request with context restoration", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    await oc.turn("root", "go");
    const before = s.fake.state.mcpRequests.length;
    await oc.compact("root");
    await oc.turn("root", "after compaction");
    const requests = s.fake.state.mcpRequests.slice(before);
    assert.equal(requests[0]?.restored, "1", JSON.stringify(requests));
  } finally {
    await oc.stop();
  }
});

test("a refused startup read does not mark the holder's slice given", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({
    mind: { rules: [{ seq: 31, name: "UniqueRule" }], refuse: "unavailable" },
  });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    oc.emit(execution("started", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    await oc.turn("root", "go");
    oc.emit(execution("succeeded", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    await s.fake.control({ mind: { rules: [{ seq: 31, name: "UniqueRule" }] } });
    const next = await oc.turn("root", "stand", () => [
      { tool: "iskron_stand", input: { realm: "@nks/drugoy", karta: 48, name: "other" } },
    ]);
    assert.ok(
      JSON.stringify(next.calls[0]?.content).includes("UniqueRule"),
      JSON.stringify(next.calls),
    );
  } finally {
    await oc.stop();
  }
});

test("compaction replaces an unconfirmed startup slice with the fresh rules", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "OldRule" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    const first = await oc.turn("root", "first");
    assert.match(first.system, /OldRule/);
    oc.emit(execution("failed", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    await s.fake.control({ mind: { rules: [{ seq: 31, name: "NewRule" }] } });
    await oc.compact("root");
    const next = await oc.turn("root", "after compaction");
    assert.match(next.system, /NewRule/);
    assert.doesNotMatch(next.system, /OldRule/);
    oc.emit(execution("succeeded", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    const later = await oc.turn("root", "stand", () => [
      { tool: "iskron_stand", input: { realm: "@nks/drugoy", karta: 48, name: "other" } },
    ]);
    assert.doesNotMatch(JSON.stringify(later.calls), /NewRule/);
  } finally {
    await oc.stop();
  }
});

test("refused compaction reread carries only the saved slice without confirming it", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  const rules = [{ seq: 31, name: "OldRule" }];
  await s.fake.control({ mind: { rules } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    await oc.turn("root", "first");
    oc.emit(execution("failed", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    await s.fake.control({ mind: { rules, refuse: "unavailable" } });
    await oc.compact("root");
    const fallback = await oc.turn("root", "after compaction");
    assert.equal((fallback.system.match(/OldRule/g) ?? []).length, 1);
    oc.emit(execution("succeeded", "root"));
    await new Promise((resolve) => setImmediate(resolve));
    await s.fake.control({ mind: { rules: [{ seq: 31, name: "NewRule" }] } });
    const next = await oc.turn("root", "stand", () => [
      { tool: "iskron_stand", input: { realm: "@nks/drugoy", karta: 48, name: "other" } },
    ]);
    assert.match(JSON.stringify(next.calls), /NewRule/);
  } finally {
    await oc.stop();
  }
});
