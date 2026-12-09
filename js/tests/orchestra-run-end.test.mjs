// The run's lasting end cause (graph @nks/nks-dev, #11556): laid by the registry write when the
// row first lies terminal, and kept when the tree cleanup rewrites `why`.
import "./built.mjs";

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readRuns, writeRuns } from "../bridge/orchestra-runs.ts";

const seated = { realm: "r5", room: "room", karta: 1, at: "start", standing_id: "seat-1" };
const sent = (reason) => ({ sent: [{ order: "o1", seat: "seat-1", reason }] });

const cases = [
  ["seat revoked", { state: "ended", why: "seat_revoked" }, "stopped_by_person"],
  [
    "a foreign stop order",
    { state: "ended", why: "stopped_elsewhere", foreign_stop: { id: "x", state: "done", at: "t" } },
    "stopped_by_person",
  ],
  ["the dormant window", { state: "ended", why: "dormant_window" }, "need_exhausted"],
  ["the case closed", { state: "ended", why: "dormant_case_closed" }, "need_exhausted"],
  ["no open share", { state: "ended", why: "dormant_no_open_share" }, "need_exhausted"],
  ["the seat left", { state: "ended", why: "dormant_seat_left" }, "need_exhausted"],
  [
    "our composition_empty order",
    { state: "ended", ...sent("composition_empty") },
    "need_exhausted",
  ],
  ["the share claimed", { state: "ended", why: "dormant_share_claimed" }, "claimed_lost"],
  ["the no_seat state", { state: "no_seat" }, "no_seat"],
  ["dsh with no seat", { state: "ended", why: "dsh_no_seat_terminated" }, "no_seat"],
  ["our no_join order", { state: "ended", ...sent("no_join") }, "no_seat"],
  ["a failed wake", { state: "ended", why: "dormant_wake_dsh_missing" }, "session_lost"],
  [
    "the client's own exit",
    { state: "ended", closed: "client_exited", ...sent("client_exited") },
    "client_exited",
  ],
];

cases.forEach(([name, row, cause], i) => {
  test(`run end: ${name} lands in end.cause ${cause} and survives the tree cleanup (#11556)`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "run-end-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeRuns(dir, { k: { ...seated, invite: i + 1, ...row } });
    const laid = readRuns(dir).k;
    assert.equal(laid.end?.cause, cause);
    assert.equal(laid.end?.why, row.why);
    const runs = readRuns(dir);
    runs.k.why = "tree_dirty_retained"; // the cleanup's own reason
    writeRuns(dir, runs);
    assert.deepEqual(readRuns(dir).k.end, laid.end, "the end is not rewritten");
  });
});

test("run end: a live row has no end (#11556)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "run-end-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeRuns(dir, { k: { ...seated, invite: 1, state: "dormant", why: "dormant_read_error" } });
  assert.equal(readRuns(dir).k.end, undefined);
});
