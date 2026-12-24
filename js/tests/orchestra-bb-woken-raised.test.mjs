import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { bindOwnSeats } from "../bridge/orchestra-headless-seat.ts";
import { expireLaunches } from "../bridge/orchestra-run-ends.ts";
import { RAISE_WINDOW_MS } from "../bridge/orchestra-window.ts";
import { removeDir } from "./teardown-kit.mjs";

test("woken bb: only its own live thread holding its bound seat raises before expiry", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bb-woken-seat-"));
  t.after(() => removeDir(dir));
  const bin = join(dir, "bb");
  const log = join(dir, "calls");
  writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${log}"\n`, { mode: 0o755 });
  const row = () => ({
    realm: "r1",
    room: "room",
    invite: 1,
    state: "launched",
    at: new Date(Date.now() - RAISE_WINDOW_MS - 1000).toISOString(),
    standing_id: "seat",
    bb: { thread: "thread", bin },
  });
  const own = { pid: 123, seats: ["seat"], ids: ["seat"], thread: "thread" };
  const runs = { k: row() };
  assert.equal(await bindOwnSeats(runs, () => [own]), true);
  assert.equal(runs.k.state, "raised");
  assert.deepEqual(await expireLaunches(runs), []);
  assert.throws(() => readFileSync(log));
  for (const [label, holders] of [
    ["empty", () => []],
    ["missing thread", () => [{ ...own, thread: undefined }]],
    ["other thread", () => [{ ...own, thread: "other" }]],
    ["satellite", () => [{ ...own, thread: "thread.sub-1" }]],
    ["satellite seat", () => [{ ...own, seats: ["agent.sub-1"] }]],
    ["other id", () => [{ ...own, ids: ["other"] }]],
    ["absent reader", undefined],
    [
      "unreadable",
      () => {
        throw new Error("unreadable");
      },
    ],
  ]) {
    const neg = { k: row() };
    assert.equal(await bindOwnSeats(neg, holders), false, label);
    assert.equal(neg.k.state, "launched", label);
    assert.match((await expireLaunches(neg))[0], /bb_no_seat_terminated/, label);
  }
  assert.match(readFileSync(log, "utf8"), /thread stop/);
  assert.match(readFileSync(log, "utf8"), /thread archive/);
  for (const state of ["no_seat", "refused"]) {
    const neg = { k: { ...row(), state } };
    assert.equal(await bindOwnSeats(neg, () => [own]), false);
    assert.equal(neg.k.state, state);
  }
  const ended = { k: row() };
  ended.k.bb.exit = "0";
  assert.equal(await bindOwnSeats(ended, () => [own]), false);
  assert.equal(ended.k.state, "launched");
});
