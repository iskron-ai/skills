import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { withPendulum } from "../bridge/oracle-pendulum.ts";
import { renderClaudeRole, renderOpencodeRole } from "../cli/prepareroles.ts";
import { formOf, SATELLITE_ARGS, toolsTail } from "../cli/satform.ts";
import { ROLES } from "../delivery/roles.ts";
import { createChildren } from "../opencode/children.ts";
import { rootAllowsOracle } from "../opencode/oracle-guard.ts";
import { setDevOracleMode } from "../shared/dev-oracle.ts";
import { latchSessionCapabilities } from "../shared/session-caps.ts";
import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { FILE, NODE, setup, startBridge, textOf } from "./ownseat-kit.mjs";

test("latched oracle root survives folder mode changes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-latch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const auth = join(dir, "auth");
  setDevOracleMode("on", { dir, authDir: auth });
  latchSessionCapabilities("root-on", "oracle,case", auth);
  setDevOracleMode("command", { dir, authDir: auth });
  assert.equal(rootAllowsOracle("root-on", dir, auth, true), true);
  assert.equal(rootAllowsOracle("root-cmd", dir, auth, true), false);
});

test("child calls wait for a held bridge to finish narrowing", async () => {
  let release;
  const suspended = new Promise((resolve) => (release = resolve));
  let stopped = false;
  const old = {
    session: "child",
    holding: true,
    key: "key",
    stood: true,
    busy: 0,
    bridge: { request: () => suspended, stop: () => (stopped = true) },
  };
  const slots = new Map([["child", old]]);
  const children = createChildren({
    slots,
    spawn: () => ({ bridge: {} }),
    keeper: { resume: async () => {} },
  });
  const transition = children.narrowOracle("child");
  let settled = false;
  const waiting = children.settled("child").then(() => (settled = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(stopped, false);
  release();
  await transition;
  await waiting;
  assert.equal(slots.get("child").capabilities, "oracle");
});

test("OpenCode architect keeps narrow capabilities across plugin restart", async () => {
  const { plugin, SANDBOX, until, lostMarkers } = await import("./opencode-kit.mjs");
  const log = join(SANDBOX, "stage3-architect.log");
  const calls = join(SANDBOX, "stage3-architect.calls");
  const events = join(SANDBOX, "stage3-architect.events");
  const resume = join(SANDBOX, "stage3-architect.resume");
  for (const f of [log, calls, events]) writeFileSync(f, "");
  writeFileSync(
    resume,
    JSON.stringify({ bySession: { child: { resumed: true, key: "child-key" } } }),
  );
  const env = {
    ISKRON_BRIDGE_PATH: fileURLToPath(new URL("./fake-bridge.mjs", import.meta.url)),
    FB_LOG: log,
    FB_CALLS: calls,
    FB_EVENTS: events,
    FB_RESUME: resume,
    FB_TOOLS: JSON.stringify(
      ["iskron_stand", "iskron_collab", "iskron_orient"].map((name) => ({
        name,
        description: name,
        inputSchema: { type: "object", properties: {} },
      })),
    ),
  };
  const sessions = [
    { id: "root", location: { directory: "/work/stage3" } },
    { id: "child", parentID: "root", location: { directory: "/work/stage3" } },
  ];
  const first = await plugin(env, { sessions });
  try {
    await until(() => first.tools().has("iskron_stand"), "tools", 8000);
    await first.call("iskron_stand", { realm: "r5", karta: "931" }, "root");
    const rootPid = readFileSync(log, "utf8").trim().split(/\s+/)[1];
    appendFileSync(
      `${events}.${rootPid}`,
      JSON.stringify({
        kind: "held",
        automatic: false,
        key: "root-key",
        place: { realm: "r5", karta: "931", name: "root" },
      }) + "\n",
    );
    await until(() => first.said().includes("root-key"), "root held");
    const rootOracle = await first.call(
      "iskron_oracle",
      { realm: "r5", what: "test", why: "test" },
      "root",
    );
    assert.match(
      rootOracle.content,
      /root session without the oracle profile|корневой сессии без профиля oracle/,
    );
    assert.match(rootOracle.content, /oracle-architect/);
    assert.doesNotMatch(readFileSync(calls, "utf8"), /iskron_oracle/);
    await first.call("iskron_stand", { realm: "r5", karta: "931" }, "child");
    const oldChildPid = readFileSync(log, "utf8").trim().split("\n").at(-1).split(/\s+/)[1];
    appendFileSync(
      `${events}.${oldChildPid}`,
      JSON.stringify({
        kind: "held",
        automatic: false,
        key: "child-key",
        place: { realm: "r5", karta: "931", name: "child" },
      }) + "\n",
    );
    await until(() => first.said().includes("child-key"), "old child held");
    for (const agent of ["reviewer", "build"]) {
      const refusal = await first.call(
        "iskron_oracle",
        { realm: "r5", what: "test", why: "test" },
        "child",
        agent,
      );
      assert.match(refusal.content, /oracle-architect/);
      await first.call("iskron_orient", { realm: "r5" }, "child", agent);
    }
    assert.ok(
      readFileSync(calls, "utf8")
        .split("\n")
        .some((line) => line.includes('"name":"iskron_orient"') && line.includes(oldChildPid)),
    );
    await Promise.all(
      [1, 2].map(() =>
        first.call(
          "iskron_oracle",
          { realm: "r5", what: "test", why: "test" },
          "child",
          "oracle-architect",
        ),
      ),
    );
    const lines = readFileSync(log, "utf8").trim().split("\n");
    assert.equal(lines.filter((line) => /--satellite --capabilities oracle/.test(line)).length, 1);
    assert.match(readFileSync(calls, "utf8"), /iskron\/suspend/);
    assert.ok(
      readFileSync(calls, "utf8")
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
        .some((call) => call.name === "iskron/resume" && call.arguments.key === "child-key"),
    );
    const narrow = lines.find((line) => /--satellite --capabilities oracle/.test(line));
    assert.ok(narrow);
    assert.match(readFileSync(calls, "utf8"), /iskron_oracle/);
    const childPid = narrow.split(/\s+/)[1];
    appendFileSync(
      `${events}.${childPid}`,
      JSON.stringify({
        kind: "held",
        automatic: false,
        key: "child-key",
        place: { realm: "r5", karta: "931", name: "child" },
      }) + "\n",
    );
    await until(() => first.said().includes("child-key"), "child held");
  } finally {
    await first.stop();
  }
  assert.ok(lostMarkers().some((f) => readFileSync(f, "utf8").includes('"capabilities":"oracle"')));
  const second = await plugin({ ...env, FB_RESUME: resume }, { sessions, keepMarker: true });
  try {
    await until(
      () =>
        readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .filter((line) => /--satellite --capabilities oracle/.test(line)).length === 2,
      "narrow child restored",
      8000,
    );
    const restoredPid = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .filter((line) => /--satellite --capabilities oracle/.test(line))
      .at(-1)
      .split(/\s+/)[1];
    await until(
      () =>
        readFileSync(calls, "utf8")
          .split("\n")
          .filter(Boolean)
          .map(JSON.parse)
          .some(
            (call) =>
              String(call.pid) === restoredPid &&
              call.name === "iskron/resume" &&
              call.arguments.key === "child-key",
          ),
      "child resume",
    );
  } finally {
    await second.stop();
  }
});

test("graph,case satellite sends no settings capability and hides settings tools", async (t) => {
  const { dir } = await setup(t);
  const headers = [];
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    if (req.method !== "POST") return res.writeHead(405).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const msg = JSON.parse(Buffer.concat(chunks).toString());
    res.setHeader("content-type", "application/json");
    let result = {};
    if (msg.method === "initialize") {
      headers.push(req.headers["x-capabilities"]);
      res.setHeader("mcp-session-id", sessionId("graph-case-test"));
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      };
    } else if (msg.method === "tools/list") {
      result = {
        tools: [
          "iskron_orient",
          "iskron_case",
          "iskron_realm",
          "iskron_me",
          "iskron_org",
          "iskron_admin",
        ].map((name) => ({ name, inputSchema: { type: "object" } })),
      };
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const b = startBridge(`http://127.0.0.1:${server.address().port}/mcp`, dir, [
    "--satellite",
    "--capabilities",
    "graph,case",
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
  assert.deepEqual(headers, ["graph,case"]);
  const list = await b.call("tools/list");
  const names = list.result.tools.map((tool) => tool.name);
  assert.ok(names.includes("iskron_orient"));
  assert.ok(names.includes("iskron_case"));
  for (const name of ["iskron_realm", "iskron_me", "iskron_org", "iskron_admin"])
    assert.ok(!names.includes(name), name);
});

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
  const pending = reply(undefined);
  pending.result.content[0].text = "Ask an independent verifier for a cold check";
  assert.equal(
    withPendulum(pending, "cross-cutting architecture", "tool").result._meta["iskron/mediator"]
      .pendulum,
    "need_independent_witness",
  );
  assert.equal(
    withPendulum(reply(undefined), "cross-cutting architecture", "tool", {
      provenance: "subagent returned synthesis",
    }).result._meta["iskron/mediator"].pendulum,
    "settled",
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
  const opencode = renderOpencodeRole(role, "en");
  assert.match(opencode, /"iskron_\*": false/);
  assert.match(opencode, /iskron_oracle: true/);
  assert.match(opencode, /iskron_stand: true/);
  // The oracle's public fields are intention, text, provenance (graph @nks/nks-dev, #15557):
  // the role names them in that order and does not teach the wire pair what/why.
  for (const lang of ["ru", "en"]) {
    const rendered = renderClaudeRole(role, lang, []);
    assert.match(rendered, /`intention`, `text`, `provenance`/, `${lang}: public oracle fields`);
    assert.doesNotMatch(rendered, /`what`|`why`/, `${lang}: wire names what/why are not taught`);
  }
});

test("built satellite delegates to server oracle and preserves errors", async (t) => {
  const { dir } = await setup(t);
  const headers = [];
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    if (req.method === "GET" && req.url?.startsWith("/api/graph/v1/realms")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          items: [
            { id: "realm-r5", short_id: 5, slug: "nks-dev", name: "nks-dev", owner_handle: "nks" },
          ],
        }),
      );
      return;
    }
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
      res.setHeader("mcp-session-id", sessionId("satellite-test"));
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
  assert.equal(escalation.result._meta["iskron/mediator"].pendulum, "settled");
  assert.doesNotMatch(textOf(escalation), /oracle-architect/);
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
