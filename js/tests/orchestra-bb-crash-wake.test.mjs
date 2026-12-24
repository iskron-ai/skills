// The wake probes of the bb crash (graph @nks/nks-dev, node #14888): a tell that never reached
// bb is no attempt — the parked seat keeps its socket and its words, the row keeps its sleep, and
// the same word is told again once bb is back, exactly once; a thread bb no longer knows ends the
// run at once, as before. ISKRON_BRIDGE_PATH points at another build.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";

import { raised } from "./bb-crash-kit.mjs";

test("bb away: the wake is no attempt, the seat keeps its socket, the word goes once bb is back", async (t) => {
  const { o, seat, held, said } = await raised(t);
  await o.fake.control({
    ws_say: { name: seat.name, text: "a word while bb is away", id: "w-e1" },
  });
  o.set({ bb: "down" });
  for (let i = 0; i < 4; i++) {
    await o.step();
    assert.equal(o.run(1).state, "dormant", `tact ${i}: the sleep stands`);
    assert.equal(held(), 1, `tact ${i}: the park holds the seat's socket`);
  }
  assert.equal(o.run(1).wakes ?? 0, 0, "an unreachable wake is not counted");
  assert.equal(o.run(1).dormant.wake_fails, undefined, "not an attempt either");
  assert.equal(o.calls("thread tell").length, 0, "the word never reached bb");
  // bb is back: the same words wake the same thread, one tell, one wake counted.
  await o.fake.control({
    ws_say: { name: seat.name, text: "another word while bb is away", id: "w-e2" },
  });
  o.set({ bb: null });
  await said(/invite 1: dormant_woken_seat_2, launched/);
  assert.equal(o.calls("thread tell").length, 1, "the word went exactly once");
  assert.equal(o.run(1).wakes, 1);
});

test("bb away: a thread bb no longer knows ends the run at once, as before", async (t) => {
  const { o, seat, said } = await raised(t);
  const state = JSON.parse(readFileSync(o.state, "utf8"));
  delete state.threads[o.run(1).bb.thread];
  writeFileSync(o.state, JSON.stringify(state, null, 2));
  await o.fake.control({
    ws_say: { name: seat.name, text: "a word to a gone thread", id: "w-e3" },
  });
  await said(/invite 1: dormant_woken_seat_1, bb_tell_1/);
  const r = await o.until(1, (x) => x.state === "ended", 30_000);
  assert.match(r.why ?? "", /wake_failed_bb_tell_1/, JSON.stringify(r));
});

test("bb hangs up on the tell: the word may have gone — an attempt, neither unreachable nor a refusal", async (t) => {
  const { o, seat, held, said } = await raised(t);
  o.set({ bb: "hangup" });
  await o.fake.control({
    ws_say: { name: seat.name, text: "a word into a broken answer", id: "w-e4" },
  });
  await said(/invite 1: dormant_woken_seat_1, bb_tell_lost/);
  const r = o.run(1);
  assert.equal(r.state, "dormant", "one lost answer does not end the run");
  assert.equal(r.dormant.wake_fails?.count, 1, "it is counted: the retries are bounded");
  assert.equal(held(), 1, "the park holds the seat's socket");
});
