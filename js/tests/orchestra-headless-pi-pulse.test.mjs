// A pi raised by the orchestrator tells its turn the moment its bridge says the seat is held —
// mid-stand, between connect and the stand's own register (extension/pulse.ts). On LAB (#12899)
// that word met a standing not yet bound on the session and went as a re-registration through
// the machine's return gate, beside the stand's register: the api refused the second with 409
// «raised concurrently», the claim refusal stuck, and every later call answered it. One register
// of a seat is in flight at a time; the stand's binds the session, nothing is replayed after it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const N = 41;

test("pi: the turn's word mid-stand — exactly one register of the seat, no 409, the later call answers", async (t) => {
  const o = await leadingHeadless(t, "pi", {
    env: { FAKE_SEAT_PULSE: "1", FAKE_HEADLESS_HOLD_MS: "6000" },
    caseRoom: { status: "open", entries: [] },
  });
  // The register's window wide open, and the api's refusal of a second one inside it.
  o.fake.state.registerToolDelayMs = 700;
  o.fake.state.registerOverlapRefused = true;
  await o.queue([headlessInvite("pi", N)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${N}: launched`), first.out + first.err);
  let rec;
  for (const end = Date.now() + 20_000; Date.now() < end;) {
    rec = o.seats()[0];
    if (rec?.later !== undefined) break;
    await new Promise((d) => setTimeout(d, 100));
  }
  assert.ok(rec?.later !== undefined, `no later call recorded: ${JSON.stringify(o.seats())}`);
  const name = `pi-${rec.harness}`;
  const registers = o.fake.state.calls.filter(
    (c) =>
      c.name === "iskron_channel" && c.arguments.action === "register" && c.arguments.name === name,
  );
  const journal = readFileSync(join(o.dir, "run", "daemon.log"), "utf8");
  assert.equal(
    o.fake.state.counts.register_overlap ?? 0,
    0,
    `a second register of the seat while one was in flight:\n${journal.slice(-3000)}`,
  );
  assert.equal(registers.length, 1, `registers: ${JSON.stringify(registers)}`);
  assert.ok(rec.standing, `the stand refused: ${rec.why}`);
  const pair = registers[0].arguments.spawned_for;
  assert.deepEqual(typeof pair === "string" ? JSON.parse(pair) : pair, {
    room: Number(ROOM),
    invite: N,
  });
  assert.equal(rec.later, "ok", "the call after the stand answers, no cached refusal");
  assert.doesNotMatch(journal, /machine's probe/, "a first stand is no return");
});
