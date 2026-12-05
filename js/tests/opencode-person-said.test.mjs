import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";

import { delay, plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

test("the first human prompt before an explicit stand is carried to the newly held seat", async (t) => {
  const { fake, cwd } = await setup(t);
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_ROOT_SEAT: "0",
    },
    { location: { directory: cwd }, sessions: [{ id: "s", location: { directory: cwd } }] },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    const before = Date.now();
    await rec.promptRaw("s", "please stand");
    const after = Date.now();
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "late-seat" }, "s");
    const marks = () =>
      fake.state.calls.filter(
        (c) => c.arguments?.action === "register" && c.arguments.person_said_at,
      );
    await until(() => marks().length > 0, "earlier human word in register");
    const at = Date.parse(marks().at(-1).arguments.person_said_at);
    assert.ok(at >= before && at <= after, "time is that of the prompt");
  } finally {
    await rec.stop();
  }
});

test("typed prompt marks the seat; channel wake, tact, inbox pile, compaction and subagent result do not", async (t) => {
  const { fake, cwd } = await setup(t);
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_USAGE_GAP_MS: "50",
    },
    { location: { directory: cwd }, sessions: [{ id: "s", location: { directory: cwd } }] },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "person-probe" }, "s");
    const marks = () =>
      fake.state.calls.filter(
        (c) => c.arguments?.action === "register" && c.arguments.person_said_at,
      );
    for (const text of ["wake", "tact", "inbox pile"]) {
      await rec.promptRaw("s", text, { metadata: { "iskron:channel": true } });
    }
    await rec.context("s", "compaction");
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "child", result: "done" } });
    await delay(150);
    assert.equal(marks().length, 0, "wake, tact, inbox pile, compaction and subagent result");
    await rec.promptRaw("s", "a human typed this");
    await until(() => marks().length > 0, "human mark in register");
    assert.match(marks().at(-1).arguments.person_said_at, /^\d{4}-.*\.\d{3}Z$/);
  } finally {
    await rec.stop();
  }
});
