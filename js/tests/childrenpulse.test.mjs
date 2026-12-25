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
  assert.doesNotMatch(text, /orchestra status/);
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

test("ambiguous launch and retry reach the caller before a seat exists", async (t) => {
  const m = await machine(t, {});
  const r = {
    realm: "@a/b",
    room: "r",
    invite: 7,
    karta: 5,
    author: "@u:lead",
    at: new Date().toISOString(),
    state: "ambiguity",
    launch_unclear: true,
    why: "exec_terminal_create_unknown",
  };
  const lead = { pid: 1, seats: ["l"], addresses: [r.author] };
  const { pulseOf } = await import("../bridge/orchestra-children.ts");
  const step = async () => {
    await stepChildren(m.dir, m.base, "key", { k: r }, [lead], [r.realm]);
    return pulseOf(lead)[0];
  };
  assert.equal((await step())?.kind, "unclear");
  Object.assign(r, {
    state: "preparing",
    launch_unclear: false,
    relaunch: { fails: 1 },
    why: "bb_spawn_failed_1",
  });
  assert.equal((await step())?.kind, "retry");
  r.standing_id = "s";
  assert.equal(await step(), undefined);
});
