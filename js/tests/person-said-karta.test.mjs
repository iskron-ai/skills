// An agent's own `iskron_channel register` may name the role "#N" (seen on LAB with 8.22.0,
// case №6368): the human mark the server already accepted for that seat must not ride it again —
// the seat is the one the bridge holds as "N" (graph @nks/nks-dev, nodes #12604, #12635).
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, waitFor, withMux } from "./mux-kit.mjs";
import { rpc } from "./status-kit.mjs";
import { skillsDaemon, wait } from "./status-skills-kit.mjs";

const registersOf = (fake) => fake.state.calls.filter((c) => c.arguments?.action === "register");
const carrying = (fake, mark) =>
  registersOf(fake).filter((c) => c.arguments.person_said_at === mark).length;

for (const karta of ["#931", "931"]) {
  test(`register path: an agent register with karta ${karta} does not carry the accepted mark`, async () => {
    await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
      const mark = (await rpc(link, "iskron/person_said", {}, 31)).result.person_said_at;
      await waitFor("the mark registered", () => carrying(fake, mark) === 1);
      await wait(1100);
      const before = registersOf(fake).length;
      const r = await rpc(
        link,
        "tools/call",
        {
          name: "iskron_channel",
          arguments: { action: "register", realm: "nks-dev", karta, name: "skills-place" },
        },
        32,
      );
      assert.ok(!r.result?.isError, JSON.stringify(r));
      const again = registersOf(fake).slice(before);
      assert.ok(again.length, "the agent's register went");
      assert.equal(carrying(fake, mark), 1, "the accepted mark is not sent again");
    });
  });

  test(`mux path: an agent register with karta ${karta} does not carry the ticked mark`, async () => {
    await withMux(async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-karta" });
      await muxCarrying(fake, mux, [channelOf(fake, "mark-karta")]);
      const mark = (await a.rpc("iskron/person_said", {})).result.person_said_at;
      await waitFor("the mark ticked", () =>
        mux.ticks.some((t) => t.entries.some((e) => e.person_said_at === mark)),
      );
      const before = registersOf(fake).length;
      const r = await a.rpc("tools/call", {
        name: "iskron_channel",
        arguments: { action: "register", realm: "nks-dev", karta, name: "mark-karta" },
      });
      assert.ok(!r.result?.isError, JSON.stringify(r));
      const again = registersOf(fake).slice(before);
      assert.ok(again.length, "the agent's register went");
      assert.equal(carrying(fake, mark), 0, "the ticked mark is not sent by register");
    });
  });
}
