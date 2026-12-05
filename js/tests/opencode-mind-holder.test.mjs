import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { test } from "node:test";

import { setup } from "./ownseat-kit.mjs";
import { rootPlugin, writeAgents } from "./rootseat-kit.mjs";

test("the plugin's initial slice and a later stand share the holder's delivery mark", async (t) => {
  const s = await setup(t);
  const project = realpathSync(s.cwd);
  writeAgents(project);
  await s.fake.control({ mind: { rules: [{ seq: 31, name: "UniqueRule", text: "Detail" }] } });
  const oc = await rootPlugin(s, project);
  try {
    oc.create("root");
    const first = await oc.turn("root", "go");
    assert.ok(first.system.includes("UniqueRule"), first.system);
    oc.emit({
      type: "message.updated",
      data: {
        sessionID: "other",
        info: { role: "assistant", time: { created: Date.now() + 1, completed: Date.now() + 2 } },
      },
    });
    oc.emit({
      type: "message.updated",
      data: {
        sessionID: "root",
        info: {
          role: "assistant",
          time: { created: 1, completed: Date.now() + 2 },
        },
      },
    });
    oc.emit({
      type: "message.updated",
      data: {
        sessionID: "root",
        info: {
          role: "assistant",
          time: { created: Date.now() + 1, completed: Date.now() + 2 },
        },
      },
    });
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
    const first = await oc.turn("root", "go");
    assert.ok(first.system.includes("UniqueRule"), first.system);
    oc.emit({
      type: "message.updated",
      data: {
        sessionID: "root",
        info: {
          role: "assistant",
          time: { created: Date.now() + 1, completed: Date.now() + 2 },
          error: { name: "MessageAbortedError", data: { message: "aborted" } },
        },
      },
    });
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
