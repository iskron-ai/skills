// A late binding never revives an ended row (graph @nks/nks-dev, #12904; Sol round on 6823cef2,
// item 9): the registration's proof is written in the tact's order, and a tact may have ended the
// row without a seat meanwhile — the row stays ended, no seat, the late registration said in the
// journal. The observer's binding keeps the same rule (bindSeat, shared).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const { applyRegistered } = await import("../bridge/orchestra-register-bind.ts");
const { bindSeat } = await import("../bridge/orchestra-headless-seat.ts");
const { readRuns, runIdentity, writeRuns } = await import("../bridge/orchestra-runs.ts");

const ended = () => ({
  realm: "r5",
  room: "room",
  invite: 1,
  at: "start",
  harness: "claude",
  state: "ended",
  why: "claude_ended_completed",
  seat_claims: { "seat-late": {} },
  dsh: { pid: 999_920, born: "B", events: "/x", mark: "orchestra-late" },
});

test("late bind: a registration proven while the row was open, written after a tact ended it — stays ended", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-late-bind-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeRuns(dir, { k: ended() });
  const row = readRuns(dir).k;
  const proof = { key: "k", identity: runIdentity(row), seat: "seat-late" };
  assert.equal(applyRegistered(dir, proof), false);
  const after = readRuns(dir).k;
  assert.equal(after.state, "ended", JSON.stringify(after));
  assert.equal(after.standing_id, undefined);
});

test("late bind: the shared binding takes no ended row", () => {
  const r = ended();
  assert.equal(bindSeat(r, "seat-late"), false);
  assert.equal(r.state, "ended");
  assert.equal(r.standing_id, undefined);
});
