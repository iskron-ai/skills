// Each launch stands its own seat name (graph @nks/nks-dev, #12942; LAB 10.12 on 8.26.0,
// lab-12899-need): runs of one role over one repo and model derived one host.repo.model; a dormant
// run in another case held it, and a new run of the role got 409 spawned_for_held on every call.
// A session raised for a launch derives the name with its launch pair's own suffix: another call
// stands another seat, the same call's continuation the same one. The api is the fake, its 409 —
// the LAB rule (spawnHeld).
//
// ISKRON_BRIDGE_PATH points the probe at another build.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { startBridge } from "./device-harness.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { placeOf, textOf } from "./ownseat-kit.mjs";

const PAT = "nks_pat_stand";
const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: { experimental: { "iskron/structured": {} } },
  clientInfo: { name: "stand-probe", version: "0" },
};
const pair = (invite, room) => JSON.stringify({ invite, room });
const CASE_A = "70efab85-1f3b-46a2-a279-c9e806a9b371";
const CASE_B = "80efab85-1f3b-46a2-a279-c9e806a9b372";
const SEAT = { realm: "@nks/nks-dev", karta: "931", model: "opus-4-6" };

test("two runs of one role in two cases stand two seats; a wake returns to its own (#12942)", async (t) => {
  const fake = await startFakeNks({ pat: PAT });
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  fake.state.spawnHeld = true;
  const dirs = [];
  const bridges = [];
  t.after(async () => {
    await fake.stop();
    await Promise.all(bridges.map((b) => b.stop()));
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });
  let id = 0;
  const launch = async (dir, spawned) => {
    const b = startBridge(fake.mcpUrl, dir, {
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_SPAWNED_FOR: spawned,
    });
    bridges.push(b);
    assert.ok((await b.call("initialize", ++id, INIT)).result);
    return b;
  };
  const auth = () => {
    const d = mkdtempSync(join(tmpdir(), "iskron-launch-name-"));
    dirs.push(d);
    return d;
  };
  const stand = (b) => b.call("tools/call", ++id, { name: "iskron_stand", arguments: SEAT });

  // The first run stands, then goes dormant: its process gone, its seat left standing.
  const dirA = auth();
  const a = await launch(dirA, pair(4, CASE_A));
  const first = await stand(a);
  assert.ok(!first.error && !first.result?.isError, textOf(first));
  const nameA = placeOf(first);
  assert.ok(nameA, textOf(first));
  a.proc.kill("SIGKILL");
  await new Promise((r) => a.proc.once("exit", r));

  // A run of the same role in another case stands its own seat, and its calls go through.
  const b = await launch(auth(), pair(9, CASE_B));
  const second = await stand(b);
  assert.ok(!second.error && !second.result?.isError, textOf(second));
  const nameB = placeOf(second);
  assert.ok(nameB && nameB !== nameA, `${nameA} / ${nameB}`);
  const work = await b.call("tools/call", ++id, {
    name: "iskron_add_phenomenon",
    arguments: { realm: "@nks/nks-dev", name: "the second run works", given_as: "ding" },
  });
  assert.ok(!work.error && !work.result?.isError, JSON.stringify(work));
  assert.equal(fake.state.writes.at(-1)?.author, nameB);

  // The first run's wake — the same call — stands its own seat again.
  const woken = await launch(dirA, pair(4, CASE_A));
  const back = await stand(woken);
  assert.ok(!back.error && !back.result?.isError, textOf(back));
  assert.equal(placeOf(back), nameA);
});
