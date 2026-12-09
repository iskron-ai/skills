// One register of a seat in flight at a time (bridge/registerlock.ts), and a call that would
// replay the standing waits for the session's seat moves (bridge/seatmoves.ts).
import assert from "node:assert/strict";
import { test } from "node:test";

import { oneRegisterAtATime, registerKey } from "../bridge/registerlock.ts";
import { movesSettled, serialized } from "../bridge/seatmoves.ts";

const later = (ms) => new Promise((r) => setTimeout(r, ms));

test("a second register of the same seat goes only after the first has its answer — whatever the spelling", async () => {
  const seen = [];
  let out = 0;
  let peak = 0;
  const send =
    (tag, fail = false) =>
    async () => {
      peak = Math.max(peak, ++out);
      seen.push(`${tag}>`);
      await later(30);
      seen.push(`<${tag}`);
      out--;
      if (fail) throw new Error(tag);
      return tag;
    };
  const a = registerKey("@nks/nks-dev", "#931", " pi-1 ");
  const b = registerKey("@NKS/nks-dev", 931, "pi-1");
  assert.equal(a, b);
  const first = oneRegisterAtATime(a, send("stand", true));
  const second = oneRegisterAtATime(b, send("replay"));
  await assert.rejects(first, /stand/);
  assert.equal(await second, "replay", "a refused first does not hold the next");
  assert.deepEqual(seen, ["stand>", "<stand", "replay>", "<replay"]);
  assert.equal(peak, 1);
});

test("registers of different seats do not wait for each other", async () => {
  let out = 0;
  let peak = 0;
  const send = async () => {
    peak = Math.max(peak, ++out);
    await later(30);
    out--;
  };
  await Promise.all([
    oneRegisterAtATime(registerKey("@a/b", 1, "x"), send),
    oneRegisterAtATime(registerKey("@a/b", 1, "y"), send),
  ]);
  assert.equal(peak, 2);
});

test("movesSettled waits for the queued seat move; from inside one it does not wait", async () => {
  const order = [];
  let inner;
  const move = serialized(async () => {
    inner = movesSettled().then(() => order.push("inside"));
    await later(30);
    order.push("move");
  });
  const outside = movesSettled().then(() => order.push("outside"));
  await Promise.all([move, outside, inner]);
  assert.deepEqual(order, ["inside", "move", "outside"]);
});
