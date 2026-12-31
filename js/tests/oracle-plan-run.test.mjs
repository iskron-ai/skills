// The end of a launch (graph @nks/nks-dev, #15812, #13556): whatever cuts it, the whole process
// group is dead, its directory is gone, a late result is dropped, and the server is called once
// under the call's one key — or not at all when the call itself was cancelled.
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { test } from "node:test";

import { alive, rig, until } from "./oracle-plan-kit.mjs";

const KEY = "k_clientkeyoneclientkeyA";

async function cleaned(r) {
  const { pids } = r.launches().at(-1);
  assert.equal(pids.length, 2, "the harness and its child");
  await until("the group is dead", () => pids.every((p) => !alive(p)), 3000);
  await until("the directory is gone", () => !readdirSync(r.scratch).length, 3000);
}
async function plain(r, reply) {
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal(r.oracle.length, 1, "one call upstream");
  assert.equal(r.oracle[0].idempotency_key, KEY);
  assert.equal("plan_hint" in r.oracle[0], false);
  await cleaned(r);
}

test("a launch past its share of the call's time is killed and the plain call goes", async (t) => {
  const r = await rig(t, { args: ["--timeout", "6000"] });
  r.mode("hang");
  const at = Date.now();
  const reply = await r.ask({ idempotency_key: KEY });
  assert.equal(r.launches().length, 1);
  assert.ok(Date.now() - at < 4500, `the server keeps its time: ${Date.now() - at} ms`);
  await plain(r, reply);
});

test("the time a launch took is taken from the call's own time, not added to it", async (t) => {
  const r = await rig(t, { args: ["--timeout", "6000"], onOracle: () => true });
  r.mode("hang");
  const at = Date.now();
  const reply = await r.ask({ idempotency_key: KEY });
  const took = Date.now() - at;
  assert.match(
    JSON.stringify(reply),
    /timeout|no answer within/,
    "a deadline, not a network break",
  );
  assert.doesNotMatch(JSON.stringify(reply), /operation was aborted/);
  assert.equal(r.launches().length, 1, "the launch ran its share");
  assert.ok(took < 7000, `the whole call keeps its 6000 ms: ${took} ms`);
});

for (const gate of ["unchanged", "support lost", "attestation revoked"]) {
  test(`a resend after 404 keeps the plan's time deducted: ${gate}`, async (t) => {
    const r = await rig(t, {
      args: ["--timeout", "6000"],
      onOracle: async (res, n, state) => {
        if (n > 1) return true;
        if (gate === "support lost") state.support = null;
        if (gate === "attestation revoked") rmSync(r.attestFile);
        res.statusCode = 404;
        res.end();
        return true;
      },
    });
    r.mode("hang");
    const at = Date.now();
    const reply = await r.ask({ idempotency_key: KEY });
    const took = Date.now() - at;
    assert.match(JSON.stringify(reply), /timeout|no answer within/);
    assert.equal(r.launches().length, 1, "one launch for the call and its resend");
    assert.equal(r.oracle.length, 2);
    assert.equal("plan_hint" in r.oracle[1], false);
    assert.ok(took < 7000, `the whole call keeps its 6000 ms: ${took} ms`);
  });
}

for (const kind of ["flood", "fail"])
  test(`a launch that ends in ${kind} leaves the plain call and nothing behind`, async (t) => {
    const r = await rig(t);
    r.mode(kind);
    const at = Date.now();
    const reply = await r.ask({ idempotency_key: KEY });
    assert.equal(r.launches().length, 1);
    assert.ok(Date.now() - at < 10_000, "cut at once, not by the deadline");
    await plain(r, reply);
  });

for (const which of ["consentFile", "attestFile"])
  test(`${which} withdrawn while it runs kills the launch, the call goes plain`, async (t) => {
    const r = await rig(t);
    r.mode("hang");
    const at = Date.now();
    const pending = r.ask({ idempotency_key: KEY });
    await until("launched", () => r.launches().length);
    rmSync(which === "attestFile" ? r.attestFile : r.consentFile());
    const reply = await pending;
    assert.ok(Date.now() - at < 10_000, "cut at once, not by the deadline");
    await plain(r, reply);
  });

test("a call cancelled while it plans is killed and never reaches the server", async (t) => {
  const r = await rig(t);
  r.mode("hang");
  const pending = r.ask({ idempotency_key: KEY });
  await until("launched", () => r.launches().length);
  const at = Date.now();
  r.cancel(pending.id);
  const reply = await pending;
  assert.equal(reply.result?.isError, true);
  assert.ok(Date.now() - at < 5000, "answered at once");
  await cleaned(r);
  assert.equal(r.oracle.length, 0, "nothing sent");
  assert.equal(r.cancels.length, 0, "no cancellation of an unsent call");
});

test("a second call does not wait for a launch in flight: it goes plain", async (t) => {
  const r = await rig(t);
  r.mode("hang");
  const first = r.ask();
  await until("launched", () => r.launches().length);
  const reply = await r.ask({ idempotency_key: KEY });
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal(r.launches().length, 1);
  assert.equal(r.oracle.length, 1);
  r.cancel(first.id);
  await first;
});

test("two bridges with separate grants share one planner slot and release it on cancellation", async (t) => {
  const a = await rig(t);
  const b = await rig(t);
  a.mode("hang");
  const first = a.ask();
  await until("launched", () => a.launches().length);
  try {
    const reply = await b.ask();
    assert.equal(reply.result?.content?.[0]?.text, "answer");
    assert.equal(b.launches().length, 0);
    assert.equal("plan_hint" in b.oracle[0], false);
    assert.equal(a.oracle.length, 0);
  } finally {
    a.cancel(first.id);
    await first;
  }
  await cleaned(a);
  await b.ask({ idempotency_key: KEY });
  assert.ok(b.oracle[1].plan_hint);
});

test("no harness on the machine: the plain call goes", async (t) => {
  const r = await rig(t);
  await r.ask();
  assert.ok(r.oracle[0].plan_hint);
  const none = await rig(t, { env: { PATH: "/nonexistent" } });
  const reply = await none.ask();
  assert.equal(reply.result?.content?.[0]?.text, "answer");
  assert.equal("plan_hint" in none.oracle[0], false);
  assert.deepEqual(readdirSync(none.scratch), []);
});

test("a bridge that ends while it plans takes the launch with it", async (t) => {
  const r = await rig(t);
  r.mode("hang");
  r.ask().catch(() => {});
  await until("launched", () => r.launches().length);
  r.proc.kill("SIGTERM");
  const { pids } = r.launches()[0];
  // Well inside the launch's own 15 s: the leave cuts it, not the deadline.
  await until("the group is dead", () => pids.every((p) => !alive(p)), 5000);
  await until("the directory is gone", () => !readdirSync(r.scratch).length, 3000);
});
