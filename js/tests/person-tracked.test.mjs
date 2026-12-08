// person_tracked (graph @nks/nks-dev, node #12604; api c9105b3e): a seat whose session's client
// reports the human's typed word — the OpenCode plugin, by its handshake — registers with
// person_tracked=true before any human word, once per seat; a client that does not report
// (Claude Code) sends no field at all, never false.
import assert from "node:assert/strict";
import { test } from "node:test";

import { withMux } from "./mux-kit.mjs";

const registers = (fake) => fake.state.calls.filter((c) => c.arguments?.action === "register");
const init = (name) => ({
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name, version: "1" },
});

test("an OpenCode session's seat registers with person_tracked=true, no mark, once", async () => {
  await withMux(async ({ fake, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at", "person_tracked"];
    const a = await session([], init("opencode-iskron"));
    const seat = { realm: "nks-dev", karta: 931, name: "tracked" };
    await a.stand(seat);
    const first = registers(fake);
    assert.ok(first.length, "a register went");
    assert.equal(first[0].arguments.person_tracked, true, JSON.stringify(first[0].arguments));
    assert.ok(!("person_said_at" in first[0].arguments), "no human word yet — no mark");
    const before = first.length;
    await a.stand(seat);
    const later = registers(fake).slice(before);
    assert.ok(
      later.every((c) => !("person_tracked" in c.arguments)),
      "taken once: not sent again",
    );
  });
});

test("a Claude Code session's seat registers without person_tracked", async () => {
  await withMux(async ({ fake, session }) => {
    fake.state.futureArgs.iskron_channel = ["person_said_at", "person_tracked"];
    const a = await session([], init("claude-code"));
    await a.stand({ realm: "nks-dev", karta: 931, name: "untracked" });
    const sent = registers(fake);
    assert.ok(sent.length, "a register went");
    assert.ok(
      sent.every((c) => !("person_tracked" in c.arguments)),
      JSON.stringify(sent.map((c) => c.arguments)),
    );
  });
});
