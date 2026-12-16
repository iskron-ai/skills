// dsh human-word + narrow memory-sync probes against the observed @deepseek-ai/dsh-session
// 0.2.2-rc.1 plugin surface (graph @nks/nks-dev, nodes #10657, #11071, #12142, #12151, #12635, #12994).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { noteHarnessSession } from "../bridge/holdrecord.ts";
import { handleDaemonHook } from "../bridge/lifecycle-hook-host.ts";
import {
  markPendingTurnAnswered,
  peekPendingTurn,
  swapPendingTurnWatermark,
} from "../bridge/memory-turn-ledger.ts";
import { state } from "../bridge/transport.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { BUILT } from "./built.mjs";
import { sleep, waitFor } from "./mux-kit.mjs";

const source =
  process.env.ISKRON_DSH_PLUGIN ||
  join(BUILT, "skills", "establish-mcp", "references", "dsh-plugin", "index.js");
const { apply } = await import(source);

test("dsh wake and subsequent model requests never replay a human mark or consume memory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dsh-person-memory-"));
  const socket = seamSocketPath(dir);
  mkdirSync(dirname(socket), { recursive: true });
  const oldAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const oldRoot = process.env.ISKRON_ROOT_SEAT;
  process.env.ISKRON_BRIDGE_AUTH_DIR = dir;
  process.env.ISKRON_ROOT_SEAT = "0";
  const cwd = process.cwd();
  const sid = "dsh-memory-probe";
  const scope = newScope("probe", { cwd, env: {}, pid: process.pid, path: "" }, () => false);
  runIn(scope, () => {
    noteHarnessSession(sid);
    state.initParams = { clientInfo: { name: "dsh-mcp-client" } };
  });
  const engines = new Map([["probe", { scope, origin: scope.origin }]]);
  const seen = [];
  const server = createServer((client) => {
    let data = "";
    client.on("data", (chunk) => {
      data += chunk;
      if (!data.includes("\n")) return;
      const req = JSON.parse(data.split("\n")[0]).hook;
      seen.push(req);
      const result = handleDaemonHook(engines, () => true, dir, {
        ...req,
        capabilities: "oracle,collab",
        cwd,
      });
      client.end(`${JSON.stringify({ t: "welcome", hook: result })}\n`);
    });
  });
  await new Promise((resolve) => server.listen(socket, resolve));
  const handlers = new Map();
  const root = { id: sid };
  const agent = { session: root, followup: () => {} };
  apply({ on: (name, fn) => handlers.set(name, fn), get: () => undefined });
  try {
    handlers.get("agent/created")?.({ agent, source: "startup" });
    const event = (type, data) => handlers.get("session/event")?.(root, { type, data });
    const user = (text) => ({
      id: text,
      source: { kind: "user" },
      content: [{ type: "text", text }],
    });
    event("turn/start");
    event("user/message", user("hello"));
    await handlers.get("agent/request")?.({ agent }, () => {});
    await waitFor("initial mark", () => seen.length === 1);
    assert.equal(seen[0].event, "PersonSaid");
    await sleep(50);
    swapPendingTurnWatermark(dir, cwd, { fingerprint: "keep", snippet: "keep" }, sid);
    markPendingTurnAnswered(dir, cwd, sid);
    event("user/message", user("[iskron] wake"));
    await handlers.get("agent/request")?.({ agent }, () => {});
    await sleep(300);
    assert.equal(seen.length, 1, "no repeat after a wake or model request");
    assert.equal(peekPendingTurn(dir, cwd, sid)?.fingerprint, "keep");
    assert.equal(peekPendingTurn(dir, cwd, sid)?.calledOracle, true);
    handleDaemonHook(engines, () => true, dir, { ...seen[0], capabilities: "oracle,collab", cwd });
    handleDaemonHook(engines, () => true, dir, {
      ...seen[0],
      event: "UserPromptSubmit",
      capabilities: "oracle,collab",
      cwd,
    });
    await sleep(50);
    assert.equal(
      peekPendingTurn(dir, cwd, sid)?.fingerprint,
      "keep",
      "even a repeated mark is not a prompt",
    );
    event("user/message", user("second human word"));
    event("user/message", user("third human word"));
    await handlers.get("agent/request")?.({ agent }, () => {});
    await waitFor("latest mark", () => seen.length === 2);
    await sleep(50);
    assert.equal(seen.length, 2, "two pending inputs fold to the latest observation");
    assert.notEqual(seen[1].observed_at, seen[0].observed_at);
    assert.equal(peekPendingTurn(dir, cwd, sid)?.fingerprint, "keep");
    handleDaemonHook(engines, () => true, dir, {
      harness: "claude-code",
      event: "UserPromptSubmit",
      session_id: sid,
      ancestors: [],
      user_prompt: "[iskron] wake",
      capabilities: "oracle,collab",
      cwd,
    });
    await sleep(50);
    assert.equal(
      peekPendingTurn(dir, cwd, sid)?.fingerprint,
      "keep",
      "a Claude frame is not a human prompt",
    );
  } finally {
    handlers.get("session/disposed")?.(root);
    await new Promise((resolve) => server.close(resolve));
    if (oldAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = oldAuth;
    if (oldRoot === undefined) delete process.env.ISKRON_ROOT_SEAT;
    else process.env.ISKRON_ROOT_SEAT = oldRoot;
    rmSync(dir, { recursive: true, force: true });
  }
});
