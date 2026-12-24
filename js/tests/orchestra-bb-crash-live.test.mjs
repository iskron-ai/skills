// The live crash probes (graph @nks/nks-dev, node #14888): a cut mid-turn of the continuation
// itself — the thread journal says the host daemon restarted — sleeps the run back on an open
// share and ends it on a closed one, with the runtime untouched and the same thread woken by the
// next word; a journal that cannot be read decides nothing. ISKRON_BRIDGE_PATH points at another
// build.
import assert from "node:assert/strict";
import { test } from "node:test";

import { crash, entry, journals, raised, waitFor } from "./bb-crash-kit.mjs";

/** The continuation's session took the first one's seat back — the `n`-th seat entry, 1-based
 * after the first turn's own. */
async function back(seats, seat, n) {
  const next = await waitFor(() => seats()[n], `the woken turn's seat ${n}`);
  assert.ok(String(next.resumed).startsWith(`${seat.name}--931--`), JSON.stringify(next));
}

test("bb crash on an open share: the run sleeps interrupted and a word wakes the same thread", async (t) => {
  const { o, seat, seats, held, said } = await raised(t);
  const thread = o.run(1).bb.thread;
  // The word wakes the continuation; the cut lands mid-turn of that continuation.
  o.set({ holdMs: 60_000 });
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-c1" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  await back(seats, seat, 1);
  crash(o, journals.restarted);
  const slept = await o.until(
    1,
    (r) => r.state === "dormant" && r.bb?.final === "interrupted",
    30_000,
  );
  assert.equal(slept.bb.exit, "interrupted");
  assert.equal(o.calls("thread stop").length, 1, "the cut runtime is not stopped");
  assert.equal(o.calls("thread archive").length, 0, "the cut thread is not archived");
  assert.equal(held(), 1, "the seat hears by its park again");
  // A word wakes the same thread, on the same seat.
  await o.fake.control({
    ws_say: { name: seat.name, text: "a second word to the seat", id: "w-c2" },
  });
  await said(/invite 1: dormant_woken_seat_\d+, launched/);
  const tells = o.calls("thread tell");
  assert.equal(tells.length, 2, "one tell per word");
  assert.deepEqual(
    tells.map((x) => x.id),
    [thread, thread],
    "the same thread every time",
  );
  await back(seats, seat, 2);
  assert.equal(o.run(1).bb.thread, thread);
});

test("bb crash on a closed share: the run ends by its own hand and the tree goes", async (t) => {
  const { o, seat, seats, entries, said } = await raised(t);
  o.set({ holdMs: 60_000 });
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-c3" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  await back(seats, seat, 1);
  await o.room("open", [
    ...entries,
    entry(4, "progress", {
      line: { key: "probe", verdict: "ok" },
      payload: { verdict: "ok" },
    }),
  ]);
  crash(o, journals.restarted);
  const ended = await o.until(1, (r) => r.state === "ended", 30_000);
  assert.equal(ended.bb.final, "interrupted");
  assert.match(
    ended.why ?? "",
    /bb_ended_interrupted|dormant_no_open_share|dormant_share/,
    JSON.stringify(ended),
  );
  await o.until(1, (r) => r.tree?.state === "removed", 40_000);
});

test("bb crash: a journal the CLI cannot read leaves the run standing, undecided", async (t) => {
  const { o, seat, seats, said } = await raised(t);
  o.set({ holdMs: 60_000 });
  await o.fake.control({ ws_say: { name: seat.name, text: "a word to the seat", id: "w-c4" } });
  await said(/invite 1: dormant_woken_seat_1, launched/);
  await back(seats, seat, 1);
  o.set({ log: "down" });
  crash(o, journals.restarted);
  await new Promise((d) => setTimeout(d, 8_000)); // two observer passes over the erroring thread
  const r = o.run(1);
  assert.ok(
    r.state === "launched" || r.state === "raised",
    `the unread journal ends nothing: ${JSON.stringify(r)}`,
  );
  assert.equal(r.bb?.final, undefined);
  assert.equal(o.calls("thread stop").length, 1, "the runtime is not stopped on an unread journal");
  assert.equal(o.calls("thread log").length > 0, true, "the journal was tried");
});
