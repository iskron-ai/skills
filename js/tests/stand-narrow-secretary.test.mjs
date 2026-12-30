// Integration probes for narrow explicit profile=mediated (oracle+collab) (#12993, #12999, #13003,
// #13172, #13046):
//   1. iskron_stand takes its own visible role seat (never losing it behind @tester:secretary)
//      with secretary: "auto", and syncs secretary: null / "auto" across live explicit profile switches
//      even when the reopened MCP session binds via X-NKS-Standing handshake.
//   2. pi extension and Antigravity (agy) bridge never lose both raw tools and oracle/collab at
//      the same time across live explicit profile classic <-> mediated transitions.
//   3. Antigravity (agy) offline/unbound compaction and pi session_compact in a bound narrow repo
//      do not demand loading raw iskron / recall / iskron_look / iskron_case.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
  isServerScreened,
  noteServerSecretary,
  secretaryAddress,
  settleSecretary,
} from "../bridge/secretary-seat.ts";
import { setDevOracleMode } from "../shared/dev-oracle.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { BUILT_AGY_HOOK, BUILT_EXTENSION } from "./built.mjs";
import { FILE, NODE, PAT, setup, stand, textOf, until } from "./ownseat-kit.mjs";

test("register names the secretary even without a new assignment request (#15715 v3)", () => {
  runIn(newScope(), () => {
    const place = { realm: "r5", name: "beside", karta: 931 };
    const seat = {
      realm: "r5",
      standing: "@tester:beside",
      karta_seq: 931,
      standing_seq: 15,
      holder_gen: 1,
      channel_seq: 9,
      secretary: { realm: "r5", standing_seq: 777 },
    };
    settleSecretary(place, true, { action: "register", seats: [seat] }, "");
    assert.equal(secretaryAddress(place), "r5/s777");
    assert.equal(secretaryAddress({ ...place, realm: "r6" }), null);
  });
});

const SECRETARY_UUID = "00000000-0000-4000-8000-000000000777";
const FULL_TOOLS = [
  "iskron_oracle",
  "iskron_collab",
  "iskron_orient",
  "iskron_look",
  "iskron_search",
  "iskron_semantic_search",
  "iskron_history",
  "iskron_add_phenomenon",
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_me",
].map((name) => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: { realm: { type: "string" } } },
}));

function spawnBridge(t, mcpUrl, authDir, cwd, clientInfo, extraEnv = {}) {
  const env = {
    ...process.env,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ...extraEnv,
  };
  delete env.ISKRON_SPAWNED_FOR;
  delete env.ISKRON_ORCHESTRA;
  const proc = spawn(NODE, [FILE, mcpUrl, "--no-browser", "--auth-dir", authDir], {
    cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const notifications = [];
  const waiters = new Map();
  let buf = "";
  let stderr = "";
  let seq = 0;
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id === undefined) notifications.push(msg);
      else waiters.get(msg.id)?.(msg);
    }
  });
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((r) => proc.once("exit", r));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  const bridge = {
    notifications,
    get stderr() {
      return stderr;
    },
    call(method, params = {}) {
      const id = ++seq;
      const p = new Promise((resolve, reject) => {
        waiters.set(id, resolve);
        setTimeout(() => reject(new Error(`timeout ${method}: ${stderr}`)), 15_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      return p;
    },
  };
  return bridge
    .call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { experimental: { "iskron/fields": true } },
      clientInfo,
    })
    .then(() => bridge);
}

test("iskron_stand under explicit profile=mediated takes own role seat with secretary='auto' alongside @tester:secretary and syncs secretary across explicit profile flips", async (t) => {
  const { fake, dir, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  fake.state.tools = FULL_TOOLS;
  fake.state.structured = true;
  // Existing house secretary seat already visible on the board for the same account.
  fake.state.places.set("931:secretary", {
    karta: "931",
    name: "secretary",
    realm: "@nks/nks-dev",
    incoming: "https://agents.example/api/chat/collab/inbox",
    listening: true,
  });
  let currentSecretary = null;
  fake.state.registerFields = (a, seatId) => {
    const rawArgs =
      fake.state.calls
        .filter((c) => c.name === "iskron_channel" && c.arguments?.action === "register")
        .at(-1)?.arguments ?? a;
    if (rawArgs.secretary === "auto") currentSecretary = SECRETARY_UUID;
    else if (rawArgs.secretary === null) currentSecretary = null;
    return {
      action: "register",
      seats: [
        {
          ...(seatId ? { seat_id: seatId } : {}),
          standing: `@tester:${String(a.name ?? "")}`,
          karta_seq: Number(String(a.karta ?? 931).replace(/^#/, "")),
          opened: true,
          locale: a.locale ?? "ru",
          secretary: currentSecretary,
        },
      ],
    };
  };

  setDevOracleMode("collab", { global: true, authDir: dir });
  const bridge = await spawnBridge(t, fake.mcpUrl, dir, cwd, {
    name: "antigravity-client",
    version: "v1.0.0",
  });

  const narrowTools = (await bridge.call("tools/list")).result.tools.map((x) => x.name).sort();
  assert.deepEqual(narrowTools, ["iskron_collab", "iskron_oracle", "iskron_stand"]);

  const stood = await stand(bridge, {
    realm: "@nks/nks-dev",
    karta: "#931",
    model: "gemini-4-neon-high",
  });
  assert.ok(!stood.result?.isError, textOf(stood));
  await until(() => fake.state.ws.size > 0, "channel socket connected");

  const chanCalls = () => fake.state.calls.filter((c) => c.name === "iskron_channel");
  const connectCall = chanCalls().find((c) => c.arguments.action === "connect");
  const firstReg = chanCalls().find((c) => c.arguments.action === "register");
  assert.ok(connectCall, "expected connect call");
  assert.ok(firstReg, "expected register call");
  const ownName = String(connectCall.arguments.name ?? "");
  assert.ok(
    ownName && ownName !== "secretary",
    `expected derived role seat name, got "${ownName}"`,
  );
  assert.equal(connectCall.arguments.model, "gemini-4-neon-high");
  assert.equal(String(connectCall.arguments.karta), "931");
  assert.equal(firstReg.arguments.name, ownName);
  assert.equal(firstReg.arguments.secretary, "auto");
  assert.equal(currentSecretary, SECRETARY_UUID);
  // Both seats exist distinctly on the board: @tester:secretary and the agent's own role seat.
  assert.ok(fake.state.places.has("931:secretary"));
  assert.ok(fake.state.places.has(`931:${ownName}`));
  // Stand answer exposes the agent's own seat id + holder_gen, not the secretary UUID.
  assert.doesNotMatch(textOf(stood), new RegExp(SECRETARY_UUID));
  assert.match(textOf(stood), /standing:\s*r5\/s\d+\s+hook_generation:/);

  // Flip explicit profile: mediated -> classic while the seat is held.
  // Even when the server binds the reopened MCP session by X-NKS-Standing handshake, the bridge
  // MUST register secretary: null so the seat stops being screened behind @tester:secretary.
  const regsBeforeClassic = chanCalls().filter((c) => c.arguments.action === "register").length;
  setDevOracleMode("off", { global: true, authDir: dir });
  const mixedList = await bridge.call("tools/list");
  assert.ok(mixedList.result.tools.some((t) => t.name === "iskron_oracle"));
  assert.equal(currentSecretary, SECRETARY_UUID, "mixed seats remain screened");
  writeFileSync(join(dir, "dev-oracle.json"), JSON.stringify({ global: "graph,case,settings" }));
  const classicList = await bridge.call("tools/list");
  const classicNames = classicList.result.tools.map((x) => x.name);
  assert.ok(classicNames.includes("iskron_look"), `expected raw tools in classic: ${classicNames}`);
  assert.ok(!classicNames.includes("iskron_oracle"));
  const lookRes = await bridge.call("tools/call", {
    name: "iskron_look",
    arguments: { realm: "@nks/nks-dev", node_id: "#1" },
  });
  assert.ok(!lookRes.result?.isError, textOf(lookRes));
  const regsAfterClassic = chanCalls().filter((c) => c.arguments.action === "register");
  assert.ok(
    regsAfterClassic.length > regsBeforeClassic,
    "switching mediated -> classic must re-register to clear secretary screening",
  );
  assert.equal(
    regsAfterClassic.at(-1).arguments.secretary,
    null,
    "mediated -> classic must send secretary: null",
  );
  assert.equal(currentSecretary, null);

  // Flip explicit profile back: classic -> mediated while the seat is held.
  // Next call must re-register secretary: "auto" (even with handshake header binding).
  const regsBeforeMediated = regsAfterClassic.length;
  setDevOracleMode("collab", { global: true, authDir: dir });
  const backList = await bridge.call("tools/list");
  assert.deepEqual(backList.result.tools.map((x) => x.name).sort(), [
    "iskron_collab",
    "iskron_oracle",
    "iskron_stand",
  ]);
  const standRefresh = await stand(bridge, {
    realm: "@nks/nks-dev",
    status: "проверка после возврата в mediated",
  });
  assert.ok(!standRefresh.result?.isError, textOf(standRefresh));
  // Trigger a server call via tools/list or stand to ensure reopened session re-registers secretary: "auto".
  await until(
    () =>
      chanCalls()
        .filter((c) => c.arguments.action === "register")
        .slice(regsBeforeMediated)
        .some((c) => c.arguments.secretary === "auto") || currentSecretary === SECRETARY_UUID,
    "secretary='auto' synced after classic -> mediated",
    3000,
  ).catch(async () => {
    // A non-local call triggers ensureStanding on the reopened session.
    await bridge.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: "@nks/nks-dev", karta: "#931", name: ownName },
    });
  });
  assert.equal(
    currentSecretary,
    SECRETARY_UUID,
    "classic -> mediated must restore secretary: 'auto' on the held seat",
  );
});

test("pi extension keeps active tools non-empty across classic <-> mediated explicit profile switches even when registerTool does not auto-activate", async (t) => {
  const { fake, dir, cwd } = await setup(t);
  writeFileSync(join(cwd, ".iskron.yaml"), "graph: nks-dev\nholon: 4057\nagent_role: 931\n");
  fake.state.tools = FULL_TOOLS;
  setDevOracleMode("off", { global: true, authDir: dir });

  const prevEnv = {
    ISKRON_BRIDGE_PATH: process.env.ISKRON_BRIDGE_PATH,
    ISKRON_BRIDGE_URL: process.env.ISKRON_BRIDGE_URL,
    ISKRON_BRIDGE_AUTH_DIR: process.env.ISKRON_BRIDGE_AUTH_DIR,
    ISKRON_BRIDGE_TOKEN: process.env.ISKRON_BRIDGE_TOKEN,
    ISKRON_BRIDGE_DAEMON: process.env.ISKRON_BRIDGE_DAEMON,
    ISKRON_BRIDGE_NO_UPDATE: process.env.ISKRON_BRIDGE_NO_UPDATE,
    ISKRON_BRIDGE_NO_BROWSER: process.env.ISKRON_BRIDGE_NO_BROWSER,
    ISKRON_BRIDGE_CAPABILITIES: process.env.ISKRON_BRIDGE_CAPABILITIES,
    ISKRON_DEV_ORACLE: process.env.ISKRON_DEV_ORACLE,
    ISKRON_SPAWNED_FOR: process.env.ISKRON_SPAWNED_FOR,
  };
  const prevCwd = process.cwd();
  Object.assign(process.env, {
    ISKRON_BRIDGE_PATH: FILE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_AUTH_DIR: dir,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_NO_BROWSER: "1",
  });
  delete process.env.ISKRON_BRIDGE_CAPABILITIES;
  delete process.env.ISKRON_DEV_ORACLE;
  delete process.env.ISKRON_SPAWNED_FOR;
  process.chdir(cwd);
  t.after(() => {
    process.chdir(prevCwd);
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const extPath = process.env.ISKRON_EXTENSION || BUILT_EXTENSION;
  const mod = await import(`${pathToFileURL(extPath).href}?t=${Date.now()}`);
  const handlers = new Map();
  const registered = new Map();
  const active = new Set(["bash", "read"]);
  let initializedActive = false;
  const pi = {
    registerFlag: () => {},
    getFlag: () => undefined,
    on: (ev, fn) => {
      if (!handlers.has(ev)) handlers.set(ev, []);
      handlers.get(ev).push(fn);
    },
    // Strict pi semantics after initial session setup: once active tools are pinned,
    // registerTool alone does not mutate active — setActiveTools must explicitly include new tools.
    registerTool: (tool) => {
      if (!initializedActive && !registered.has(tool.name)) active.add(tool.name);
      registered.set(tool.name, tool);
    },
    getActiveTools: () => [...active],
    setActiveTools: (names) => {
      active.clear();
      for (const n of names) active.add(n);
    },
    sendMessage: () => {},
  };
  const notices = [];
  const ctx = {
    cwd,
    hasUI: true,
    isIdle: () => true,
    abort: () => {},
    ui: { notify: (text, level) => notices.push(`[${level}] ${text}`), setStatus: () => {} },
    sessionManager: { getSessionId: () => "pi-flow-switch" },
  };
  mod.default(pi);
  for (const fn of handlers.get("session_start") ?? []) await fn({}, ctx);
  t.after(async () => {
    for (const fn of handlers.get("session_shutdown") ?? []) await fn({}, ctx);
  });

  assert.ok(active.has("iskron_look"), "classic start exposes iskron_look");
  assert.ok(active.has("iskron_oracle"), "mixed start includes iskron_oracle");
  initializedActive = true;

  // Flip classic -> mediated and trigger hot-reload via an agent call.
  setDevOracleMode("collab", { global: true, authDir: dir });
  await assert.rejects(
    registered
      .get("iskron_look")
      .execute("c1", { realm: "@nks/nks-dev", node_id: "#1" }, undefined, undefined, ctx),
    /скрыт профилем|hidden under this session/i,
  );
  await until(
    () => active.has("iskron_oracle") && active.has("iskron_collab") && !active.has("iskron_look"),
    `pi active tools must include oracle & collab after classic -> mediated, got ${[...active].join(",")} (notices: ${notices.join(" | ")})`,
    5000,
  );
  assert.ok(!active.has("iskron_look"), "raw iskron_look dropped from active set in mediated mode");

  // Flip mediated -> classic and trigger hot-reload.
  setDevOracleMode("off", { global: true, authDir: dir });
  await registered
    .get("iskron_oracle")
    .execute(
      "c2",
      { realm: "@nks/nks-dev", what: "check", why: "check", provenance: "check" },
      undefined,
      undefined,
      ctx,
    );
  await until(
    () => active.has("iskron_look") && active.has("iskron_case"),
    `pi active tools must restore raw tools after mediated -> classic, got ${[...active].join(",")}`,
    5000,
  );
  assert.ok(active.has("iskron_oracle"), "mixed mode keeps oracle");
  assert.ok(active.has("iskron_collab"), "mixed mode keeps collab");

  // Even if dev-oracle.json still says mediated (e.g. after 402 direct-mode unlock),
  // once live tools include iskron_look + iskron_case, pi lifecycle must allow reading raw skills (#13192).
  setDevOracleMode("collab", { global: true, authDir: dir });
  for (const fn of handlers.get("tool_call") ?? []) {
    const verdict = await fn(
      { toolName: "read", input: { path: "/tmp/.agents/skills/writing/SKILL.md" } },
      ctx,
    );
    assert.equal(
      verdict?.block,
      undefined,
      `pi lifecycle must not block writing/SKILL.md once direct tools are live: ${JSON.stringify(verdict)}`,
    );
  }
});

test("noteServerSecretary ignores at most one stale hello(null) right after register(uuid), then subsequent hello(null) clears server screening (#12999)", () => {
  const scope = newScope(
    "secretary-seat-hello-grace",
    { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
    () => true,
  );
  runIn(scope, () => {
    const place = { realm: "@nks/nks-dev", karta: "931", name: "probe" };
    noteServerSecretary(place, "r5/s777", false);
    assert.equal(isServerScreened(place), true);
    // First stale hello(null) from connect racing with register is ignored once:
    noteServerSecretary(place, null, true);
    assert.equal(isServerScreened(place), true);
    // Any subsequent hello(null) reflects real server un-screening and clears the latch:
    noteServerSecretary(place, null, true);
    assert.equal(isServerScreened(place), false);
  });
});

test("agy offline/unbound compaction and pi session_compact under explicit profile=mediated do not demand raw iskron or recall", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "narrow-compact-"));
  const authDir = join(dir, "auth");
  const repo = join(dir, "repo");
  const otherCwd = join(dir, "other");
  mkdirSync(authDir, { recursive: true, mode: 0o700 });
  mkdirSync(repo, { recursive: true });
  mkdirSync(otherCwd, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  writeFileSync(join(repo, ".iskron.yaml"), "graph: r5\nholon: 4057\nagent_role: 931\n");
  setDevOracleMode("collab", { global: true, authDir: authDir });

  // 1. Antigravity PreInvocation compaction offline (no daemon running) + live-daemon unbound fallback.
  const agyEnv = {
    ...process.env,
    ISKRON_BRIDGE_AUTH_DIR: authDir,
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  delete agyEnv.ISKRON_BRIDGE_URL;
  agyEnv.ISKRON_DEV_ORACLE = "collab";
  delete agyEnv.ISKRON_BRIDGE_CAPABILITIES;
  const transcript = join(dir, "agy-compact.jsonl");
  writeFileSync(
    transcript,
    [
      JSON.stringify({ step_index: 0, type: "USER_INPUT", content: "hi" }),
      JSON.stringify({ step_index: 1, type: "CHECKPOINT", content: "compacted" }),
    ].join("\n") + "\n",
  );
  const agyRes = spawnSync(NODE, [BUILT_AGY_HOOK, "PreInvocation"], {
    input: JSON.stringify({
      hookEventName: "PreInvocation",
      conversationId: "conv-narrow-offline",
      cwd: repo,
      workspacePaths: [repo],
      transcriptPath: transcript,
    }),
    encoding: "utf8",
    timeout: 5000,
    env: agyEnv,
  });
  assert.equal(agyRes.status, 0, agyRes.stderr);
  const agyOut = JSON.parse(agyRes.stdout.trim());
  const agyText = (agyOut.injectSteps ?? [])
    .map((s) => s?.systemMessage?.systemMessage ?? "")
    .join("\n");
  assert.match(agyText, /oracle/i, `expected narrow compaction guidance in agy, got: ${agyText}`);
  assert.match(agyText, /collab/i, `expected collab in agy narrow compaction, got: ${agyText}`);
  assert.doesNotMatch(
    agyText,
    /загрузи iskron|load the door|recall|iskron_look|iskron_case/i,
    `agy narrow compaction must not demand raw iskron/recall/raw tools, got: ${agyText}`,
  );

  // 2. pi session_compact when ctx.cwd is the bound narrow repo (different from process.cwd()).
  const prevCwd = process.cwd();
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  process.chdir(otherCwd);
  t.after(() => {
    process.chdir(prevCwd);
    if (prevAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  });
  const extPath = process.env.ISKRON_EXTENSION || BUILT_EXTENSION;
  const mod = await import(`${pathToFileURL(extPath).href}?compact=${Date.now()}`);
  const handlers = new Map();
  const sent = [];
  const pi = {
    registerFlag: () => {},
    getFlag: () => undefined,
    on: (ev, fn) => {
      if (!handlers.has(ev)) handlers.set(ev, []);
      handlers.get(ev).push(fn);
    },
    registerTool: () => {},
    getActiveTools: () => [],
    setActiveTools: () => {},
    sendMessage: (msg) => sent.push(msg),
  };
  mod.default(pi);
  for (const fn of handlers.get("session_compact") ?? []) {
    await fn({}, { cwd: repo, sessionManager: { getSessionId: () => "pi-compact-1" } });
  }
  const piText = sent.map((m) => String(m?.content ?? "")).join("\n");
  assert.match(piText, /oracle/i, `expected narrow compaction in pi, got: ${piText}`);
  assert.match(piText, /collab/i, `expected collab in pi compaction, got: ${piText}`);
  assert.doesNotMatch(
    piText,
    /загрузи iskron|load the door|\brecall\b/i,
    `pi narrow compaction must not demand raw iskron or recall, got: ${piText}`,
  );
});
