import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { H } from "../bridge/holdstate.ts";
import { peekPendingTurn, swapPendingTurnWatermark } from "../bridge/memory-turn-ledger.ts";
import * as load from "../bridge/oracle-engine-load.ts";

const { buildCallerStanding } = load;
// The turn's person window (turn-person.ts); on a tree without it the probes judge the earlier rule
// («the session's mark is newer than the turn's start») so they stay meaningful there.
const tp = await import("../bridge/turn-person.ts").catch(() => null);
const SID = "sess-1";
const record = (authDir, at) => {
  const iso = new Date(at).toISOString();
  if (tp) tp.recordPersonMark(authDir, SID, iso);
  else H.personSaidAt = iso;
};
const swap = (authDir, cwd, fp) =>
  swapPendingTurnWatermark(
    authDir,
    cwd,
    { fingerprint: fp, snippet: fp },
    SID,
    tp ? (o) => tp.latestPersonMark(authDir, SID, o) : undefined,
  );
const flushAttested = (turn) =>
  tp ? tp.turnPersonAttested(turn) : load.personAttestedSince(turn.createdAt);
const liveAttested = (authDir, cwd, turn) =>
  tp ? tp.livePersonAttested(authDir, cwd, SID) : load.personAttestedSince(turn.createdAt);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  assert.equal(liveAttested(dir, dir, turn), true);
  assert.equal(flushAttested(turn), true);
});

test("a mark of turn N+1 does not attest turn N", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-N");
  await sleep(5);
  record(dir, Date.now());
  await sleep(5);
  const stale = swap(dir, dir, "turn-N+1");
  assert.ok(stale);
  assert.equal(flushAttested(stale), false);
});

test("a future mark beyond the clock skew never opens person", async (t) => {
  const dir = sandbox(t);
  swap(dir, dir, "turn-0");
  await sleep(5);
  record(dir, Date.now() + 60_000);
  const turn = peekPendingTurn(dir, dir, SID);
  assert.equal(liveAttested(dir, dir, turn), false);
  const next = swap(dir, dir, "turn-1");
  assert.equal(flushAttested(next), false);
});

test("no mark -> no person", async (t) => {
  const dir = sandbox(t);
  const stale = (swap(dir, dir, "a"), swap(dir, dir, "b"));
  const turn = peekPendingTurn(dir, dir, SID);
  assert.equal(liveAttested(dir, dir, turn), false);
  assert.equal(flushAttested(stale), false);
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
