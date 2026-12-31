// What a repeat must not do (#14522): rise beside an unclear launch of its role, or take an unread
// graph's rows off the registry.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { caseHistory, GOOD, invite, leading, REALM, RN, ROOM } from "./orchestra-raise-kit.mjs";

const TEAM = "@nks/drugoy";
const TEAM_RN = "r7";
const key = (n, realm = RN) => `${realm}|${ROOM}|${n}`;

function marker(t) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-guards-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "mark");
  writeFileSync(file, "");
  return file;
}

/** The daemon's observer may be writing the registry right now: the change is laid until it stays. */
async function edit(o, change, laid) {
  const path = join(o.dir, "run", "orchestra-runs.json");
  for (let i = 0; i < 10; i++) {
    const registry = JSON.parse(readFileSync(path, "utf8"));
    change(registry.runs);
    writeFileSync(path, JSON.stringify(registry));
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (laid(o.runs())) return;
  }
  assert.fail("the registry change never stayed");
}

test("guards: a submitted launch whose terminal binding is unread blocks a second agent", async (t) => {
  const o = await leading(t, { env: { FAKE_ORCA_SHOW_FAIL_FILE: marker(t) } });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  assert.equal(o.runs()[key(9)].why, "tree_client_binding_unverified");
  await o.queue([invite(10, GOOD)]);
  assert.match((await o.step()).out, /invite 10: launch_unclear/);
  assert.equal(o.launches().length, 1);
});

test("guards: a repeat waits beside an unclear launch of its role, then is refused at its term", async (t) => {
  const hide = marker(t);
  const o = await leading(t, {
    env: {
      FAKE_ORCA_TREE_HIDE: hide,
      ISKRON_ORCA_TREE_WAIT_MS: "500",
      FAKE_ORCA_PROMPT_DELIVERY: "none",
      FAKE_ORCA_WAIT_EXIT: "0",
    },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  o.fake.state.onTake = (body) => {
    if (body.invite === 10) rmSync(hide, { force: true });
  };
  await o.queue([invite(10, GOOD)]);
  await o.step();
  assert.equal(o.runs()[key(10)].launch_unclear, true);
  const fails = o.runs()[key(9)].relaunch.fails;
  await o.queue([]);
  o.fake.state.refuseAnswer = { status: 201 };
  assert.match((await o.step()).out, /invite 9: launch_unclear/);
  assert.equal(o.launches().length, 1);
  assert.equal(o.runs()[key(9)].relaunch.fails, fails, "the wait is no failure");
  const taken = new Date(Date.now() - 9 * 60_000).toISOString();
  await edit(
    o,
    (runs) => (runs[key(9)].relaunch.taken = taken),
    (runs) => runs[key(9)].relaunch.taken === taken,
  );
  await o.step();
  assert.equal(o.runs()[key(9)].state, "refused");
  assert.deepEqual(
    o.fake.state.refuses.map((r) => [r.body.invite, r.body.reason]),
    [[9, "orca_tree_unseen"]],
  );
  assert.equal(o.launches().length, 1);
});

for (const how of ["repeat", "fresh raise"])
  test(`guards: a ${how} keeps the row of a graph the tact did not read`, async (t) => {
    const o = await leading(t, {
      extraRealm: TEAM,
      env:
        how === "repeat" ? { FAKE_ORCA_TREE_UNSEEN: "never", ISKRON_ORCA_TREE_WAIT_MS: "500" } : {},
    });
    await o.queue([invite(9, GOOD)]);
    await o.step();
    const lay = (runs) => {
      if (!runs[key(9)]) return;
      const { tree, relaunch, terminal, ...rest } = runs[key(9)];
      runs[key(42, TEAM_RN)] = {
        ...rest,
        realm: TEAM_RN,
        invite: 42,
        state: "raised",
        standing_id: "r7/s801",
      };
      if (how === "fresh raise") delete runs[key(9)];
    };
    await edit(o, lay, (runs) => !!runs[key(42, TEAM_RN)] && (how === "repeat" || !runs[key(9)]));
    caseHistory(o.fake, [invite(10, GOOD)]);
    await o.fake.control({
      orchestra: {
        realms: {
          [REALM]: { invites: how === "repeat" ? [] : [invite(10, GOOD)], signals: [] },
          [TEAM]: { refuse: 503 },
        },
      },
    });
    const r = await o.step();
    if (how === "fresh raise") assert.match(r.err, /invite 10: launched/);
    assert.equal(o.runs()[key(42, TEAM_RN)]?.standing_id, "r7/s801");
  });
