// The harness session's stop on the bridge's word (graph @nks/nks-dev, nodes #12763, #12769): the
// main seat taken off reaches the dsh ear as "stopped" — the root agent of THIS session is
// cancelled (Agent.cancel, dsh-agent runtime-types.d.ts:178-184), its turn aborted; the process
// lives on. A seat released quietly (own leave) cancels nothing. Run with `make test-dsh`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hearingSession, until } from "./dsh-session.mjs";

test("the main seat stopped: the session's agent is cancelled once, the hearing stops", async (t) => {
  const s = await hearingSession(t);
  s.stop();
  assert.ok(await until(() => s.cancels.length > 0), s.logs.join("\n"));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.cancels.length, 1, JSON.stringify(s.cancels));
  assert.equal(s.cancels[0]?.kind, "hook", JSON.stringify(s.cancels));
});

test("a seat released quietly cancels nothing", async (t) => {
  const s = await hearingSession(t);
  s.release();
  assert.ok(await until(() => s.logs.some((l) => /probe/.test(l))), s.logs.join("\n"));
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(s.cancels, []);
});
