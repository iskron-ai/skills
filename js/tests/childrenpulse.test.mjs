// The pulse in the lead's own tool reply (graph @nks/nks-dev, #14775): once per change of who stands.
import assert from "node:assert/strict";
import { test } from "node:test";

import { withPulse } from "../bridge/childrenpulse.ts";
import { stepChildren } from "../bridge/orchestra-children.ts";
import { child, machine } from "./children-kit.mjs";

const reply = () => ({
  jsonrpc: "2.0",
  id: 1,
  result: { content: [{ type: "text", text: "ok" }] },
});
const call = (id = 1) => ({ jsonrpc: "2.0", id, method: "tools/call", params: {} });
const told = (msg = call()) =>
  withPulse(msg, reply())
    .result.content.slice(1)
    .map((c) => c.text);

test("told once, again on a change, silent when empty or for the bridge's own calls", async (t) => {
  process.env.BB_THREAD_ID = "lead";
  t.after(() => delete process.env.BB_THREAD_ID);
  const m = await machine(t, { threads: { lead: { id: "lead" }, one: child("one") } });
  const runs = { k: { realm: "@a/b", state: "ended", room: "r", bb: { bin: m.bin } } };
  const step = () =>
    stepChildren(m.dir, m.base, "key", runs, [{ pid: 1, seats: ["l"], thread: "lead" }], []);
  assert.deepEqual(told(), []);
  await step();
  const [text] = told();
  assert.match(text, /one/);
  assert.match(text, /orchestra status/);
  await step();
  assert.deepEqual(told(), []);
  m.setThread("two", child("two"));
  await step();
  const [both] = told();
  assert.match(both, /one/);
  assert.match(both, /two/);
  m.setThread("one", { archivedAt: "2026-01-01T00:00:00Z" });
  m.setThread("two", { archivedAt: "2026-01-01T00:00:00Z" });
  await step();
  assert.deepEqual(told(), []);
});
