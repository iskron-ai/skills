import assert from "node:assert/strict";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Backlog } from "../bridge/backlog.ts";
import { LISTEN } from "../delivery/words/listen.ts";
import { teller } from "../opencode/leaddoors.ts";
import { delay, plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

test("stop then human prompt then held publishes the human mark", async () => {
  const base = join(SANDBOX, `person-stopped-${Date.now()}`);
  const log = `${base}.log`;
  const events = `${base}.events`;
  const calls = `${base}.calls`;
  for (const f of [log, events, calls]) writeFileSync(f, "");
  const bridge = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
  const session = "person-stopped";
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: bridge, FB_LOG: log, FB_EVENTS: events, FB_CALLS: calls },
    { sessions: [{ id: session, location: { directory: "/work/t" } }] },
  );
  try {
    await until(() => rec.tools().size > 0, "fake bridge tools");
    await rec.call("iskron_channel", { action: "connect" }, session);
    const pid = Number(readFileSync(log, "utf8").trim().split("\n")[0].split(/\s+/)[1]);
    const send = (kind, extra) =>
      appendFileSync(`${events}.${pid}`, JSON.stringify({ kind, ...extra }) + "\n");
    send("held", { automatic: false, key: "person-initial" });
    await until(() => rec.said().includes("person-initial"), "initial hold");
    send("stopped", { code: 4001, text: "OWNER_STOP" });
    await until(() => rec.interrupts.some((x) => x.sessionID === session), "stop");
    await rec.promptRaw(session, "please stand again");
    assert.doesNotMatch(readFileSync(calls, "utf8"), /iskron\/person_said/);
    send("held", { automatic: false, key: "person-returned" });
    await until(() => rec.said().includes("person-returned"), "returned hold");
    await until(() => /iskron\/person_said/.test(readFileSync(calls, "utf8")), "human mark");
  } finally {
    await rec.stop();
  }
});

test("BB wake and system prompts enter the turn without a human mark", async () => {
  const calls = join(SANDBOX, "bb.calls");
  writeFileSync(calls, "");
  const bridge = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: bridge, FB_CALLS: calls, BB_THREAD_ID: "thr_test" },
    { sessions: [{ id: "bb", location: { directory: "/work/t" } }] },
  );
  try {
    await until(() => rec.tools().size > 0, "fake bridge tools");
    await rec.call("iskron_channel", { action: "connect" }, "bb");
    const wake = LISTEN.ru.bbAsleep("my-seat");
    const system = "[bb system]\n\nThis thread now runs in `/work/t`.";
    const header = "<system_instructions>\nBB\n</system_instructions>\n";
    const marks = () => readFileSync(calls, "utf8").match(/iskron\/person_said/g)?.length ?? 0;
    const observed = {};
    for (const text of [wake, LISTEN.en.bbAsleep("seat.2"), header + wake, system]) {
      const before = marks();
      assert.equal(await rec.promptRaw("bb", text), text);
      if (marks() !== before) observed[text] = marks() - before;
    }
    assert.deepEqual(observed, {});
    for (const text of [header + "hello", wake + " Что это?", "Объясни " + system]) {
      const before = marks();
      await rec.promptRaw("bb", text);
      assert.equal(marks(), before + 1);
    }
  } finally {
    await rec.stop();
  }
});

test("actual channel wake and tact prompts do not send a human mark", async () => {
  const base = join(SANDBOX, `person-channel-${Date.now()}`);
  const log = `${base}.log`;
  const events = `${base}.events`;
  const calls = `${base}.calls`;
  for (const f of [log, events, calls]) writeFileSync(f, "");
  const bridge = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: bridge, FB_LOG: log, FB_EVENTS: events, FB_CALLS: calls },
    { sessions: [{ id: "s", location: { directory: "/work/t" } }] },
  );
  try {
    await until(() => rec.tools().size > 0, "fake bridge tools");
    await rec.call("iskron_channel", { action: "connect" }, "s");
    const pid = Number(readFileSync(log, "utf8").trim().split("\n")[0].split(/\s+/)[1]);
    const eventFile = `${events}.${pid}`;
    appendFileSync(eventFile, JSON.stringify({ kind: "held", key: "person--931--nks-dev" }) + "\n");
    await until(() => rec.said().includes("person--931--nks-dev"), "seat held");
    const send = async (frame) => {
      let out;
      const backlog = new Backlog(() => false);
      backlog.open(1, (e) => (out = e));
      backlog.note(frame);
      backlog.flushNow();
      const before = rec.prompts.length;
      appendFileSync(eventFile, JSON.stringify({ kind: "backlog", ...out }) + "\n");
      await until(() => rec.prompts.length > before, "channel prompt");
      const p = rec.prompts.at(-1);
      await rec.promptRaw("s", p.text, { metadata: p.metadata });
    };
    await send({ type: "message", id: "wake-1", body: "wake", provenance: {} });
    await send({
      type: "message",
      id: "tact-1",
      body: "tact",
      provenance: { wake: "look_up" },
    });
    rec.ctx.session.synthetic = undefined;
    await teller(
      rec.ctx,
      () => {},
      () => false,
    )("s", "background subagent result", true);
    const result = rec.prompts.at(-1);
    await rec.promptRaw("s", result.text, { metadata: result.metadata });
    await delay(100);
    assert.doesNotMatch(readFileSync(calls, "utf8"), /iskron\/person_said/);
  } finally {
    await rec.stop();
  }
});

test("a human-invoked delivery slash command marks the seat", async (t) => {
  const { fake, cwd } = await setup(t);
  const session = "person-command";
  const skills = ["establish-mcp", "iskron"].map((id) => ({
    id,
    name: id,
    description: id,
    path: resolve("skills", id, "SKILL.md"),
  }));
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    {
      location: { directory: cwd },
      sessions: [{ id: session, location: { directory: cwd } }],
      skills,
    },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    await rec.call(
      "iskron_stand",
      { realm: "nks-dev", karta: "931", name: "command-seat" },
      session,
    );
    const cmd = rec.commands().get("iskron");
    assert.ok(cmd, "delivery command installed");
    await cmd.execute({ sessionID: session, prompt: { text: "hello" }, delivery: "queue" });
    const issued = rec.prompts.at(-1);
    await rec.promptRaw(session, issued.text, { metadata: issued.metadata });
    await until(
      () => fake.state.calls.some((c) => c.arguments?.person_said_at),
      "human command mark",
    );
  } finally {
    await rec.stop();
  }
});

test("the first human prompt before an explicit stand is carried to the newly held seat", async (t) => {
  const { fake, cwd } = await setup(t);
  const session = "person-late";
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_ROOT_SEAT: "0",
    },
    { location: { directory: cwd }, sessions: [{ id: session, location: { directory: cwd } }] },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    const before = Date.now();
    await rec.promptRaw(session, "please stand");
    const after = Date.now();
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "late-seat" }, session);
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
  const session = "person-ordinary";
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_USAGE_GAP_MS: "50",
    },
    { location: { directory: cwd }, sessions: [{ id: session, location: { directory: cwd } }] },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    await rec.call(
      "iskron_stand",
      { realm: "nks-dev", karta: "931", name: "person-probe" },
      session,
    );
    const marks = () =>
      fake.state.calls.filter(
        (c) => c.arguments?.action === "register" && c.arguments.person_said_at,
      );
    for (const text of ["wake", "tact", "inbox pile"]) {
      await rec.promptRaw(session, text, { metadata: { "iskron:channel": true } });
    }
    await rec.context(session, "compaction");
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "child", result: "done" } });
    await delay(150);
    assert.equal(marks().length, 0, "wake, tact, inbox pile, compaction and subagent result");
    await rec.promptRaw(session, "a human typed this");
    await until(() => marks().length > 0, "human mark in register");
    assert.match(marks().at(-1).arguments.person_said_at, /^\d{4}-.*\.\d{3}Z$/);
  } finally {
    await rec.stop();
  }
});
