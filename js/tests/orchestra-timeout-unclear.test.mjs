import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bb, CALL } from "./bb-raise-kit.mjs";
import { invite as dshInvite } from "./dsh-kit.mjs";
import { describe, GOOD, invite, leading, REALM, RN, ROOM } from "./orchestra-raise-kit.mjs";

async function until(check, ms) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 200));
  assert.ok(check(), "the launch never reached its timeout");
}

test("Orca timeout blocks the same role without another take, not a different role", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-orca-timeout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hold = join(dir, "hold");
  writeFileSync(hold, "");
  const o = await leading(t, {
    env: { FAKE_ORCA_HOLD: hold },
    descriptions: (checkout) => [
      describe({ body: { homes: { [`${REALM}#931`]: checkout, [`${REALM}#932`]: checkout } } }),
    ],
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await until(() => o.runs()[`${RN}|${ROOM}|9`]?.why === "launch_timeout", 150_000);
  rmSync(hold);
  await o.queue([invite(10, GOOD)]);
  assert.match((await o.step()).out, /invite 10: launch_unclear/);
  await o.step();
  assert.deepEqual(
    o.fake.state.refuses.map((r) => r.body.reason),
    ["launch_unclear"],
  );
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.launches().length, 1);
  await o.queue([{ ...invite(11, GOOD), karta_seq: 932 }]);
  assert.match((await o.step()).out, /invite 11: launched/);
  assert.equal(o.launches().length, 2);
});

test("bb timeout blocks the same role without another take", async (t) => {
  const o = await bb(t, { mapped: true, env: { FAKE_BB_SPAWN_DELAY_MS: "65000" } });
  o.describe((d) => (d.homes = { [`${REALM}#931`]: o.checkout, [`${REALM}#932`]: o.checkout }));
  o.set({ spawn: "delay" });
  await o.queue([dshInvite(1, CALL)]);
  await o.step();
  await until(() => o.run(1)?.why === "bb_spawn_timeout", 100_000);
  await o.queue([dshInvite(2, CALL)]);
  assert.match((await o.step()).out, /invite 2: launch_unclear/);
  await o.step();
  assert.deepEqual(o.reasons(), ["launch_unclear"]);
  assert.equal(o.fake.state.takes.length, 1);
  assert.equal(o.spawns().length, 1);
  o.set({ spawn: "fast" });
  await o.queue([{ ...dshInvite(3, CALL), karta_seq: 932 }]);
  assert.match((await o.step()).out, /invite 3: launched/);
  assert.equal(o.spawns().length, 2);
});
