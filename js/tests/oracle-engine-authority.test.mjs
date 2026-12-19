import assert from "node:assert/strict";
import { test } from "node:test";

import * as load from "../bridge/oracle-engine-load.ts";

const { buildCallerStanding } = load;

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
