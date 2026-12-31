// The plan's support is negotiated on initialize and nowhere else (graph @nks/nks-dev, #15819):
// the bridge names the key, the gateway answers with the same key, and only then a hint is sent.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ORACLE, PLAN_KEY, rig, SUPPORT } from "./oracle-plan-kit.mjs";

test("initialize names the plan key, and a hint goes only to a gateway that answered it", async (t) => {
  const r = await rig(t);
  assert.ok(r.inits[0].capabilities?.experimental?.[PLAN_KEY], "the key is on the wire");
  assert.ok(r.init.result, "the session opens");
  await r.ask();
  assert.equal(r.oracle.length, 1);
  assert.equal(r.oracle[0].plan_hint?.version, 1);
  assert.equal("plan_hint" in r.oracle[0].client_context, false, "outside client_context");
});

for (const [name, support] of [
  ["no key", null],
  ["another version", { ...SUPPORT, versions: [2] }],
  ["no limits", { versions: [1] }],
  ["a value of another form", true],
  ["a zero limit", { ...SUPPORT, maxBytes: 0 }],
])
  test(`${name} in the answer: the session opens, one plain call, no launch`, async (t) => {
    const r = await rig(t, { support });
    assert.ok(r.inits[0].capabilities?.experimental?.[PLAN_KEY], "the key is on the wire");
    assert.ok(r.init.result);
    const reply = await r.ask();
    assert.equal(reply.result?.content?.[0]?.text, "answer");
    assert.equal(r.oracle.length, 1);
    assert.equal("plan_hint" in r.oracle[0], false);
    assert.equal(r.launches().length, 0);
  });

test("support lives for one session: a reopened session without the key gets the plain call, one launch", async (t) => {
  const r = await rig(t, {
    onOracle: async (res, n, state) => {
      if (n > 1) return false;
      state.support = null;
      res.statusCode = 404;
      res.end();
      return true;
    },
  });
  const reply = await r.ask();
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal(r.oracle.length, 2, `${ORACLE} resent after the 404`);
  assert.ok(r.oracle[0].plan_hint, "the first session took the hint");
  assert.equal("plan_hint" in r.oracle[1], false, "the second one did not");
  assert.equal(r.oracle[1].idempotency_key, r.oracle[0].idempotency_key);
  assert.equal(r.launches().length, 1);
});

test("a resend into a session that still supports the plan reuses it: one launch per call", async (t) => {
  const r = await rig(t, {
    onOracle: async (res, n) => {
      if (n > 1) return false;
      res.statusCode = 404;
      res.end();
      return true;
    },
  });
  await r.ask();
  assert.equal(r.oracle.length, 2);
  assert.ok(r.oracle[0].plan_hint);
  assert.deepEqual(r.oracle[1].plan_hint, r.oracle[0].plan_hint);
  assert.equal(r.launches().length, 1);
});
