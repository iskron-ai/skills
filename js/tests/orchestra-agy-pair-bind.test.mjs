// agy's thin bridge is spawned by Antigravity's shared machine server, not inside the POSIX tree of
// `agy -p` (graph @nks/nks-dev, #13236, #12903): the registration's unique pair (spawned_for)
// proves the seat while the run's own process lives; a pair of no row, or a dead run, binds nothing.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { birthOf, exits } from "../bridge/orchestra-dsh-proc.ts";
import { applyRegistered, proveRegistered } from "../bridge/orchestra-register-bind.ts";
import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";
import { RN, ROOM } from "./dsh-kit.mjs";
import { harness as spawnHarness } from "./headless-proc-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

test("agy: a bridge outside the run's tree binds by its unique pair while agy -p lives", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-agy-pair-"));
  t.after(() => removeDir(dir));
  const mark = join(dir, `orchestra-${randomUUID()}.log`);
  const ours = await spawnHarness(t, ["--log-file", mark, "-p", "brief"]);
  const born = await birthOf(ours.root);
  exits.clear();
  const key = `${RN}|${ROOM}|23`;
  writeRuns(dir, {
    [key]: {
      realm: RN,
      room: ROOM,
      invite: 23,
      karta: 48,
      launcher: "dsh",
      harness: "agy",
      model: "local-probe/mock",
      worktree: dir,
      state: "launched",
      at: new Date().toISOString(),
      dsh: { pid: ours.root, born, events: join(dir, "events.ndjson"), mark },
    },
  });
  const reg = (invite, seat) => ({
    realm: RN,
    seat,
    holder_gen: 1,
    pair: { realm: RN, invite, room: Number(ROOM) },
    pid: 888_888,
    session: `s-${seat}`,
  });
  assert.equal(await proveRegistered(dir, reg(24, "r5/s802"), "x"), null, "foreign pair");
  const seat = "r5/s801";
  const proof = await proveRegistered(dir, reg(23, seat), "Mon Jan  1 00:00:00 2001");
  assert.ok(proof && "seat" in proof && proof.seat === seat, "own pair proves the seat");
  assert.equal(applyRegistered(dir, proof), true);
  assert.equal(readRuns(dir)[key].state, "raised");
  assert.equal(readRuns(dir)[key].standing_id, seat);
});
