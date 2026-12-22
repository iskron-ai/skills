// Codex's handshake before the sign-in (bridge/earlyanswer.ts, graph @nks/nks-dev, nodes #13618,
// #14517): the bridge is a required server there, so initialize and tools/list are answered with
// no login, no network, a silent server and any refusal — from the last server answer or built in —
// and the server's own answer past the limit neither doubles an id nor is lost. Any other client keeps
// the refusal. ISKRON_BRIDGE_PATH points the probe at another copy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const PAT = "nks_pat_codex";
const LIMIT = 400;
const SIGNED = { ISKRON_BRIDGE_TOKEN: PAT };
const LIST_CHANGED = "notifications/tools/list_changed";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(what, fn, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await pause(25);
  }
}

function startBridge(url, dir, env = {}, args = []) {
  const proc = spawn(NODE, [BRIDGE, url, "--no-browser", "--auth-dir", dir, ...args], {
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

async function scene(fn, opts = {}) {
  const fake = await startFakeNks(opts);
  const dir = mkdtempSync(join(tmpdir(), "iskron-codex-hs-"));
  const bridges = [];
  const bridge = (env, url = fake.mcpUrl, args = []) => {
    const b = startBridge(url, dir, env, args);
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

const names = (m) => (m.result?.tools ?? []).map((t) => t.name);
const linkIn = (m) => /http:\/\/127\.0\.0\.1:\d+\/login\?k=[\w-]+/.exec(JSON.stringify(m))?.[0];
const cacheOf = (dir) => {
  const f = readdirSync(dir).find((n) => n.includes(".server-answers") && !n.includes(".tmp"));
  return f ? JSON.parse(readFileSync(join(dir, f), "utf8")) : {};
};
const BUILT_IN = ["iskron_me"];
const once = (b) => {
  const ids = b.heard.filter((m) => m.id !== undefined).map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, `an id was answered twice: ${ids}`);
};

for (const [mode, env] of [
  ["the full bridge", {}],
  ["the machine's daemon", { ISKRON_BRIDGE_DAEMON: "1", ISKRON_BRIDGE_DAEMON_IDLE_MS: "300" }],
])
  test(`${mode}: Codex with no login and nothing saved shakes hands, the one tool carries the link, the list follows the sign-in`, () =>
    scene(async ({ dir, bridge }) => {
      const b = bridge(env);
      const init = await b.initialize();
      assert.equal(init.result?.protocolVersion, "2025-03-26", JSON.stringify(init));
      assert.equal(init.result.capabilities.tools.listChanged, true);
      assert.match(init.result.serverInfo.version, /^\d+\.\d+\.\d+$/);
      const list = await b.request("tools/list");
      assert.deepEqual(names(list), BUILT_IN, JSON.stringify(list));
      assert.equal(list.result.tools[0].inputSchema.type, "object");
      assert.equal(list.result.tools[0].inputSchema.required, undefined);
      assert.match(list.result.tools[0].description, /ещё не подключён/);
      assert.deepEqual(cacheOf(dir), {}, "the built-in answer is not the server's");

      const link = linkIn((await b.call()).error);
      assert.ok(link, "the call must carry the login link");
      await (await fetch(link, { redirect: "follow" })).text();
      await waitFor("a call to go through after the sign-in", async () => (await b.call()).result);
      await waitFor("tools/list_changed after the sign-in", () => b.changes() > 0);
      const full = names(await b.request("tools/list"));
      assert.ok(full.includes("iskron_stand"), `the server's list must follow: ${full}`);
      assert.equal(cacheOf(dir).init?.serverInfo?.name, "fake-nks");
      once(b);
    }));

test("Codex with the server unreachable and nothing saved shakes hands; the bridge's own protocol where none is asked; English words", () =>
  scene(async ({ dir, bridge }) => {
    const hole = createServer();
    await new Promise((r) => hole.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${hole.address().port}/mcp`;
    await new Promise((r) => hole.close(r));
    const b = bridge({ ...SIGNED, ISKRON_BRIDGE_LANG: "en" }, url);
    const init = await b.initialize(undefined, { protocolVersion: undefined });
    assert.equal(init.result?.protocolVersion, "2025-06-18", JSON.stringify(init));
    const list = await b.request("tools/list");
    assert.deepEqual(names(list), BUILT_IN, JSON.stringify(list));
    assert.match(list.result.tools[0].description, /not connected yet/);
    assert.ok((await b.call()).error, "a call says the server is not reached");
    assert.deepEqual(cacheOf(dir), {});
  }));

test("a silent server: Codex is answered at the limit, the late answers open the session and double no id, then list_changed", () =>
  scene(
    async ({ fake, dir, bridge }) => {
      await fake.control({ mcpHangMs: 1500 });
      const b = bridge({ ...SIGNED, ISKRON_BRIDGE_HANDSHAKE_LIMIT_MS: String(LIMIT) });
      const init = await b.initialize();
      assert.ok(init.result, JSON.stringify(init));
      assert.ok(init.took >= LIMIT - 50 && init.took < 1400, `answered in ${init.took}ms`);
      const list = await b.request("tools/list");
      assert.deepEqual(names(list), BUILT_IN);
      assert.ok(list.took < 1400, `answered in ${list.took}ms`);
      await waitFor("tools/list_changed after the late list", () => b.changes() > 0);
      const saved = cacheOf(dir);
      assert.equal(saved.init?.serverInfo?.name, "fake-nks", "the late initialize is saved");
      assert.ok(saved.tools?.tools?.length > 1, "the late list is saved");
      await fake.control({ mcpHangMs: 0 });
      assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
      assert.equal(fake.state.initAt.length, 1, "the late initialize's session is the one in use");
      assert.equal(b.changes(), 1);
      once(b);
    },
    { pat: PAT },
  ));

test("a list the server still holds: a call that goes through brings list_changed without waiting for it", () =>
  scene(
    async ({ fake, bridge }) => {
      fake.state.tools = [{ name: "iskron_me", inputSchema: { type: "object" } }];
      fake.state.listDelays = [3000];
      const b = bridge({ ...SIGNED, ISKRON_BRIDGE_HANDSHAKE_LIMIT_MS: String(LIMIT) });
      await b.initialize();
      const from = Date.now();
      assert.deepEqual(names(await b.request("tools/list")), BUILT_IN);
      assert.ok((await b.call()).result);
      await waitFor("tools/list_changed", () => b.changes() > 0);
      assert.ok(Date.now() - from < 2500, "said before the held list came");
      await pause(3300 - (Date.now() - from));
      assert.equal(b.changes(), 1, "the held list, once it comes, is no news");
      once(b);
    },
    { pat: PAT },
  ));

test("a saved answer goes before the built-in one: with no login and at the limit, and the same list is no change", () =>
  scene(
    async ({ fake, bridge }) => {
      const first = bridge(SIGNED);
      await first.initialize();
      const known = names(await first.request("tools/list"));
      await first.stop();

      const unsigned = bridge();
      assert.equal((await unsigned.initialize()).result?.serverInfo?.name, "fake-nks");
      assert.deepEqual(names(await unsigned.request("tools/list")), known);
      await unsigned.stop();

      await fake.control({ mcpHangMs: 1200 });
      const slow = bridge({ ...SIGNED, ISKRON_BRIDGE_HANDSHAKE_LIMIT_MS: String(LIMIT) });
      const init = await slow.initialize();
      assert.equal(init.result?.serverInfo?.name, "fake-nks");
      assert.ok(init.took < 1100, `answered in ${init.took}ms`);
      assert.deepEqual(names(await slow.request("tools/list")), known);
      await pause(3000);
      assert.equal(slow.changes(), 0, "the late list is the one served");
      once(slow);
    },
    { pat: PAT },
  ));

test("another client keeps the refusal with the link, and the server's own pace", () =>
  scene(
    async ({ fake, bridge }) => {
      const b = bridge();
      const init = await b.initialize("claude-code");
      assert.ok(linkIn(init.error), JSON.stringify(init));
      const list = await b.request("tools/list");
      assert.ok(linkIn(list.error), JSON.stringify(list));

      await fake.control({ mcpHangMs: 1200 });
      const slow = bridge({ ...SIGNED, ISKRON_BRIDGE_HANDSHAKE_LIMIT_MS: String(LIMIT) });
      const late = await slow.initialize("claude-code");
      assert.equal(late.result?.serverInfo?.name, "fake-nks");
      assert.ok(late.took >= 1150, `answered in ${late.took}ms`);
    },
    { pat: PAT },
  ));

// Every way a server refuses the handshake: what makes it, what the first call then says.
const REFUSALS = [
  ["HTTP 500 on initialize", "initialize", { mcpStatus: 500 }, { mcpStatus: 0 }, /HTTP 500/],
  ["HTTP 403 on initialize", "initialize", { mcpStatus: 403 }, { mcpStatus: 0 }, /HTTP 403/],
  [
    "a JSON-RPC refusal of initialize",
    "initialize",
    { initError: true },
    { initError: false },
    /initialize refused/,
  ],
  ["503 on initialize", "initialize", { mcpStatus: 503 }, { mcpStatus: 0 }, /503|unavailable/],
  ["HTTP 429 on tools/list", "tools/list", { mcpStatus: 429 }, { mcpStatus: 0 }, /HTTP 429/],
  [
    "a JSON-RPC refusal of tools/list",
    "tools/list",
    { listError: true },
    { listError: false },
    null,
  ],
];
for (const [what, method, fault, mended, said] of REFUSALS) {
  test(`${what}: Codex gets the built-in answer, the first call names the reason, then the list follows`, () =>
    scene(
      async ({ fake, dir, bridge }) => {
        const b = bridge(SIGNED);
        if (method === "initialize") await fake.control(fault);
        const init = await b.initialize();
        assert.ok(init.result, JSON.stringify(init));
        await fake.control(fault);
        const list = await b.request("tools/list");
        assert.deepEqual(names(list), BUILT_IN, JSON.stringify(list));
        assert.equal(cacheOf(dir).tools, undefined, "the built-in list is not the server's");
        if (said) assert.match((await b.call()).error?.message ?? "", said);
        await fake.control(mended);
        await waitFor("a call to go through", async () => (await b.call()).result);
        await waitFor("tools/list_changed", () => b.changes() > 0);
        assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
        once(b);
      },
      { pat: PAT },
    ));

  test(`${what}: another client gets the error as before`, () =>
    scene(
      async ({ fake, bridge }) => {
        const b = bridge(SIGNED);
        if (method === "initialize") await fake.control(fault);
        const init = await b.initialize("claude-code");
        if (method === "initialize") return assert.ok(init.error, JSON.stringify(init));
        await fake.control(fault);
        assert.ok((await b.request("tools/list")).error);
      },
      { pat: PAT },
    ));
}

test("a refusal with a saved answer: Codex gets the saved one", () =>
  scene(
    async ({ fake, bridge }) => {
      const first = bridge(SIGNED);
      await first.initialize();
      const known = names(await first.request("tools/list"));
      await first.stop();
      await fake.control({ mcpStatus: 500 });
      const b = bridge(SIGNED);
      assert.equal((await b.initialize()).result?.serverInfo?.name, "fake-nks");
      assert.deepEqual(names(await b.request("tools/list")), known);
    },
    { pat: PAT },
  ));

for (const [args, expected] of [
  [["--capabilities", "oracle,case"], "iskron_case"],
  [["--capabilities", "oracle"], "iskron_oracle"],
  [["--tools", "iskron_look,iskron_search"], "iskron_look"],
])
  test(`a set without iskron_me (${args.join(" ")}): the built-in tool is one of the set, and its call carries the link`, () =>
    scene(async ({ bridge }) => {
      const b = bridge({}, undefined, args);
      assert.ok((await b.initialize()).result);
      const list = await b.request("tools/list");
      assert.deepEqual(names(list), [expected], JSON.stringify(list));
      assert.match(list.result.tools[0].description, /ещё не подключён/);
      const said = await b.call(expected, {});
      assert.ok(linkIn(said), JSON.stringify(said));
    }));

test("the daemon dies under Codex's initialize: the handshake goes again and is answered", () =>
  scene(
    async ({ fake, dir, bridge }) => {
      await fake.control({ mcpHangMs: 1500 });
      const b = bridge({
        ...SIGNED,
        ISKRON_BRIDGE_DAEMON: "1",
        ISKRON_BRIDGE_DAEMON_IDLE_MS: "300",
      });
      const init = b.initialize();
      await waitFor("the initialize upstream", () => fake.state.counts.mcp > 0);
      const journal = readFileSync(join(dir, "run", "daemon.log"), "utf8");
      process.kill(Number(/ pid=(\d+) \S+ listening /.exec(journal)[1]), "SIGKILL");
      const m = await init;
      assert.equal(m.result?.serverInfo?.name, "fake-nks", JSON.stringify(m));
      await fake.control({ mcpHangMs: 0 });
      assert.ok(names(await b.request("tools/list")).includes("iskron_stand"));
      once(b);
    },
    { pat: PAT },
  ));
