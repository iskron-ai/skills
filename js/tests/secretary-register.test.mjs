// A secretary outage is not a launch refusal (graph @nks/nks-dev, #15125).
import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf, write } from "./ownseat-kit.mjs";

const realm = "@nks/nks-dev";
const pair = { invite: 7, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" };
for (const scenario of ["accepted", "denied", "rebind"]) {
  test(`spawned_for: secretary 502 then register ${scenario}`, async (t) => {
    const denied = scenario === "denied";
    const { up, fake, cwd } = await setup(t);
    fake.state.structured = true;
    fake.state.futureArgs.iskron_channel = ["spawned_for", "secretary"];
    const refusals = [{ status: 502, text: "/api/chat/collab/seat request_id=test" }];
    if (scenario !== "rebind") fake.state.registerRefuseNext = refusals;
    if (denied)
      fake.state.registerRefuseNext.push({
        status: 409,
        rule: "spawned_for_claimed",
        text: "spawned_for_claimed",
      });
    const b = await up(undefined, {}, [], undefined, cwd);
    const result = await stand(b, { realm, karta: "931", name: "fallback", spawned_for: pair });
    if (scenario === "rebind")
      await fake.control({ kill_session: true, registerRefuseNext: refusals });
    const read = await b.call("tools/call", {
      name: "iskron_look",
      arguments: { realm, node_id: "1" },
    });
    const written = await write(b, realm);
    const ledger = await b.call("tools/call", {
      name: "iskron_case",
      arguments: { realm, action: "read", room: pair.room },
    });
    const regs = fake.state.calls
      .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
      .map((c) => c.arguments);
    assert.deepEqual(
      regs.map((a) => a.secretary),
      scenario === "rebind" ? ["auto", "auto", undefined] : ["auto", undefined],
      b.stderr,
    );
    for (const a of regs) assert.deepEqual(a.spawned_for, pair);
    if (!denied) assert.equal(fake.state.writes.at(-1)?.author, "fallback");
    for (const reply of [result, read, written, ledger])
      assert.equal(Boolean(reply.error || reply.result?.isError), denied, textOf(reply));
    for (const name of ["iskron_look", "iskron_add_phenomenon", "iskron_case"])
      assert.equal(
        fake.state.calls.some((c) => c.name === name),
        !denied,
      );
  });
}

test("a launch refusal naming secretary stays terminal (#9959)", async (t) => {
  const { up, fake, cwd } = await setup(t);
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for", "secretary"];
  fake.state.registerRefuseNext = [
    { status: 409, rule: "spawned_for_claimed", text: "claimed by @tester:secretary" },
  ];
  const b = await up(undefined, {}, [], undefined, cwd);
  const result = await stand(b, { realm, karta: "931", name: "taken", spawned_for: pair });
  assert.ok(result.result?.isError || result.error, textOf(result));
  assert.equal(fake.state.calls.filter((c) => c.arguments.action === "register").length, 1);
  await write(b, realm);
  assert.equal(fake.state.writes.length, 0);
});
