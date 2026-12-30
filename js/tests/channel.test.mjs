// Probe for the shared channel discipline (js/shared/channel.ts) — the drop
// machine every holder of a standing socket runs. Two orderings the wire will
// not produce on demand are imitated at the seam where the holder meets the
// runtime: globalThis.WebSocket is replaced before the source is imported.
//
//   • the late dead-token code: `error` first (a guess — 1006 after 500 ms),
//     then the real `close` code landing after that guess. A holder that
//     parses the drop once, first-come, throws away the one code it must never
//     miss and reopens on a token the service has already refused — silently.
//   • three fast drops against a live service: the grant is alive, so the place
//     is kept and reopened slower, and the doer is told once — leaving would
//     throw a live standing away, silence would keep the doer looking reachable.
//
// ISKRON_CHANNEL_SOURCE points the probe at another copy of the source (a past
// revision) to show it red.
//
// The source is imported directly (Node strips the types); the bundle carries
// the same code, and check-js holds the two together.
import assert from "node:assert/strict";
import { test } from "node:test";

import { PUBLIC } from "./fake-addresses.mjs";

const sockets = [];
class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.listeners = new Map();
    sockets.push(this);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  close() {
    this.readyState = 3;
  }
  fire(type, event = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, ...event });
  }
}
Object.defineProperty(globalThis, "WebSocket", {
  value: FakeWebSocket,
  writable: true,
  configurable: true,
});

process.env.ISKRON_CHANNEL_FLAP_MS = "400,1600"; // read at import: short flap pauses for the probe
const { holdSocket, DEAD_TOKEN_CODES, EVICTED_CODE, STOPPED_CODE } = await import(
  process.env.ISKRON_CHANNEL_SOURCE || "../shared/channel.ts"
);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** A hello the holder confirms: the agreed version, the channel and its one seat (#15404). */
const HELLO = {
  type: "hello",
  public_addresses: PUBLIC,
  channel_seq: 1,
  standings: [
    { realm: "r5", standing_seq: 1, channel_seq: 1, holder_gen: 1, standing: "@tester:tok" },
  ],
};

for (const code of DEAD_TOKEN_CODES) {
  test(`a ${code} close arriving after the 1006 guess is not spent — no reopen, one loud call`, async () => {
    sockets.length = 0;
    const dead = [];
    const holder = holdSocket({
      url: "ws://127.0.0.1:9/channel/ws/tok",
      onFrame: () => {},
      onDeadToken: (c) => dead.push(c),
      onServiceAlive: () => assert.fail("a dead token must not be read as flapping"),
    });
    const first = sockets[0];
    assert.ok(first, "the holder must construct its socket at once");
    first.fire("error");
    await delay(800); // later than the 500 ms the guess waits: the reopen timer is already armed
    first.fire("close", { code });
    await delay(2500); // past the 2 s reopen delay: a swallowed code would show as a second socket
    assert.deepEqual(dead, [code], "the late code must reach the holder exactly once");
    assert.equal(sockets.length, 1, "the holder reopened on a dead token");
    assert.equal(holder.alive, false);
  });
}

// 4001 is revoked — the owner took the seat off (#7439): not a dead token; the holder yields
// to onStopped with the close reason, once, past the 1006 guess, and never reopens.
test("a 4001 close is the owner's stop: onStopped with its reason, once, no reopen, no dead token", async () => {
  assert.equal(STOPPED_CODE, 4001);
  assert.ok(!DEAD_TOKEN_CODES.includes(4001), "4001 is no dead token");
  sockets.length = 0;
  const stops = [];
  const holder = holdSocket({
    url: "ws://127.0.0.1:9/channel/ws/tok",
    onFrame: () => {},
    onDeadToken: () => assert.fail("a stop is no dead token"),
    onStopped: (c, reason) => stops.push([c, reason]),
    onServiceAlive: () => assert.fail("a stop must not be read as flapping"),
  });
  const first = sockets[0];
  first.fire("error");
  await delay(800);
  first.fire("close", { code: 4001, reason: "revoked:person" });
  await delay(2500);
  assert.deepEqual(stops, [[4001, "revoked:person"]]);
  assert.equal(sockets.length, 1, "the holder reopened on a stop");
  assert.equal(holder.alive, false);
});

// 4000 is superseded, not dead — and no cue to reopen: the same address would evict
// the new holder, and it us (seen live after a daemon handover: two bridges of one
// session in ping-pong). The holder yields to onEvicted at once, never to
// onDeadToken; taking the place back (take=true) — own name after a silent probe,
// another's on the human's word (#5033, #6550, #6976).
test("a 4000 close does not reopen: the holder yields to onEvicted at once, not onDeadToken", async () => {
  sockets.length = 0;
  const dead = [];
  const evicted = [];
  const holder = holdSocket({
    url: "ws://127.0.0.1:9/channel/ws/tok",
    onFrame: () => {},
    onDeadToken: (c) => dead.push(c),
    onEvicted: (c) => evicted.push(c),
    onServiceAlive: () => assert.fail("an eviction is not flapping"),
  });
  sockets[0].fire("close", { code: EVICTED_CODE });
  await delay(2500); // past the 2 s reopen delay the old holder used
  assert.equal(sockets.length, 1, "an eviction must not reopen");
  assert.deepEqual(evicted, [EVICTED_CODE], "the holder yields aloud, once");
  assert.deepEqual(dead, [], "an eviction is never a dead token");
  assert.equal(holder.alive, false);
});

test("three fast drops against a live service: the doer is told once, and the holder keeps the place, reopening slower", async () => {
  // ISKRON_CHANNEL_FLAP_MS is set to 400,1600 before the import (top of file).
  sockets.length = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ version: "probe" }) });
  try {
    const alive = [];
    const holder = holdSocket({
      url: "ws://127.0.0.1:9/channel/ws/tok",
      onFrame: () => {},
      onDeadToken: () => assert.fail("no dead token here"),
      onServiceAlive: (v) => alive.push(v),
    });
    for (let i = 0; i < 2; i++) {
      sockets[sockets.length - 1].fire("close", { code: 1006 });
      await delay(2100); // the reopen delay, then the next socket is up
    }
    sockets[sockets.length - 1].fire("close", { code: 1006 }); // the third fast drop
    await delay(100);
    assert.deepEqual(
      alive,
      ["probe"],
      "the third fast drop must tell the doer, naming the version",
    );
    const n = sockets.length;
    await delay(500); // past the first flap pause
    assert.equal(sockets.length, n + 1, "the live grant keeps its place: the holder reopens");
    assert.equal(holder.alive, true);
    sockets[sockets.length - 1].fire("close", { code: 1006 }); // the band of drops goes on
    await delay(700);
    assert.equal(sockets.length, n + 1, "the next pause is longer, not the same");
    assert.deepEqual(alive, ["probe"], "one band of drops, one word to the doer");
    await delay(1100);
    assert.equal(sockets.length, n + 2, "and after the longer pause it reopens again");
    holder.close();
  } finally {
    globalThis.fetch = realFetch;
  }
});

// #6726: a rollout keeps /version silent for minutes, and every two fast drops
// after the first word asked the service again — one band of unavailability gave
// the doer the same note every few seconds. One band, one note; the hello of the
// reopened socket ends the band, and the next band is told again.
test("a silent /version: one band of drops gives the rollout note once; the hello of the reopen ends the band", async () => {
  sockets.length = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("service not answering");
  };
  try {
    const notes = [];
    const holder = holdSocket({
      url: "ws://127.0.0.1:9/channel/ws/tok",
      onFrame: () => {},
      onDeadToken: () => assert.fail("a rollout is not a dead token"),
      onServiceAlive: () => assert.fail("the service is silent here"),
      onNote: (t) => notes.push(t),
    });
    const drop = async () => {
      sockets[sockets.length - 1].fire("close", { code: 1006 });
      await delay(2100); // the reopen delay, then the next socket is up
    };
    for (let i = 0; i < 5; i++) await drop(); // the third asks /version; the fifth asked again
    const rollout = () => notes.filter((n) => /раскатка|rollout/.test(n)).length;
    assert.equal(rollout(), 1, `one band of unavailability, one note:\n${notes.join("\n")}`);
    sockets[sockets.length - 1].fire("message", { data: JSON.stringify(HELLO) });
    for (let i = 0; i < 2; i++) await drop(); // a new band after the hello: fastDrops was left at 1
    assert.equal(rollout(), 2, `the next band is told again:\n${notes.join("\n")}`);
    holder.close();
  } finally {
    globalThis.fetch = realFetch;
  }
});

// #6586: a socket still opening at the daemon change is not kept for eviction.
// Opening after the successor's socket, it would make the service evict the
// successor with 4000 — and the successor's eviction word would drop the place.
test("handOff of a socket still opening closes it and ends at once, not kept to open after the successor", async () => {
  sockets.length = 0;
  const holder = holdSocket({
    url: "ws://127.0.0.1:9/channel/ws/tok",
    onFrame: () => {},
    onDeadToken: () => {},
    onServiceAlive: () => {},
  });
  const s = sockets[0];
  s.readyState = 0;
  const gone = [];
  const kept = [];
  holder.handOff(
    (raw) => kept.push(raw),
    (code) => gone.push(code),
  );
  assert.deepEqual(gone, [0], "the hand-off ends at once");
  assert.equal(s.readyState, 3, "the opening socket is closed");
  assert.equal(holder.alive, false);
  s.readyState = 1;
  s.fire("open");
  s.fire("message", { data: JSON.stringify({ type: "message", id: "late" }) });
  assert.deepEqual(kept, [], "nothing is spooled from a socket handed off while opening");
});

// A frame that is no JSON names no seat: it is handed to none and said aloud, not lost in
// silence (graph @nks/nks-dev, node #15405) — as the dispatcher's connection does (muxframe.ts).
test("frames are parsed once and handed on raw plus parsed; non-JSON is named, not handed on", async () => {
  sockets.length = 0;
  const got = [];
  const notes = [];
  const holder = holdSocket({
    url: "ws://127.0.0.1:9/channel/ws/tok",
    onFrame: (raw, frame) => got.push([raw, frame]),
    onDeadToken: () => {},
    onServiceAlive: () => {},
    onNote: (t) => notes.push(t),
  });
  const s = sockets[0];
  s.fire("message", { data: JSON.stringify({ ...HELLO, pending: 2 }) });
  s.fire("message", { data: "not json" });
  assert.equal(got.length, 1);
  assert.equal(got[0][1].type, "hello");
  assert.equal(got[0][1].pending, 2);
  assert.deepEqual(JSON.parse(got[0][0]), got[0][1], "raw and parsed are one frame");
  assert.deepEqual(notes, ["unreadable_frame"]);
  assert.equal(holder.alive, true, "the socket stays");
  holder.close();
});
