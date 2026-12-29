// The plugin's auto-seat in a live bb run's thread takes the run's role, not the cover's (graph
// @nks/nks-dev, #14982), in a session that knows no graph's rN yet (#15405): the cover names the
// graph in full, the run row — as rN. Real thin bridge and daemon, the fake NKS.
import assert from "node:assert/strict";
import { test } from "node:test";

import { SERVICE_ID } from "../shared/serviceid.ts";
import { converse, writeRunRow } from "./seat-conversation-kit.mjs";

const COVER = "48";
/** The seat an auto-seat of thread thr_main took: the cover names `realm` and the role COVER. */
async function autoSeat(c, realm) {
  c.fake.state.structured = true;
  c.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const b = await c.open({ client: "opencode-iskron" });
  const args = { realm, karta: COVER, model: "opus-4-6", provisional: true };
  const r = await b.request(
    "tools/call",
    { name: "iskron_stand", arguments: args },
    `${SERVICE_ID}role-1`,
  );
  assert.ok(r.result && !r.result.isError, JSON.stringify(r));
  const [seat] = [...c.fake.state.channels.values()].flatMap((x) => [...x.places.values()]);
  return seat;
}

for (const realm of ["@nks/nks-dev", "nks-dev"])
  test(`a cold auto-seat in a run's thread takes the run's role, the cover naming ${realm}`, async () => {
    await converse(async (c) => {
      writeRunRow(c.dir, { thread: "thr_main" });
      const seat = await autoSeat(c, realm);
      assert.equal(String(seat.karta), "931");
      assert.match(seat.name, /\.run-[0-9a-f]{12}$/, "the launch's own seat");
    });
  });

test("a cold auto-seat in another thread keeps the cover's role", async () => {
  await converse(async (c) => {
    writeRunRow(c.dir, { thread: "thr_other" });
    const seat = await autoSeat(c, "@nks/nks-dev");
    assert.equal(String(seat.karta), COVER);
  });
});
