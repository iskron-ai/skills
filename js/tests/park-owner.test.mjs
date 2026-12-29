// Late close of a former holder (graph @nks/nks-dev, #14879, case 7248).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { CFG, readArgs, setConfig } from "../bridge/config.ts";
import { Door } from "../bridge/door.ts";
import { parkOf, parkSeat, unpark } from "../bridge/dshpark.ts";
import { parkGone } from "../bridge/dshparkend.ts";
import { readHoldRecord, writeHoldRecord } from "../bridge/holdrecord.ts";
import { H } from "../bridge/holdstate.ts";
import { writeRuns } from "../bridge/orchestra-runs.ts";
import { closeRun, deathPending } from "../bridge/runend.ts";
import { rememberBasis } from "../bridge/spawned-for.ts";
import { spooledFrames, spoolFrame } from "../bridge/spool.ts";
import { state } from "../bridge/transport.ts";
import { spoolFilePathOf } from "../shared/standings.ts";

const key = "probe--931--r9";
const seat = { realm: "r9", name: "probe", karta: 931 };
const pair = { realm: "r9", room: 1317, invite: 7 };
const id = "r9/s7248";
const url = "ws://localhost/channel/ws/old";
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "park-owner-"));
  setConfig(readArgs(["http://localhost/mcp", "--auth-dir", dir, "--no-browser"]));
  t.after(() => {
    unpark(id, "test");
    rmSync(dir, { recursive: true, force: true });
  });
  const row = {
    ...seat,
    room: String(pair.room),
    invite: pair.invite,
    standing_id: id,
    harness: "dsh",
    state: "dormant",
    dormant: { since: new Date().toISOString() },
    dsh: { pid: 1, events: "/e" },
  };
  writeRuns(dir, { run: row });
  return row;
}

async function open(t, name = key) {
  const d = new Door(name, {
    onAttach() {},
    lateEvent: () => null,
    onError: assert.fail,
  });
  d.standingId = id;
  d.open();
  t.after(() => d.close());
  for (let n = 0; n < 100 && !d.ownsSocket; ++n) await setImmediate();
  assert.ok(d.ownsSocket);
  return d;
}

test("successor holds before old seam closes: no late park, death or record overwrite", async (t) => {
  setup(t);
  state.standing = seat;
  rememberBasis(seat, pair);
  const door = await open(t);
  let parked = false;
  Object.assign(H, {
    currentKey: key,
    currentUrl: url,
    door,
    holder: {
      alive: true,
      close() {},
      handOff() {
        parked = true;
      },
    },
  });
  const next = await open(t);
  writeHoldRecord(key, { ...seat, url: `${url}-new`, statusUrl: null }, false, 1);
  await closeRun("seam closed without bye", false);
  assert.equal(parked, false);
  assert.equal(deathPending(), false);
  assert.equal(readHoldRecord(key, true).url, `${url}-new`);
  assert.ok(next.ownsSocket);
});

for (const [name, code, reason] of [
  [key, 4000, null],
  ["another", 4000, "evicted"],
  [key, 4001, "stopped"],
]) {
  test(`park close ${code} with ${name} door: ${reason ?? "successor"}`, async (t) => {
    const r = setup(t);
    let evict;
    parkSeat(
      {
        handOff(_, close) {
          evict = close;
        },
        close() {},
      },
      key,
      url,
      id,
      pair,
      seat,
    );
    const path = spoolFilePathOf(CFG.authDir, key);
    const frame = { type: "message", text: "pending" };
    spoolFrame(path, JSON.stringify(frame));
    await open(t, name);
    evict(code);
    assert.equal(await parkGone(r), reason ? `dormant_seat_${reason}` : null);
    assert.equal(r.own_revoke, reason ? `park_${reason}` : undefined);
    assert.deepEqual(spooledFrames(path), reason ? [] : [frame]);
    assert.equal(parkOf(id), undefined);
  });
}
