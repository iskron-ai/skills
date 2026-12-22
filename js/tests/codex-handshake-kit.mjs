// Codex over a real bridge and the fake server: the shared half of codex-handshake.test.mjs and
// codex-handshake-thin.test.mjs. ISKRON_BRIDGE_PATH points the probes at another copy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
export const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
export const PAT = "nks_pat_codex";
export const LIMIT = 400;
export const SIGNED = { ISKRON_BRIDGE_TOKEN: PAT };
const LIST_CHANGED = "notifications/tools/list_changed";

export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export async function waitFor(what, fn, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await pause(25);
  }
}

function startBridge(url, dir, env = {}, args = [], path = BRIDGE) {
  const proc = spawn(NODE, [path, url, "--no-browser", "--auth-dir", dir, ...args], {
    env: {
      ...process.env,
      ISKRON_BRIDGE_DAEMON: "0",
      ISKRON_BRIDGE_TOKEN: "",
      ISKRON_BRIDGE_NET_BACKOFF_MS: "20,20,20",
      ...env,
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const heard = [];
  createInterface({ input: proc.stdout }).on("line", (l) => l.trim() && heard.push(JSON.parse(l)));
  const exited = new Promise((r) => proc.once("exit", r));
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  let seq = 0;
  const b = {
    heard,
    answers: (id) => heard.filter((m) => m.id === id),
    changes: () => heard.filter((m) => m.method === LIST_CHANGED).length,
    async request(method, params = {}) {
      const id = ++seq;
      const from = Date.now();
      send({ id, method, params });
      const [m] = await waitFor(`the answer to ${method}`, () => {
        const got = b.answers(id);
        return got.length ? got : null;
      });
      return Object.assign(m, { took: Date.now() - from });
    },
    async initialize(name = "codex-mcp-client", params = {}) {
      const m = await b.request("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name, version: "0" },
        ...params,
      });
      if (m.result) send({ method: "notifications/initialized" });
      return m;
    },
    call: (name = "iskron_me", args = { action: "whoami" }) =>
      b.request("tools/call", { name, arguments: args }),
    /** Stdin closed, as a harness leaves: a daemon session ends with it. */
    stop: () => {
      proc.stdin.end();
      setTimeout(() => proc.kill("SIGKILL"), 3000).unref();
      return exited;
    },
  };
  return b;
}

export async function scene(fn, opts = {}) {
  const fake = await startFakeNks(opts);
  const dir = mkdtempSync(join(tmpdir(), "iskron-codex-hs-"));
  const bridges = [];
  const bridge = (env, url = fake.mcpUrl, args = [], path = BRIDGE) => {
    const b = startBridge(url, dir, env, args, path);
    bridges.push(b);
    return b;
  };
  try {
    await fn({ fake, dir, bridge });
  } finally {
    await Promise.all(bridges.map((b) => b.stop()));
    await fake.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export const names = (m) => (m.result?.tools ?? []).map((t) => t.name);
export const linkIn = (m) =>
  /http:\/\/127\.0\.0\.1:\d+\/login\?k=[\w-]+/.exec(JSON.stringify(m))?.[0];
export const cacheOf = (dir) => {
  const f = readdirSync(dir).find((n) => n.includes(".server-answers") && !n.includes(".tmp"));
  return f ? JSON.parse(readFileSync(join(dir, f), "utf8")) : {};
};
export const BUILT_IN = ["iskron_me"];
export const once = (b) => {
  const ids = b.heard.filter((m) => m.id !== undefined).map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, `an id was answered twice: ${ids}`);
};
