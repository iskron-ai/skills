// Review round 2 of #334: the seat-model PATCH and a register race (built bridge, no dispatcher).
// Model A from the stand; a usage tick names B — PATCH sets B while a register sent with A lands
// late and brings A back. The seat must end on B: the bridge's record is what the server confirmed
// last, and a register that carried another model than the wanted one re-queues the PATCH.
import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("a register carrying the older model, landing after the PATCH, does not leave the seat on it", async (t) => {
  const { up, fake } = await setup(t);
  const b = await up(undefined, {}, [], { name: "opencode-iskron", version: "2.0.4" });
  const got = await stand(b, { realm: "nks-dev", karta: "931", name: "model-race", model: "a" });
  assert.ok(!got.result?.isError, textOf(got));
  const seatId = [...fake.state.seatModels.keys()].at(-1);
  assert.equal(fake.state.seatModels.get(seatId), "a");
  fake.state.standingRegisterDelayMs = 400;
  await b.call("iskron/usage", { tokens: 1000, model: "x/b" });
  await sleep(800);
  fake.state.standingRegisterDelayMs = 0;
  await b.call("iskron/usage", { tokens: 1100, model: "x/b" });
  await sleep(600);
  assert.equal(fake.state.seatModels.get(seatId), "b", JSON.stringify(fake.state.seatPatches));
});
