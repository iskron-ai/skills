// A headless row binds no seat by the pair alone, process recorded or not (graph @nks/nks-dev,
// #12904; review round 2 of the headless batch, finding 4): a daemon that died between the tree's
// record and the process's leaves a row without `dsh` — the next tact must not take a foreign
// seat with the same spawned_for for the run's, nor send it a stop.
import assert from "node:assert/strict";
import { test } from "node:test";

import { foldTape } from "../bridge/orchestra-quench.ts";

const REALM = "@nks/nks-dev";
const ROOM = "725414c2-7078-4dfa-a5b9-140adb3b3422";
const FOREIGN = "77777777-7777-4777-8777-777777777777";

for (const state of ["preparing", "ambiguity", "launched"])
  test(`claim: a headless row in ${state} without a recorded process binds no seat by its pair`, () => {
    const runs = {
      [`${REALM}|${ROOM}|9`]: {
        realm: REALM,
        room: ROOM,
        invite: 9,
        harness: "codex",
        state,
        tree: { state: "ready" },
      },
    };
    foldTape(
      REALM,
      [
        {
          spawned_for: { invite: 9, room: ROOM },
          standing: FOREIGN,
          n: 1,
          cause: "idle_due",
          rooms: [],
        },
      ],
      runs,
    );
    const r = runs[`${REALM}|${ROOM}|9`];
    assert.equal(r.standing_id, undefined, JSON.stringify(r));
    assert.equal(r.state, state, "no seat — not raised by the pair");
    assert.ok(r.seat_claims?.[FOREIGN], "a claim, kept apart");
  });
