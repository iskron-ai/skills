// The force stop of a headless run (graph @nks/nks-dev, #7522, #12906): SIGTERM to the run's tree,
// past the grace SIGKILL to what survives — Codex's and agy's tool commands outlive their harness
// in groups of their own — and the stop done only when every captured process is gone. A process
// holding another live session's seat is never put out.
import assert from "node:assert/strict";
import { test } from "node:test";

import { alive, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "500";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const order = await import("../bridge/orchestra-headless-order.ts").catch(() => ({}));

const MARK = 'iskron_run="orchestra-6c1f0b2a-3d4e-4f5a-8b6c-222222222222"';
const row = (p) => ({
  harness: "codex",
  standing_id: "seat-run",
  dsh: { pid: p.root, born: p.born, events: "/nonexistent", mark: MARK },
});
const launched = ["exec", "--json", "-c", MARK, "brief"];

test("headless force: a tool command surviving SIGTERM gets SIGKILL past the grace; then the stop is done", async (t) => {
  const ours = await harness(t, launched, { stubborn: true });
  proc.exits.clear();
  const run = row(ours);
  await proc.dshTerminate(run, "order");
  await settle();
  assert.equal(alive(ours.root), false);
  assert.equal(alive(ours.child), true, "the stubborn tool command outlives SIGTERM");
  await settle(600); // past the grace
  await proc.confirmStop(run);
  await settle();
  assert.equal(alive(ours.child), false, "no orphan stays");
  assert.ok(run.dsh.forced?.pids.includes(ours.child), JSON.stringify(run.dsh));
  assert.equal(await proc.confirmStop(run), true);
  assert.equal(run.dsh.terminated, "order");
});

test("headless force: the order's stop — stopped once the harness and its tool command are gone", async (t) => {
  assert.equal(typeof order.forceStop, "function", "the order's force stop of a headless run");
  const ours = await harness(t, launched, { stubborn: true });
  proc.exits.clear();
  const run = row(ours);
  const got = await order.forceStop(run, () => [
    { pid: process.pid, seats: ["other"], ids: ["seat-other"] },
  ]);
  assert.deepEqual(got, { state: "stopped", reason: "harness_gone" });
  assert.equal(alive(ours.root), false);
  assert.equal(alive(ours.child), false);
});

test("headless force: a bridge of the tree holding another live seat — failed, nothing put out", async (t) => {
  assert.equal(typeof order.forceStop, "function");
  const ours = await harness(t, launched);
  proc.exits.clear();
  const run = row(ours);
  const got = await order.forceStop(run, () => [
    { pid: ours.child, born: ours.childBorn, seats: ["other"], ids: ["seat-other"] },
  ]);
  assert.equal(got.state, "failed");
  assert.match(got.reason, /^serves_other_session /);
  assert.equal(alive(ours.root), true);
  assert.equal(alive(ours.child), true);
});

test("headless force: no holders read — failed, nothing put out", async (t) => {
  assert.equal(typeof order.forceStop, "function");
  const ours = await harness(t, launched);
  proc.exits.clear();
  const got = await order.forceStop(row(ours), () => {
    throw new Error("unread");
  });
  assert.deepEqual(got, { state: "failed", reason: "seat_holders_unread" });
  assert.equal(alive(ours.root), true);
});
