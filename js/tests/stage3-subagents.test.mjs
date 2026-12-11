import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { withPendulum } from "../bridge/oracle-pendulum.ts";
import { renderClaudeRole } from "../cli/prepareroles.ts";
import { formOf, SATELLITE_ARGS, toolsTail } from "../cli/satform.ts";
import { ROLES } from "../delivery/roles.ts";
import { FILE, NODE, setup, startBridge, textOf } from "./ownseat-kit.mjs";

test("satellite form retains capabilities and rejects unknown flags", () => {
  const entry = { command: "node", args: [...SATELLITE_ARGS, "--capabilities", "oracle"] };
  assert.equal(formOf(entry), "eval");
  assert.deepEqual(toolsTail(entry), ["--capabilities", "oracle"]);
  const both = { command: "node", args: [...entry.args, "--tools", "a,b"] };
  assert.equal(formOf(both), "eval");
  assert.deepEqual(toolsTail(both), ["--tools", "a,b", "--capabilities", "oracle"]);
  assert.equal(formOf({ ...entry, args: [...entry.args, "--bogus"] }), "eval-other");
});

test("pendulum preserves server signal and escalates cross-cutting requests", () => {
  const reply = (signal) => ({
    jsonrpc: "2.0",
    id: 1,
    result: {
      content: [{ type: "text", text: "answer" }],
      _meta: { "iskron/mediator": { pendulum: signal } },
    },
  });
  const server = withPendulum(reply("need_world_probe"), "simple", "tool");
  assert.equal(server.result._meta["iskron/mediator"].pendulum, "need_world_probe");
  assert.equal(server.result.content.length, 2);
  const fallback = withPendulum(reply(undefined), "cross-cutting architecture", "tool");
  assert.equal(fallback.result._meta["iskron/mediator"].pendulum, "escalate_subagent");
  assert.match(fallback.result.content[1].text, /oracle-architect/);
  assert.equal(
    withPendulum(reply("need_owner_will"), "simple", "user_word").result.content.length,
    1,
  );
});

test("architect role projects its narrow satellite", () => {
  assert.equal(ROLES.length, 10);
  const role = ROLES.find((r) => r.name === "oracle-architect");
  assert.ok(role);
  const text = renderClaudeRole(role, "en", []);
  assert.match(text, /--capabilities/);
  assert.match(text, /"oracle"/);
  assert.doesNotMatch(text, /^model:/m);
});

test("built satellite delegates to server oracle and preserves errors", async (t) => {
  const { dir } = await setup(t);
  const headers = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const msg = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader("content-type", "application/json");
    let result = {};
    if (msg.method === "initialize") {
      headers.push(req.headers["x-capabilities"]);
      res.setHeader("mcp-session-id", "satellite-test");
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      };
    } else if (msg.method === "tools/list") {
      result = {
        tools: ["iskron_oracle", "iskron_orient", "iskron_case"].map((name) => ({
          name,
          inputSchema: { type: "object" },
        })),
      };
    } else if (msg.method === "tools/call") {
      const what = msg.params.arguments.what;
      result = { content: [{ type: "text", text: what === "error" ? "server error" : "answer" }] };
      if (what === "error") result.isError = true;
      if (what === "probe") result._meta = { "iskron/mediator": { pendulum: "need_world_probe" } };
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const b = startBridge(`http://127.0.0.1:${server.address().port}/mcp`, dir, [
    "--satellite",
    "--capabilities",
    "oracle",
  ]);
  t.after(async () => {
    await b.stop();
    await new Promise((resolve) => server.close(resolve));
  });
  const init = await b.call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  assert.ok(init.result, JSON.stringify(init));
  assert.equal(headers[0], "graph,case,oracle");
  const list = await b.call("tools/list");
  assert.deepEqual(list.result.tools.map((x) => x.name).sort(), ["iskron_oracle", "iskron_stand"]);
  const call = (what) =>
    b.call("tools/call", { name: "iskron_oracle", arguments: { realm: "r5", what, why: "test" } });
  const probe = await call("probe");
  assert.equal(probe.result._meta["iskron/mediator"].pendulum, "need_world_probe");
  assert.equal(probe.result.content.length, 2);
  const escalation = await call("cross-cutting architecture");
  assert.equal(escalation.result._meta["iskron/mediator"].pendulum, "escalate_subagent");
  assert.match(textOf(escalation), /oracle-architect/);
  const error = await call("error");
  assert.equal(error.result.isError, true);
  assert.deepEqual(error.result.content, [{ type: "text", text: "server error" }]);
  assert.equal(error.result._meta?.["iskron/mediator"]?.pendulum, undefined);
});

test("built prepare and doctor handle architect role in isolated home", (t) => {
  const home = mkdtempSync(join(tmpdir(), "stage3-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, ".config", "opencode"), { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    ISKRON_BRIDGE_AUTH_DIR: join(home, "auth"),
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  const prepare = spawnSync(NODE, [FILE, "prepare", "--roles"], {
    cwd: home,
    env,
    encoding: "utf8",
  });
  assert.equal(prepare.status, 0, prepare.stderr);
  for (const dir of [
    join(home, ".claude", "agents"),
    join(home, ".config", "opencode", "agents"),
  ]) {
    assert.equal(readdirSync(dir).filter((name) => name.endsWith(".md")).length, 10);
    const text = readFileSync(join(dir, "oracle-architect.md"), "utf8");
    if (dir.includes(".claude")) {
      assert.match(text, /--satellite/);
      assert.match(text, /--capabilities/);
      assert.match(text, /"oracle"/);
    }
    assert.doesNotMatch(text, /^model:/m);
  }
  const doctor = spawnSync(NODE, [FILE, "doctor"], {
    cwd: home,
    env,
    encoding: "utf8",
    timeout: 30000,
  });
  const output = doctor.stdout + doctor.stderr;
  assert.match(output, /oracle-architect\.md/);
  assert.doesNotMatch(
    output.split("\n").find((line) => line.includes("oracle-architect.md")) ?? "",
    /TODO/,
  );
});
