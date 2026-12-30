// A parked sleeping seat can retire on a fresh empty composition (#14725).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { CFG, readArgs, setConfig } from "../bridge/config.ts";
import { carrying, parkOf, parkSeat, unpark } from "../bridge/dshpark.ts";
import { quench } from "../bridge/orchestra-quench.ts";

const seat = "r1/s12";
function setup(t, parked = true) {
  const dir = mkdtempSync(join(tmpdir(), "empty-park-"));
  setConfig(readArgs(["http://localhost/mcp", "--auth-dir", dir, "--no-browser"]));
  if (parked)
    parkSeat(
      { handOff() {}, close() {} },
      "key",
      "ws://localhost/token",
      seat,
      { invite: 1, room: "room" },
      { name: "test", realm: "r1", karta: 1 },
    );
  t.after(() => {
    unpark(seat, "test");
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    realm: "r1",
    room: "room",
    invite: 1,
    state: "dormant",
    standing_id: seat,
    holder_gen: 2,
    harness: "dsh",
    dsh: { pid: 1, events: "" },
    rooms: 0,
    n: 4,
    sat: true,
  };
}
async function run(r, status = 201, reread = async () => []) {
  const sent = [];
  const old = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json(
      { realm: "r1", standing_seq: 12, holder_gen: 2, order_seq: 3, kind: "stop", state: "issued" },
      { status },
    );
  };
  try {
    await quench(CFG.authDir, "http://localhost", "token", { run: r }, reread);
  } finally {
    globalThis.fetch = old;
  }
  return sent;
}

test("parked empty seat ends immediately with its signal number", async (t) => {
  const r = setup(t);
  const sent = await run(r);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].if_signal_n, 4);
  assert.equal(r.state, "ended");
});
test("no park, nonempty rooms, unread tape or waking words prevent a stop", async (t) => {
  const r = setup(t, false);
  assert.equal((await run(r)).length, 0);
  parkSeat(
    { handOff() {}, close() {} },
    "key",
    "ws://localhost/token",
    seat,
    { invite: 1, room: "room" },
    { name: "test", realm: "r1", karta: 1 },
  );
  r.rooms = 1;
  assert.equal((await run(r)).length, 0);
  r.rooms = 0;
  assert.equal(
    (
      await run(r, 201, async () => {
        throw Error("unreadable");
      })
    ).length,
    0,
  );
  parkOf(seat).words = 1;
  assert.equal((await run(r)).length, 0);
  parkOf(seat).words = 0;
  r.dormant = { seat_words: 1 };
  assert.equal((await run(r)).length, 0);
});
test("409 keeps parking unlocked and retries only after a new signal", async (t) => {
  const r = setup(t);
  assert.equal((await run(r, 409)).length, 1);
  assert.equal(r.state, "dormant");
  assert.equal(carrying(parkOf(seat)), false);
  assert.equal(parkOf(seat).stopUntil, undefined);
  assert.equal((await run(r, 409)).length, 0);
  r.n++;
  assert.equal((await run(r, 409)).length, 1);
});
test("idle_due still ends a seat without a park", async (t) => {
  const r = setup(t, false);
  r.idle_due = true;
  assert.equal((await run(r)).length, 1);
  assert.equal(r.state, "ended");
});
