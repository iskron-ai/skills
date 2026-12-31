// Review round 2 of #334: the seat-model PATCH and a register race (built bridge, no dispatcher).
// Model A from the stand; a usage tick names B — PATCH sets B while a register sent with A lands
// late and brings A back. The seat must end on B: the bridge's record is what the server confirmed
// last, and a register that carried another model than the wanted one re-queues the PATCH.
import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Review round 3: a seat beside in another graph, stood with its own model, is its own record —
// its accepted register neither patches the main seat nor changes the main seat's record.
test("a seat beside with another model: no PATCH to the main seat under the beside graph, the main record untouched", async (t) => {
  const { up, fake } = await setup(t);
  const b = await up(undefined, {}, [], { name: "opencode-iskron", version: "2.0.4" });
  const main = await stand(b, {
    realm: "@nks/nks-dev",
    karta: "931",
    name: "model-main",
    model: "a",
  });
  assert.ok(!main.result?.isError, textOf(main));
  const mainId = [...fake.state.seatModels.keys()].at(-1);
  await b.call("iskron/usage", { tokens: 1000, model: "x/b" });
  await sleep(400);
  assert.equal(fake.state.seatModels.get(mainId), "b");
  const beside = await stand(b, { realm: "@nks/drugoy", karta: "48", name: "model-b", model: "c" });
  assert.ok(!beside.result?.isError, textOf(beside));
  await sleep(400);
  const besideId = [...fake.state.seatModels.keys()].find((k) => k !== mainId);
  assert.equal(fake.state.seatModels.get(besideId), "c", "the beside seat keeps its own model");
  const wrong = fake.state.seatPatches.filter((p) => p.id === mainId && p.realm !== "r5"); // the graph by its rN (#15404)
  assert.deepEqual(wrong, [], "no PATCH of the main seat under another graph");
  const before = fake.state.seatPatches.length;
  await b.call("iskron/usage", { tokens: 1100, model: "x/b" });
  await sleep(400);
  assert.equal(fake.state.seatPatches.length, before, "the main record still holds b");
  assert.equal(fake.state.seatModels.get(mainId), "b");
  assert.ok(
    fake.state.seatPatches.every(
      (p) => p.id !== besideId || p.realm === fake.state.addresses.realm("@nks/drugoy"),
    ),
    "a beside seat's PATCH, if any, goes under its own graph",
  );
});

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
