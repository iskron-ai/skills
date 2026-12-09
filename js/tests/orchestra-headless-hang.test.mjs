// agy's hung process is marked only once its stop was sent (graph @nks/nks-dev, #12907; review
// round 2 of the headless batch, finding 9): a pass whose ps failed sent nothing, marks nothing,
// and the next pass tries again.
import assert from "node:assert/strict";
import { test } from "node:test";

import { alive, brokenPs, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_HEADLESS_HANG_MS = "1";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { endHung } = await import("../bridge/orchestra-headless-hang.ts");

test("hang: agy hung past the grace, its tree not read — not marked, tried again; marked once its stop is sent", async (t) => {
  const mark = "/tmp/orchestra-hang-probe.log";
  const ours = await harness(t, ["--log-file", mark, "-p", "brief"]);
  proc.exits.clear();
  const heal = brokenPs(t, "-A");
  const r = {
    harness: "agy",
    dsh: {
      pid: ours.root,
      born: ours.born,
      events: "/nonexistent",
      mark,
      final: "ERROR",
      final_at: "2026-12-01T10:00:00.000Z",
    },
  };
  await endHung(r, () => []);
  await settle();
  assert.equal(r.dsh.hung, undefined, "no stop sent — nothing to mark");
  assert.equal(alive(ours.root), true);
  heal();
  await endHung(r, () => []);
  await settle();
  assert.equal(r.dsh.hung, true, JSON.stringify(r.dsh));
  assert.ok(r.dsh.signalled, "the stop was sent");
  assert.equal(alive(ours.root), false);
});
