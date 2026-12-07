// A tick refusal naming the refused line's seat (nks-api cdffdc29, observed on LAB 2026-12-07:
// {type:"error", code, reason, channel_id, sub, standing_id}) reaches the ticker through the
// dispatcher route with that seat (graph @nks/nks-dev, nodes #12604, #12635; case №6338). Two
// seats on one channel and one sub: the session's seat A, whose line carried the mark and usage,
// and its seat B beside in a second graph. A frame naming B leaves A's mark accepted and A's line
// unsent; a frame naming A sends A's line again and puts its mark back to pending. A route that
// drops the id falls back to the whole sub and fails the first half.
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, seatIdOf, sleep, waitFor, withMux } from "./mux-kit.mjs";

const entries = (mux) => mux.ticks.flatMap((t) => t.entries);
const registers = (fake) => fake.state.calls.filter((c) => c.arguments?.action === "register");

test("a tick refusal naming standing_id: only that seat goes again, not its neighbour on the same sub", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      fake.state.futureArgs.iskron_channel = ["person_said_at"];
      const a = await session();
      const seatA = { realm: "nks-dev", karta: 931, name: "seat-a" };
      await a.stand(seatA);
      await a.stand({ realm: "@nks/drugoy", karta: 48, name: "seat-b" });
      const chan = channelOf(fake, "seat-a");
      assert.equal(channelOf(fake, "seat-b"), chan, "both seats on one channel");
      await muxCarrying(fake, mux, [chan]);
      const A = seatIdOf(fake, "seat-a");
      const B = seatIdOf(fake, "seat-b");
      const tokens = 7001;
      const [, said] = await Promise.all([
        a.rpc("iskron/usage", { tokens, model: "m1" }),
        a.rpc("iskron/person_said", {}),
      ]);
      const mark = said.result.person_said_at;
      const marked = (e) => e.standing_id === A && e.person_said_at === mark;
      await waitFor("A's line with the mark and usage", () =>
        entries(mux).some((e) => marked(e) && e.usage?.tokens === tokens),
      );
      const sub = mux.subOf(chan);
      assert.ok(sub, "the channel's sub");
      const refuse = (standing_id) => {
        const code = "person_said_at_invalid";
        mux.inject(chan, { type: "error", code, reason: code, sub, standing_id });
      };
      const resent = () =>
        entries(mux).filter((e) => e.standing_id === A && e.usage?.tokens === tokens).length;

      // (1) The frame names B: A's line does not go again, A's mark stays accepted.
      refuse(B);
      await sleep(1500);
      assert.equal(resent(), 1, "A's line not sent again for B's refusal");
      assert.ok(!entries(mux).some((e) => e.standing_id === B), "B had no line to send");
      let before = registers(fake).length;
      await a.stand(seatA);
      assert.ok(
        registers(fake)
          .slice(before)
          .every((c) => c.arguments.person_said_at !== mark),
        "A's mark stays accepted: the next register does not carry it",
      );

      // (2) The frame names A: A's line goes again without the mark, the mark is pending.
      refuse(A);
      await waitFor("A's line sent again", () => resent() === 2);
      assert.equal(entries(mux).filter(marked).length, 1, "the line goes again without the mark");
      before = registers(fake).length;
      await a.stand(seatA);
      await waitFor("the next register carries A's mark", () =>
        registers(fake)
          .slice(before)
          .some((c) => c.arguments.person_said_at === mark),
      );
    },
    { daemonEnv: { ISKRON_USAGE_GAP_MS: "1" } },
  );
});
