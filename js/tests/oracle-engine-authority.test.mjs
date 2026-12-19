import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { H } from "../bridge/holdstate.ts";
import { peekPendingTurn, swapPendingTurnWatermark } from "../bridge/memory-turn-ledger.ts";
import * as load from "../bridge/oracle-engine-load.ts";
import * as tp from "../bridge/turn-person.ts";

const { buildCallerStanding } = load;
const SID = "sess-1";
const record = (authDir, at) => tp.recordPersonMark(authDir, SID, new Date(at).toISOString());
// A tree before the harness's turn end was heard has no recordTurnEnd: the end goes unheard there.
const endTurn = (authDir, at = Date.now()) =>
  tp.recordTurnEnd?.(authDir, SID, new Date(at).toISOString());
const swap = (authDir, cwd, fp) =>
  swapPendingTurnWatermark(authDir, cwd, { fingerprint: fp, snippet: fp }, SID, (o) =>
    tp.latestPersonMark(authDir, SID, o),
  );
const flushAttested = (authDir, turn) =>
  tp.turnPersonAttested.length >= 3
    ? tp.turnPersonAttested(authDir, SID, turn)
    : tp.turnPersonAttested(turn);
const liveAttested = (authDir, cwd, now = Date.now()) =>
  tp.livePersonAttested(authDir, cwd, SID, now);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60_000;
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), "turn-person-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  H.personSaidAt = null;
  return dir;
}

test("OpenCode order: the mark comes first, the turn is recorded later -> person", async (t) => {
  const dir = sandbox(t);
  record(dir, Date.now());
  await sleep(5);
  swap(dir, dir, "turn-1");
  const turn = peekPendingTurn(dir, dir, SID);
  assert.equal(liveAttested(dir, dir), true);
  assert.equal(flushAttested(dir, turn), true);
});

test("a mark of turn N+1 does not attest turn N", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-N");
  await sleep(5);
  record(dir, Date.now());
  await sleep(5);
  const stale = swap(dir, dir, "turn-N+1");
  assert.ok(stale);
  assert.equal(flushAttested(dir, stale), false);
});

test("a future mark beyond the clock skew never opens person", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-0");
  await sleep(5);
  record(dir, Date.now() + MIN);
  assert.equal(liveAttested(dir, dir), false);
  const next = swap(dir, dir, "turn-1");
  assert.equal(flushAttested(dir, next), false);
});

test("no mark -> no person", async (t) => {
  const dir = sandbox(t);
  const stale = (swap(dir, dir, "a"), swap(dir, dir, "b"));
  assert.equal(liveAttested(dir, dir), false);
  assert.equal(flushAttested(dir, stale), false);
});

test("human word -> person in its turn; after the harness's turn end a wake-frame turn has none", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-0");
  await sleep(5);
  record(dir, Date.now());
  await sleep(5);
  swap(dir, dir, "turn-1");
  assert.equal(liveAttested(dir, dir), true);
  await sleep(5);
  endTurn(dir);
  await sleep(5);
  // A frame opens the next turn: no human word, no new turn record.
  assert.equal(liveAttested(dir, dir), false);
});

test("an unknown end: the mark attests for the TTL only", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-0");
  await sleep(5);
  record(dir, Date.now());
  await sleep(5);
  swap(dir, dir, "turn-1");
  assert.equal(liveAttested(dir, dir), true);
  assert.equal(liveAttested(dir, dir, Date.now() + 11 * MIN), false);
});

test("a first turn record without openedAfter never takes an older stored mark", async (t) => {
  const dir = sandbox(t);
  record(dir, Date.now() - 60 * MIN);
  const first = (swap(dir, dir, "first"), peekPendingTurn(dir, dir, SID));
  assert.equal(first.openedAfter, undefined);
  assert.equal(liveAttested(dir, dir), false);
  assert.equal(flushAttested(dir, first), false);
});

const root = {
  realm: "r5",
  provenance: "слово владельца в чате сессии #13312",
  client_context: { actor_tier: "root" },
  context: { role: "931", holon: "1506", transcriptPresent: true, transcriptHasUserTurn: true },
};

test("project graph never gets person from provenance or memory triggers", () => {
  for (const trigger of ["tool", "user_word", "session_end"]) {
    assert.equal(buildCallerStanding(root, { trigger }).tier, "steward");
    assert.equal(buildCallerStanding(root, { trigger, personAttested: true }).tier, "steward");
  }
});

test("mind person requires current-turn attestation, and delegation never gets it", () => {
  assert.notEqual(buildCallerStanding(root, { isMind: true }).tier, "person");
  assert.equal(buildCallerStanding(root, { isMind: true, personAttested: true }).tier, "person");
  assert.equal(
    buildCallerStanding(
      { ...root, client_context: { actor_tier: "subagent" } },
      { isMind: true, personAttested: true },
    ).tier,
    "worker",
  );
});

test("the engine path fabricates no provenance for an empty one in mind", () => {
  assert.equal(
    typeof load.effectiveEngineProvenance === "function"
      ? load.effectiveEngineProvenance("", true)
      : "",
    "",
  );
});
