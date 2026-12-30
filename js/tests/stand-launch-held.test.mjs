// Inside an orchestrator launch the launch's seat is the session's (graph @nks/nks-dev, #12942;
// case №6456 [71]; LAB 10.12 on 82f2a243, verify-12941 pi: the run stood on its launch seat, the
// agent then stood with a name of its own — the second register carried spawned_for, the api
// answered 422 spawned_for_unknown, and every later call of the session failed). A stand with any
// name, role or model answers with the launch seat already held — no second register; and a
// refused register never poisons a session that holds its launch seat: the error goes to that
// one call. The api is the fake.
//
// ISKRON_BRIDGE_PATH points the probe at another build.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { startBridge } from "./device-harness.mjs";
import { launchEnv } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { placeOf, textOf } from "./ownseat-kit.mjs";

const PAT = "nks_pat_stand";
const INIT = {
  protocolVersion: "2025-06-18",
  capabilities: { experimental: { "iskron/structured": {} } },
  clientInfo: { name: "stand-probe", version: "0" },
};
const PAIR = { invite: 4, room: 1317 };
const REALM = "@nks/nks-dev";

async function launched(t) {
  const fake = await startFakeNks({ pat: PAT });
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  const dir = mkdtempSync(join(tmpdir(), "iskron-launch-held-"));
  const b = startBridge(fake.mcpUrl, dir, {
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_SPAWNED_FOR: launchEnv(PAIR),
  });
  t.after(async () => {
    await fake.stop();
    await b.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  let id = 0;
  const call = (name, args) => b.call("tools/call", ++id, { name, arguments: args });
  assert.ok((await b.call("initialize", ++id, INIT)).result);
  const first = await call("iskron_stand", { realm: REALM, karta: "931", model: "opus-4-6" });
  assert.ok(!first.error && !first.result?.isError, textOf(first));
  const seat = placeOf(first);
  assert.match(seat ?? "", /\.run-[0-9a-f]{12}$/, textOf(first));
  const claims = () =>
    fake.state.calls.filter(
      (c) =>
        c.name === "iskron_channel" && c.arguments.action === "register" && c.arguments.spawned_for,
    ).length;
  assert.equal(claims(), 1);
  /** A write through the session: it lands, under the launch seat. */
  const works = async (what) => {
    const w = await call("iskron_add_phenomenon", { realm: REALM, name: what, given_as: "ding" });
    assert.ok(!w.error && !w.result?.isError, `${what}: ${JSON.stringify(w)}`);
    assert.equal(fake.state.writes.at(-1)?.author, seat, what);
  };
  return { fake, call, seat, claims, works };
}

for (const [what, args] of [
  ["a foreign name", { realm: REALM, karta: "931", name: "v12941.pi.u14.17qh", take: true }],
  ["only role and model", { realm: REALM, karta: "931", model: "another-model" }],
])
  test(`launch: a stand with ${what} answers the launch seat, no second claim (#12942)`, async (t) => {
    const l = await launched(t);
    // As the api answers a second claim of the spent invite (LAB, Claude Code): 409 claimed.
    const rule = "spawned_for_claimed";
    l.fake.state.registerRefuseNext = [{ text: rule, status: 409, rule }];
    const again = await l.call("iskron_stand", args);
    assert.ok(!again.error && !again.result?.isError, textOf(again));
    assert.ok(textOf(again).includes(l.seat), textOf(again));
    assert.equal(l.claims(), 1, "no second register with spawned_for");
    await l.works(`after a stand with ${what}`);
  });

// LAB 10.12 on 82f2a243: pi's second register got 422 spawned_for_unknown, Claude Code's 409
// spawned_for_claimed — each then answered every later call of its session.
for (const [rule, status] of [
  ["spawned_for_unknown", 422],
  ["spawned_for_claimed", 409],
  ["spawned_for_held", 409],
])
  test(`launch: a refused register (${status} ${rule}) never poisons the session holding its launch seat (#12942, #12935)`, async (t) => {
    const l = await launched(t);
    l.fake.state.registerRefuseNext = [{ text: rule, status, rule }];
    // The agent's own register of its held seat (a model, attrs): the bridge adds the pair, the api
    // refuses this one call.
    const raw = await l.call("iskron_channel", {
      action: "register",
      realm: REALM,
      karta: "931",
      name: l.seat,
    });
    assert.equal(l.claims(), 2, "the register went with the pair");
    assert.ok(raw.error || raw.result?.isError, "the refused register is that call's error");
    await l.works("after a refused register");
  });
