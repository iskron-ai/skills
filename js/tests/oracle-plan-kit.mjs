// The rig of the oracle-plan probes (graph @nks/nks-dev, nodes #15812, #15813, #15814, #15819): a
// fake gateway that may announce the plan's support, fake harnesses on PATH that record how they
// were launched (oracle-plan-fakes.mjs), and the consent and attestation files written by hand. Everything is observed from
// outside the bridge, so ISKRON_BRIDGE_PATH points a probe at a past build.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before } from "node:test";

import { method, tool } from "../delivery/protocol.ts";
import { takeFileLock } from "../shared/seam-entrance.ts";
import { privateDirProblem, shortSocketDir } from "../shared/standings.ts";
import { sessionId, versionDoor } from "./fake-addresses.mjs";
import { fakeHarness, HARNESSES, signIns } from "./oracle-plan-fakes.mjs";
import { FILE, NODE, PAT } from "./ownseat-kit.mjs";

export const ORACLE = tool("oracle");
export const PLAN_KEY = method("oracle-plan");
export const SUPPORT = { versions: [1], maxBytes: 16384, maxDepth: 8 };
export const GRAPH = "@acme/project";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Parallel test files share a real machine slot. Serialize suites, never the bridges in a scene.
let suiteLock;
before(async () => {
  const root = shortSocketDir();
  assert.equal(privateDirProblem(root), null);
  suiteLock = await until(
    "planner test suite",
    () => {
      const claim = takeFileLock(join(root, "oracle-plan-tests.lock"), Infinity);
      if (!claim.held && claim.fault) assert.fail(claim.fault);
      return claim.held && claim;
    },
    120_000,
  );
});
after(() => suiteLock?.release());

export async function until(what, probe, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const got = probe();
    if (got) return got;
    if (Date.now() > end) assert.fail(`${what}: not within ${ms} ms`);
    await sleep(20);
  }
}

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A long call of three lines, two of purpose and two of provenance. */
export const TRIPLE = {
  text: [
    "Find how the seat of a returning session is restored from disk.",
    "Compare it with the rule for a seat taken by another session 😀.",
    "Keep every condition and exception named in the record. ".repeat(6).trim(),
  ].join("\n"),
  intention: "Decide whether the restore path may be reused.\nName what stands in the way.",
  provenance: "Read the code of the bridge myself.\nThe rule was told by a neighbour.",
};
/** What the harness prints: line indexes, one part per line of the material. */
export const PLAN = {
  parts: [
    { goal: 0, basis: 0, depends_on: [], directions: [0] },
    { goal: 1, basis: 0, depends_on: [0], directions: [0, 1] },
    { goal: 0, basis: 1, depends_on: [0, 1], directions: [1] },
  ],
};

/** The rig's `oracle-plan` command line. */
export const planArgv = (r, args) => [
  FILE,
  "oracle-plan",
  ...args,
  "--auth-dir",
  r.auth,
  "--server",
  r.url,
];
/** Typed at a terminal: the command runs under a pseudo-terminal, no variable stands in for it. */
export function typed(r, ...args) {
  const line = [NODE, ...planArgv(r, args)].map((a) => `'${a}'`).join(" ");
  const script =
    process.platform === "darwin"
      ? ["-q", "/dev/null", NODE, ...planArgv(r, args)]
      : ["-qec", line, "/dev/null"];
  const child = spawn("script", script, { env: r.env, stdio: ["ignore", "pipe", "pipe"] });
  const said = { stdout: "", stderr: "" };
  for (const way of ["stdout", "stderr"])
    child[way].setEncoding("utf8").on("data", (chunk) => (said[way] += chunk));
  return new Promise((resolve) => child.on("close", (status) => resolve({ ...said, status })));
}
export const noTerminal = () => !!spawnSync("script", ["-V"], { encoding: "utf8" }).error;

const realms = [
  { short_id: 5, slug: "project", owner_handle: "acme", name: "Project" },
  { short_id: 6, slug: "mind", owner_handle: "acme", name: "Mind" },
];

export async function rig(
  t,
  { support = SUPPORT, args = [], onOracle, file = FILE, env = {}, client = "probe" } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "oracle-plan-"));
  const bin = join(dir, "bin");
  const scratch = join(dir, "scratch");
  const auth = join(dir, "auth");
  for (const d of [bin, scratch, join(auth, "oracle-plan")]) mkdirSync(d, { recursive: true });
  const log = join(dir, "launches.jsonl");
  const modeFile = join(dir, "mode.json");
  const mode = (kind, extra = {}) =>
    writeFileSync(modeFile, JSON.stringify({ kind, plan: PLAN, ...extra }));
  mode("ok");
  writeFileSync(join(bin, "package.json"), '{"type":"module"}');
  for (const name of HARNESSES) {
    writeFileSync(join(bin, name), fakeHarness(name, log, modeFile));
    chmodSync(join(bin, name), 0o755);
  }

  signIns.codex(join(dir, ".codex"), 600);
  signIns.pi(join(dir, ".pi", "agent"), 600);

  const state = { support, inits: [], oracle: [], cancels: [] };
  const server = createServer(async (req, res) => {
    if (versionDoor(req, res)) return;
    res.setHeader("content-type", "application/json");
    if (req.url.includes("/graph/v1/realms")) return res.end(JSON.stringify({ items: realms }));
    let body = "";
    for await (const chunk of req) body += chunk;
    const msg = JSON.parse(body || "{}");
    if (msg.method === "notifications/cancelled") state.cancels.push(msg);
    if (msg.params?.name === ORACLE) {
      state.oracle.push(msg.params.arguments);
      if (await onOracle?.(res, state.oracle.length, state)) return;
    }
    let result = { content: [{ type: "text", text: "answer" }] };
    if (msg.method === "initialize") {
      state.inits.push(msg.params);
      res.setHeader("mcp-session-id", sessionId(`plan-${state.inits.length}`));
      const experimental = state.support === null ? {} : { [PLAN_KEY]: state.support };
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { experimental },
        serverInfo: { name: "fake", version: "1" },
      };
    } else if (msg.method === "tools/list") {
      const properties = { what: { type: "string" }, idempotency_key: { type: "string" } };
      result = { tools: [{ name: ORACLE, inputSchema: { type: "object", properties } }] };
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;

  const consentFile = (graph = GRAPH) =>
    join(auth, "oracle-plan", `${graph.replace("/", "+")}.json`);
  const attestFile = join(auth, "oracle-plan", "subscription-anthropic.json");
  const consent = (over = {}, graph = GRAPH) =>
    writeFileSync(
      consentFile(graph),
      JSON.stringify({
        version: 1,
        server: url,
        realm: graph,
        runs: [{ harness: "claude", model: "sonnet" }],
        ...over,
      }),
    );
  // The fake claude is signed in with a key: what pays for it is the person's word.
  const attest = (over = {}, provider = "anthropic") =>
    writeFileSync(
      join(auth, "oracle-plan", `subscription-${provider}.json`),
      JSON.stringify({
        version: 1,
        provider: "anthropic",
        mode: "subscription",
        routes: { "claude ~": "anthropic api_key default" },
        ...over,
      }),
    );
  consent();
  attest();

  const childEnv = {
    ...process.env,
    HOME: dir,
    XDG_STATE_HOME: join(dir, ".local", "state"),
    XDG_CONFIG_HOME: join(dir, "config"),
    TMPDIR: scratch,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    ANTHROPIC_API_KEY: "must-not-leak",
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_ORACLE_API_BASE: `http://127.0.0.1:${server.address().port}/api`,
    ...env,
  };
  delete childEnv.ISKRON_ORACLE_ENGINE_PATH;
  for (const name of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "DSH_HOME", "PI_CODING_AGENT_DIR"])
    if (!(name in env)) delete childEnv[name];
  const proc = spawn(
    NODE,
    [file, url, "--no-browser", "--auth-dir", auth, "--capabilities", "oracle", ...args],
    { cwd: dir, env: childEnv, stdio: ["pipe", "pipe", "ignore"] },
  );
  // In this order: the bridge writes into the directory until it is gone.
  t.after(async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      const gone = new Promise((resolve) => proc.once("exit", resolve));
      proc.kill("SIGKILL");
      await gone;
    }
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const waiters = new Map();
  let buffer = "";
  proc.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      waiters.get(msg.id)?.(msg);
    }
  });
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  let id = 0;
  const call = (m, params) => {
    const n = ++id;
    const reply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no answer to ${m}`)), 40_000).unref();
      waiters.set(n, (msg) => (clearTimeout(timer), resolve(msg)));
    });
    send({ id: n, method: m, params });
    return Object.assign(reply, { id: n });
  };
  const init = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: client, version: "1" },
  });
  const runs = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l))
      : [];
  /** Launches that carry a prompt: a harness asked about itself is not one. */
  const launches = () => runs().filter((l) => !l.probe);
  return {
    ...state,
    state,
    init,
    mode,
    consent,
    attest,
    consentFile,
    attestFile,
    launches,
    probes: () => runs().filter((l) => l.probe),
    dir,
    env: childEnv,
    scratch,
    url,
    auth,
    proc,
    ask: (over = {}) =>
      call("tools/call", { name: ORACLE, arguments: { realm: GRAPH, ...TRIPLE, ...over } }),
    cancel: (n) =>
      send({ method: "notifications/cancelled", params: { requestId: n, reason: "probe" } }),
  };
}
