// The human mark rides a seat's register only while the server has not taken it, and a refusal
// naming it never blocks the seat (graph @nks/nks-dev, nodes #12604, #12635; case №6327).
import assert from "node:assert/strict";
import { test } from "node:test";

import { channelOf, muxCarrying, seatIdOf, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { rpc } from "./status-kit.mjs";
import { skillsDaemon, wait } from "./status-skills-kit.mjs";

const registersOf = (fake) => fake.state.calls.filter((c) => c.arguments?.action === "register");
const carrying = (fake, mark) =>
  registersOf(fake).filter((c) => c.arguments.person_said_at === mark).length;
const usage = (link, tokens, id) => rpc(link, "iskron/usage", { tokens, model: "m1" }, id);

test("an unchanged mark goes in one register only; a newer one goes once", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    const mark = (await rpc(link, "iskron/person_said", {}, 31)).result.person_said_at;
    await waitFor("the mark registered", () => carrying(fake, mark) === 1);
    const before = registersOf(fake).length;
    await wait(1100);
    await usage(link, 1000, 32);
    await waitFor("a usage register", () => registersOf(fake).length > before);
    assert.equal(
      registersOf(fake).at(-1).arguments.person_said_at,
      undefined,
      "unchanged: omitted",
    );
    await wait(1100);
    const newer = (await rpc(link, "iskron/person_said", {}, 33)).result.person_said_at;
    assert.ok(newer > mark, `${newer} after ${mark}`);
    await waitFor("the newer mark registered", () => carrying(fake, newer) === 1, 4000);
    const after = registersOf(fake).length;
    await wait(1100);
    await usage(link, 2000, 34);
    await waitFor("one more usage register", () => registersOf(fake).length > after);
    assert.equal(carrying(fake, newer), 1, "the newer mark went once");
    assert.equal(carrying(fake, mark), 1, "the first mark went once");
  });
});

test("a register refused for person_said_at goes again without it; the mark goes no more", async () => {
  await skillsDaemon("opencode-iskron", async ({ fake, link }) => {
    // The snapshot does not declare the field yet: the api of 0.218.0 reads it.
    fake.state.futureArgs.iskron_channel = ["person_said_at"];
    await fake.control({ personSaidRefuse: true });
    const mark = (await rpc(link, "iskron/person_said", {}, 41)).result.person_said_at;
    await waitFor("the refused register", () => carrying(fake, mark) === 1);
    await waitFor("the register again without the mark", () => {
      const all = registersOf(fake);
      const at = all.findIndex((c) => c.arguments.person_said_at === mark);
      return all.slice(at + 1).some((c) => c.arguments.person_said_at === undefined);
    });
    // The seat stands again: its register goes, without the refused mark.
    const before = registersOf(fake).length;
    const stood = await rpc(
      link,
      "tools/call",
      { name: "iskron_stand", arguments: { realm: "nks-dev", karta: 931, name: "skills-place" } },
      42,
    );
    assert.ok(!stood.result?.isError, textOf(stood));
    const again = registersOf(fake).slice(before);
    assert.ok(again.length, "the seat registered again");
    assert.ok(
      again.every((c) => c.arguments.person_said_at === undefined),
      "the refused mark is not sent again",
    );
    await wait(1100);
    await usage(link, 3000, 43);
    await sleep(300);
    assert.equal(carrying(fake, mark), 1, "the refused mark went once");
  });
});

test("a tick line refused for its mark: the usage it carried still goes, the mark not again", async () => {
  await withMux(
    async ({ fake, mux, session }) => {
      const a = await session();
      await a.stand({ realm: "nks-dev", karta: 931, name: "mark-tick" });
      const chan = channelOf(fake, "mark-tick");
      await muxCarrying(fake, mux, [chan]);
      const id = seatIdOf(fake, "mark-tick");
      mux.refuseMark = true;
      let tokens = 0;
      let mark = "";
      // The usage and the mark in one tact line: the line the server refuses carries both.
      for (let i = 0; i < 4 && !mark; i++) {
        tokens = 5000 + i;
        const [, said] = await Promise.all([
          a.rpc("iskron/usage", { tokens, model: "m1" }),
          a.rpc("iskron/person_said", {}),
        ]);
        const m = said.result.person_said_at;
        await waitFor("the refused line", () =>
          mux.refusedRows.some((r) => r.person_said_at === m),
        );
        if (mux.refusedRows.some((r) => r.person_said_at === m && r.usage?.tokens === tokens))
          mark = m;
        else await sleep(1100);
      }
      assert.ok(mark, "a refused line carried the usage and the mark");
      await waitFor(
        "the usage delivered without the mark",
        () => mux.usage.get(id)?.tokens === tokens,
      );
      await sleep(700);
      const again = mux.ticks.flatMap((t) => t.entries).filter((e) => e.person_said_at === mark);
      assert.equal(again.length, 1, "the refused mark is not sent again");
      const regs = registersOf(fake).filter((c) => c.arguments.person_said_at === mark);
      assert.equal(regs.length, 0, "nor in a register");
    },
    { daemonEnv: { ISKRON_USAGE_GAP_MS: "1" } },
  );
});
