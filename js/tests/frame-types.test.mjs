// A frame of a type the bridge does not know (graph @nks/nks-dev, #14554): the server's service
// word reaches neither the notified harness nor a watchdog, where it would open a turn. The built
// bridge against the dispatcher stand-in; ISKRON_BRIDGE_PATH aims it at an earlier one.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, seatIdOf, sleep, waitFor, withMux } from "./mux-kit.mjs";

test("a socket frame of an unknown type is passed to no one; the mail after it arrives", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const s = await session();
    const stood = await s.stand({ realm: "nks-dev", karta: 931, name: "types" });
    assert.ok(stood.result && !stood.result.isError, "stands");
    const channel_id = channelOf(fake, "types");
    mux.push({
      type: "cards",
      channel_id,
      standing_id: seatIdOf(fake, "types"),
      my_open_cards: { count: 0, oldest_at: null, items: [] },
      probe: "UNKNOWN-TYPE",
    });
    mux.say("types", "the mail after it");
    await waitFor("the mail", () => s.heard("the mail after it") > 0);
    await sleep(300);
    assert.equal(s.heard("UNKNOWN-TYPE"), 0, "the service word went to the harness");
    assert.equal(
      mux.sent("subscribe").length,
      1,
      "the service word cost the seat its subscription",
    );
  });
});
