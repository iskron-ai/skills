import assert from "node:assert/strict";
import { test } from "node:test";

import { receive } from "../bridge/mux-receive.ts";
import { deliver, newSub } from "../bridge/muxsub.ts";
import { holdSocket } from "../shared/channel.ts";
import { deliveryKeys } from "../shared/seen.ts";

const row = {
  type: "message",
  realm: "r1",
  channel_seq: 3,
  sub: 4,
  seq: 1,
  frame_seq: 11,
  to: { realm: "r1", standing_seq: 9 },
  body: "test",
};
test("incomplete delivery waits for the exact frame; stale response cannot ack a new subscription", async (t) => {
  const { s, got } = subscription();
  s.o.url = "ws://fake/api/places/v1/channel/ws/fake";
  const acks = [];
  let swap = false;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "http://fake/api/places/v1/channel/msg/fake/11?realm=r1");
    if (swap) s.sub = "5";
    return Response.json(row);
  });
  const cut = { ...row, body: undefined, incomplete: true };
  await receive(s, cut, (f) => acks.push(f.seq));
  assert.deepEqual(acks, [1]);
  assert.equal(got[0].body, "test");
  swap = true;
  const next = { ...cut, seq: 2 };
  await receive(s, next, (f) => acks.push(f.seq));
  assert.deepEqual(acks, [1]);
});
function subscription() {
  const got = [];
  const s = newSub("fake", { onFrame: (_, f) => got.push(f) });
  Object.assign(s, { channel: "3", sub: "4", live: true, standings: ["r1/s9", "r2/s9"] });
  return { s, got };
}
test("wrong graph on a full read cannot advance or block another subscription", async (t) => {
  const { s, got } = subscription();
  s.o.url = "ws://fake/api/places/v1/channel/ws/fake";
  const other = subscription();
  let release;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const acks = [];
  const pending = receive(s, { ...row, incomplete: true }, () => acks.push("wrong"));
  await receive(other.s, row, () => acks.push("other"));
  release(Response.json({ ...row, realm: "r2", to: { realm: "r2", standing_seq: 9 } }));
  await pending;
  assert.deepEqual(acks, ["other"]);
  assert.equal(s.nextSeq, 1);
  assert.equal(got.length, 0);
  assert.ok(s.gap);
});
test("a missing door or failed dispatch leaves the prefix pending for replay", async () => {
  for (const fail of [
    () => false,
    () => {
      throw new Error("dispatch failed");
    },
  ]) {
    const { s } = subscription();
    const acks = [];
    s.o.onFrame = fail;
    await receive(s, row, (f) => acks.push(f.seq));
    assert.deepEqual(acks, []);
    assert.equal(s.nextSeq, 1);
    assert.equal(s.seen.size, 0);
    assert.ok(s.gap);
    s.o.onFrame = () => true;
    await receive(s, row, (f) => acks.push(f.seq));
    assert.deepEqual(acks, [1]);
  }
});
test("mixed legacy addresses cannot travel beside a valid public address", () => {
  const old = "12345678123412341234123456789012";
  for (const delta of [
    { to: { ...row.to, id: old } },
    { room: { realm: "r1", seq: 2, entry_id: 3, id: old } },
    { channel_id: old },
    { from_standing_id: old },
    { message_seq: old },
  ]) {
    const { s, got } = subscription();
    assert.equal(deliver(s, { ...row, ...delta }), false);
    assert.equal(got.length, 0);
  }
});
test("direct socket closes on a refused delivery before the next message", async (t) => {
  const socket = new EventTarget();
  const sent = [];
  socket.send = (text) => sent.push(JSON.parse(text));
  socket.close = t.mock.fn();
  t.mock.method(globalThis, "WebSocket", function () {
    return socket;
  });
  const received = [];
  const holder = holdSocket({
    url: "ws://fake",
    onFrame: (_, f) => {
      received.push(f.type);
      return f.type !== "message";
    },
  });
  t.after(() => holder.close());
  socket.dispatchEvent(new Event("open"));
  const send = (f) =>
    socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(f) }));
  assert.deepEqual(sent, [{ type: "subscribe", public_addresses: "public-addresses-v1" }]);
  send({
    type: "hello",
    public_addresses: "public-addresses-v1",
    channel_seq: 3,
    standings: [{ ...row.to, standing: "@a:seat", channel_seq: 3, holder_gen: 1 }],
  });
  send(row);
  send({ ...row, frame_seq: 12 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(received, ["hello", "message"]);
  assert.equal(socket.close.mock.callCount(), 1);
});
test("a stale life check or end cannot reach a new holder", () => {
  const { s, got } = subscription();
  s.generations.set("r1/s9", 3);
  for (const type of ["life_check", "standing_ended", "stop"]) {
    const control = { type, realm: "r1", standing_seq: 9, channel_seq: 3, sub: 4, holder_gen: 3 };
    deliver(s, { ...control, holder_gen: 2 });
    deliver(s, { ...control, sub: 1 });
    deliver(s, control);
  }
  assert.equal(got.length, 3);
  assert.ok(got.every((f) => f.holder_gen === 3));
});
test("delivery keys distinguish channel and graph, independently of transport", () => {
  assert.ok(deliveryKeys(row).length);
  for (const change of [{ realm: "r2" }, { channel_seq: 8 }]) {
    assert.notDeepEqual(deliveryKeys(row), deliveryKeys({ ...row, ...change }));
  }
  assert.deepEqual(deliveryKeys(row), deliveryKeys({ ...row, seq: 7, sub: 5 }));
});
test("gap blocks only this subscription; resume at missing position and ignore late delivery", () => {
  const { s, got } = subscription();
  for (const change of [
    { realm: undefined },
    { frame_seq: 0 },
    { to: { realm: "r1", standing_seq: 8 } },
    { sub: 2 },
    { channel_seq: 4 },
    { seq: 2 },
  ]) {
    assert.equal(deliver(s, { ...row, ...change }), false);
  }
  assert.equal(got.length, 0);
  assert.equal(deliver(subscription().s, row), true);
  assert.equal(deliver(s, row), true);
  assert.equal(deliver(s, { ...row, seq: 2 }), true);
  assert.equal(deliver(s, { ...row, realm: "r2", seq: 3 }), false);
  assert.equal(deliver(s, { ...row, room: { realm: "r2", seq: 5, entry_id: 7 }, seq: 3 }), false);
  assert.equal(
    deliver(s, { ...row, realm: "r2", to: { realm: "r2", standing_seq: 9 }, seq: 3 }),
    true,
  );
  assert.equal(got.length, 2);
  assert.equal(got[0].channel_seq, 3);
  assert.equal(got[0].sub, undefined);
});
