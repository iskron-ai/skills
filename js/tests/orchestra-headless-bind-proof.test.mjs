// A seat is bound only to a process proven ours and alive (graph @nks/nks-dev, #12904; review
// round 3 of the headless batch, finding 10): a ps that did not answer about the run's process
// proves nothing — even when the tree's snapshot succeeded, nothing is bound, and the next pass
// tries again.
import assert from "node:assert/strict";
import { test } from "node:test";

import { birthOf, exits } from "../bridge/orchestra-dsh-proc.ts";
import { bindOwnSeats } from "../bridge/orchestra-headless-seat.ts";
import { brokenPs, harness } from "./headless-proc-kit.mjs";

const MARK = "orchestra-4a3b2c1d-0000-4000-8000-555555555555";
const SEAT = "88888888-8888-4888-8888-888888888888";

test("bind proof: the run's process not read — no seat bound; read again and proven — bound", async (t) => {
  const ours = await harness(t, ["-p", "--name", MARK, "brief"]);
  const born = await birthOf(ours.root);
  exits.clear();
  const runs = {
    k: {
      harness: "pi",
      state: "launched",
      dsh: { pid: ours.root, born, events: "/nonexistent", mark: MARK },
      seat_claims: { [SEAT]: { n: 1, rooms: 0 } },
    },
  };
  const holders = () => [{ pid: ours.child, born: ours.childBorn, seats: ["x"], ids: [SEAT] }];
  // The process's own birth reading fails; the tree's snapshot (ps -A) answers.
  const heal = brokenPs(t, "lstart= -p");
  await bindOwnSeats(runs, holders);
  assert.equal(runs.k.standing_id, undefined, JSON.stringify(runs.k));
  assert.match(runs.k.dsh.bind_unknown ?? "", /^process_unknown ps_/, "the reason stands");
  assert.ok(runs.k.seat_claims?.[SEAT], "the claim waits for the next pass");
  heal();
  assert.equal(await bindOwnSeats(runs, holders), true);
  assert.equal(runs.k.standing_id, SEAT);
});
