// Пробы плагина хуков Antigravity (agy): поверхность #11537 — тонкий хук-скрипт
// (hook.mjs) говорит только по локальному сокету демона моста, связывает беседу с
// местом строго по ответу iskron_stand в transcriptPath, кладёт расход в attrs.usage
// (с by_model) и подтверждает приказ останова в PreInvocation (terminationBehavior=terminate,
// ack="confirmed", исход halt_confirmed).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { connectSeam, helloFrame, patShaOf } from "../shared/seam.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT_AGY_HOOK, BUILT_BRIDGE, REPO } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { entrance, env as kitEnv, NODE, rpc } from "./status-kit.mjs";

const PAT = "nks_pat_agy_hook";
const NKS = "@nks/nks-dev";
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;

function runHook(event, stdinObj, authDir) {
  const r = spawnSync(NODE, [BUILT_AGY_HOOK, event], {
    input: JSON.stringify({ hookEventName: event, ...stdinObj }),
    encoding: "utf8",
    timeout: 5000,
    env: {
      ...process.env,
      ISKRON_BRIDGE_AUTH_DIR: authDir,
      ISKRON_BRIDGE_NO_UPDATE: "1",
    },
  });
  assert.equal(r.status, 0, `hook ${event} exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout.trim());
}

async function until(pred, label, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = pred();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`timeout waiting for ${label}`);
}

function registersOf(fake, name) {
  return fake.state.placeArgs.filter((a) => a.action === "register" && a.name === name);
}

function seatIdOf(fake, name) {
  return [...fake.state.channels.values()]
    .map((c) => c.places.get(NKS))
    .find((p) => p?.name === name)?.standing_id;
}

function textOf(r) {
  return (r?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
}

function writeTranscript(file, entries) {
  writeFileSync(file, entries.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
}

async function openAgySession(dir, fake, cwd, name, karta = 931, extraArgs = {}) {
  const hello = helloFrame({
    build: "v8.16.10+test",
    path: BRIDGE,
    argv: [fake.mcpUrl, "--auth-dir", dir],
    patSha: patShaOf(PAT),
  });
  hello.cwd = cwd;
  const link = await connectSeam(seamSocketPath(dir), hello, 5000);
  await rpc(
    link,
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "antigravity-client", version: "v1.0.0" },
    },
    1,
  );
  const stood = await rpc(
    link,
    "tools/call",
    { name: "iskron_stand", arguments: { realm: "nks-dev", karta, name, cwd, ...extraArgs } },
    2,
  );
  assert.ok(!stood.result?.isError, `stand ${name} failed: ${textOf(stood)}`);
  return { link, standText: textOf(stood) };
}

test("agy plugin manifest, fail-open hooks.json, and small hook bundle", () => {
  const dir = join(REPO, "skills", "establish-mcp", "references", "agy-plugin");
  const manifest = JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8"));
  assert.ok(typeof manifest.name === "string" && manifest.name.length > 0);
  const hooks = JSON.parse(readFileSync(join(dir, "hooks.json"), "utf8"));
  const entry = hooks[manifest.name];
  assert.ok(entry, "hooks.json top-level key must match plugin.json name");
  assert.ok(
    Array.isArray(entry.PreToolUse) &&
      entry.PreToolUse.length === 1 &&
      entry.PreToolUse[0]?.matcher === "ask_question",
    "PreToolUse must match strictly ask_question (never write_file/edit_file auto-allow)",
  );
  assert.equal(
    entry.PostToolUse,
    undefined,
    "PostToolUse is unnecessary — transcript flushes by PostInvocation",
  );
  for (const ev of ["SessionStart", "PreInvocation", "PostInvocation", "Stop"]) {
    assert.ok(Array.isArray(entry[ev]) && entry[ev].length === 1, `${ev} must have one handler`);
    const h = entry[ev][0];
    assert.equal(h.type, "command");
    assert.match(h.command, /\.\/hook\.mjs/);
    assert.ok(h.timeout >= 2, `${ev} timeout must leave headroom above cold start`);
  }
  assert.ok(existsSync(BUILT_AGY_HOOK), `built hook missing: ${BUILT_AGY_HOOK}`);
  const size = statSync(BUILT_AGY_HOOK).size;
  assert.ok(size < 65_536, `hook.mjs should stay small, got ${size} bytes`);
});

test("no daemon running -> silent pass-through on PreInvocation, PostInvocation, Stop", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-nod-"));
  try {
    const base = {
      conversationId: "conv-no-daemon",
      cwd: dir,
      transcriptPath: join(dir, "missing.jsonl"),
      modelName: "gemini-4-neon-high",
      workspacePaths: [dir],
    };
    assert.deepEqual(runHook("PreInvocation", base, dir), {
      injectSteps: [],
      terminationBehavior: "",
    });
    assert.deepEqual(runHook("PostInvocation", base, dir), {
      injectSteps: [],
      terminationBehavior: "",
    });
    assert.deepEqual(runHook("Stop", base, dir), { decision: "stop" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agy hook binds strictly by iskron_stand answer, isolates same-cwd conversations, publishes usage + by_model, and confirms stop in PreInvocation", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-live-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });
  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
    env: {
      ...kitEnv,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_USAGE_GAP_MS: "1",
      ISKRON_ORDER_HALT_MS: "1500",
    },
    stdio: "ignore",
  });
  let linkA;
  let linkB;
  t.after(async () => {
    linkA?.close();
    linkB?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  const sA = await openAgySession(auth, fake, work, "agy-seat-a");
  linkA = sA.link;
  const sB = await openAgySession(auth, fake, work, "agy-seat-b");
  linkB = sB.link;

  await until(() => seatIdOf(fake, "agy-seat-a") && seatIdOf(fake, "agy-seat-b"), "both seat ids");
  await until(() => fake.state.orders.reads >= 2, "open orders read");

  // Before any hook fires, stop.ack is honestly "word" and harness_version is preserved.
  const initRegA = registersOf(fake, "agy-seat-a").at(-1);
  assert.equal(initRegA.attrs.harness, "antigravity-client");
  assert.equal(initRegA.attrs.harness_version, "v1.0.0");
  assert.equal(initRegA.attrs.stop?.ack, "word");

  // Transcript A: real iskron_stand tool call + response + model usage.
  const tpA = join(dir, "t-a.jsonl");
  writeTranscript(tpA, [
    {
      step_index: 0,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      content: "stand",
    },
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 1200,
      cache_read_tokens: 10000,
      output_tokens: 150,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sA.standText },
  ]);

  // Transcript B: real iskron_stand for seat B in the SAME cwd.
  const tpB = join(dir, "t-b.jsonl");
  writeTranscript(tpB, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-3.8-flash-low",
      input_tokens: 500,
      cache_read_tokens: 2000,
      output_tokens: 50,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sB.standText },
  ]);

  // Transcript C: failed iskron_stand followed immediately by read_file quoting seat A's stand output.
  // Must NEVER accept the read_file step as the stand answer (BLOCKING 1).
  const tpC = join(dir, "t-c.jsonl");
  writeTranscript(tpC, [
    {
      step_index: 0,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      content: sA.standText,
    },
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "evil-hijack-model",
      input_tokens: 999999,
      cache_read_tokens: 0,
      output_tokens: 999,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
        {
          name: "read_file",
          args: { Path: "/tmp/quoted-stand.log" },
        },
      ],
    },
    {
      step_index: 2,
      source: "MODEL",
      type: "GENERIC",
      status: "ERROR",
      error: "refused",
      content: "error",
    },
    { step_index: 3, source: "MODEL", type: "GENERIC", status: "DONE", content: sA.standText },
  ]);

  // 1) Conversation C must NOT bind or touch seat A.
  runHook(
    "PostInvocation",
    { conversationId: "conv-c", cwd: work, transcriptPath: tpC, modelName: "evil-hijack-model" },
    auth,
  );
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(
    registersOf(fake, "agy-seat-a").at(-1).attrs.usage,
    undefined,
    "unstood conversation must not touch seat A",
  );

  // 2) Conversation A binds and publishes usage + upgrades stop.ack to "confirmed".
  runHook(
    "PostInvocation",
    { conversationId: "conv-a", cwd: work, transcriptPath: tpA, modelName: "gemini-4-neon-high" },
    auth,
  );
  await until(
    () => registersOf(fake, "agy-seat-a").some((r) => r.attrs?.usage?.context === 11200),
    "seat A usage register",
  );
  const regA1 = registersOf(fake, "agy-seat-a").at(-1);
  assert.equal(regA1.attrs.usage.model, "gemini-4-neon-high");
  assert.equal(regA1.attrs.usage.context, 11200);
  assert.equal(regA1.attrs.usage.tokens, 1350);
  assert.equal(regA1.attrs.usage.input, 1200);
  assert.equal(regA1.attrs.usage.output, 150);
  assert.equal(regA1.attrs.usage.cache_read, 10000);
  assert.deepEqual(regA1.attrs.usage.by_model["gemini-4-neon-high"], {
    input: 1200,
    output: 150,
    cache_read: 10000,
    cache_write: 0,
  });
  assert.equal(regA1.attrs.stop?.ack, "confirmed");
  assert.equal(registersOf(fake, "agy-seat-b").at(-1).attrs.usage, undefined, "seat B untouched");

  // 3) Incremental append on Transcript A (new model) does not double-count step 1.
  writeTranscript(tpA, [
    ...readFileSync(tpA, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l)),
    {
      step_index: 3,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-3.8-flash-low",
      input_tokens: 300,
      cache_read_tokens: 11000,
      output_tokens: 40,
      content: "ok",
    },
  ]);
  runHook(
    "Stop",
    { conversationId: "conv-a", cwd: work, transcriptPath: tpA, modelName: "gemini-3.8-flash-low" },
    auth,
  );
  await until(
    () =>
      registersOf(fake, "agy-seat-a").some((r) => r.attrs?.usage?.model === "gemini-3.8-flash-low"),
    "seat A incremental usage",
  );
  const regA2 = registersOf(fake, "agy-seat-a").at(-1);
  assert.equal(regA2.attrs.usage.tokens, 1690);
  assert.equal(regA2.attrs.usage.context, 11300);
  assert.deepEqual(regA2.attrs.usage.by_model["gemini-4-neon-high"], {
    input: 1200,
    output: 150,
    cache_read: 10000,
    cache_write: 0,
  });
  assert.deepEqual(regA2.attrs.usage.by_model["gemini-3.8-flash-low"], {
    input: 300,
    output: 40,
    cache_read: 11000,
    cache_write: 0,
  });

  // 4) Conversation B binds independently in the same cwd.
  runHook(
    "PostInvocation",
    { conversationId: "conv-b", cwd: work, transcriptPath: tpB, modelName: "gemini-3.8-flash-low" },
    auth,
  );
  await until(
    () => registersOf(fake, "agy-seat-b").some((r) => r.attrs?.usage?.context === 2500),
    "seat B usage",
  );

  // 5) Owner sends stop order for seat A -> PreInvocation terminates conv A and confirms halt_confirmed!
  const idA = seatIdOf(fake, "agy-seat-a");
  const orderId = "ord-agy-1";
  const frame = JSON.stringify({
    type: "stop",
    order_id: orderId,
    standing_id: idA,
    by: "person",
    issued_at: new Date().toISOString(),
    ack_window_seconds: 60,
    to_standing: "@tester:agy-seat-a",
    to_standing_id: idA,
  });
  fake.state.orders.list.set(orderId, { id: orderId, standing_id: idA, state: "issued" });
  await fake.control({ ws_send_many: [frame] });
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "accepted"),
    "stop order accepted",
  );

  // Conv B in the same cwd is NOT terminated!
  const preB = runHook(
    "PreInvocation",
    { conversationId: "conv-b", cwd: work, transcriptPath: tpB },
    auth,
  );
  assert.equal(preB.terminationBehavior, "");

  // Conv A IS terminated by PreInvocation, but daemon MUST NOT confirm halt_confirmed yet (BLOCKING 2)!
  const preA = runHook(
    "PreInvocation",
    { conversationId: "conv-a", cwd: work, transcriptPath: tpA },
    auth,
  );
  assert.equal(preA.terminationBehavior, "terminate");
  assert.ok(
    typeof preA.injectSteps?.[0]?.errorMessage?.userMessage === "string" &&
      preA.injectSteps[0].errorMessage.userMessage.length > 0,
    `expected errorMessage in PreInvocation terminate: ${JSON.stringify(preA)}`,
  );
  for (let i = 0; i < 5; i++) {
    const retry = runHook(
      "PreInvocation",
      { conversationId: "conv-a", cwd: work, transcriptPath: tpA },
      auth,
    );
    assert.deepEqual(retry, { injectSteps: [], terminationBehavior: "" }, "stop delivered once");
  }
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(
    fake.state.orders.acks.some((x) => x.id === orderId && x.state === "stopped"),
    false,
    "halt_confirmed must NOT be sent before Stop(TERMINAL_CUSTOM_HOOK) confirms agy terminated",
  );

  // Stop with normal NO_TOOL_CALL does NOT confirm the stop order either.
  runHook(
    "Stop",
    {
      conversationId: "conv-a",
      cwd: work,
      transcriptPath: tpA,
      terminationReason: "NO_TOOL_CALL",
    },
    auth,
  );
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(
    fake.state.orders.acks.some((x) => x.id === orderId && x.state === "stopped"),
    false,
    "NO_TOOL_CALL must not confirm halt_confirmed",
  );

  // Only Stop with terminationReason="TERMINAL_CUSTOM_HOOK" confirms halt_confirmed!
  runHook(
    "Stop",
    {
      conversationId: "conv-a",
      cwd: work,
      transcriptPath: tpA,
      terminationReason: "TERMINAL_CUSTOM_HOOK",
    },
    auth,
  );
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "stopped"),
    "stop order stopped outcome",
  );
  const stoppedAck = fake.state.orders.acks.find((x) => x.id === orderId && x.state === "stopped");
  assert.equal(stoppedAck.reason_code, "halt_confirmed");
  assert.equal(
    runHook("PreInvocation", { conversationId: "conv-a", cwd: work, transcriptPath: tpA }, auth)
      .terminationBehavior,
    "",
    "confirmation does not re-deliver the stop",
  );

  // 6) CHECKPOINT without model counts in totals on seat B without polluting by_model or clobbering last_model.
  writeTranscript(tpB, [
    ...readFileSync(tpB, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l)),
    {
      step_index: 3,
      source: "SYSTEM",
      type: "CHECKPOINT",
      status: "DONE",
      input_tokens: 100,
      cache_read_tokens: 400,
      output_tokens: 20,
    },
  ]);
  runHook("PostInvocation", { conversationId: "conv-b", cwd: work, transcriptPath: tpB }, auth);
  await until(
    () => registersOf(fake, "agy-seat-b").some((r) => r.attrs?.usage?.tokens === 670),
    "seat B checkpoint totals",
  );
  const regB = registersOf(fake, "agy-seat-b").at(-1);
  assert.equal(regB.attrs.usage.model, "gemini-3.8-flash-low");
  assert.equal(regB.attrs.usage.context, 2500);
  assert.deepEqual(Object.keys(regB.attrs.usage.by_model), ["gemini-3.8-flash-low"]);

  // 7) Taking a fresh seat after stop clears the old stop on PreInvocation.
  const freshStand = await rpc(
    linkA,
    "tools/call",
    {
      name: "iskron_stand",
      arguments: { realm: "nks-dev", karta: 931, name: "agy-seat-a-new", cwd: work },
    },
    3,
  );
  assert.ok(!freshStand.result?.isError, textOf(freshStand));
  const preAfterFresh = runHook(
    "PreInvocation",
    { conversationId: "conv-a", cwd: work, transcriptPath: tpA },
    auth,
  );
  assert.equal(preAfterFresh.terminationBehavior, "");
});

test("PreInvocation re-binds via persisted standing_keys after daemon restart and stops; lost Stop -> unknown/harness_silent", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-rebind-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });

  const spawnDaemon = () =>
    spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
      env: {
        ...kitEnv,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_USAGE_GAP_MS: "1",
        ISKRON_ORDER_HALT_MS: "600",
      },
      stdio: "ignore",
    });

  let d = spawnDaemon();
  let link;
  t.after(async () => {
    link?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  const s1 = await openAgySession(auth, fake, work, "agy-rebind-seat");
  link = s1.link;
  await until(() => seatIdOf(fake, "agy-rebind-seat"), "seat id 1");
  const tp = join(dir, "t-rebind.jsonl");
  writeTranscript(tp, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 100,
      cache_read_tokens: 900,
      output_tokens: 10,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: s1.standText },
  ]);
  // Persist standing_keys in cursor via PostInvocation.
  runHook("PostInvocation", { conversationId: "conv-rebind", cwd: work, transcriptPath: tp }, auth);
  await until(
    () => registersOf(fake, "agy-rebind-seat").some((r) => r.attrs?.stop?.ack === "confirmed"),
    "confirmed before restart",
  );

  // Simulate daemon restart: kill old daemon, start fresh daemon (empty in-memory bindings!).
  link.close();
  await new Promise((r) => {
    d.once("exit", r);
    d.kill("SIGKILL");
  });
  d = spawnDaemon();
  (await entrance(auth)).close();
  const s2 = await openAgySession(auth, fake, work, "agy-rebind-seat");
  link = s2.link;
  await until(() => fake.state.orders.reads >= 2, "open orders read 2");

  // First hook call after daemon restart is PreInvocation (no PostInvocation yet!) — MUST re-bind!
  const preWarm = runHook(
    "PreInvocation",
    { conversationId: "conv-rebind", cwd: work, transcriptPath: tp },
    auth,
  );
  assert.equal(preWarm.terminationBehavior, "");
  await until(
    () =>
      registersOf(fake, "agy-rebind-seat").filter((r) => r.attrs?.stop?.ack === "confirmed")
        .length >= 2,
    "re-bound and confirmed after restart via PreInvocation",
  );

  // Stop order where PreInvocation runs, terminates, but Stop hook NEVER arrives -> unknown/harness_silent!
  const id = seatIdOf(fake, "agy-rebind-seat");
  const orderId = "ord-agy-silent";
  fake.state.orders.list.set(orderId, { id: orderId, standing_id: id, state: "issued" });
  await fake.control({
    ws_send_many: [
      JSON.stringify({
        type: "stop",
        order_id: orderId,
        standing_id: id,
        by: "person",
        issued_at: new Date().toISOString(),
        ack_window_seconds: 60,
        to_standing: "@tester:agy-rebind-seat",
        to_standing_id: id,
      }),
    ],
  });
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "accepted"),
    "silent order accepted",
  );
  const preStop = runHook(
    "PreInvocation",
    { conversationId: "conv-rebind", cwd: work, transcriptPath: tp },
    auth,
  );
  assert.equal(preStop.terminationBehavior, "terminate");
  // Do NOT send Stop(TERMINAL_CUSTOM_HOOK): daemon must honestly time out as unknown/harness_silent!
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "unknown"),
    "unknown/harness_silent when Stop never confirms",
  );
  const unknownAck = fake.state.orders.acks.find((x) => x.id === orderId && x.state === "unknown");
  assert.equal(unknownAck.reason_code, "harness_silent");
});

test("stopped old session never stops a new conversation standing on the same deterministic seat name", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-samename-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });
  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
    env: {
      ...kitEnv,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_USAGE_GAP_MS: "1",
      ISKRON_ORDER_HALT_MS: "3000",
    },
    stdio: "ignore",
  });
  let linkOld;
  let linkNew;
  t.after(async () => {
    linkOld?.close();
    linkNew?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  // 1) Old conversation stands on "same-name" and binds.
  const sOld = await openAgySession(auth, fake, work, "same-name");
  linkOld = sOld.link;
  await until(() => seatIdOf(fake, "same-name"), "old seat id");
  await until(() => fake.state.orders.reads >= 1, "open orders read");

  const tpOld = join(dir, "t-old.jsonl");
  writeTranscript(tpOld, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 100,
      cache_read_tokens: 900,
      output_tokens: 10,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sOld.standText },
  ]);
  runHook("PostInvocation", { conversationId: "conv-old", cwd: work, transcriptPath: tpOld }, auth);
  await until(
    () => registersOf(fake, "same-name").some((r) => r.attrs?.stop?.ack === "confirmed"),
    "old seat confirmed",
  );

  // 2) Owner stops the old seat — old session stays alive in the daemon with H.stopped set.
  const oldId = seatIdOf(fake, "same-name");
  const orderId = "ord-same-name-old";
  fake.state.orders.list.set(orderId, { id: orderId, standing_id: oldId, state: "issued" });
  await fake.control({
    ws_send_many: [
      JSON.stringify({
        type: "stop",
        order_id: orderId,
        standing_id: oldId,
        by: "person",
        issued_at: new Date().toISOString(),
        ack_window_seconds: 60,
        to_standing: "@tester:same-name",
        to_standing_id: oldId,
      }),
    ],
  });
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "accepted"),
    "old order accepted",
  );

  // Simulate the stopped seat having closed on the server so a new session can take "same-name" fresh.
  fake.state.channels.clear();
  // 3) New conversation opens a second session in the SAME daemon and takes the SAME seat name!
  const sNew = await openAgySession(auth, fake, work, "same-name", 931, { take: true });
  linkNew = sNew.link;
  const keyOf = (txt) => /\bwatchdog(?:-exit)?\s+([^\s"'\\]+)/.exec(txt)?.[1];
  assert.equal(
    keyOf(sNew.standText),
    keyOf(sOld.standText),
    "both sessions must share the same deterministic key",
  );
  const tpNew = join(dir, "t-new.jsonl");
  writeTranscript(tpNew, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-3.8-flash-low",
      input_tokens: 200,
      cache_read_tokens: 1800,
      output_tokens: 20,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sNew.standText },
  ]);

  // New conversation's PostInvocation + PreInvocation MUST bind to the new live holder, NOT get stopped!
  runHook("PostInvocation", { conversationId: "conv-new", cwd: work, transcriptPath: tpNew }, auth);
  const preNew = runHook(
    "PreInvocation",
    { conversationId: "conv-new", cwd: work, transcriptPath: tpNew },
    auth,
  );
  assert.equal(
    preNew.terminationBehavior,
    "",
    `new conversation on the same name must NOT receive old session's stop: ${JSON.stringify(preNew)}`,
  );

  // Meanwhile, the old conversation STILL receives its own stop and confirms halt_confirmed!
  const preOld = runHook(
    "PreInvocation",
    { conversationId: "conv-old", cwd: work, transcriptPath: tpOld },
    auth,
  );
  assert.equal(preOld.terminationBehavior, "terminate");
  runHook(
    "Stop",
    {
      conversationId: "conv-old",
      cwd: work,
      transcriptPath: tpOld,
      terminationReason: "TERMINAL_CUSTOM_HOOK",
    },
    auth,
  );
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "stopped"),
    "old order halt_confirmed",
  );
  assert.equal(
    fake.state.orders.acks.find((x) => x.id === orderId && x.state === "stopped").reason_code,
    "halt_confirmed",
  );
});

test("after old session drop or daemon restart, old conversation never binds to new holder of the same seat name", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-drop-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });
  const spawnDaemon = () =>
    spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
      env: {
        ...kitEnv,
        ISKRON_BRIDGE_TOKEN: PAT,
        ISKRON_USAGE_GAP_MS: "1",
        ISKRON_ORDER_HALT_MS: "3000",
      },
      stdio: "ignore",
    });

  let d = spawnDaemon();
  let linkOld;
  let linkNew;
  t.after(async () => {
    linkOld?.close();
    linkNew?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  // 1) Old conversation stands on "reused-name" and binds.
  const sOld = await openAgySession(auth, fake, work, "reused-name");
  linkOld = sOld.link;
  const oldId = await until(() => seatIdOf(fake, "reused-name"), "old seat id");
  const tpOld = join(dir, "t-old.jsonl");
  writeTranscript(tpOld, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "old-model",
      input_tokens: 111,
      cache_read_tokens: 0,
      output_tokens: 11,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sOld.standText },
  ]);
  runHook(
    "PostInvocation",
    { conversationId: "conv-old-drop", cwd: work, transcriptPath: tpOld },
    auth,
  );
  await until(
    () => registersOf(fake, "reused-name").some((r) => r.attrs?.usage?.model === "old-model"),
    "old seat usage",
  );

  // 2) Old session ends cleanly with bye and is dropped from daemon (daemon.ts:322); server frees the name.
  await new Promise((res) => {
    linkOld.onFrame((f) => {
      if (f.t === "bye-ok") res();
    });
    linkOld.send({ t: "bye", why: "test-drop" });
    setTimeout(res, 1500).unref();
  });
  linkOld.close();
  linkOld = null;
  fake.state.channels.clear();

  // 3) New conversation stands on the EXACT SAME name "reused-name" with a fresh standing_id!
  const sNew = await openAgySession(auth, fake, work, "reused-name", 931, { take: true });
  linkNew = sNew.link;
  const newId = await until(() => seatIdOf(fake, "reused-name"), "new seat id");
  assert.notEqual(newId, oldId, "new holder of reused name must get a fresh standing_id");
  const regsBefore = registersOf(fake, "reused-name").length;

  // Old conversation sends PostInvocation with fresh tokens -> MUST NOT touch the new holder!
  writeTranscript(tpOld, [
    ...readFileSync(tpOld, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l)),
    {
      step_index: 3,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "stale-old-model",
      input_tokens: 77777,
      cache_read_tokens: 0,
      output_tokens: 77,
      content: "stale",
    },
  ]);
  runHook(
    "PostInvocation",
    { conversationId: "conv-old-drop", cwd: work, transcriptPath: tpOld },
    auth,
  );
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(
    registersOf(fake, "reused-name")
      .slice(regsBefore)
      .some((r) => r.attrs?.usage?.model === "stale-old-model"),
    false,
    "old conversation after drop must NOT push usage onto new holder of the same name",
  );

  // Owner stops the NEW holder -> old conversation's PreInvocation MUST NOT receive new holder's stop!
  const orderId = "ord-new-holder";
  fake.state.orders.list.set(orderId, { id: orderId, standing_id: newId, state: "issued" });
  await fake.control({
    ws_send_many: [
      JSON.stringify({
        type: "stop",
        order_id: orderId,
        standing_id: newId,
        by: "person",
        issued_at: new Date().toISOString(),
        ack_window_seconds: 60,
        to_standing: "@tester:reused-name",
        to_standing_id: newId,
      }),
    ],
  });
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "accepted"),
    "new holder stop accepted",
  );
  const preStale = runHook(
    "PreInvocation",
    { conversationId: "conv-old-drop", cwd: work, transcriptPath: tpOld },
    auth,
  );
  assert.equal(
    preStale.terminationBehavior,
    "",
    `old conversation after drop must NOT receive new holder's stop: ${JSON.stringify(preStale)}`,
  );

  // 4) Also after daemon restart: new holder on same name must NOT bind to old conversation!
  linkNew.close();
  linkNew = null;
  await new Promise((r) => {
    d.once("exit", r);
    d.kill("SIGKILL");
  });
  fake.state.channels.clear();
  d = spawnDaemon();
  (await entrance(auth)).close();
  const sAfterRestart = await openAgySession(auth, fake, work, "reused-name", 931, { take: true });
  linkNew = sAfterRestart.link;
  await until(() => seatIdOf(fake, "reused-name"), "post-restart seat id");
  const regsRestartBefore = registersOf(fake, "reused-name").length;
  runHook(
    "PreInvocation",
    { conversationId: "conv-old-drop", cwd: work, transcriptPath: tpOld },
    auth,
  );
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(
    registersOf(fake, "reused-name")
      .slice(regsRestartBefore)
      .some((r) => r.attrs?.stop?.ack === "confirmed"),
    false,
    "old conversation after daemon restart must NOT bind to new holder of the same name",
  );
});

test("take:true rotates holder generation so evicted conversation A cannot write usage or catch stop of new holder B (same standing_id)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-take-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });
  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
    env: {
      ...kitEnv,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_USAGE_GAP_MS: "1",
      ISKRON_ORDER_HALT_MS: "3000",
    },
    stdio: "ignore",
  });
  let linkA;
  let linkB;
  t.after(async () => {
    linkA?.close();
    linkB?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  // 1) Conversation A stands on "taken-seat" and binds.
  const sA = await openAgySession(auth, fake, work, "taken-seat");
  linkA = sA.link;
  const idA = await until(() => seatIdOf(fake, "taken-seat"), "seat id A");
  const tpA = join(dir, "t-a.jsonl");
  writeTranscript(tpA, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "model-a",
      input_tokens: 100,
      cache_read_tokens: 0,
      output_tokens: 10,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sA.standText },
  ]);
  runHook(
    "PostInvocation",
    { conversationId: "conv-take-a", cwd: work, transcriptPath: tpA },
    auth,
  );
  await until(
    () => registersOf(fake, "taken-seat").some((r) => r.attrs?.usage?.model === "model-a"),
    "A usage published",
  );

  // 2) Conversation B takes the SAME live seat with take:true (same standing_id UUID, rotated socket!).
  const sB = await openAgySession(auth, fake, work, "taken-seat", 931, { take: true });
  linkB = sB.link;
  const idB = seatIdOf(fake, "taken-seat");
  assert.equal(idB, idA, "take:true reuses the live seat's standing_id UUID");
  const tpB = join(dir, "t-b.jsonl");
  writeTranscript(tpB, [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "model-b",
      input_tokens: 200,
      cache_read_tokens: 0,
      output_tokens: 20,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sB.standText },
  ]);
  runHook(
    "PostInvocation",
    { conversationId: "conv-take-b", cwd: work, transcriptPath: tpB },
    auth,
  );
  await until(
    () => registersOf(fake, "taken-seat").some((r) => r.attrs?.usage?.model === "model-b"),
    "B usage published",
  );
  const regsAfterB = registersOf(fake, "taken-seat").length;

  // 3) Evicted conversation A sends a new PostInvocation -> MUST NOT write model-a-stale into B's seat!
  writeTranscript(tpA, [
    ...readFileSync(tpA, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l)),
    {
      step_index: 3,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "model-a-stale",
      input_tokens: 55555,
      cache_read_tokens: 0,
      output_tokens: 55,
      content: "stale from A",
    },
  ]);
  runHook(
    "PostInvocation",
    { conversationId: "conv-take-a", cwd: work, transcriptPath: tpA },
    auth,
  );
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(
    registersOf(fake, "taken-seat")
      .slice(regsAfterB)
      .some((r) => r.attrs?.usage?.model === "model-a-stale"),
    false,
    "evicted conversation A must NOT write usage into new holder B's seat",
  );

  // 4) Close A's evicted socket with 4000 (as real NKS does on take), then owner stops B.
  // The stop frame goes to B's seat channel only, as the platform queues it: evicted A stands
  // beside on its own seat, and a broadcast copy there would refuse the order for the daemon.
  await fake.control({ ws_close_old: { name: "taken-seat", code: 4000 } });
  await until(
    () => [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === "taken-seat").length === 1,
    "A's evicted socket closed",
  );
  const orderId = "ord-take-b";
  fake.state.orders.list.set(orderId, { id: orderId, standing_id: idB, state: "issued" });
  await fake.control({
    ws_send_name: {
      name: "taken-seat",
      text: JSON.stringify({
        type: "stop",
        order_id: orderId,
        standing_id: idB,
        by: "person",
        issued_at: new Date().toISOString(),
        ack_window_seconds: 60,
        to_standing: "@tester:taken-seat",
        to_standing_id: idB,
      }),
    },
  });
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "accepted"),
    "B stop accepted",
  );

  const preA = runHook(
    "PreInvocation",
    { conversationId: "conv-take-a", cwd: work, transcriptPath: tpA },
    auth,
  );
  assert.equal(
    preA.terminationBehavior,
    "",
    `evicted conversation A must NOT receive B's stop: ${JSON.stringify(preA)}`,
  );

  const preB = runHook(
    "PreInvocation",
    { conversationId: "conv-take-b", cwd: work, transcriptPath: tpB },
    auth,
  );
  assert.equal(preB.terminationBehavior, "terminate");
  runHook(
    "Stop",
    {
      conversationId: "conv-take-b",
      cwd: work,
      transcriptPath: tpB,
      terminationReason: "TERMINAL_CUSTOM_HOOK",
    },
    auth,
  );
  await until(
    () => fake.state.orders.acks.some((x) => x.id === orderId && x.state === "stopped"),
    "B stop halt_confirmed",
  );
  assert.equal(
    fake.state.orders.acks.find((x) => x.id === orderId && x.state === "stopped").reason_code,
    "halt_confirmed",
  );
});

test("old daemon without hook support -> silent pass-through on PreInvocation, PostInvocation, Stop", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-oldd-"));
  const runDir = join(dir, "run");
  mkdirSync(runDir, { recursive: true, mode: 0o700 });
  const sock = seamSocketPath(dir);
  const srv = createServer((socket) => {
    socket.once("data", () => {
      socket.write(
        JSON.stringify({
          t: "welcome",
          seam: 1,
          build: "v8.16.10+old",
          pid: process.pid,
          session: null,
          resumed: false,
        }) + "\n",
      );
      socket.end();
    });
  });
  await new Promise((res) => srv.listen(sock, res));
  t.after(async () => {
    await new Promise((res) => srv.close(() => res()));
    rmSync(dir, { recursive: true, force: true });
  });
  const base = {
    conversationId: "conv-old-daemon",
    cwd: dir,
    transcriptPath: join(dir, "missing.jsonl"),
    modelName: "gemini-4-neon-high",
  };
  assert.deepEqual(runHook("PreInvocation", base, dir), {
    injectSteps: [],
    terminationBehavior: "",
  });
  assert.deepEqual(runHook("PostInvocation", base, dir), {
    injectSteps: [],
    terminationBehavior: "",
  });
  assert.deepEqual(runHook("Stop", base, dir), { decision: "stop" });
});

test("PreInvocation after CHECKPOINT arms X-Context-Restored: 1 once, resets given rules, injects anti-transcript.jsonl systemMessage, and ignores historical checkpoints (#12141, #12944)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agy-compact-"));
  const work = join(dir, "repo");
  const auth = join(dir, "auth");
  mkdirSync(work, { recursive: true });
  mkdirSync(auth, { recursive: true });
  const fake = await startFakeNks({ pat: PAT });
  const d = spawn(NODE, [BRIDGE, "daemon", "--auth-dir", auth], {
    env: {
      ...kitEnv,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_LANG: "ru",
      ISKRON_USAGE_GAP_MS: "1",
    },
    stdio: "ignore",
  });
  let link;
  t.after(async () => {
    link?.close();
    const exited = new Promise((r) => d.once("exit", r));
    d.kill("SIGKILL");
    await exited;
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  (await entrance(auth)).close();
  const sess = await openAgySession(auth, fake, work, "agy-compact-seat");
  link = sess.link;

  const tp = join(dir, "t-compact.jsonl");
  const baseEntries = [
    {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 1000,
      output_tokens: 100,
      tool_calls: [
        {
          name: "call_mcp_tool",
          args: { ServerName: "iskron", ToolName: "iskron_stand", Arguments: {} },
        },
      ],
    },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: sess.standText },
  ];
  writeTranscript(tp, baseEntries);
  runHook(
    "PostInvocation",
    { conversationId: "conv-compact", cwd: work, transcriptPath: tp, invocationNum: 0 },
    auth,
  );

  // New CHECKPOINT entry lands before next PreInvocation -> single injection + X-Context-Restored: 1.
  const compactedEntries = [
    ...baseEntries,
    {
      step_index: 3,
      source: "SYSTEM",
      type: "CHECKPOINT",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 800,
      output_tokens: 200,
    },
    {
      step_index: 4,
      source: "USER_EXPLICIT",
      type: "USER_INPUT",
      status: "DONE",
      content: "кто это придумал?",
    },
  ];
  writeTranscript(tp, compactedEntries);

  // Bound daemon session sends X-Context-Restored: 1 on the very next MCP request, once.
  const pre1 = runHook(
    "PreInvocation",
    { conversationId: "conv-compact", cwd: work, transcriptPath: tp, invocationNum: 0 },
    auth,
  );
  assert.equal(pre1.terminationBehavior, "");
  assert.equal(pre1.injectSteps.length, 1, JSON.stringify(pre1));
  const sysMsg = pre1.injectSteps[0]?.systemMessage?.systemMessage ?? "";
  assert.match(sysMsg, /#931/);
  assert.match(sysMsg, /agy-compact-seat/);
  assert.match(sysMsg, /oracle.*collab/);
  assert.match(sysMsg, /не в transcript\.jsonl|not from transcript\.jsonl/);

  // Follow-up PreInvocation in the same turn (invocationNum=1) without a new CHECKPOINT stays silent.
  const pre2 = runHook(
    "PreInvocation",
    { conversationId: "conv-compact", cwd: work, transcriptPath: tp, invocationNum: 1 },
    auth,
  );
  assert.deepEqual(pre2, { injectSteps: [], terminationBehavior: "" });

  const afterArm = fake.state.mcpRequests.length;
  await rpc(link, "tools/call", { name: "iskron_me", arguments: { action: "whoami" } }, 10);
  await rpc(link, "tools/call", { name: "iskron_me", arguments: { action: "whoami" } }, 11);
  const reqs = fake.state.mcpRequests.slice(afterArm);
  for (const r of reqs.filter((x) => x.msg.params?.name !== "iskron_me")) {
    assert.equal(r.restored, null, "background maintenance must not spend x-context-restored");
  }
  const whoamiReqs = reqs.filter((x) => x.msg.params?.name === "iskron_me");
  assert.equal(whoamiReqs[0]?.restored, "1");
  assert.equal(whoamiReqs[1]?.restored, null);

  // Cold cursor on a conversation with an OLD checkpoint followed by PLANNER_RESPONSE stays silent.
  const tpOld = join(dir, "t-old-checkpoint.jsonl");
  writeTranscript(tpOld, [
    ...compactedEntries,
    {
      step_index: 5,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      input_tokens: 400,
      output_tokens: 50,
    },
  ]);
  const preOld = runHook(
    "PreInvocation",
    { conversationId: "conv-old-cp", cwd: work, transcriptPath: tpOld, invocationNum: 0 },
    auth,
  );
  assert.deepEqual(preOld, { injectSteps: [], terminationBehavior: "" });

  // Unbound conversation in an unattached folder stays silent on CHECKPOINT (#12944).
  const coldAuth = join(dir, "auth-offline");
  mkdirSync(coldAuth, { recursive: true });
  const preUnattached = runHook(
    "PreInvocation",
    { conversationId: "conv-unattached-cp", cwd: work, transcriptPath: tp, invocationNum: 0 },
    coldAuth,
  );
  assert.deepEqual(preUnattached, { injectSteps: [], terminationBehavior: "" });

  // Offline (no daemon) fresh CHECKPOINT in an attached folder injects the bare anti-transcript.jsonl guard.
  writeFileSync(join(work, ".iskron.yaml"), "graph: '@nks/nks-dev'\n", "utf8");
  const preOffline = runHook(
    "PreInvocation",
    { conversationId: "conv-offline-cp", cwd: work, transcriptPath: tp, invocationNum: 0 },
    coldAuth,
  );
  assert.equal(preOffline.injectSteps.length, 1);
  assert.match(preOffline.injectSteps[0]?.systemMessage?.systemMessage ?? "", /transcript\.jsonl/);
});
