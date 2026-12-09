// A ps that does not answer decides nothing (graph @nks/nks-dev, #7522; review round 2 of the
// headless batch, finding 2): the order's force stop answers failed with the reason, never
// stopped, and puts nothing out.
import assert from "node:assert/strict";
import { test } from "node:test";

import { alive, brokenPs, harness } from "./headless-proc-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "300";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { forceStop } = await import("../bridge/orchestra-headless-order.ts");

test("unread: the order's force stop with ps not answering — failed with the reason, nothing put out", async (t) => {
  const mark = 'iskron_run="orchestra-0d9e8f7a-1111-4222-8333-444444444444"';
  const ours = await harness(t, ["exec", "--json", "-c", mark, "brief"]);
  const born = await proc.birthOf(ours.root);
  proc.exits.clear();
  brokenPs(t, "lstart");
  const r = { harness: "codex", dsh: { pid: ours.root, born, events: "/nonexistent", mark } };
  const got = await forceStop(r, () => []);
  assert.equal(got.state, "failed", JSON.stringify(got));
  assert.match(got.reason, /^process_unknown ps_/);
  assert.equal(alive(ours.root), true);
});
