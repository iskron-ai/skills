// A parked seat handed to a continuation (graph @nks/nks-dev, #13573, #12946): the handed socket's
// address ends the seat only while no continuation holds it. A continuation that keeps the seat
// binds it in its own session — the old address is dropped, and a later own end never goes by
// the old token.
import assert from "node:assert/strict";
import { test } from "node:test";

import { endHanded, handSeat } from "../bridge/dshparkhand.ts";
import { forgetSeat, seatBoundIn } from "../bridge/seatsession.ts";

test("a continuation that binds the handed seat drops its old address: no end by the old token", async () => {
  const seat = "seat-handed-kept";
  handSeat(seat, "k", "ws://127.0.0.1:9/api/places/v1/channel/ws/old-token");
  seatBoundIn("mcp-session-of-the-continuation", seat);
  forgetSeat(seat); // its session ended later: no session known, as revokeOwn then finds it
  assert.equal(await endHanded(seat), null, "the old address is not used");
});
