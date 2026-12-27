// #15287: 1006 followed by a failed mux upgrade (8.46.3); #8620 subscription protocol.
import assert from "node:assert/strict";
import { test } from "node:test";

import { raised, waitFor } from "./bb-crash-kit.mjs";
import { attachMux } from "./fake-mux.mjs";
import { channelOf } from "./mux-kit.mjs";

async function outage(t, env = {}) {
  let mux;
  const scene = await raised(t, env, {
    waiting: true, // no automatic unfinished-turn wake (#15067)
    prepare(fake) {
      mux = attachMux(fake);
    },
  });
  const { o, seat } = scene;
  const chan = channelOf(o.fake, seat.name);
  assert.ok(mux.subOf(chan), "the seat is subscribed before the break");
  mux.mode = "down";
  mux.drop();
  await waitFor(() => mux.attempts.some((a) => a.answered === 503), "503 on reconnect");
  const step = await o.step();
  assert.equal(o.run(1).state, "dormant", step.out);
  return { ...scene, mux, chan };
}

test("bb parked: a stop order after reconnect is carried without waking", async (t) => {
  const { o, seat, mux, chan } = await outage(t);
  mux.mode = "mux";
  await waitFor(() => mux.subOf(chan), "subscription");
  const id = "ord-reconnect";
  await o.fake.control({
    stop_order: {
      id,
      standing_id: seat.standing,
      realm: "@nks/nks-dev",
      karta_seq: 931,
      frame: false,
    },
  });
  const order = o.fake.state.orders.list.get(id);
  // fake-orders.mjs, LAB 8.38.1 T8-live3, with the mux channel address.
  mux.push({
    type: "stop",
    order_id: id,
    standing_id: seat.standing,
    to_standing_id: seat.standing,
    reason_code: order.reason_code,
    by: order.by,
    issued_at: order.issued_at,
    ack_window_seconds: 60,
    channel_id: chan,
    sub: mux.subOf(chan),
  });
  await waitFor(() => o.fake.state.orders.list.get(id).state === "stopped", "confirmed stop");
  await o.step();
  assert.equal(o.run(1).state, "ended");
  assert.equal(mux.subOf(chan), undefined);
  assert.equal(o.calls("thread tell").length, 0);
});

test("bb parked: revocation after reconnect ends the sleep", async (t) => {
  const { o, mux, chan } = await outage(t);
  mux.mode = "mux";
  await waitFor(() => mux.subOf(chan), "subscription");
  mux.endSub(chan, 4004, "revoked:person");
  await o.step();
  assert.equal(o.run(1).why, "dormant_seat_stopped");
  assert.equal(mux.subOf(chan), undefined);
  assert.equal(o.calls("thread tell").length, 0);
});

test("bb parked: a returning session takes over the reconnect", async (t) => {
  // Exercise the first resume: the default 4–5 s retry can outlast its 4 s hello wait.
  const { o, seat, seats, mux, chan } = await outage(t, { ISKRON_CHANNEL_FLAP_MS: "1500" });
  o.set({ holdMs: 60_000 });
  await o.tell(o.run(1).bb.thread, "return");
  mux.mode = "mux";
  await waitFor(() => seats().length > 1, "returning seat");
  assert.equal(seats()[1].threadId, seat.threadId);
  assert.ok(String(seats()[1].resumed).startsWith(`${seat.name}--931--`));
  await waitFor(() => mux.subOf(chan), "live subscription");
  assert.equal(mux.say(seat.name, "live word"), chan);
  await waitFor(() => mux.queues.get(chan)?.length === 0, "live session acknowledged");
  await o.step();
  assert.equal(o.calls("thread tell").length, 1, "only the manual return");
});

for (const timing of ["during", "after"]) {
  test(`bb parked: one word ${timing} outage wakes the same thread once`, async (t) => {
    const { o, seat, mux, chan, said } = await outage(t);
    const thread = o.run(1).bb.thread;
    const send = () => assert.equal(mux.say(seat.name, "wake me", "park-retry"), chan);
    if (timing === "during") send();
    mux.mode = "mux";
    await waitFor(() => mux.subOf(chan), "same channel resubscribed");
    if (timing === "after") {
      const previous = mux.subOf(chan);
      mux.drop();
      await waitFor(() => mux.subOf(chan) && mux.subOf(chan) !== previous, "second reconnect");
      send();
    }
    await said(/invite 1: dormant_woken_seat_1, launched/);
    await o.step();
    assert.equal(o.run(1).bb.thread, thread);
    assert.equal(o.calls("thread tell").length, 1);
    assert.equal(o.run(1).wakes, 1);
  });
}
