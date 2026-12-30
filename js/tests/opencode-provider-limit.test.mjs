import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createDelayedWakes } from "../opencode/delayed-wakes.ts";
import { limitedUntil } from "../shared/provider-limit.ts";
import { startFakeNks } from "./fake-nks.mjs";
import { plugin, REAL_BRIDGE, until } from "./opencode-kit.mjs";
import { GOOD, invite as call, leading, REALM } from "./orchestra-raise-kit.mjs";

const marker = (dir, model) =>
  join(dir, "run", "opencode-limit-" + createHash("sha256").update(model).digest("hex"));

test("launch: refusal precedes take, is idempotent and expires", async (t) => {
  const o = await leading(t);
  const file = marker(o.dir, GOOD.model);
  writeFileSync(file, "");
  await o.queue([call(9, GOOD)]);
  assert.match((await o.step()).out, /provider.rate-limit/);
  await o.step();
  assert.equal(o.fake.state.refuses.length, 1);
  assert.equal(o.fake.state.takes.length, 0);
  assert.equal(o.launches().length, 0);
  utimesSync(file, 1, 1);
  assert.match((await o.step()).out, /invite 9: launched/);
});

for (const launch of [false, true])
  test("OpenCode: provider limit refuses once and pauses wakes, spawned=" + launch, async (t) => {
    const fake = await startFakeNks({ pat: "nks_pat_plugin" });
    t.after(() => fake.stop());
    fake.state.futureArgs.iskron_channel = ["spawned_for"];
    fake.state.structured = true;
    fake.state.futureArgs.iskron_stand = ["spawned_for"];
    // The queue's calls are of the very case the invitations name: a refusal goes by both (#15405).
    const invites = [7, 8].map((n) => ({ ...call(n, GOOD), room_id: "12" }));
    await fake.control({ richTools: true, orchestra: { realms: { [REALM]: { invites } } } });
    const directory = mkdtempSync(join(tmpdir(), "iskron-limit-"));
    const rec = await plugin(
      {
        ISKRON_BRIDGE_PATH: REAL_BRIDGE,
        ISKRON_BRIDGE_AUTH_DIR: join(directory, "auth"),
        ISKRON_BRIDGE_URL: fake.mcpUrl,
        ISKRON_BRIDGE_TOKEN: "nks_pat_plugin",
        ISKRON_BRIDGE_NO_BROWSER: "1",
      },
      { location: { directory }, sessions: [{ id: "root", location: { directory } }] },
    );
    try {
      await until(() => rec.tools().has("iskron_channel"), "tools", 15000);
      const realm = "@nks/nks-dev";
      const room = { seq: 12, realm };
      const basis = launch ? { spawned_for: { room: room.seq, invite: 7 } } : {};
      const sat = await rec.call(
        "iskron_stand",
        { realm, karta: 931, name: "proba", ...basis },
        "root",
      );
      assert.match(sat.content, /стояние/);
      const invite = (n) =>
        fake.control({
          ws_send: JSON.stringify({
            type: "message",
            id: "inv" + n,
            realm,
            room,
            karta_seq: 931,
            to_standing: "@tester:proba",
            event_kind: "room.invite",
            line: { entry_id: n, kind: "invite", key: "invite:r5/s1", fields: {} },
            body: "", // a delivery without a body is a cut one: the bridge reads it whole (#15406)
          }),
        });
      const emit = (type, data = {}) =>
        rec.emit({ type: "session." + type, data: { sessionID: "root", ...data } });
      if (!launch) {
        await invite(7);
        await until(() => rec.prompts.length > 0, "first invite", 8000);
        emit("execution.started");
        emit("execution.failed", {
          error: { type: "provider.internal", status: 500, message: "private" },
        });
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.equal(fake.state.refuses.length, 0);
      }
      emit("execution.started");
      emit("step.started", { model: { providerID: "anthropic", id: "claude-opus-5-5" } });
      emit("execution.failed", {
        error: launch
          ? { type: "provider.http", status: 429, message: "private" }
          : { type: "provider.rate-limit", message: "private" },
      });
      await until(() => fake.state.refuses.length > 0, "rate-limit refusal", 4000);
      await until(() => fake.state.status?.includes("provider.rate-limit"), "degraded");
      const count = rec.prompts.length;
      if (launch) fake.state.refuseAnswer = { status: 503 };
      await invite(8);
      await fake.control({
        ws_send: JSON.stringify({
          type: "message",
          id: "held",
          realm,
          karta_seq: 931,
          to_standing: "@tester:proba",
          body: "after-pause",
        }),
      });
      await until(() => fake.state.refuses.length >= 2, "second refusal");
      if (launch) {
        fake.state.refuseAnswer = null;
        await until(() => fake.state.refuses.length === 3, "temporary refusal retried", 4000);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.deepEqual(
        fake.state.refuses.map((r) => r.body),
        (launch ? [7, 8, 8] : [7, 8]).map((invite) => ({
          room: room.seq,
          invite,
          reason: "provider.rate-limit",
        })),
      );
      assert.equal(rec.prompts.length, count);
      fake.state.refuseAnswer = { status: 503 };
      const before = fake.state.refuses.length;
      await invite(9);
      await until(() => fake.state.refuses.length > before, "unconfirmed refusal");
      for (const c of fake.state.orchestra.realms[REALM].invites)
        assert.equal(c.refusals[0].reason, "provider.rate-limit");
      const paused = () => limitedUntil(process.env.ISKRON_BRIDGE_AUTH_DIR, "opencode", GOOD.model);
      assert.ok(paused());
      emit("execution.started");
      emit("step.started", { model: { providerID: "anthropic", id: "claude-opus-5-5" } });
      emit("execution.succeeded");
      await until(() => !fake.state.status?.includes("provider.rate-limit"), "recovered");
      await until(() => rec.prompts.length >= count + 2, "unconfirmed invitation returned", 8000);
      assert.equal(paused(), 0);
      await until(
        () => rec.prompts.some((p) => p.text?.includes("after-pause")),
        "waiting word delivered",
      );
    } finally {
      await rec.stop();
    }
  });

test("delayed wake preserves the original message with its riders", () => {
  const gate = createDelayedWakes(() => Date.now() + 10000);
  const got = [];
  gate.delay("s", () => got.push("riders and body"));
  assert.deepEqual(got, []);
  gate.resume("s");
  assert.deepEqual(got, ["riders and body"]);
});
