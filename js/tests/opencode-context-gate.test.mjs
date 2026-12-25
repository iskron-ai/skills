// Built plugin + built bridge over isolated fake MCP and OpenCode hooks (#10121).
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { delay, plugin, REAL_BRIDGE, SANDBOX, until } from "./opencode-kit.mjs";
import { setup } from "./ownseat-kit.mjs";

process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));

test("context gate: OpenCode preserves adjacent fill samples and observes successful own skill loads", async (t) => {
  const { fake, cwd } = await setup(t);
  fake.state.richTools = true;
  fake.state.kartaSkills = { 931: "iskron,writing" };
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
    { location: { directory: cwd }, sessions: [{ id: "s", location: { directory: cwd } }] },
  );
  try {
    await until(() => rec.tools().has("iskron_stand"), "stand tool");
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "fill-probe" }, "s");
    const listModels = rec.ctx.model.list;
    let releaseWindows;
    rec.ctx.model.list = () =>
      new Promise((r) => {
        releaseWindows = r;
      });
    rec.emit({
      type: "session.step.started",
      data: { sessionID: "s", model: { id: "m1", providerID: "p" } },
    });
    const steps = (input) =>
      rec.emit({
        type: "session.step.ended",
        data: {
          sessionID: "s",
          tokens: { input, cache: { read: 0, write: 0 } },
        },
      });
    const before = fake.state.counts.look ?? 0;
    steps(160000);
    steps(30000);
    await until(() => releaseWindows, "model metadata read held");
    assert.equal(
      await Promise.race([
        rec.call("iskron_orient", { realm: "nks-dev" }, "s").then(() => true),
        delay(1000).then(() => false),
      ]),
      true,
      "graph reads do not wait for the fill queue/model metadata",
    );
    releaseWindows(await listModels());
    await delay(300);
    assert.equal(fake.state.counts.look ?? 0, before, "collapse reads no role card");
    const write = () => rec.call("iskron_add_vimarsha", { realm: "nks-dev", name: "probe" }, "s");
    await assert.rejects(write(), /контекст сжат|context.*compact/i);
    await rec.context("s");
    await assert.rejects(
      write(),
      /контекст сжат|context.*compact/i,
      "system injection is not recovery",
    );
    const skill = async (id, name, sessionID = "s", status = "completed") => {
      const call = {
        tool: "skill",
        sessionID,
        agent: "build",
        messageID: "m",
        id,
        input: { id: name },
      };
      for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(call);
      for (const cb of rec.hooks["tool.execute.after"] ?? [])
        await cb({ ...call, status, result: { content: "loaded" } });
    };
    await skill("foreign", "iskron", "other");
    await skill("failed", "iskron", "s", "error");
    await skill("w", "writing");
    await assert.rejects(write(), /контекст сжат|context.*compact/i);
    await skill("door", "iskron");
    await write(); // the door's own load releases the generation: no stand with context_restored is needed
    steps(1000);
    await delay(300);
    await assert.rejects(write(), /контекст сжат|context.*compact/i);
    const listings = fake.state.counts.realm_list;
    await assert.rejects(rec.call("iskron_stand", { realm: "r888", context_restored: true }, "s"));
    assert.equal(fake.state.counts.realm_list, listings, "unknown aliases are not looked up");
    await assert.rejects(write(), /контекст сжат|context.*compact/i);
    const registers = fake.state.placeArgs.filter((p) => p.action === "register").length;
    await rec.call("iskron_stand", { realm: "nks-dev", context_restored: true }, "s");
    await write();
    assert.equal(
      fake.state.placeArgs.filter((p) => p.action === "register").length,
      registers,
      "plugin confirmation is local too, not a new stand",
    );
  } finally {
    await rec.stop();
    await until(() => fake.state.sessions.size === 0, "isolated bridge closed its MCP session");
  }
});

test("context gate + rites in narrow oracle,collab mode: door stays available and its load releases recovery", async (t) => {
  const { fake, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  fake.state.tools = ["oracle", "collab", "case", "channel", "orient", "look"].map((s) => ({
    name: "iskron_" + s,
    inputSchema: { type: "object" },
  }));
  const rec = await plugin(
    {
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_stand",
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_CAPABILITIES: "oracle,collab",
    },
    { location: { directory: cwd }, sessions: [{ id: "sn", location: { directory: cwd } }] },
  );
  try {
    await until(
      () => rec.tools().has("iskron_stand") && rec.tools().has("iskron_oracle"),
      "narrow tools",
    );
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "931", name: "narrow-probe" }, "sn");

    const runBefore = async (tool, input) => {
      const call = { tool, sessionID: "sn", agent: "build", messageID: "m", id: "c1", input };
      for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(call);
    };
    await assert.rejects(
      runBefore("skill", { id: "writing" }),
      /узкий режим|narrow mode/i,
      "OpenCode skill({ id: 'writing' }) must be blocked in narrow mode",
    );
    await runBefore("skill", { id: "iskron" });
    await runBefore("read", { filePath: "/opt/plugin/skills/iskron/SKILL.md" });
    await runBefore("read", { filePath: "/opt/plugin/skills/iskron/references/start.md" });
    await assert.rejects(
      runBefore("grep", { path: "/opt/plugin/skills/writing", pattern: "given_as" }),
      /узкий режим|narrow mode/i,
      "OpenCode grep on hidden skill folder must be blocked in narrow mode",
    );
    await runBefore("skill", { id: "work" });

    rec.emit({
      type: "session.step.started",
      data: { sessionID: "sn", model: { id: "m1", providerID: "p" } },
    });
    const steps = (input) =>
      rec.emit({
        type: "session.step.ended",
        data: { sessionID: "sn", tokens: { input, cache: { read: 0, write: 0 } } },
      });
    steps(160000);
    steps(30000);
    await delay(300);

    let refusalMsg = "";
    await assert.rejects(
      rec.call(
        "iskron_oracle",
        { realm: "nks-dev", what: "карта", why: "старт", provenance: "старт" },
        "sn",
      ),
      (err) => {
        refusalMsg = String(err?.message ?? err);
        return /контекст сжат|context.*compact/i.test(refusalMsg);
      },
    );
    assert.match(refusalMsg, /скилл iskron|load the iskron skill/i);
    assert.match(refusalMsg, /context_restored=true/);

    await assert.rejects(
      rec.call("iskron_stand", { realm: "nks-dev", status: "после сжатия" }, "sn"),
      /контекст сжат|context.*compact/i,
    );

    const skillLoad = {
      tool: "skill",
      sessionID: "sn",
      agent: "build",
      messageID: "m",
      id: "load-door",
      input: { id: "iskron" },
    };
    for (const cb of rec.hooks["tool.execute.before"] ?? []) await cb(skillLoad);
    for (const cb of rec.hooks["tool.execute.after"] ?? [])
      await cb({ ...skillLoad, status: "completed", result: { content: "loaded" } });

    const statusOut = await rec.call(
      "iskron_stand",
      { realm: "nks-dev", status: "после сжатия" },
      "sn",
    );
    assert.ok(
      String(statusOut).length > 0,
      "loading door skill must release narrow context-gate recovery",
    );
    const result = await rec.call(
      "iskron_oracle",
      { realm: "nks-dev", what: "карта", why: "старт", provenance: "старт" },
      "sn",
    );
    assert.doesNotMatch(String(result), /контекст сжат|context.*compact/i);
  } finally {
    await rec.stop();
    await until(() => fake.state.sessions.size === 0, "isolated bridge closed its MCP session");
  }
});
