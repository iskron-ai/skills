// The end event names its own harness session (case №6388; nks-api №6388 [24]): POST
// <api>/channel/ws/{token}/event without session_id ends every seat of the channel, a neighbour
// session's too; with it — only the channel's seats of exactly that harness session. The session
// is the one the dispatcher subscription names. A bridge with no harness session sends nothing.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, sleep, waitFor, withMux } from "./mux-kit.mjs";

const DEATH_MS = 1500;
const neighbour = (fake, chan) => {
  const place = { karta: "48", name: "nb-seat", standing_id: "nb-id" };
  fake.state.channels.get(chan).places.set("@nks/drugoy", place);
  fake.state.seatHarness.set("48:nb-seat", "ses-B");
};

test("a dying session's end event names its harness session; the neighbour's seat on the channel lives", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.rpc("iskron/check", { session: "ses-A" });
      await a.stand({ realm: "nks-dev", karta: 931, name: "dying" });
      const chan = channelOf(fake, "dying");
      await muxCarrying(fake, mux, [chan]);
      neighbour(fake, chan);
      a.close();
      await waitFor("the end event", () => fake.state.endEvents.length > 0, 15_000);
      assert.deepEqual(fake.state.endEvents, [{ event: "process_died", session_id: "ses-A" }]);
      await waitFor("the dying seat ended", () => fake.state.closedPlaces.has("931:dying"));
      assert.ok(!fake.state.closedPlaces.has("48:nb-seat"), "the neighbour's seat lives");
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});

// A bridge with no harness session subscribes none: no channel event — it would end every seat
// of the channel — its own seat goes by revoke from its own MCP session, the neighbour lives.
test("a session with no harness session sends no channel event: its own seat by revoke, the neighbour lives", async () => {
  await withMux(
    async ({ fake, mux, session, journal }) => {
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "nameless" });
      const chan = channelOf(fake, "nameless");
      await muxCarrying(fake, mux, [chan]);
      neighbour(fake, chan);
      a.close();
      // The platform keeps a channel's main seat while another seat stands on it: the revoke goes
      // and is refused — the own seat waits for its term, the foreign one is never touched.
      const revoked = () =>
        fake.state.calls.some(
          (c) => c.arguments?.action === "revoke" && c.arguments.standing === "nameless",
        );
      await waitFor("the own seat's revoke", revoked, 15_000).catch((e) => {
        throw new Error(`${e.message}\n${journal()}`);
      });
      await sleep(200);
      assert.deepEqual(fake.state.endEvents, [], `no channel event:\n${journal()}`);
      assert.ok(!fake.state.closedPlaces.has("48:nb-seat"), "the neighbour's seat lives");
    },
    { daemonEnv: { ISKRON_BRIDGE_DEATH_MS: String(DEATH_MS) } },
  );
});
