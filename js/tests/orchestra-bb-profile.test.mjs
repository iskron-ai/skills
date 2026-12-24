// The narrow profile of one bb launch past its first turn (graph @nks/nks-dev, node #14720):
// the words of a continuation, the platform's own call after the seat's end, and the refusal of
// a profile the offer cannot give — never a broad launch in its place.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite, leadingDsh, MODEL } from "./dsh-kit.mjs";

const NARROW = { ...CALL, capabilities: "oracle,collab" };

/** A leading daemon whose description offers pi beside opencode. */
async function start(t, env = {}) {
  const o = await bb(t, { env });
  o.describe((d) => (d.harnesses.pi = d.harnesses.opencode));
  return o;
}
const layRun = (o, n, over) => {
  const file = join(o.dir, "run", "orchestra-runs.json");
  const f = JSON.parse(readFileSync(file, "utf8"));
  Object.assign(
    Object.values(f.runs).find((r) => r.invite === n),
    over,
  );
  writeFileSync(file, JSON.stringify(f));
};

for (const harness of ["pi", "opencode"]) {
  test(`${harness}: the platform's call after the seat's end keeps the profile, a person's new call does not`, async (t) => {
    const o = await start(t);
    await o.queue([invite(1, { ...NARROW, harness })]);
    assert.match((await o.step()).out, /invite 1: launched/);
    assert.equal(o.run(1).bb_capabilities, "oracle,collab");
    assert.match(o.spawns()[0].prompt, /iskron_collab/);
    layRun(o, 1, { state: "ended", closed: "client_exited", standing_id: "seat-gone" });
    const payload = { cause: "ownerless", gone_standing: "seat-gone", holon: null };
    await o.queue([{ ...invite(5), author: null, attrs: {}, payload }]);
    assert.match((await o.step()).out, /invite 5: launched/);
    assert.equal(o.run(5).harness, harness);
    assert.equal(o.run(5).bb_capabilities, "oracle,collab");
    assert.match(o.spawns()[1].prompt, /iskron_collab/);
    layRun(o, 5, { state: "ended", closed: "client_exited" });
    await o.queue([invite(6, { ...CALL, harness })]);
    assert.match((await o.step()).out, /invite 6: launched/);
    assert.equal(o.run(6).bb_capabilities, undefined);
    assert.doesNotMatch(o.spawns()[2].prompt, /iskron_collab/);
  });

  test(`${harness}: a woken run is continued in the words of its own profile`, async (t) => {
    const o = await start(t, { FAKE_SEAT_BRIDGE: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE });
    o.fake.state.structured = true;
    o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
    await o.queue([invite(1, { ...NARROW, harness })]);
    assert.match((await o.step()).out, /invite 1: launched/);
    const seat = "11111111-1111-4111-8111-111111111111";
    const entries = [
      { id: 1, kind: "invite", author: "@tester:lead", to_karta_node_id: "role-931" },
      { id: 2, kind: "joined", author_standing_id: seat },
      {
        id: 3,
        kind: "progress",
        line: { key: "probe-slice", verdict: "partial" },
        payload: { verdict: "partial" },
        author_standing_id: seat,
      },
    ];
    await o.room("open", entries);
    await o.queue([]);
    layRun(o, 1, {
      state: "dormant",
      standing_id: seat,
      dormant: { since: new Date().toISOString(), cursor: 3, seats: [seat] },
    });
    entries.push({
      id: 4,
      kind: "ask",
      author: "@tester:lead",
      to_standing_id: seat,
      body: "Ещё один случай",
    });
    await o.room("open", entries);
    assert.match((await o.step()).out, /dormant_woken_4, launched/);
    assert.match(o.calls("thread tell")[0].msg, /iskron_collab/);
  });
}

test("a profile the offer cannot give is refused, never raised broad", async (t) => {
  const o = await start(t);
  o.describe((d) => (d.harnesses.codex = d.harnesses.opencode));
  for (const [n, attrs] of [
    [1, { ...NARROW, harness: "codex" }],
    [2, { ...NARROW, capabilities: "oracle" }],
    [3, { ...NARROW, capabilities: "" }],
    [4, { ...NARROW, capabilities: ["oracle", "collab"] }],
  ]) {
    await o.queue([invite(n, attrs)]);
    assert.match((await o.step()).out, new RegExp(`invite ${n}: .*capabilities_not_offered`));
  }
  assert.equal(o.spawns().length, 0);
  await o.queue([invite(5, { ...NARROW, capabilities: "collab, oracle" })]);
  assert.match((await o.step()).out, /invite 5: launched/);
  assert.equal(o.run(5).bb_capabilities, "oracle,collab");
});

test("under the bridge adapter the asked profile is refused as well", async (t) => {
  const o = await leadingDsh(t);
  await o.queue([invite(1, { harness: "dsh", model: MODEL, capabilities: "oracle,collab" })]);
  assert.match((await o.step()).out, /invite 1: .*capabilities_not_offered/);
  assert.equal(o.run(1), undefined);
});
