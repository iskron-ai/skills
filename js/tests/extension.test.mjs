// Behavioural probe for the pi extension shipped in extensions/iskron.js — the
// door that gives a pi session both halves of Iskron: the iskron_* tools (raised
// over a child iskron-bridge) and the live channel socket. Until this file it
// had no automated cover at all: it stood on one lucky run that would not repeat
// itself.
//
// The extension is an ordinary module, so the probe calls its factory with a
// stand-in `pi` and drives the lifecycle by hand. Three seams make that honest:
//
//   • the bridge is a REAL child process — tests/fake-bridge.mjs, aimed at by
//     ISKRON_BRIDGE_PATH. Nothing about the spawn/NDJSON/pagination path is
//     imitated, only the server behind it.
//   • the standing socket is held by the bridge, not by the extension: the
//     channel half only reads the bridge's notifications, and the fake bridge
//     emits those from a file (FB_EVENTS) the probe appends to.
//   • the module is loaded from a COPY in a temp dir, and HOME points there too.
//     That is not tidiness. findBridge() has three candidates, and the last one
//     is `<extension dir>/../skills/establish-mcp/scripts/iskron.mjs` —
//     from the repo that resolves to the REAL bridge, which would take the probe
//     to the network and a browser. Away from extensions/, and with HOME moved,
//     every candidate is the probe's to choose.
//
// The shipped file is the esbuild output of js/extension/main.ts — plain ESM,
// loaded by Node as is; the TypeScript source is checked against the real pi
// types by `npm run typecheck`, not here.
//
// ISKRON_EXTENSION points the same probe at any copy (a past revision, a
// deliberately broken one) so it can be shown red before a fix.
//
// Node 22+ (the global WebSocket, same floor as the watchdogs). Run it with
// `make test-extension`.
import assert from "node:assert/strict";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FRAME_MARK } from "../delivery/protocol.ts";
import { BUILT_BRIDGE, BUILT_EXTENSION } from "./built.mjs";
import { clockNotice, legacyClockBatch } from "./clock-notices.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import {
  ack,
  addressed,
  addressedBody,
  addressedInFlight,
  addressedLeft,
  answer,
  ask,
  askWithdrawn,
  auto,
  body as bodyFrame,
  bodyAborted,
  bodyLapsed,
  BORIS,
  closing,
  directWord,
  graphOther,
  graphPosed,
  idMatrix,
  joinedMember,
  legacyRoom,
  ME,
  ME_ID,
  MY_KARTA,
  OTHER_KEY,
  personWord,
  progress,
  reask,
  roleAsked,
  roleCall,
  roleInvite,
  roleOnlyAsk,
  roomFrame,
  said,
  saidInFlight,
  SIB,
  siblingMatrix,
  unknownKind,
  withdraw,
  withheld,
} from "./room-frames.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = process.env.ISKRON_EXTENSION || BUILT_EXTENSION;
const FAKE_BRIDGE = join(HERE, "fake-bridge.mjs");
const MISSING_BRIDGE = join(HERE, "no-such-bridge.mjs");

const SANDBOX = mkdtempSync(join(tmpdir(), "iskron-ext-"));
const COPY = join(SANDBOX, "iskron.mjs");
copyFileSync(SOURCE, COPY);
// homedir() is the second bridge candidate. Moving HOME both frees the probe to
// decide that candidate and guarantees a real ~/.iskron-bridge is never touched.
process.env.HOME = SANDBOX;
// The pi package as the extension resolves it from its own directory — only its
// VERSION, the host version the extension hands the bridge (#6226). The export
// is from the types of pi-coding-agent 0.85.1 only; a live pi hands the package
// through its loader's alias, and that path is not observed here.
const PI_VERSION = "0.85.1-probe";
const PI_PKG = join(SANDBOX, "node_modules", "@earendil-works", "pi-coding-agent");
mkdirSync(PI_PKG, { recursive: true });
writeFileSync(
  join(PI_PKG, "package.json"),
  JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module", main: "index.js" }),
);
writeFileSync(join(PI_PKG, "index.js"), `export const VERSION = ${JSON.stringify(PI_VERSION)};\n`);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the pi the extension is handed ───────────────────────────────────────────

function fakePi({ hasUI = true } = {}) {
  const handlers = new Map();
  const tools = new Map();
  const active = new Set(); // имена активных тулов, как их держит pi (getActiveTools/setActiveTools)
  const messages = [];
  const notices = [];
  const statuses = [];
  let idle = true; // ход агента не идёт — как ctx.isIdle() pi
  const aborts = []; // ctx.abort() — прерывание идущего хода
  const ctx = {
    hasUI,
    isIdle: () => idle,
    abort: () => aborts.push(Date.now()),
    ui: {
      notify: (text, level) => notices.push({ text, level }),
      setStatus: (key, text) => statuses.push({ key, text }),
    },
  };
  const pi = {
    on: (name, fn) => {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
    // As real pi 0.85.1 (_refreshToolRegistry): a NEW name becomes active, an
    // already known name is replaced but its active state is left as it was.
    registerTool: (t) => {
      if (!tools.has(t.name)) active.add(t.name);
      tools.set(t.name, t);
    },
    getActiveTools: () => [...active],
    setActiveTools: (names) => {
      active.clear();
      for (const n of names) active.add(n);
    },
    // The channel's text carries the delivery's mark (#6815 item 3): kept as `marked`,
    // the probes read the content after it.
    sendMessage: (msg, opts) => {
      const marked = typeof msg?.content === "string" && msg.content.startsWith(`${FRAME_MARK} `);
      const content = marked ? msg.content.slice(FRAME_MARK.length + 1) : msg?.content;
      messages.push({ msg: marked ? { ...msg, content, marked } : msg, opts });
    },
  };
  return {
    pi,
    ctx,
    tools,
    active,
    messages,
    notices,
    statuses,
    handlers,
    aborts,
    /** Ход занят (true) или свободен — что вернёт ctx.isIdle(). */
    busy(on) {
      idle = !on;
    },
    async fire(name, event = {}) {
      for (const fn of handlers.get(name) ?? []) await fn(event, ctx);
    },
    said: () => notices.map((n) => n.text).join("\n"),
  };
}

const ENV_KEYS = [
  "ISKRON_BRIDGE_PATH",
  "ISKRON_CHANNEL_SOCKET",
  "ISKRON_CHANNEL_SOCKET_FILE",
  "ISKRON_CHANNEL_SAY",
  "ISKRON_CHANNEL_STATUS",
  "ISKRON_MCP_READY_WAIT_MS",
  "ISKRON_MCP_HANDSHAKE_MS",
  "FB_LOG",
  "FB_MODE",
  "FB_TOOLS",
  "FB_PAGINATE",
  "FB_TOOLS_FILE",
  "FB_CHANGED",
  "FB_REPLY",
  "FB_INIT_CAPS",
  "FB_CALLS",
  "FB_EVENTS",
  "FB_PULSE_REFUSE",
  "FB_PERSON_REFUSE",
  "FB_PERSON_INVALID",
  "FB_PULSE_HOLD",
  "FB_STAND_HELD",
  "FB_ENV",
  "ISKRON_HARNESS_VERSION",
  "ISKRON_SKILLS_ROOT",
  "ISKRON_SPAWNED_FOR",
  "ISKRON_SATELLITE_OF",
  "ISKRON_PI_ASIDE_MS",
  "ISKRON_BRIDGE_LANG",
  "ISKRON_BRIDGE_URL",
  "ISKRON_BRIDGE_TOKEN",
  "ISKRON_BRIDGE_NO_BROWSER",
  "ISKRON_BRIDGE_AUTH_DIR",
  "ISKRON_BRIDGE_DAEMON",
];

let seq = 0;
/**
 * A fresh factory with a fresh module instance — READY_WAIT_MS and friends are
 * read at module load, so the query string is what lets one test be slow and
 * the next one quick.
 */
async function loadFactory(env = {}, copy = COPY) {
  for (const k of ENV_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env)) process.env[k] = String(v);
  return (await import(`${pathToFileURL(copy).href}?n=${++seq}`)).default;
}

/** A live session: factory called, session_start fired, shutdown at hand. */
async function session(env = {}, opts = {}) {
  const factory = await loadFactory(env, opts.copy);
  const rec = fakePi(opts);
  factory(rec.pi);
  await rec.fire("session_start");
  rec.stop = () => rec.fire("session_shutdown");
  return rec;
}

/** A bridge session with its own spawn log and reply file. */
function bridgeEnv(name, extra = {}) {
  const log = join(SANDBOX, `${name}.log`);
  const reply = join(SANDBOX, `${name}.reply`);
  writeFileSync(reply, "");
  return {
    log,
    reply,
    env: {
      ISKRON_BRIDGE_PATH: FAKE_BRIDGE,
      FB_LOG: log,
      FB_REPLY: reply,
      ISKRON_MCP_READY_WAIT_MS: 15000,
      ...extra,
    },
  };
}

const pidOf = (log) => Number(readFileSync(log, "utf8").trim().split(/\s+/)[1]);
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A bridge script text distinguishable by version and, optionally, a trailing comment. */
// A packaged bridge is a release build unless said otherwise: only such refreshes the home (#6650).
// channel null — копия без метки, как выпуски до 7.2.8.
const bridgeText = (v, note = "", channel = "release") =>
  `#!/usr/bin/env node\nconst VERSION = "${v}"; // x-release-please-version${note}\n` +
  (channel ? `var CHANNEL_MARK = "iskron-build:${channel}";\n` : "");

/**
 * A package sandbox for `refreshHomeBridge()`, own to one test: `extensions/iskron.mjs`
 * (a fresh copy, so its own `import.meta.url` resolves upward into THIS sandbox's
 * `skills/…`, never the real repo) with its own `skills/establish-mcp/scripts/
 * iskron.mjs` ("packaged") and its own `HOME` holding `~/.iskron-bridge/
 * iskron-bridge.mjs` ("home"). Neither bridge file is written here — a test writes
 * only the ones its scenario needs, so "no packaged bridge" / "no home copy" are
 * themselves expressible.
 */
function packageSandbox() {
  const pkg = mkdtempSync(join(tmpdir(), "iskron-pkg-"));
  const extDir = join(pkg, "extensions");
  const pkgBridgeDir = join(pkg, "skills", "establish-mcp", "scripts");
  const home = join(pkg, "home");
  const homeBridgeDir = join(home, ".iskron-bridge");
  for (const d of [extDir, pkgBridgeDir, homeBridgeDir]) mkdirSync(d, { recursive: true });
  const extCopy = join(extDir, "iskron.mjs");
  copyFileSync(SOURCE, extCopy);
  return {
    extCopy,
    packaged: join(pkgBridgeDir, "iskron.mjs"),
    home,
    homeBridgeDir,
    homeBridge: join(homeBridgeDir, "iskron-bridge.mjs"),
  };
}

/**
 * One session_start + session_shutdown against a package sandbox's own extension
 * copy — refreshHomeBridge() runs as the first line of raise(), on session_start.
 * HOME is pointed at the sandbox for the call and put back after, win or throw:
 * a test that left HOME on a scratch dir would make every test after it, not just
 * the next one, silently pass or fail against the wrong home.
 */
async function runRefresh(box, env = {}, opts = {}) {
  const savedHome = process.env.HOME;
  for (const k of ENV_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env)) process.env[k] = String(v);
  process.env.HOME = box.home;
  try {
    const factory = (await import(`${pathToFileURL(box.extCopy).href}?n=${++seq}`)).default;
    const rec = fakePi(opts);
    factory(rec.pi);
    await rec.fire("session_start");
    await rec.fire("session_shutdown");
    return rec;
  } finally {
    process.env.HOME = savedHome;
  }
}

// ═══════════════════════════════════════════════════════════════════════════

// The file's own opening claim: pi calls the factory on paths where no session
// follows, so the factory must be inert. A socket, a child process or a timer
// created here would outlive a call that was never a session.
test("factory alone raises nothing live", async () => {
  const { log, env } = bridgeEnv("inert", {
    ISKRON_CHANNEL_SOCKET: "ws://127.0.0.1:9/channel/ws/t",
  });
  const factory = await loadFactory(env);
  const rec = fakePi();

  const timersBefore = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
  factory(rec.pi);
  const timersAfter = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
  try {
    assert.equal(rec.tools.size, 0);
    assert.equal(rec.messages.length, 0);
    assert.equal(rec.notices.length, 0);
    assert.equal(timersAfter, timersBefore, "таймер заведён до session_start");
    // What it DID do: hang its handlers. Both halves, lifecycle, plus the factory's own report.
    assert.equal(rec.handlers.get("session_start").length, 3);
    assert.equal(rec.handlers.get("session_shutdown").length, 3);
    // The child is the one thing that cannot be read synchronously: spawn returns
    // at once, the log line is written by the other process. Read it after a beat,
    // or an eagerly raised bridge slips past while it is still starting.
    await delay(200);
    assert.equal(existsSync(log), false, "мост спавнится до session_start");
  } finally {
    // A build that DID raise something leaves a child behind; shutdown reaps it,
    // so a red run stays a red run instead of a hang.
    await rec.fire("session_shutdown");
  }
});

// A rollout changed the server's tools under a live bridge, and the bridge says
// notifications/tools/list_changed (#5406): the extension re-reads the list and
// registers the new and changed tools, and a tool the server removed leaves the
// active set (pi.setActiveTools) — registered tools cannot be unregistered.
test("list_changed from the bridge re-registers the tools with the new list", async () => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-ext-lc-"));
  const toolsFile = join(dir, "tools.json");
  const flag = join(dir, "changed");
  const { env } = bridgeEnv("list-changed", { FB_TOOLS_FILE: toolsFile, FB_CHANGED: flag });
  const rec = await session(env);
  try {
    assert.ok(rec.tools.has("iskron_channel"));
    writeFileSync(
      toolsFile,
      JSON.stringify([
        {
          name: "iskron_channel",
          description: "Канал, новое описание.",
          inputSchema: { type: "object", properties: { action: { type: "string" } } },
        },
        { name: "iskron_new", description: "Новый тул.", inputSchema: { type: "object" } },
      ]),
    );
    writeFileSync(flag, "");
    const deadline = Date.now() + 5000;
    while (!rec.tools.has("iskron_new") && Date.now() < deadline) await delay(50);
    assert.ok(rec.tools.has("iskron_new"), "the new tool is registered");
    assert.ok(
      !rec.active.has("iskron_orient"),
      "a tool the server dropped is taken out of the active set",
    );
    assert.ok(rec.active.has("iskron_new") && rec.active.has("iskron_channel"));
    // The server brings the dropped tool back (a rollback): it must be active again.
    writeFileSync(
      toolsFile,
      JSON.stringify([
        {
          name: "iskron_channel",
          description: "Канал, новое описание.",
          inputSchema: { type: "object" },
        },
        { name: "iskron_orient", description: "Ориентир.", inputSchema: { type: "object" } },
      ]),
    );
    writeFileSync(flag, "");
    const back = Date.now() + 5000;
    while (!rec.active.has("iskron_orient") && Date.now() < back) await delay(50);
    assert.ok(rec.active.has("iskron_orient"), "a tool the server returned is active again");
    // Dropped again, then a new session raises a new bridge that lists it: active again.
    writeFileSync(
      toolsFile,
      JSON.stringify([
        {
          name: "iskron_channel",
          description: "Канал, новое описание.",
          inputSchema: { type: "object" },
        },
      ]),
    );
    writeFileSync(flag, "");
    const off = Date.now() + 5000;
    while (rec.active.has("iskron_orient") && Date.now() < off) await delay(50);
    assert.ok(!rec.active.has("iskron_orient"), "dropped once more");
    writeFileSync(
      toolsFile,
      JSON.stringify([
        {
          name: "iskron_channel",
          description: "Канал, новое описание.",
          inputSchema: { type: "object" },
        },
        { name: "iskron_orient", description: "Ориентир.", inputSchema: { type: "object" } },
      ]),
    );
    await rec.fire("session_shutdown");
    await rec.fire("session_start");
    const again = Date.now() + 8000;
    while (!rec.active.has("iskron_orient") && Date.now() < again) await delay(50);
    assert.ok(rec.active.has("iskron_orient"), "returned under a new bridge — active again");
    // And a tool the server dropped between sessions, without list_changed: off at the next bridge.
    writeFileSync(
      toolsFile,
      JSON.stringify([
        {
          name: "iskron_channel",
          description: "Канал, новое описание.",
          inputSchema: { type: "object" },
        },
      ]),
    );
    await rec.fire("session_shutdown");
    await rec.fire("session_start");
    const gone = Date.now() + 8000;
    while (rec.active.has("iskron_orient") && Date.now() < gone) await delay(50);
    assert.ok(
      !rec.active.has("iskron_orient"),
      "dropped between sessions — off under the new bridge",
    );
    assert.equal(rec.tools.get("iskron_channel").description, "Канал, новое описание.");
    assert.match(rec.said(), /сервер сменил тулы/);
  } finally {
    await rec.fire("session_shutdown");
  }
});

// The tools half's whole point: server names go through unchanged, because the
// skills corpus says "позови iskron_orient" and a proxy tool would make every
// such line false. Pagination is on: a client that reads one page and stops
// registers half the surface and nothing complains.
test("bridge raised: every server tool stands in the session under its own name", async () => {
  const { log, env } = bridgeEnv("raise", { FB_PAGINATE: "1" });
  const rec = await session(env);
  try {
    assert.deepEqual([...rec.tools.keys()].sort(), ["iskron_channel", "iskron_orient"]);
    assert.match(rec.said(), /мост поднят \(fake-nks 0\), тулов в сессии: 2/);
    assert.ok(existsSync(log), "мост не спавнился");

    const channel = rec.tools.get("iskron_channel");
    // Schema travels without conversion; only the dialect passport is dropped.
    assert.equal(channel.parameters.$schema, undefined);
    assert.deepEqual(channel.parameters.properties.action.enum, ["connect", "mint", "register"]);
    assert.deepEqual(channel.parameters.required, ["action"]);
    // The prompt line is one sentence of the description, not the whole of it.
    assert.equal(channel.promptSnippet, "Живой канал делателя.");
  } finally {
    await rec.stop();
  }
});

// Поля ответа по запросу (#6637, #6731): расширение их читает (details.structuredContent)
// и объявляет iskron/structured мосту — иначе мост их срезает, как харнесу без ключа.
test("the extension asks the bridge for response fields in its handshake", async () => {
  const caps = join(SANDBOX, "fields.caps");
  const { env } = bridgeEnv("fields", { FB_INIT_CAPS: caps });
  const rec = await session(env);
  try {
    const seen = readFileSync(caps, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(
      seen[0],
      {
        experimental: {
          "iskron/structured": {},
          "compact-counts": { version: 1 },
          stages: { calls: ["branch", "edit", "push", "merge"] },
        },
      },
      JSON.stringify(seen),
    );
  } finally {
    await rec.stop();
  }
});

// The extension is the bridge's handshake client, so clientInfo names the
// extension, not pi: pi's own VERSION rides to the bridge in its environment,
// for attrs.harness_version (#6226).
test("the extension hands pi's own version to the bridge it raises", async () => {
  const envLog = join(SANDBOX, "host-version.env");
  const { env } = bridgeEnv("host-version", { FB_ENV: envLog });
  const rec = await session(env);
  try {
    const seen = readFileSync(envLog, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(seen[0]?.harness_version, PI_VERSION, JSON.stringify(seen));
    assert.equal(seen[0]?.skills_root, null, "no package beside the extension — no set is named");
  } finally {
    await rec.stop();
  }
});

// The harness session named to the bridge (#12751): pi's session_start raises the bridge with
// the session's id in its environment — its subscribe and end carry it.
test("the extension names pi's session to the bridge it raises", async () => {
  const envLog = join(SANDBOX, "harness-session.env");
  const { env } = bridgeEnv("harness-session", { FB_ENV: envLog });
  const factory = await loadFactory(env);
  const rec = fakePi();
  rec.ctx.sessionManager = { getSessionId: () => "pi-ses-1" };
  factory(rec.pi);
  await rec.fire("session_start");
  try {
    const seen = readFileSync(envLog, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(seen[0]?.harness_session, "pi-ses-1", JSON.stringify(seen));
  } finally {
    await rec.fire("session_shutdown");
  }
});

// A guard, not a proof of new behaviour (#12904): the extension has always raised its bridge with
// pi's whole environment, so no earlier build fails this. It pins that the call's pair, which the
// orchestrator puts in pi's environment, is never cleared on the way — as the OpenCode plugin
// clears it for its own sessions. That the pair reaches a live bridge is REALITY.md's row.
test("guard: the extension does not clear the orchestrator's call pair from the bridge it raises", async () => {
  const envLog = join(SANDBOX, "spawned-for.env");
  const pair = JSON.stringify({ invite: 9, room: "725414c2-7078-4dfa-a5b9-140adb3b3422" });
  const { env } = bridgeEnv("spawned-for", { FB_ENV: envLog, ISKRON_SPAWNED_FOR: pair });
  const rec = await session(env);
  try {
    const seen = readFileSync(envLog, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(seen[0]?.spawned_for, pair, JSON.stringify(seen));
  } finally {
    await rec.stop();
  }
});

// The set the bridge names in attrs.skills is the package the extension came
// with (#6226): a bridge from elsewhere (ISKRON_BRIDGE_PATH, the home copy)
// knows it only from the environment.
test("the extension installed as a package hands its skill set's root to the bridge it raises", async () => {
  const pkg = join(SANDBOX, "pkg");
  const scripts = join(pkg, "skills", "establish-mcp", "scripts");
  mkdirSync(join(pkg, "extensions"), { recursive: true });
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, "iskron.mjs"), "");
  const copy = join(pkg, "extensions", "iskron.mjs");
  copyFileSync(SOURCE, copy);
  const envLog = join(SANDBOX, "skills-root.env");
  const { env } = bridgeEnv("skills-root", { FB_ENV: envLog });
  const rec = await session(env, { copy });
  try {
    const seen = readFileSync(envLog, "utf8").trim().split("\n").map(JSON.parse);
    // Реальными путями: на macOS временный каталог /var/… живёт в /private/var/…
    assert.equal(
      realpathSync(seen[0]?.skills_root ?? ""),
      realpathSync(join(pkg, "skills")),
      JSON.stringify(seen),
    );
  } finally {
    await rec.stop();
  }
});

// A launch line with a case (#6078): pi has no child sessions — a helper is a
// separate pi process — so the launching seat comes in the line's tail «от
// <seat>» or, without it, in ISKRON_SATELLITE_OF. On the FIRST prompt the
// extension raises its bridge anew as a satellite, stands beside that seat in
// the named role and joins the case — in the input hook, before the model reads —
// and hands the model the prompt with its word under the launch line.
const STAND_AND_CASE = JSON.stringify([
  { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
  { name: "iskron_case", description: "Дело.", inputSchema: { type: "object" } },
]);
/** The "input" hooks as pi runs them: a transform replaces the text, "continue" leaves it. */
async function prompt(rec, text) {
  for (const fn of rec.handlers.get("input") ?? []) {
    const r = await fn({ type: "input", text, source: "interactive" }, rec.ctx);
    if (r?.action === "transform") text = r.text;
  }
  return text;
}
const toolCalls = (file) =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .filter((c) => c.name !== "iskron/person_said")
    : [];
const starts = (log) => readFileSync(log, "utf8").trim().split("\n");

// The session's spend goes to the bridge at every turn's end while it holds a
// place (graph nks-dev: #6271): the window's fill from getContextUsage, the
// session's spend from the assistant entries' usage, by kind of token, and the
// model (#6401) — nothing without a place.
test("turn_end hands the session's spend to the bridge as iskron/usage once a place is held", async () => {
  const calls = join(SANDBOX, "usage.calls");
  const { env } = bridgeEnv("usage", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await session(env);
  const usage = () => toolCalls(calls).filter((c) => c.name === "iskron/usage");
  rec.ctx.getContextUsage = () => ({ tokens: 42000, contextWindow: 200000, percent: 21 });
  rec.ctx.model = { id: "claude-opus-5-5", provider: "anthropic" };
  rec.ctx.sessionManager = {
    getEntries: () => [
      { type: "message", message: { role: "user" } },
      {
        type: "message",
        message: {
          role: "assistant",
          usage: { input: 900, output: 100, cacheRead: 5000, cacheWrite: 1000 },
        },
      },
      {
        type: "message",
        message: {
          role: "assistant",
          usage: { input: 50, output: 10, cacheRead: 7000, cacheWrite: 0 },
        },
      },
    ],
  };
  try {
    await rec.fire("turn_end", { type: "turn_end" });
    assert.equal(usage().length, 0, "no place, nothing handed over");
    await rec.tools
      .get("iskron_stand")
      .execute("id", { realm: "@nks/nks-dev", karta: "#931" }, undefined, () => {}, {});
    await rec.fire("turn_end", { type: "turn_end" });
    assert.deepEqual(usage().at(-1)?.arguments, {
      tokens: 2060,
      input: 950,
      output: 110,
      cache_read: 12000,
      cache_write: 1000,
      model: "claude-opus-5-5",
      context: 42000,
      window: 200000,
    });
  } finally {
    await rec.stop();
  }
});

// #6401: the model answers name their model — the spend goes split by it as by_model too.
test("turn_end hands the spend split by model as by_model; the former keys unchanged", async () => {
  const calls = join(SANDBOX, "usage-models.calls");
  const { env } = bridgeEnv("usage-models", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await session(env);
  const usage = () => toolCalls(calls).filter((c) => c.name === "iskron/usage");
  rec.ctx.model = { id: "m2", provider: "p" };
  const answer = (model, input, output, cacheRead, cacheWrite) => ({
    type: "message",
    message: { role: "assistant", model, usage: { input, output, cacheRead, cacheWrite } },
  });
  rec.ctx.sessionManager = {
    getEntries: () => [answer("m1", 900, 100, 5000, 1000), answer("m2", 50, 10, 7000, 0)],
  };
  try {
    await rec.tools
      .get("iskron_stand")
      .execute("id", { realm: "@nks/nks-dev", karta: "#931" }, undefined, () => {}, {});
    await rec.fire("turn_end", { type: "turn_end" });
    const args = usage().at(-1)?.arguments;
    assert.equal(args?.tokens, 2060, JSON.stringify(args));
    assert.deepEqual(args?.by_model, {
      m1: { input: 900, output: 100, cache_read: 5000, cache_write: 1000 },
      m2: { input: 50, output: 10, cache_read: 7000, cache_write: 0 },
    });
  } finally {
    await rec.stop();
  }
});

// The turn's word for the seat's pulse (graph nks-dev: #7529) belongs to its session: a new
// session_start raises a new bridge, and the old session's turn_at and read_at do not ride to it.
test("a new session's pulse carries none of the previous session's turn and read clocks", async () => {
  const calls = join(SANDBOX, "pulse-reset.calls");
  const { env } = bridgeEnv("pulse-reset", { FB_CALLS: calls });
  const rec = await session(env);
  const pulses = () => toolCalls(calls).filter((c) => c.name === "iskron/pulse");
  try {
    await rec.fire("agent_start");
    await rec.fire("message_start", {
      message: { role: "custom", customType: "iskron-channel", content: "кадр" },
    });
    await rec.fire("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] });
    for (let i = 0; i < 50 && !pulses().some((p) => p.arguments.turn_at); i++) await delay(40);
    const old = pulses().at(-1).arguments;
    assert.ok(old.turn_at && old.read_at, `the old session's clocks: ${JSON.stringify(old)}`);
    await rec.fire("session_shutdown");
    await rec.fire("session_start");
    const before = pulses().length;
    await rec.fire("agent_start");
    for (let i = 0; i < 50 && pulses().length === before; i++) await delay(40);
    assert.deepEqual(pulses().at(-1)?.arguments, { state: "busy" }, "the new session's own word");
  } finally {
    await rec.stop();
  }
});

// A daemon swapped mid-turn starts with an empty word (thin.ts replays only initialize and
// resume); its "held" brings the session's last word back to it at once, not at the next event.
test("a seat held again mid-turn — a new daemon — gets the turn's last word: busy and its clocks", async () => {
  const calls = join(SANDBOX, "pulse-held.calls");
  const { events, env } = eventsEnv("pulse-held", { FB_CALLS: calls });
  const rec = await session(env);
  const pulses = () => toolCalls(calls).filter((c) => c.name === "iskron/pulse");
  const settle = async (n) => {
    for (let i = 0; i < 50 && pulses().length < n; i++) await delay(40);
  };
  try {
    await rec.fire("agent_start");
    await rec.fire("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] });
    await rec.fire("agent_start");
    await rec.fire("message_start", {
      message: { role: "custom", customType: "iskron-channel", content: "кадр" },
    });
    // Words told while one is in flight fold into one (shared/pulseword.ts): wait for the last.
    const full = (a) => a?.state === "busy" && a.turn_at && a.read_at;
    for (let i = 0; i < 50 && !full(pulses().at(-1)?.arguments); i++) await delay(40);
    const last = pulses().at(-1).arguments;
    assert.ok(full(last), JSON.stringify(last));
    const n = pulses().length;
    push(events, { kind: "held", key: "k", place: { realm: "r5", karta: "931", name: "p" } });
    await settle(n + 1);
    await delay(200);
    assert.equal(pulses().length, n + 1, "the held seat got the word again");
    assert.deepEqual(pulses().at(-1).arguments, last);
  } finally {
    await rec.stop();
  }
});

// The turn's end the bridge refused is told again: with no event after it, the seat is not left
// busy (#7529).
test("an idle the bridge refused reaches it on the retry: the seat is not left busy", async () => {
  const calls = join(SANDBOX, "pulse-refused.calls");
  const refuse = join(SANDBOX, "pulse-refused.refuse");
  const { env } = bridgeEnv("pulse-refused", { FB_CALLS: calls, FB_PULSE_REFUSE: refuse });
  const rec = await session(env);
  const pulses = () => toolCalls(calls).filter((c) => c.name === "iskron/pulse");
  try {
    await rec.fire("agent_start");
    for (let i = 0; i < 50 && !pulses().length; i++) await delay(40);
    assert.deepEqual(pulses().at(-1)?.arguments, { state: "busy" });
    writeFileSync(refuse, "");
    await rec.fire("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] });
    for (let i = 0; i < 50 && existsSync(refuse); i++) await delay(40);
    assert.ok(!existsSync(refuse), "the idle refused");
    assert.equal(pulses().length, 1, "the refused idle is not taken");
    for (let i = 0; i < 125 && pulses().length === 1; i++) await delay(40);
    const last = pulses().at(-1).arguments;
    assert.equal(last.state, "idle", "the idle taken on the retry");
    assert.ok(last.turn_at, "the turn's end comes with it");
  } finally {
    await rec.stop();
  }
});

// act_at (#7529): the last moment the turn showed movement. Event forms follow the installed
// @earendil-works/pi-coding-agent dist/core/extensions/types.d.ts (0.85.1): tool_execution_*
// carry toolCallId and toolName, message_update and message_end the message.
const ASSISTANT = { role: "assistant", content: [{ type: "text", text: "сл" }] };
const PI_ACTS = [
  ["tool_execution_start", { toolCallId: "t-1", toolName: "bash", args: {} }],
  ["tool_execution_update", { toolCallId: "t-1", toolName: "bash", args: {}, partialResult: {} }],
  ["tool_execution_end", { toolCallId: "t-1", toolName: "bash", result: {}, isError: false }],
  ["message_update", { message: ASSISTANT, assistantMessageEvent: { type: "text_delta" } }],
  ["message_end", { message: ASSISTANT }],
];

test("pi: act_at moves with tool execution and the assistant's output, not with the turn's state or a channel message", async () => {
  const calls = join(SANDBOX, "pulse-act.calls");
  const { env } = bridgeEnv("pulse-act", { FB_CALLS: calls });
  const rec = await session(env);
  const pulses = () => toolCalls(calls).filter((c) => c.name === "iskron/pulse");
  const lastWord = () => pulses().at(-1)?.arguments ?? {};
  try {
    await rec.fire("agent_start");
    const channel = { role: "custom", customType: "iskron-channel", content: "кадр" };
    await rec.fire("message_start", { message: channel });
    await rec.fire("message_update", { message: channel });
    await rec.fire("message_end", { message: channel });
    for (let i = 0; i < 50 && !lastWord().read_at; i++) await delay(40);
    assert.ok(lastWord().read_at, JSON.stringify(lastWord()));
    assert.ok(
      pulses().every((p) => !("act_at" in p.arguments)),
      `no act_at from state and channel: ${JSON.stringify(pulses())}`,
    );
    let last = "";
    for (const [type, ev] of PI_ACTS) {
      await delay(3);
      await rec.fire(type, { type, ...ev });
      for (let i = 0; i < 50 && (lastWord().act_at ?? "") <= last; i++) await delay(40);
      assert.ok(
        (lastWord().act_at ?? "") > last,
        `${type} moves act_at: ${JSON.stringify(lastWord())}`,
      );
      last = lastWord().act_at;
    }
  } finally {
    await rec.stop();
  }
});

test("pi: one pulse request in flight — the output behind it folds into one last word with the turn's end; a new session gets none of it", async () => {
  const calls = join(SANDBOX, "pulse-fold.calls");
  const hold = join(SANDBOX, "pulse-fold.hold");
  const { env } = bridgeEnv("pulse-fold", { FB_CALLS: calls, FB_PULSE_HOLD: hold });
  const rec = await session(env);
  const pulses = () => toolCalls(calls).filter((c) => c.name === "iskron/pulse");
  const settle = async (n) => {
    for (let i = 0; i < 50 && pulses().length < n; i++) await delay(40);
  };
  try {
    writeFileSync(hold, "");
    await rec.fire("agent_start");
    await settle(1);
    assert.equal(pulses().length, 1, "the busy word in flight");
    for (let i = 0; i < 20; i++)
      await rec.fire("message_update", { message: ASSISTANT, assistantMessageEvent: {} });
    await rec.fire("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] });
    await delay(300);
    assert.equal(pulses().length, 1, "nothing more goes while one is in flight");
    rmSync(hold, { force: true });
    await settle(2);
    await delay(300);
    assert.equal(pulses().length, 2, `one last word: ${JSON.stringify(pulses())}`);
    const last = pulses().at(-1).arguments;
    assert.equal(last.state, "interrupted", "the turn's end is not lost behind the output");
    assert.ok(last.turn_at && last.act_at, JSON.stringify(last));

    writeFileSync(hold, "");
    await rec.fire("agent_start");
    await rec.fire("message_update", { message: ASSISTANT, assistantMessageEvent: {} });
    await settle(3); // in flight with nothing behind it: refused by the shutdown, it would retry
    const mark = pulses().length;
    await rec.fire("session_shutdown");
    await rec.fire("session_start");
    rmSync(hold, { force: true });
    await delay(2_600); // past the refused word's retry (shared/pulseword.ts RETRY_MS)
    const after = pulses().length;
    assert.equal(after, mark, `the old session's word goes nowhere: ${JSON.stringify(pulses())}`);
    await rec.fire("agent_start");
    await settle(after + 1);
    assert.deepEqual(pulses().at(-1)?.arguments, { state: "busy" }, "the new session's own word");
  } finally {
    rmSync(hold, { force: true });
    await rec.stop();
  }
});

test("a first prompt «start … дело №N от <seat>» stands as that seat's satellite and joins the case before the model reads", async () => {
  const calls = join(SANDBOX, "launch-tail.calls");
  const { log, env } = bridgeEnv("launch-tail", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await session(env);
  try {
    const read = await prompt(
      rec,
      "start @nks/nks-dev #48 дело №77 от @me:host.repo\nБриф: почини.",
    );
    assert.deepEqual(
      toolCalls(calls).map((c) => [c.name, c.arguments]),
      [
        ["iskron_stand", { realm: "@nks/nks-dev", karta: "#48", satellite_of: "@me:host.repo" }],
        ["iskron_case", { action: "join", realm: "@nks/nks-dev", room: "#77" }],
      ],
    );
    // Строка запуска — служебный ход расширения, не работа агента (хартбит места, #6510).
    assert.ok(
      toolCalls(calls).every((c) => String(c.id).startsWith("iskron-service-")),
      `launch calls are marked as service moves: ${JSON.stringify(toolCalls(calls).map((c) => c.id))}`,
    );
    const s = starts(log);
    assert.equal(s.length, 2, s.join("\n"));
    assert.match(s[1], /--satellite/, "the bridge is raised anew as a satellite");
    assert.equal(
      read,
      "start @nks/nks-dev #48 дело №77 от @me:host.repo\n" +
        "Искрон: встал @me:host.repo.sub-1, вошёл в дело №77: перескажи бриф через say с to запустившему и in_reply_to на поручение; адрес неизвестен — прочти участников. Ход и исход — line своего ключа, без дубля say.\n" +
        "Бриф: почини.",
    );
  } finally {
    await rec.stop();
  }
});

// №680 (#7591): the satellite's seat names the model pi runs on — the harness's, not the agent's
// word — on the launch line and on the agent's own satellite stand; a busy line alone stays one.
test("a satellite's stand carries pi's model; a busy line alone does not", async () => {
  const calls = join(SANDBOX, "launch-model.calls");
  const { env } = bridgeEnv("launch-model", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await session(env);
  rec.ctx.model = { id: "gpt-6.1-sol", provider: "openai" };
  try {
    await prompt(rec, "start @nks/nks-dev #48 дело №77 от @me:host.repo");
    const stand = rec.tools.get("iskron_stand");
    const own = { realm: "@nks/nks-dev", satellite_of: "@me:host.repo", model: "agent-says" };
    await stand.execute("id", own, undefined, () => {}, rec.ctx);
    const busy = { realm: "@nks/nks-dev", satellite_of: "@me:host.repo", status: "чиню" };
    await stand.execute("id", busy, undefined, () => {}, rec.ctx);
    assert.deepEqual(
      toolCalls(calls)
        .filter((c) => c.name === "iskron_stand")
        .map((c) => c.arguments.model),
      ["gpt-6.1-sol", "gpt-6.1-sol", undefined],
    );
  } finally {
    await rec.stop();
  }
});

// №680 review: a busy line is one only while the bridge holds a seat — the first stand with a
// status takes the seat and names the model; and the agent's model never stands in for pi's.
test("a satellite's first stand with a status takes the seat with pi's model, as does a status in another graph, but not one in a graph it holds a seat beside in; without pi's model there is none, not the agent's", async () => {
  const sol = "gpt-6.1-sol";
  for (const [label, model, said, want] of [
    ["first-busy", { id: sol, provider: "openai" }, {}, [sol, undefined, sol, undefined]],
    ["no-model", undefined, { model: "agent-says" }, [undefined, undefined, undefined, undefined]],
  ]) {
    const calls = join(SANDBOX, `sat-${label}.calls`);
    const { env } = bridgeEnv(`sat-${label}`, {
      FB_TOOLS: STAND_AND_CASE,
      FB_CALLS: calls,
      FB_STAND_HELD: "host.repo.opus-5",
    });
    const rec = await session(env);
    rec.ctx.model = model;
    try {
      const stand = rec.tools.get("iskron_stand");
      const args = { realm: "@nks/nks-dev", karta: 931, satellite_of: "@me:host.repo" };
      const first = { ...args, status: "чиню", ...said };
      await stand.execute("id", first, undefined, () => {}, rec.ctx);
      await stand.execute("id", { ...args, status: "дальше" }, undefined, () => {}, rec.ctx);
      // The seat is held in @nks/nks-dev only: in another graph the bridge takes one.
      const other = { ...args, realm: "@nks/drugoy", status: "там" };
      await stand.execute("id", other, undefined, () => {}, rec.ctx);
      // Now a seat beside the one in @nks/nks-dev: a status there again is the busy line alone.
      const again = { realm: "@nks/drugoy", satellite_of: "@me:host.repo", status: "там же" };
      await stand.execute("id", again, undefined, () => {}, rec.ctx);
      assert.deepEqual(
        toolCalls(calls)
          .filter((c) => c.name === "iskron_stand")
          .map((c) => c.arguments.model),
        want,
        label,
      );
    } finally {
      await rec.stop();
    }
  }
});

test("without the tail the seat comes from ISKRON_SATELLITE_OF; only the first prompt launches, and a prompt without the line is left as it was", async () => {
  const calls = join(SANDBOX, "launch-env.calls");
  const { env } = bridgeEnv("launch-env", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
    ISKRON_SATELLITE_OF: "@me:lead",
  });
  const rec = await session(env);
  try {
    assert.match(
      await prompt(rec, "start r5 #48 case #77"),
      /встал @me:lead\.sub-1, вошёл в дело №77/,
    );
    assert.equal(
      await prompt(rec, "start r5 #48 #78"),
      "start r5 #48 #78",
      "only the first prompt",
    );
    assert.deepEqual(
      toolCalls(calls).map((c) => c.arguments.satellite_of ?? c.arguments.room),
      ["@me:lead", "#77"],
    );
  } finally {
    await rec.stop();
  }
  const plain = await session(bridgeEnv("launch-none", { FB_TOOLS: STAND_AND_CASE }).env);
  try {
    assert.equal(await prompt(plain, "Сделай обзор."), "Сделай обзор.");
  } finally {
    await plain.stop();
  }
});

test("with no launching seat at all the session stands its own place; a refused join comes back as words and the place stays", async () => {
  const calls = join(SANDBOX, "launch-own.calls");
  const b = bridgeEnv("launch-own", {
    FB_TOOLS: STAND_AND_CASE,
    FB_CALLS: calls,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  writeFileSync(`${b.reply}.iskron_case`, "__ERROR__дело #77 не найдено");
  const rec = await session(b.env);
  try {
    const read = await prompt(rec, "start r5 #48 #77");
    assert.equal(
      read,
      "start r5 #48 #77\nИскрон: встал host.repo.opus-5; в дело №77 не вошёл — дело #77 не найдено. Место остаётся.",
    );
    assert.deepEqual(
      toolCalls(calls).map((c) => [c.name, c.arguments.satellite_of]),
      [
        ["iskron_stand", undefined],
        ["iskron_case", undefined],
      ],
    );
    assert.equal(starts(b.log).length, 1, "no satellite bridge without a seat");
    assert.ok(alive(pidOf(b.log)), "the place's bridge stays up");
  } finally {
    await rec.stop();
  }
});

// The hair that ties the two halves. `connect` binds the CALLING session, so the
// socket address must never leave it — the tools half reads it out of the answer
// it is already proxying and hands it to the channel half. Everything about that
// pickup is here: what counts as an address, what does not, and which tool is
// watched at all.
/** A bridge session whose fake bridge also emits standing events from a file. */
function eventsEnv(name, extra = {}) {
  const base = bridgeEnv(name, extra);
  const events = join(SANDBOX, `${name}.events`);
  writeFileSync(events, "");
  return { ...base, events, env: { ...base.env, FB_EVENTS: events } };
}
const push = (file, ev) => appendFileSync(file, JSON.stringify(ev) + "\n");
const frame = (obj) => ({ kind: "frame", raw: JSON.stringify(obj), frame: obj });

// What the channel half is for: a frame from a neighbour enters the running turn
// and lifts an idle agent. Service frames must not — hello only proves the socket
// is held, and an agent woken by every heartbeat is worse than no channel. The
// socket itself is the bridge's; here only its notifications arrive.
test("service frames raise no turn, a work frame does", async () => {
  const { events, env } = eventsEnv("frames");
  const rec = await session(env);
  try {
    push(events, frame({ type: "hello", pending: 0 }));
    await delay(250);
    assert.equal(rec.messages.length, 0, "hello поднял ход");
    assert.deepEqual(rec.statuses.at(-1), { key: "iskron", text: "Искрон: канал слушает" });

    push(events, frame({ type: "status", text: "сосед занят" }));
    await delay(250);
    assert.equal(rec.messages.length, 0, "status поднял ход");

    push(events, frame({ body: "посмотри ветку", provenance: { from_standing: "svatantra" } }));
    await delay(250);
    assert.equal(rec.messages.length, 1, "рабочий кадр не поднял ход");
    const { msg, opts } = rec.messages[0];
    assert.equal(opts.triggerTurn, true);
    assert.equal(opts.deliverAs, "steer");
    assert.equal(msg.customType, "iskron-channel");
    // Who speaks is read off provenance, never off the body; the frame is short (#6081).
    assert.match(
      msg.content,
      /^svatantra\nпосмотри ветку\nкарточек к тебе без ответа: неизвестно$/,
    );
    assert.equal(msg.marked, true, "the frame carries the delivery's mark (#6815 item 3)");

    push(events, { kind: "frame", raw: "не JSON вовсе", frame: null });
    await delay(250);
    assert.equal(rec.messages.length, 2, "неразобранный кадр потерян");
    assert.match(rec.messages[1].msg.content, /не JSON вовсе/);
  } finally {
    await rec.stop();
  }
});

test("pi hello carries server card context without raising a turn or accumulating repeats", async () => {
  const { events, env } = eventsEnv("cards-hello");
  const rec = await session(env);
  try {
    const hello = { type: "hello", my_open_cards: { count: 2, oldest_at: "2026-11-10T12:00:00Z" } };
    push(events, frame(hello));
    push(events, frame(hello));
    await delay(250);
    assert.equal(rec.messages.length, 0);
    const replies = [];
    for (const fn of rec.handlers.get("before_agent_start") ?? []) {
      const r = await fn({});
      if (r?.message) replies.push(r.message);
    }
    const text = replies.map((m) => m.content).join("\n");
    assert.match(text, /карточек к тебе без ответа: 2.*2026-11-10T12:00:00Z/);
    assert.equal(text.split("карточек к тебе без ответа").length - 1, 1);
  } finally {
    await rec.stop();
  }
});

for (const kind of ["card_unanswered", "line_due"])
  test(`pi clock notice ${kind} is sanitized in text and details from an older bridge`, async () => {
    const { events, env } = eventsEnv(`clock-invalid-${kind}`);
    const rec = await session(env);
    try {
      const f = clockNotice(kind, {
        entry_id: { secret: "SECRET-CLOCK" },
        key: { secret: "SECRET-CLOCK" },
        due_at: "SECRET-CLOCK",
        last_act_at: "SECRET-CLOCK",
        extra: "SECRET-CLOCK",
      });
      f.body = { secret: "SECRET-CLOCK" };
      push(events, frame(f));
      await delay(250);
      assert.equal(rec.messages.length, 1);
      assert.match(rec.messages[0].msg.content, /4330/);
      assert.doesNotMatch(JSON.stringify(rec.messages), /SECRET-CLOCK|\[object Object\]/);
    } finally {
      await rec.stop();
    }
  });

test("pi card envelope is sanitized in message details even with an older bridge", async () => {
  const { events, env } = eventsEnv("cards-invalid");
  const rec = await session(env);
  try {
    push(
      events,
      frame({
        type: "message",
        id: "cards-invalid",
        body: "cards-safe-body",
        my_open_cards: { count: "SECRET-CARD", oldest_at: "SECRET-CARD" },
      }),
    );
    await delay(250);
    assert.equal(rec.messages.length, 1);
    assert.match(rec.messages[0].msg.content, /неизвестно \(неверное my_open_cards\)/);
    assert.doesNotMatch(JSON.stringify(rec.messages), /SECRET-CARD/);
  } finally {
    await rec.stop();
  }
});

// Case #1046: the life check (provenance.wake="life_check", api 0.130.0, not observed on the
// wire) is a frame of the platform like any other in pi — the same step: it raises an idle
// agent and enters a running turn; under the platform's text — the way to answer.
test("a life check in pi: the platform's text and the way to answer, raising an idle agent", async () => {
  const { events, env } = eventsEnv("life");
  const rec = await session(env);
  try {
    push(
      events,
      frame({
        type: "message",
        id: "life-1",
        origin: "platform",
        provenance: { via: "platform", auth: "none", wake: "life_check", force: true },
        content_type: "text/plain",
        body: "8 ч нет твоего действия. Если не обновишь статус, будешь погашен.",
      }),
    );
    await delay(250);
    assert.equal(rec.messages.length, 1, "the life check did not enter the turn");
    const { msg, opts } = rec.messages[0];
    assert.equal(opts.triggerTurn, true, "an idle agent is not raised");
    assert.equal(opts.deliverAs, "steer");
    assert.ok(msg.marked, "the frame carries the delivery's mark");
    assert.match(
      msg.content,
      /8 ч нет твоего действия\. Если не обновишь статус, будешь погашен\./,
    );
    assert.ok(
      msg.content.endsWith(
        "\nОтветь действием: обнови занятость — iskron_stand(realm, status=<чем занят>) — или скажи в деле.\nкарточек к тебе без ответа: неизвестно",
      ),
      msg.content,
    );
  } finally {
    await rec.stop();
  }
});

// #6569: the attention tact comes an hour apart, each its own id, and a turn busy for
// hours let every one of them into pi's steer queue — they came one after another.
// While the turn is busy a tact waits and the next replaces it; the end of the turn
// brings one, the last. An idle agent gets it at once; other bursts are not held.
test("attention tacts while the turn is busy: none enters it, its end brings one — the last", async () => {
  const { events, env } = eventsEnv("tact");
  const rec = await session(env);
  const tact = (n) => {
    const f = {
      type: "message",
      id: `tact-${n}`,
      origin: "platform",
      provenance: { via: "platform", wake: "look_up" },
      body: `Час на «вахта ${n}» — подними голову`,
    };
    return { kind: "backlog", frames: [f], marks: [f.id], text: `Побудка: кадров 1\n\n${f.body}` };
  };
  try {
    rec.busy(true);
    for (const n of [1, 2, 3]) push(events, tact(n));
    await delay(300);
    assert.equal(rec.messages.length, 0, "a tact entered a busy turn");
    await rec.fire("agent_end");
    assert.equal(rec.messages.length, 1, "the end of the turn brings one tact");
    assert.match(rec.messages[0].msg.content, /вахта 3/);
    assert.equal(rec.messages[0].opts.triggerTurn, true);
    await rec.fire("agent_end");
    assert.equal(rec.messages.length, 1, "the tact was brought once");

    rec.busy(false);
    push(events, tact(4));
    await delay(250);
    assert.equal(rec.messages.length, 2, "an idle agent gets the tact at once");
    assert.match(rec.messages[1].msg.content, /вахта 4/);

    rec.busy(true);
    push(events, { kind: "backlog", frames: [{ id: "w1" }], text: "Побудка: кадров 1\n\nслово" });
    await delay(250);
    assert.equal(rec.messages.length, 3, "a burst that is not a tact is not held");

    // A tact that came while agent_end handlers still ran waits no next end: the turn is free.
    push(events, tact(5));
    await delay(250);
    assert.equal(rec.messages.length, 3, "the tact waits the busy turn");
    rec.busy(false);
    await delay(1300);
    assert.equal(rec.messages.length, 4, "a turn freed without agent_end still gets the tact");
    assert.match(rec.messages[3].msg.content, /вахта 5/);
  } finally {
    await rec.stop();
  }
});

// A dead token cannot be reconnected through, and the bridge has already
// stopped trying; the extension has nowhere to exit to, so "loud" means the
// doer sees it in the turn.
test("a dead-token event complains loudly and names connect; mint is offered on no code", async () => {
  for (const code of [4000, 4002]) {
    const { events, env } = eventsEnv(`dead${code}`);
    const rec = await session(env);
    try {
      push(events, { kind: "dead", code, text: `ДЕЛАТЕЛЬ: закрытие ${code} — токен мёртв` });
      await delay(250);
      assert.equal(rec.messages.length, 1, `код ${code} прошёл молча`);
      assert.equal(rec.messages[0].msg.details.fatal, true);
      assert.equal(rec.messages[0].opts.triggerTurn, true);
      assert.equal(rec.notices.at(-1).level, "error");
      // 4002 — the seat went out after idling, returned by iskron_stand; any other — a dead token.
      if (code === 4002) {
        assert.match(rec.notices.at(-1).text, /4002 — место погасло по простою/);
        assert.match(rec.notices.at(-1).text, /iskron_stand тем же именем/);
      } else {
        assert.match(rec.notices.at(-1).text, new RegExp(`закрыт кодом ${code}, токен мёртв`));
        // connect opens what is not there too; mint answers 409 once the channel
        // is back (the iskron_channel surface, graph nks-dev: #5189) — so never mint.
        assert.match(rec.notices.at(-1).text, /action="connect"/);
      }
      assert.doesNotMatch(rec.notices.at(-1).text, /mint/, `код ${code} предлагает mint`);
    } finally {
      await rec.stop();
    }
  }
});

// #7440: the owner took the seat off (4001, kind "stopped") — the running turn is aborted,
// the stop word goes as a notice and into the history without raising a turn.
for (const busy of [true, false])
  test(`the owner's stop of a ${busy ? "busy" : "waiting"} pi session aborts the turn and raises none`, async () => {
    const { events, env } = eventsEnv(`stopped-${busy}`);
    const rec = await session(env);
    try {
      rec.busy(busy);
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      push(events, { kind: "stopped", code: 4001, text });
      await delay(250);
      assert.equal(rec.aborts.length, busy ? 1 : 0, "only a running turn is aborted");
      assert.equal(rec.notices.at(-1).level, "error");
      assert.match(
        rec.notices.at(-1).text,
        /Искрон: место proba снято \(человеком\) — ты остановлен/,
      );
      assert.equal(rec.messages.length, 1, "the stop word is in the history");
      assert.equal(rec.messages[0].opts.triggerTurn, false, "the stop raises no turn");
      assert.doesNotMatch(rec.messages[0].msg.content, /connect/);
      // Nothing of the channel raises a turn afterwards — until an explicit stand (held).
      rec.busy(false);
      push(events, { kind: "frame", frame: { type: "message", id: "late-1", body: "после" } });
      push(events, { kind: "backlog", frames: [{ id: "b1" }], marks: ["b1"], text: "Побудка" });
      push(events, { kind: "stale", frames: [{ id: "s1" }], text: "Лежалых кадров: 1" });
      push(events, { kind: "evicted", code: 4000, text: "отняли" });
      await delay(250);
      assert.equal(rec.messages.length, 1, `no word after the stop: ${rec.messages.length}`);
      push(events, { kind: "held", key: "k" });
      push(events, { kind: "frame", frame: { type: "message", id: "again", body: "снова" } });
      await delay(250);
      assert.equal(rec.messages.length, 2, "delivery after an explicit stand");
      assert.equal(rec.messages[1].opts.triggerTurn, true);
    } finally {
      await rec.stop();
    }
  });

// A burst of stale frames is one message into the turn, bodies included.
// The dictionary of room kinds (#5851): event_kind decides the way into the
// turn; stack counts only on said. A busy agent gets closing now, progress later.
// #6574: only what is addressed to the seat enters as text; the rest of the
// case comes later as one count, whatever its stack.
test("room kinds: closing and records to me go by their way; the rest of the case is one count for the next turn", async () => {
  const { events, env } = eventsEnv("room-kinds");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    const mine = [
      [closing(), "steer"],
      [roomFrame("invite", { entry_id: 64, key: `invite:${ME_ID}` }), "steer"],
      [roomFrame("invite", { entry_id: 65, key: "invite:@tester:proba" }), "steer"],
      [roleInvite(68), "steer"],
      [withdraw(71), "followUp"],
    ];
    const rest = [
      progress(),
      unknownKind(),
      said("interrupt", 62),
      said("defer", 63),
      roomFrame("invite", { entry_id: 67, key: "invite:@other:x" }),
      roomFrame("opened", { entry_id: 66 }),
      roleInvite(69, MY_KARTA + 1),
    ];
    for (const f of [...mine.map(([f]) => f), ...rest]) push(events, frame(f));
    await delay(1000);
    assert.equal(rec.messages.length, mine.length + 1, JSON.stringify(rec.messages));
    mine.forEach(([f, way], i) =>
      assert.equal(
        rec.messages[i].opts.deliverAs,
        way,
        `${f.event_kind} ${f.line.key} (stack ${f.stack ?? "—"}) must go ${way}`,
      ),
    );
    const text = rec.messages[0].msg.content;
    assert.match(text, /предлагает закрыть дело до 2026-09-23T10:05:00Z; свидетельства: 41/);
    assert.match(text, /ты можешь возразить — iskron_case\(action="object", in_reply_to=50\)/);
    const count = rec.messages.at(-1);
    assert.equal(count.opts.deliverAs, "nextTurn");
    assert.equal(count.opts.triggerTurn, false, "the count does not wake");
    assert.match(count.msg.content, /^№7 \(realm="nks-dev"\) «Стенд»: записей 7, тебе 0/);
    assert.ok(!count.msg.content.includes("слово со стопкой"), count.msg.content);
    assert.ok(!count.msg.content.includes("пробы зелёные"), count.msg.content);
  } finally {
    await rec.stop();
  }
});

// A question in the case (Э1 contract, graph nks-dev #6866/#6867; the bridge's
// share — #6868): the answer to my question and the platform's call of my role
// wake now (#6655); a question to my role and an ack to me come in words with
// the next turn; the same kinds for others are a count of the case.
test("question kinds: the answer to my seat and a call of my role wake; a question and an ack to me follow up; others are a count", async () => {
  const { events, env } = eventsEnv("question-kinds");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    const mine = [
      [ask(90), "followUp"],
      [answer(91, 90), "steer"],
      [ack(92, 91, ME), "followUp"],
      [roleCall(93, "ownerless"), "steer"],
      [roleCall(94, "answer_waiting"), "steer"],
    ];
    const echo = ask(99);
    echo.line.author = { kind: "standing", standing: ME, name: "proba" };
    // The memory of a question to me is the reader seat's and of its numbering (#6576):
    // the same number withdrawn for another seat of the process, or in another count, is not mine.
    const otherSeat = askWithdrawn(100, 90);
    Object.assign(otherSeat, { to_standing: "@tester:other", to_standing_id: "id-other" });
    const otherCount = { ...askWithdrawn(101, 90), numbering: "case" };
    // The echo of my own answer to the question asked of me goes to the asker, not to me.
    const myAnswer = answer(102, 90, BORIS);
    myAnswer.line.author = { kind: "standing", standing: ME, name: "proba" };
    myAnswer.provenance = { from_standing: ME, from_karta_seq: MY_KARTA, auth: "pat", via: "room" };
    const rest = [
      ask(95, MY_KARTA + 1, {}, OTHER_KEY),
      answer(96, 95, BORIS),
      ack(97, 96),
      askWithdrawn(98, 95),
      echo, // my own question to my own role is not a question to me
      otherSeat,
      otherCount,
      myAnswer,
      // After «accepted» the key's question is out: a new question on it is fresh, not a re-ask.
      reask(103, MY_KARTA + 1, 91),
      ask(104, MY_KARTA + 1),
    ];
    for (const f of [...mine.map(([f]) => f), ...rest]) push(events, frame(f));
    await delay(1000);
    assert.equal(rec.messages.length, mine.length + 1, JSON.stringify(rec.messages));
    mine.forEach(([f, way], i) =>
      assert.equal(
        rec.messages[i].opts.deliverAs,
        way,
        `${f.event_kind} [${f.entry_id}] must go ${way}`,
      ),
    );
    const [q, a, k, gone, waiting] = rec.messages.map((m) => m.msg.content);
    assert.match(
      q,
      /спрашивает роль 🚚 Поставщик плитки \(место @tester:proba\) \[выкат: сегодня\?\]: «Выкатывать сегодня\?»; ответ: да или нет \(yes \| no\); рекомендация: yes — гейт зелёный/,
    );
    assert.match(a, /@dmitry:phone \(человек\) отвечает на \[90\]: yes; «после обеда»/);
    assert.match(k, /ответ \[91\] принят: «выкатываю после обеда»/);
    assert.match(
      gone,
      /платформа зовёт роль 🚚 Поставщик плитки в дело: место @aleksei:gone погасло/,
    );
    assert.match(waiting, /ответ ждёт приёма, спросившее место @aleksei:gone ушло/);
    const count = rec.messages.at(-1);
    assert.equal(count.opts.deliverAs, "nextTurn");
    assert.match(count.msg.content, /^№7 \(realm="nks-dev"\) «Стенд»: записей 10, тебе 0/);
  } finally {
    await rec.stop();
  }
});

// One open question per key (#6867): a re-ask of me puts my earlier one out, so
// after its withdrawal a fresh question to another role on the key is not mine.
test("question kinds: a re-ask of me replaces my question on its key; after its withdrawal a fresh question to another is a count", async () => {
  const { events, env } = eventsEnv("question-reask");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    for (const f of [ask(90), ask(92), askWithdrawn(93, 92), ask(94, MY_KARTA + 1)])
      push(events, frame(f));
    await delay(1000);
    const words = rec.messages.map((m) => m.msg.content);
    assert.equal(words.length, 4, JSON.stringify(words));
    assert.match(words[2], /вопрос \[92\] снят/);
    assert.match(
      words[3],
      /^№7 \(realm="nks-dev"\) «Стенд»: записей 1, тебе 0/,
      "the fresh question is a count",
    );
  } finally {
    await rec.stop();
  }
});

// An addressed word not to me (#6081): a fact without its body and without a
// wake (nextTurn); #6574: the words not to the seat come as one count of the case.
/** Дело проб в начале строки — номер и зачин (#6081). */
const CASE7 = '№7 (realm="nks-dev") «Стенд»';
const CASE7_RE = '№7 \\(realm="nks-dev"\\) «Стенд»';
/** Строка счёта дела проб без адресованных месту (#6574). */
const countOf = (n, since) =>
  `${CASE7}: записей ${n}, тебе 0; ` +
  `целиком — iskron_case(realm="nks-dev", action="history", room="7", since="${since}").`;

async function asideMessages(name, frames, n) {
  const { events, env } = eventsEnv(name);
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    for (const f of frames) push(events, frame(f));
    const until = Date.now() + 5000;
    while (rec.messages.length < n && Date.now() < until) await delay(50);
    await delay(700);
    return rec.messages.map((m) => ({ text: m.msg.content, ...m.opts }));
  } finally {
    await rec.stop();
  }
}

// #11439 review: pi with the real bridge — a seat beside in a second graph is heard by the
// extension itself: the stand answer names no watchdog line to follow, and its frame enters a turn.
test("real bridge pi: only interactive input marks the seat", async () => {
  const fake = await startFakeNks({ pat: "nks_pat_person" });
  await fake.control({ richTools: true });
  const auth = mkdtempSync(join(SANDBOX, "person-"));
  const rec = await session({
    ISKRON_BRIDGE_PATH: BUILT_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_person",
    ISKRON_BRIDGE_AUTH_DIR: auth,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
  });
  try {
    await rec.tools
      .get("iskron_stand")
      .execute(
        "id",
        { realm: "nks-dev", karta: 931, name: "person-pi" },
        undefined,
        () => {},
        rec.ctx,
      );
    const marked = () => fake.state.calls.filter((c) => c.arguments?.person_said_at);
    await rec.fire("input", { text: "injected", source: "extension" });
    await rec.fire("input", { text: "rpc", source: "rpc" });
    await delay(150);
    assert.equal(marked().length, 0);
    await rec.fire("input", { text: "human", source: "interactive" });
    for (let i = 0; i < 50 && !marked().length; i++) await delay(100);
    assert.ok(marked().length, "interactive input reaches the seat registration");
    assert.equal(marked().at(-1).arguments.person_tracked, true);
  } finally {
    await rec.stop();
    await fake.stop();
  }
});

test("real bridge pi: a seat beside in a second graph — the extension hears it itself, its frame arrives", async () => {
  const fake = await startFakeNks({ pat: "nks_pat_beside" });
  await fake.control({ richTools: true });
  const auth = mkdtempSync(join(SANDBOX, "beside-"));
  const rec = await session({
    ISKRON_BRIDGE_PATH: BUILT_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_beside",
    ISKRON_BRIDGE_AUTH_DIR: auth,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
  });
  try {
    const stand = (args) =>
      rec.tools.get("iskron_stand").execute("id", args, undefined, () => {}, rec.ctx);
    await stand({ realm: "@nks/nks-dev", karta: 931, name: "proba" });
    const b = await stand({ realm: "@nks/drugoy", karta: 48, name: "proba-b" });
    const text = b.content.map((c) => c.text ?? "").join("\n");
    assert.match(text, /встаёт рядом на канале/, text);
    assert.doesNotMatch(text, /по строке «Слушать» выше/, `no such line for pi:\n${text}`);
    assert.match(text, /расширение pi принимает само/, text);
    const id = [...fake.state.channels.values()]
      .map((c) => c.places.get("@nks/drugoy"))
      .find(Boolean)?.standing_id;
    const frame = {
      type: "message",
      id: "beside-pi-1",
      to_standing_id: id,
      to_standing: "@tester:proba-b",
      realm: "@nks/drugoy",
      karta_seq: 48,
      body: "слово месту рядом",
    };
    await fake.control({ ws_send: JSON.stringify(frame) });
    for (let i = 0; i < 40 && !JSON.stringify(rec.messages).includes("слово месту рядом"); i++)
      await new Promise((r) => setTimeout(r, 100));
    assert.ok(
      JSON.stringify(rec.messages).includes("слово месту рядом"),
      "the beside seat's frame entered pi",
    );
  } finally {
    await rec.stop();
    await fake.stop();
  }
});

// Contract #7334 → #7333: a role's graph inbox must not cut the current turn.
for (const mode of ["deliver", "stop", "write-error", "restart"]) {
  test(`notified receipt: real bridge pi actual context message ${mode}`, () =>
    notifiedContext(mode));
}
async function notifiedContext(mode) {
  const fake = await startFakeNks({ pat: "nks_pat_receipt" });
  await fake.control({ richTools: true });
  const auth = mkdtempSync(join(SANDBOX, "receipt-"));
  const env = {
    ISKRON_BRIDGE_PATH: BUILT_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_receipt",
    ISKRON_BRIDGE_AUTH_DIR: auth,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
  };
  let rec = await session(env);
  try {
    await rec.tools
      .get("iskron_stand")
      .execute("id", { realm: "nks-dev", karta: 931, name: "proba" }, undefined, () => {}, rec.ctx);
    const old = graphPosed("receipt-old", 9);
    const latest = graphPosed("receipt-latest", 10);
    Object.assign(latest.body, { vimarsha_version: 2, vimarsha_name: "ACTUAL_CONTEXT_LATEST" });
    for (const f of [old, latest]) await fake.control({ ws_send: JSON.stringify(f) });
    const folder = join(auth, "standings");
    await new Promise((r) => setTimeout(r, 400));
    const marks = () =>
      readdirSync(folder)
        .filter((f) => f.endsWith(".seen"))
        .flatMap((f) => readFileSync(join(folder, f), "utf8").split("\n"));
    assert.ok(!marks().includes("ev:10"), "notification is not actual context");
    assert.ok(!marks().includes("ev:9"));
    const ledger = join(
      folder,
      readdirSync(folder).find((f) => f.endsWith(".graph-retirements.json")),
    );
    assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries.length, 1);
    /** The turn's admission (before_agent_start): the messages it lays into the context. */
    const admitted = async () => {
      const got = [];
      for (const fn of rec.handlers.get("before_agent_start") ?? []) {
        const result = await fn({}, rec.ctx);
        if (result?.message) got.push({ role: "custom", ...result.message });
      }
      return got;
    };
    if (mode === "restart") {
      const open = () => [...fake.state.ws].filter((s) => fake.state.wsNames.get(s) === "proba");
      const before = new Set(open());
      await rec.stop();
      await fake.control({ places: [{ karta: "931", name: "proba", listening: false }] });
      rec = await session(env);
      await rec.tools
        .get("iskron_stand")
        .execute(
          "retry",
          { realm: "nks-dev", karta: 931, name: "proba" },
          undefined,
          () => {},
          rec.ctx,
        );
      // The frames go to the sockets open at the send: only the new bridge's, once the stopped
      // one's is gone and the new one is up — else they land on the dying socket and are lost.
      const fresh = () => {
        const now = open();
        return now.length === 1 && !before.has(now[0]);
      };
      for (let i = 0; i < 100 && !fresh(); i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(fresh(), "one socket of the seat: the new bridge's, the stopped one's gone");
      for (const f of [old, latest, old])
        await fake.control({ ws_send: JSON.stringify({ ...f, id: `restart-${f.id}` }) });
      await new Promise((r) => setTimeout(r, 300));
      assert.ok(!marks().includes("ev:10"));
      assert.ok(!marks().includes("ev:9"));
      assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries[0].eventKey, "ev:10");
      // The admission is read once the frames reached the new bridge's pi — not on the clock.
      for (
        let i = 0;
        i < 100 && !/ACTUAL_CONTEXT_LATEST/.test(JSON.stringify(await admitted()));
        i++
      )
        await new Promise((r) => setTimeout(r, 100));
    }
    const messages = await admitted();
    assert.ok(!marks().includes("ev:10"), "selection before insertion is not handoff");
    if (mode === "stop") {
      await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
      await new Promise((r) => setTimeout(r, 300));
      await rec.fire("context", { messages });
      assert.ok(!marks().includes("ev:10"));
      assert.ok(!marks().includes("ev:9"));
      assert.deepEqual(JSON.parse(readFileSync(ledger, "utf8")).entries, []);
      return;
    }
    const seen = ledger.slice(0, -".graph-retirements.json".length);
    if (mode === "write-error") {
      mkdirSync(seen);
      await assert.rejects(() => rec.fire("context", { messages }), /EISDIR|directory/);
      assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries.length, 1);
      rmSync(seen, { recursive: true });
    }
    await rec.fire("context", { messages });
    assert.match(JSON.stringify(messages), /ACTUAL_CONTEXT_LATEST/);
    assert.ok(marks().includes("ev:10"));
    await fake.control({ ws_send: JSON.stringify({ ...old, id: "receipt-old-replay" }) });
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(marks().includes("ev:9"));
  } finally {
    await rec.stop();
    await fake.stop();
  }
}

async function graphMessages(name, frames, stopped = false) {
  const { events, env } = eventsEnv(name);
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    rec.busy(true);
    for (const f of frames) push(events, frame(f));
    await delay(1000);
    assert.equal(rec.messages.length, 0, "graph inbox neither sends nor starts a turn");
    if (stopped) {
      push(events, { kind: "stopped", text: "GRAPH_STOP" });
      await delay(300);
      push(events, { kind: "held", key: "k" });
      await delay(300);
    }
    const got = [];
    for (const fn of rec.handlers.get("before_agent_start") ?? []) {
      const result = await fn({ prompt: "ход" }, rec.ctx);
      if (result?.message) got.push(result.message);
    }
    await rec.fire("context", { messages: got.map((m) => ({ role: "custom", ...m })) });
    if (!stopped) {
      for (const f of frames) push(events, frame(f));
      await delay(400);
      assert.equal(rec.messages.length, 0, "replayed read event never sends a message");
    }
    for (const fn of rec.handlers.get("before_agent_start") ?? [])
      assert.equal(await fn({ prompt: "ещё" }, rec.ctx), undefined, "handed out once");
    return got.map((m) => ({ ...m, text: m.content }));
  } finally {
    await rec.stop();
  }
}

test("graph inbox contract: pi stop drops pending graph before an explicit return", async () => {
  const got = await graphMessages("graph-stop", [graphPosed("stopped-graph", 733310)], true);
  assert.deepEqual(got, []);
});

test("graph inbox contract: pi keeps distinct graph and question identities", async () => {
  const frames = [
    graphPosed("one", 733311),
    graphPosed("two", 733312),
    graphPosed("three", 733313),
  ];
  frames[1].body.realm_slug = "other";
  frames[2].body.vimarsha_seq++;
  frames.forEach((f, i) => {
    f.body.vimarsha_name = `DISTINCT_${i}`;
  });
  const got = await graphMessages("graph-distinct", frames);
  assert.equal(got.length, 1);
  for (let i = 0; i < 3; i++) assert.match(got[0].text, new RegExp(`DISTINCT_${i}`));
});

test("graph inbox contract: posed_to reaches pi as nextTurn without triggering a turn", async () => {
  const got = await graphMessages("graph-next-turn", [graphPosed("g-next", 733301)]);
  assert.equal(got.length, 1, "the pending question must be delivered once");
  assert.equal(got[0].details.graphInbox, true, "a service message at next turn admission");
  assert.match(got[0].text, /5829/);
});

test("graph inbox contract: pi folds updates of one question into the latest", async () => {
  const first = graphPosed("g-first", 733302);
  first.body.vimarsha_name = "GRAPH_OLD_VERSION";
  const last = graphPosed("g-last", 733303);
  Object.assign(last.body, {
    vimarsha_version: 2,
    vimarsha_name: "GRAPH_LAST_VERSION",
    reason: "updated",
  });
  const got = await graphMessages("graph-fold", [first, last]);
  assert.equal(got.length, 1, "updates of one question must form one pending item");
  assert.match(got[0].text, /GRAPH_LAST_VERSION/);
  assert.doesNotMatch(got[0].text, /GRAPH_OLD_VERSION/);
  assert.equal(got[0].details.graphInbox, true);
});

for (const graphFirst of [true, false]) {
  test(`graph inbox contract: pi deduplicates event_id, graph first=${graphFirst}`, async () => {
    const graph = graphPosed(`g-copy-${graphFirst}`, 733304);
    const room = { ...progress(733304), event_id: 733304 };
    const got = await graphMessages(
      `graph-copy-${graphFirst}`,
      graphFirst ? [graph, room] : [room, graph],
    );
    assert.equal(got.length, 1, "graph and room copies must be one pending item");
    assert.equal(got[0].details.graphInbox, true);
    assert.match(got[0].text, /5829/);
    assert.doesNotMatch(got[0].text, /записей/);
  });
}

test("(а) an addressed word not to me with stack interrupt neither steers nor wakes: a count without its body", async () => {
  const got = await asideMessages("aside-one", [addressed(80)], 1);
  assert.equal(got.length, 1);
  assert.equal(got[0].deliverAs, "nextTurn", "a word not to me waits for the next turn");
  assert.equal(got[0].triggerTurn, false, "a word not to me does not wake");
  assert.equal(got[0].text, countOf(1, 79) + "\nкарточек к тебе без ответа: неизвестно");
});

test("(а2) an addressed word whose addressee has left the case (addressee_left) stays its addressee's: a count, no text", async () => {
  const got = await asideMessages("aside-left", [addressedLeft(89)], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].text, countOf(1, 88) + "\nкарточек к тебе без ответа: неизвестно");
  assert.doesNotMatch(got[0].text, /явное слово 89/);
});

// #9654: a gathered count and the word to me that flushes it enter as one message — the case once.
test("a gathered count and a word to me of the same case are one message naming the case once", async () => {
  const word = { ...said("interrupt", 86), addressee: ME };
  const got = await asideMessages("aside-then-word", [addressed(80), word], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].text.split(CASE7).length - 1, 1, got[0].text);
  assert.match(got[0].text, new RegExp(`^${CASE7_RE}: записей 2, тебе 1; [^\\n]*\\n\\[86\\] `));
  assert.equal(got[0].deliverAs, "steer");
  assert.equal(got[0].triggerTurn, true);
});

// #9654: пачка stale/backlog поверх ждущего счёта того же дела — один выход, дело названо раз.
for (const kind of ["stale", "backlog"])
  for (const riding of [false, true])
    test(`legacy clock batch ${kind} riding=${riding} is rebuilt by the built pi extension`, async () => {
      const { events, env } = eventsEnv(`clock-batch-${kind}-${riding}`);
      const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
      try {
        if (riding) push(events, frame(addressed(81)));
        const neighbour = { ...said("interrupt", 87), addressee: ME, body: "CLOCK-NEIGHBOUR" };
        push(events, legacyClockBatch(kind, neighbour));
        const deadline = Date.now() + 5000;
        while (!rec.messages.length && Date.now() < deadline) await delay(50);
        await delay(700);
        assert.equal(rec.messages.length, 1);
        const text = rec.messages[0].msg.content;
        for (const fact of [
          "BATCH-HEAD",
          "4330",
          "[41]",
          "clock-key",
          "@h:recipient",
          "2026-11-10T12:05:00Z",
          "2026-11-10T12:00:00Z",
          "CLOCK-NEIGHBOUR",
        ])
          assert.ok(text.includes(fact), `${fact} missing: ${text}`);
        assert.match(text, /передано постановщику: да/);
        assert.match(text, new RegExp(`записей ${riding ? 2 : 1}, тебе 1`));
        assert.doesNotMatch(
          JSON.stringify(rec.messages),
          /RAW-|OLD-TEXT|SERVER-BODY|UNSHOWN-BODY|\[object Object\]/,
        );
        assert.ok(text.indexOf("срок строки") < text.indexOf("карточка без ответа"), text);
      } finally {
        await rec.stop();
      }
    });

for (const kind of ["stale", "backlog"])
  test(`legacy clock batch ${kind} without structure retains the pi text fallback`, async () => {
    const { events, env } = eventsEnv(`clock-fallback-${kind}`);
    const rec = await session(env);
    try {
      push(events, { kind, text: "LEGACY-TEXT-ONLY" });
      await delay(350);
      assert.equal(rec.messages.length, 1);
      assert.match(rec.messages[0].msg.content, /LEGACY-TEXT-ONLY/);
    } finally {
      await rec.stop();
    }
  });

for (const kind of ["stale", "backlog"]) {
  test(`a gathered count rides in a ${kind} batch of its case: one message naming the case once`, async () => {
    const word = { ...said("interrupt", 87), addressee: ME };
    const head = kind === "stale" ? "Лежалых кадров: 1" : "Побудка: кадров 1";
    const body = { head, shown: [0], incomplete: false };
    const batch = {
      kind,
      frames: [word],
      marks: [word.id],
      body,
      text: `${head}\n\n${CASE7} [87]`,
    };
    const { events, env } = eventsEnv(`aside-then-${kind}`);
    const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
    try {
      push(events, frame(addressed(81)));
      push(events, batch);
      const until = Date.now() + 5000;
      while (!rec.messages.length && Date.now() < until) await delay(50);
      await delay(700); // past the gathering window: a separate count would have come
      const got = rec.messages.map((m) => m.msg.content);
      assert.equal(got.length, 1, JSON.stringify(got));
      assert.equal(got[0].split(CASE7).length - 1, 1, got[0]);
      assert.match(
        got[0],
        new RegExp(`^${head}\\n\\n${CASE7_RE}: записей 2, тебе 1; [^\\n]*\\n\\n\\[87\\] `),
      );
    } finally {
      await rec.stop();
    }
  });

  // A guard: a gathered count that is a copy of the event the batch brings as text is not counted again.
  test(`a gathered copy of the event a ${kind} batch brings as text is not counted twice`, async () => {
    const word = { ...said("interrupt", 87), addressee: ME, event_id: "ev-87" };
    const copy = { ...addressed(87), id: "room-msg-87c", event_id: "ev-87" };
    const head = kind === "stale" ? "Лежалых кадров: 1" : "Побудка: кадров 1";
    const body = { head, shown: [0], incomplete: false };
    // The batch's marks as the bridge gives them (seen.ts deliveryKeys): a stale copy marks evs:.
    const mark = kind === "stale" ? "evs:ev-87" : "ev:ev-87";
    const text = `${head}\n\n${CASE7} [87]`;
    const batch = { kind, frames: [word], marks: [word.id, mark], body, text };
    const { events, env } = eventsEnv(`aside-copy-${kind}`);
    const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
    try {
      push(events, frame(addressed(81)));
      push(events, frame(copy));
      push(events, batch);
      const until = Date.now() + 5000;
      while (!rec.messages.length && Date.now() < until) await delay(50);
      await delay(700);
      const got = rec.messages.map((m) => m.msg.content);
      assert.equal(got.length, 1, JSON.stringify(got));
      assert.equal(got[0].split(CASE7).length - 1, 1, got[0]);
      assert.match(got[0], new RegExp(`${CASE7_RE}: записей 2, тебе 1; `), got[0]);
    } finally {
      await rec.stop();
    }
  });
}

// Проба B (#6867): вопрос только роли — текст одному месту, выбранному API (поле предположено).
test("B: a question to my role alone, the api's choice another seat or none: a count, тебе 0, no text", async () => {
  const got = await asideMessages("role-only", [roleOnlyAsk(72, SIB), roleOnlyAsk(73)], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].deliverAs, "nextTurn");
  assert.match(got[0].text, new RegExp(`^${CASE7_RE}: записей 2, тебе 0; `));
  assert.doesNotMatch(got[0].text, /ВОПРОС-РОЛИ/);
});

test("B control: a question to my role alone with me the api's choice comes in words", async () => {
  const got = await asideMessages("role-chosen", [roleOnlyAsk(74, { id: ME_ID, standing: ME })], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(got[0].text, /ВОПРОС-РОЛИ-74/);
});

// Проба C (дело №1249 [19]): место сличается по id; строка addressee — лишь без id, null — ничего.
test("C: the seat is matched by id: a null or another's addressee string with my id is mine; my string with another's id is not", async () => {
  const { mine, theirs } = idMatrix();
  const got = await asideMessages("by-id", [...theirs, ...mine], mine.length + 1);
  const text = got.map((m) => m.text).join("\n");
  for (const f of mine)
    assert.ok(text.includes(`ID-${f.entry_id}`), `mine [${f.entry_id}] lost:\n${text}`);
  for (const f of theirs)
    assert.ok(!text.includes(`ID-${f.entry_id}`), `[${f.entry_id}] leaked:\n${text}`);
});

// Дело №1249: зов чужой роли на мой вопрос и его отзыв — адрес записи роль, не я (#6574).
test("a platform call of another role in reply to my question, and its withdrawal: one count, тебе 0", async () => {
  const got = await asideMessages(
    "role-asked",
    [roleAsked(97, 99, 90), roleAsked(98, 99, 97, true)],
    1,
  );
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(got[0].text, new RegExp(`^${CASE7_RE}: записей 2, тебе 0; `));
  assert.doesNotMatch(got[0].text, /зовёт/);
});

// #8281: from_person API — первый признак слова человека; без него и без старых — счёт.
test("a person's word with from_person and no user_karta_seq wakes as a person's; without it, a count", async () => {
  const got = await asideMessages("from-person", [personWord(110), personWord(111, false)], 1);
  const word = got.find((m) => m.text.includes("СЛОВО-ЧЕЛОВЕКА-110"));
  assert.ok(word, JSON.stringify(got));
  assert.equal(word.triggerTurn, true, JSON.stringify(word));
  assert.notEqual(word.deliverAs, "nextTurn");
  assert.match(
    word.text,
    /^№7 \(realm="nks-dev"\) «Стенд» \[110\] слово от @dmitry:phone \(человек\)\n/,
  );
  assert.ok(!got.some((m) => m.text.includes("СЛОВО-ЧЕЛОВЕКА-111")), JSON.stringify(got));
});

// Дело №1249, #6974: снятие зова моей роли доходит месту роли, выбранному API, — как сам зов.
test("the withdrawal of the platform's call of my role reaches me: the withdrawal line, not a count", async () => {
  const got = await asideMessages("role-withdrawn", [roleAsked(98, MY_KARTA, 97, true)], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(got[0].text, /^№7 \(realm="nks-dev"\) «Стенд» \[98\] приглашение отозвано/);
});

// Точный адрес (#6574, дело №1249): соседнее место моей роли и учётки — не я.
test("records to a sibling seat of my role and account: one count, тебе 0, none of their text", async () => {
  const { frames, hidden } = siblingMatrix();
  const got = await asideMessages("sibling-seat", frames, 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].deliverAs, "nextTurn");
  assert.match(got[0].text, new RegExp(`^${CASE7_RE}: записей ${frames.length}, тебе 0; `));
  for (const s of hidden)
    assert.ok(!got[0].text.includes(s), `«${s}» reached another seat:\n${got[0].text}`);
});

// Строки работы одного ключа сворачиваются в последнюю (#6718): счёт — после свёртки, сменённые — числом.
test("progress lines of one key fold into the last: the count names the superseded; bad and the word to me stay", async () => {
  const bad = roomFrame("progress", {
    entry_id: 47,
    key: "tests",
    line: { done: "упало", verdict: "bad" },
  });
  const frames = [progress(44), progress(45), progress(46), bad, addressed(48, ME)];
  const got = await asideMessages("fold", frames, 1);
  // #9654: the gathered count rides in the word's message, the word under it.
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(
    got[0].text,
    /^№7 \(realm="nks-dev"\) «Стенд»: записей 3, тебе 1, сменённых строк ключа 2; /,
  );
  assert.match(
    got[0].text,
    /\n\[48\] [^\n]*\nтайное слово 48\nкарточек к тебе без ответа: неизвестно$/,
    "the word to me whole",
  );
});

// Одно событие — инбоксом роли и записью дела с event_id конверта (#6563): копия дела,
// ждущая в свёртке, вынимается кадром инбокса — событие входит один раз (#5842).
test("a case copy of an event waiting in the aside is taken out by its inbox frame: no count", async () => {
  const got = await graphMessages("event-copy", [
    { ...progress(60), event_id: 5 },
    graphPosed("g-5", 5),
  ]);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.doesNotMatch(got[0].text, /записей/, got[0].text);
});

test("(б) three addressed words of one pair in a row are one count «записей 3»", async () => {
  const got = await asideMessages(
    "aside-run",
    [81, 82, 83].map((id) => addressed(id)),
    1,
  );
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].text, countOf(3, 80) + "\nкарточек к тебе без ответа: неизвестно");
});

test("(в) an addressed word to me with stack interrupt steers at once and whole; the count before it goes first", async () => {
  const got = await asideMessages("aside-mine", [addressed(86), addressed(87, ME)], 1);
  // #9654: the count goes first in the word's own message.
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.ok(got[0].text.startsWith(countOf(2, 85).replace("тебе 0", "тебе 1")), got[0].text);
  assert.equal(got[0].deliverAs, "steer", "the word to me steers");
  assert.match(
    got[0].text,
    /\n\[87\] слово от @aleksei:probe[^\n]*\nтайное слово 87\nкарточек к тебе без ответа: неизвестно$/,
  );
  assert.doesNotMatch(got[0].text, /ответ:/, "delivery does not ask for an answer");
});

test("(г) a word without an addressee between two asides is not to me either: one count of three", async () => {
  const frames = [addressed(90, BORIS, "defer"), said("defer", 91), addressed(92, BORIS, "defer")];
  const got = await asideMessages("aside-plain", frames, 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].text, countOf(3, 89) + "\nкарточек к тебе без ответа: неизвестно");
  assert.doesNotMatch(got[0].text, /слово со стопкой defer/);
});

test("(д) an addressed word not to me in flight and then its body with stack interrupt: one count, no body, no wake", async () => {
  const got = await asideMessages("aside-body", [addressedInFlight(94), addressedBody(95, 94)], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].deliverAs, "nextTurn");
  assert.equal(got[0].triggerTurn, false);
  assert.equal(got[0].text, countOf(2, 93) + "\nкарточек к тебе без ответа: неизвестно");
});

test("(е) a word whose body the platform withheld (body_withheld) is not to me: a count, no wake", async () => {
  const got = await asideMessages("aside-withheld", [withheld(96)], 1);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].deliverAs, "nextTurn");
  assert.equal(got[0].text, countOf(1, 95) + "\nкарточек к тебе без ответа: неизвестно");
});

// A short frame (#6081, the owner's word): a case frame is 1–3 lines — case, entry,
// words and who; the text once. No raw provenance or envelope JSON. #6574: only
// what is addressed to the seat is a frame, and delivery asks no answer.
test("a lone case frame to me is short: a said's text once, no JSON, no answer call; an entry not to me is a count", async () => {
  const { events, env } = eventsEnv("short-frame");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    const reply = said("interrupt", 62);
    reply.in_reply_to = 60;
    reply.addressee = ME;
    push(events, frame(joinedMember()));
    push(events, frame(reply));
    await delay(1000);
    // #9654: the join's count rides in the word's message, the word under it.
    assert.equal(rec.messages.length, 1, JSON.stringify(rec.messages));
    const word = rec.messages[0].msg.content;
    assert.match(word, /^№7 \(realm="nks-dev"\) «Стенд»: записей 2, тебе 1; /, word);
    assert.equal(word.split("слово со стопкой interrupt").length - 1, 1, word);
    assert.match(word, /\n\[62\] слово от @aleksei:probe[^\n]*в ответ на \[60\]/);
    assert.doesNotMatch(word, /ответ: iskron_case/, "delivery does not ask for an answer");
    assert.ok(!word.includes('{"'), word);
  } finally {
    await rec.stop();
  }
});

// auto — a platform record to the parent about its child case (#5893 §4.2, #4925):
// not to the seat, so a count (#6574), never interrupting.
test("room kinds: an auto record about a child case is a count for the next turn, without its words", async () => {
  const { events, env } = eventsEnv("room-auto");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    push(events, frame(auto("child_closed")));
    await delay(1000);
    assert.equal(rec.messages.length, 1, "the auto frame raises a message");
    assert.equal(rec.messages[0].opts.deliverAs, "nextTurn", "a child closing does not interrupt");
    const text = rec.messages[0].msg.content;
    assert.equal(text, countOf(1, 79) + "\nкарточек к тебе без ответа: неизвестно");
    assert.doesNotMatch(text, /дочернее дело №12 закрыто/);
  } finally {
    await rec.stop();
  }
});

// A word in two phases (#5893 §4.5b): not to the seat — one count (#6574);
// the body of a word to me steers by its stack, whole.
test("room kinds: a said in flight, bodies and aborts not to me are one count; the body of a word to me steers whole", async () => {
  const { events, env } = eventsEnv("room-body");
  const rec = await session({ ...env, ISKRON_PI_ASIDE_MS: 300 });
  try {
    const loud = bodyFrame(61, 60, "текст моего слова");
    loud.stack = "interrupt";
    loud.addressee = ME;
    for (const f of [
      saidInFlight(54),
      bodyFrame(55, 54),
      bodyAborted(57, 56),
      bodyLapsed(59, 58),
      said("interrupt", 62),
    ])
      push(events, frame(f));
    await delay(1000);
    push(events, frame(loud));
    await delay(400);
    assert.equal(rec.messages.length, 2, JSON.stringify(rec.messages));
    assert.equal(rec.messages[0].opts.deliverAs, "nextTurn");
    assert.equal(
      rec.messages[0].msg.content,
      countOf(5, 53) + "\nкарточек к тебе без ответа: неизвестно",
    );
    assert.equal(rec.messages[1].opts.deliverAs, "steer");
    assert.match(
      rec.messages[1].msg.content,
      /\nтекст моего слова\nкарточек к тебе без ответа: неизвестно$/,
    );
  } finally {
    await rec.stop();
  }
});

// Today's production sends no event_kind: pi steered every room frame before the
// dictionary, and still does. A guard of main's behaviour — green on main by design.
test("room kinds leave non-room frames and the old room shape as on main: all steer", async () => {
  const { events, env } = eventsEnv("room-legacy");
  const rec = await session(env);
  try {
    const cases = [
      [directWord(), "steer"],
      [graphOther(), "steer"],
      [legacyRoom("text", "interrupt", 71), "steer"],
      [legacyRoom("text", "defer", 72), "steer"],
      [legacyRoom("auto", "interrupt", 74), "steer"],
      [legacyRoom("direct", "interrupt", 75), "steer"],
      [legacyRoom("digest", "defer", 76), "steer"],
    ];
    for (const [f] of cases) push(events, frame(f));
    await delay(400);
    assert.equal(rec.messages.length, cases.length, "every frame raises a message");
    cases.forEach(([f, way], i) =>
      assert.equal(rec.messages[i].opts.deliverAs, way, `${f.id} must go ${way}`),
    );
    assert.doesNotMatch(rec.messages[1].msg.content, /^№/, "a graph event is not a room frame");
  } finally {
    await rec.stop();
  }
});

// A doer's direct word names its id and reply line, as a person's does (#9128): without it the
// doer answered by opening a case.
test("pi: a doer's direct word enters with its id and reply line", async () => {
  const { events, env } = eventsEnv("direct-reply");
  const rec = await session(env);
  try {
    push(events, frame({ ...directWord("agent-word-2"), realm: "@nks/nks-dev" }));
    for (let i = 0; i < 40 && !rec.messages.length; i++) await delay(100);
    const text = String(rec.messages[0]?.msg.content ?? "");
    assert.ok(
      text.includes(
        'ответ: iskron_channel(action="send", realm=@nks/nks-dev, karta=48, standing=@alari:sosed, in_reply_to=agent-word-2, text=…)',
      ),
      text,
    );
  } finally {
    await rec.stop();
  }
});

test("a stale burst enters the turn once, with its bodies", async () => {
  const { events, env } = eventsEnv("stale");
  const rec = await session(env);
  try {
    push(events, {
      kind: "stale",
      frames: [{ id: "s1" }, { id: "s2" }],
      text: "Лежалых кадров: 2\n\nпервое\n\nвторое",
    });
    await delay(250);
    assert.equal(rec.messages.length, 1, "one burst, one message");
    assert.equal(rec.messages[0].opts.triggerTurn, true);
    assert.match(rec.messages[0].msg.content, /Лежалых кадров: 2/);
    assert.match(rec.messages[0].msg.content, /второе/);
  } finally {
    await rec.stop();
  }
});

// An eviction ends the holding but not the standing: the doer is told in the
// turn what happened and what brings the hearing back (#5033).
test("an eviction is loud: the bridge stands beside by itself, take=true by the own-name rule", async () => {
  const { events, env } = eventsEnv("evicted");
  const rec = await session(env);
  try {
    push(events, { kind: "evicted", code: 4000, text: "ДЕЛАТЕЛЬ: место отняли" });
    await delay(250);
    assert.equal(rec.messages.length, 1, "the eviction passed silently");
    assert.equal(rec.messages[0].opts.triggerTurn, true);
    assert.match(rec.messages[0].msg.content, /место у другого/);
    assert.match(rec.messages[0].msg.content, /Мост встаёт рядом на имя\.N со слухом/);
    assert.match(
      rec.messages[0].msg.content,
      /take=true — только словом человека; восстановление — скилл standing\./,
    );
    assert.ok(!/токен мёртв/.test(rec.messages[0].msg.content), "an eviction is not a dead token");
  } finally {
    await rec.stop();
  }
});

// Drops that keep coming while the service answers: the bridge keeps the place
// and reopens slower, and the doer must see it in the turn — as a word, not as
// the end of the holding.
test("flapping against a live service becomes a word in the turn, not the end of the holding", async () => {
  const { events, env } = eventsEnv("alive");
  const rec = await session(env);
  try {
    push(events, { kind: "alive", version: "9.9.9", text: "обрывы" });
    await delay(250);
    assert.equal(rec.messages.length, 1, "служба отвечает, а делателю не сказали");
    assert.match(rec.messages[0].msg.content, /служба отвечает \(9\.9\.9\) — мост держит место/);
    assert.match(rec.messages[0].msg.content, /спроси о токене/);
    assert.equal(rec.messages[0].msg.details.fatal, false, "the holding goes on — not fatal");
  } finally {
    await rec.stop();
  }
});

// pi calls session_shutdown on paths where nothing was ever raised, and may call
// it more than once. Both halves must go quiet, and the child must not outlive
// the session it was spawned for.
test("a waiting tact cannot open a turn after session shutdown", async () => {
  const { events, env } = eventsEnv("shutdown-tact");
  const rec = await session(env);
  rec.busy(true);
  const f = {
    type: "message",
    id: "tact-shutdown",
    origin: "platform",
    provenance: { via: "platform", wake: "look_up" },
    body: "waiting tact",
  };
  push(events, { kind: "backlog", frames: [f], text: "waiting tact" });
  await delay(300);
  assert.equal(rec.messages.length, 0);
  await rec.stop();
  await delay(1300);
  assert.equal(rec.messages.length, 0, "shutdown must cancel the waiting tact");
  await rec.fire("agent_end");
  assert.equal(rec.messages.length, 0, "late agent_end cannot wake the session");
});

// #11362: released with ended — the agent's session ended (the end gate): a tact already held
// for the busy turn's end opens no turn — neither at agent_end nor by the idle poll.
test("a waiting tact is cancelled by released.ended", async () => {
  const { events, env } = eventsEnv("ended-tact");
  const rec = await session(env);
  try {
    rec.busy(true);
    const f = {
      type: "message",
      id: "tact-ended",
      origin: "platform",
      provenance: { via: "platform", wake: "look_up" },
      body: "waiting tact",
    };
    push(events, { kind: "backlog", frames: [f], text: "waiting tact" });
    await delay(300);
    assert.equal(rec.messages.length, 0);
    push(events, { kind: "released", key: "k", text: "session ended", own: true, ended: true });
    await delay(200);
    await rec.fire("agent_end");
    rec.busy(false);
    await delay(1300);
    assert.equal(rec.messages.length, 0, "released.ended must cancel the waiting tact");
  } finally {
    await rec.stop();
  }
});

test("session_shutdown is idempotent and quiets both halves", async () => {
  const { log, reply, env } = bridgeEnv("shutdown");
  const rec = await session(env);
  writeFileSync(reply, "Сокет: wss://iskron.example/channel/ws/tok");
  await rec.tools.get("iskron_channel").execute("id", {}, undefined, () => {}, {});
  const pid = pidOf(log);
  assert.ok(alive(pid), "мост не живёт");

  await rec.stop();
  try {
    for (let i = 0; i < 50 && alive(pid); i++) await delay(40);
    assert.equal(alive(pid), false, "мост пережил сессию");
    // A tool left standing in the session must refuse rather than hang.
    await assert.rejects(
      () => rec.tools.get("iskron_orient").execute("id", {}, undefined, () => {}, {}),
      /мост не поднят в этой сессии/,
    );
  } finally {
    // A build that fails this test leaves a live child holding the event loop
    // open; reaped here so the run ends in a verdict rather than in a hang.
    if (alive(pid))
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* already gone */
      }
  }

  await rec.stop(); // second time: nothing to close, and no throw
  // ...and on a factory that never saw a session_start at all.
  const cold = fakePi();
  (await loadFactory({}))(cold.pi);
  await cold.fire("session_shutdown");
});

// One half failing must not take the other, and must not take the session. A
// missing bridge is the ordinary case of that: no tools, a named complaint, and
// the channel half standing as if nothing happened.
// A bridge with no grant refuses the handshake -32001 «authorization required»
// and keeps the login it published listening on loopback until the human clicks.
// Stopping it then kills that listener: the login goes through at the server and
// the redirect lands on a refused connection (graph nks-dev: #4795, the class
// closed for the OpenCode plugin as #4712). The extension must wait it out.
test("a login refusal at the handshake keeps the bridge alive, names the link, and the tools come after the login", async () => {
  const authed = join(SANDBOX, "pi-first-login.authed");
  const { log, env } = bridgeEnv("first-login", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    ISKRON_MCP_AUTH_POLL_MS: 50,
    ISKRON_MCP_READY_WAIT_MS: 300,
  });
  const rec = await session(env);
  try {
    await delay(300);
    assert.match(rec.said(), /нужен вход/, "the human is told a login is needed");
    assert.match(rec.said(), /127\.0\.0\.1:43265\/authorize/, "the notice names the login link");
    assert.ok(!/мост не поднялся/.test(rec.said()), "a login refusal is not a broken bridge");
    const pid = pidOf(log);
    assert.ok(alive(pid), "the bridge holding the login must not be killed");
    assert.equal(rec.tools.size, 0, "no tools before the login");
    writeFileSync(authed, "");
    await (async () => {
      const deadline = Date.now() + 5000;
      while (rec.tools.size < 2 && Date.now() < deadline) await delay(50);
    })();
    assert.deepEqual([...rec.tools.keys()].sort(), ["iskron_channel", "iskron_orient"]);
    assert.match(rec.said(), /мост поднят .* — вход состоялся/);
    assert.equal(
      readFileSync(log, "utf8").trim().split("\n").length,
      1,
      "one bridge for the whole login — never restarted",
    );
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
  }
});

// The sign-in page with a code (#6570) lives about five minutes and the bridge
// issues the next one; the extension, asking again while it waits, tells the
// human the new page — the first notice alone would leave a dead one.
test("a new code from the bridge while the login waits: the human is told the new page", async () => {
  const authed = join(SANDBOX, "pi-device-renew.authed");
  const deviceFile = join(SANDBOX, "pi-device-renew.page");
  const first = "https://auth.example/device?code=OLD11111";
  const next = "https://auth.example/device?code=NEW22222";
  writeFileSync(deviceFile, first);
  const { env } = bridgeEnv("device-renew", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE_FILE: deviceFile,
    ISKRON_MCP_AUTH_POLL_MS: 50,
    ISKRON_MCP_READY_WAIT_MS: 300,
  });
  const rec = await session(env);
  try {
    await delay(300);
    assert.ok(rec.said().includes(first), "the first notice names the page with the code");
    // Replaced whole, never truncated in place: the fake bridge re-reads the page
    // on every refused request, and an empty read in between is a refusal with
    // no code — a third notice the extension rightly gives.
    writeFileSync(`${deviceFile}.next`, next);
    renameSync(`${deviceFile}.next`, deviceFile);
    const deadline = Date.now() + 3000;
    while (!rec.said().includes(next) && Date.now() < deadline) await delay(50);
    assert.ok(rec.said().includes(next), "the new page reaches the human");
    assert.equal(
      rec.said().split("нужен вход").length - 1,
      2,
      "one notice per code, not per retry",
    );
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
  }
});

// The same -32001 carries every synthetic refusal of the bridge; only the word
// «authorization required» is a login to wait for — the rest is still a bridge
// that did not come up, said once and aloud.
test("a network refusal at the handshake is not a login: the session hears «мост не поднялся», not a silent wait", async () => {
  const { env } = bridgeEnv("net-refusal", {
    FB_MODE: "net",
    ISKRON_MCP_AUTH_POLL_MS: 50,
    ISKRON_MCP_READY_WAIT_MS: 2000,
  });
  const rec = await session(env);
  try {
    assert.match(rec.said(), /мост не поднялся — .*ECONNREFUSED/, rec.said());
    assert.ok(!/нужен вход/.test(rec.said()), "a network refusal must not be announced as a login");
  } finally {
    await rec.stop();
  }
});

test("a missing bridge does not bring down the session", async () => {
  const rec = await session({
    ISKRON_BRIDGE_PATH: MISSING_BRIDGE,
    ISKRON_MCP_READY_WAIT_MS: 15000,
  });
  try {
    assert.equal(rec.tools.size, 0);
    const complaint = rec.notices.find((n) => n.level === "error");
    assert.ok(complaint, "мост не нашёлся молча");
    assert.match(complaint.text, /мост не найден/);
    assert.ok(complaint.text.includes(MISSING_BRIDGE), "не назван путь, который просили");
    // Every candidate is named — and this is also the probe's own proof that it
    // looked in its sandbox home, never in the real ~/.iskron-bridge.
    assert.ok(
      complaint.text.includes(join(SANDBOX, ".iskron-bridge")),
      "не назван кандидат из HOME",
    );
    assert.match(complaint.text, /establish-mcp/);
  } finally {
    await rec.stop();
  }

  // A bridge that is there but dies on the spot: same contract, different text.
  const dead = await session(bridgeEnv("dead", { FB_MODE: "die" }).env);
  try {
    assert.equal(dead.tools.size, 0);
    assert.match(dead.said(), /мост не поднялся — мост вышел \(code=3/);
  } finally {
    await dead.stop();
  }
});

// A first OAuth run takes the human to a browser, and the bridge stays silent
// until they come back. That must not hold the session hostage: the start
// returns, says so, and the tools arrive later.
test("a silent bridge does not hold the session start hostage", async () => {
  const { env } = bridgeEnv("mute", { FB_MODE: "mute", ISKRON_MCP_READY_WAIT_MS: 400 });
  const started = Date.now();
  const rec = await session(env);
  try {
    const waited = Date.now() - started;
    assert.ok(waited < 5000, `старт держали ${waited} мс`);
    assert.equal(rec.tools.size, 0);
    assert.match(rec.said(), /мост ещё поднимается/);
  } finally {
    await rec.stop();
  }
});

test("a silent bridge does not hold interactive input after session start times out", async () => {
  const { env } = bridgeEnv("mute-person", { FB_MODE: "mute", ISKRON_MCP_READY_WAIT_MS: 100 });
  const rec = await session(env);
  try {
    const result = await Promise.race([prompt(rec, "hello"), delay(150).then(() => "blocked")]);
    assert.equal(result, "hello", "input does not wait for the bridge handshake");
  } finally {
    await rec.stop();
  }
});

test("one pi input cannot send the same human mark twice while its reply is pending", async () => {
  const calls = join(SANDBOX, "person-once.calls");
  const { env } = bridgeEnv("person-once", { FB_CALLS: calls });
  const rec = await session(env);
  try {
    await Promise.all([
      rec.fire("input", { text: "hello", source: "interactive" }),
      rec.fire("input", { text: "wake", source: "extension" }),
    ]);
    await delay(200);
    const records = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/person_said");
    assert.equal(records.length, 1, JSON.stringify(records));
  } finally {
    await rec.stop();
  }
});

test("pi retains an unconfirmed human mark and stops retrying after acceptance", async () => {
  const calls = join(SANDBOX, "person-retry.calls");
  const refuse = join(SANDBOX, "person-retry.refuse");
  writeFileSync(refuse, "");
  const { env } = bridgeEnv("person-retry", { FB_CALLS: calls, FB_PERSON_REFUSE: refuse });
  const rec = await session(env);
  const marks = () =>
    existsSync(calls)
      ? readFileSync(calls, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .filter((c) => c.name === "iskron/person_said")
      : [];
  try {
    await rec.fire("input", { text: "hello", source: "interactive" });
    await delay(150);
    assert.equal(marks().length, 1);
    await rec.fire("input", { text: "wake", source: "extension" });
    await delay(150);
    assert.equal(marks().length, 2, "refused mark is retried");
    assert.equal(marks()[0].arguments.observed_at, marks()[1].arguments.observed_at);
    await rec.fire("input", { text: "wake again", source: "extension" });
    await delay(150);
    assert.equal(marks().length, 2, "accepted mark is not replayed");
  } finally {
    await rec.stop();
  }
});

test("pi drops a definitively invalid mark rather than retrying it", async () => {
  const calls = join(SANDBOX, "person-invalid.calls");
  const invalid = join(SANDBOX, "person-invalid.marker");
  writeFileSync(invalid, "");
  const { env } = bridgeEnv("person-invalid", { FB_CALLS: calls, FB_PERSON_INVALID: invalid });
  const rec = await session(env);
  const marks = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/person_said");
  try {
    await rec.fire("input", { text: "hello", source: "interactive" });
    await delay(150);
    await rec.fire("input", { text: "wake", source: "extension" });
    await delay(150);
    assert.equal(marks().length, 1, "a definitive refusal is not retried");
    await rec.fire("input", { text: "fresh", source: "interactive" });
    await delay(150);
    assert.equal(marks().length, 2, "a later human input is still reported");
  } finally {
    await rec.stop();
  }
});

// hasUI is false in rpc mode, where stdout belongs to the protocol. Nothing may
// be printed and nothing may throw for want of a UI.
test("a session without UI neither prints nor throws", async () => {
  const rec = await session(bridgeEnv("noui").env, { hasUI: false });
  try {
    assert.equal(rec.notices.length, 0);
    assert.equal(rec.statuses.length, 0);
    assert.equal(rec.tools.size, 2, "без UI половина тулов не встала");
  } finally {
    await rec.stop();
  }
});

// ── refreshHomeBridge(): каждая ветка правила — отдельным тестом ──────────────
//
// Прежде здесь стоял один тест на три ограды разом: падение первой прятало две
// другие целиком. Обновление поставки НЕ обновляло мост (наблюдено на штатной
// установке: код 6.0.0 поднял мост 5.0.0) — вот что чинит это правило; каждый
// тест ниже топит один его пункт и не смотрит на остальные.
//
// runRefresh() гонит полную session_start (refreshHomeBridge — её первая
// строка), поэтому вниз по потоку findBridge() и raise() тоже отработают и
// могут добавить СВОИ notice — молчащий домашний мост как файл не значит
// молчащую сессию целиком. Поэтому тесты на «молчание» проверяют не пустоту
// rec.said(), а отсутствие СЛОВ refreshHomeBridge в нём, и байты домашней
// копии — то, что функция реально решает.

const REFRESH_WORDS = [
  /версия не читается — домашнюю копию не трогаю/,
  /домашний новее, не трогаю/,
  /заменён на привезённый поставкой/,
  /мост дома обновлён/,
];
const saidNoneOf = (rec) => REFRESH_WORDS.every((re) => !re.test(rec.said()));

// Rule 1: путь задан руками — выбор человека старше нашей заботы, и его не
// проверяют версией: тронуть домашнюю копию здесь значило бы переписать то,
// что человек мог положить сам.
// The bridge that came with the package is the one this extension speaks the
// notification protocol with; the home copy serves other harnesses' configs and
// lags whenever a voiceless session may not refresh it. Seen live: home first,
// headless pi raised the previous bridge in silence — tools up, standing dead.
test("the packaged bridge is preferred over a stale home copy, also without UI", async () => {
  const box = packageSandbox();
  copyFileSync(FAKE_BRIDGE, box.packaged);
  writeFileSync(box.homeBridge, "#!/usr/bin/env node\nprocess.exit(3);\n");
  const log = join(SANDBOX, "prefer.log");
  const reply = join(SANDBOX, "prefer.reply");
  writeFileSync(reply, "");
  const rec = await runRefresh(
    box,
    { FB_LOG: log, FB_REPLY: reply, ISKRON_MCP_READY_WAIT_MS: 15000 },
    { hasUI: false },
  );
  assert.equal(rec.tools.size, 2, "расширение подняло домашнюю копию, а не привезённый мост");
});

test("refreshHomeBridge: ISKRON_BRIDGE_PATH set leaves the home copy untouched", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const rec = await runRefresh(box, {
    ISKRON_BRIDGE_PATH: MISSING_BRIDGE,
    ISKRON_MCP_READY_WAIT_MS: 1,
  });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "5\.0\.0"/,
    "тронули домашний мост при заданном пути",
  );
  assert.ok(saidNoneOf(rec), "заговорили о домашнем мосте, хотя путь задан руками");
});

// Rule 2: нет UI — нет голоса, а голосом стоит сама ограда: подмена без права
// сказать о ней запрещена, не только не озвучена.
test("refreshHomeBridge: a session without UI leaves the home copy untouched", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 }, { hasUI: false });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "5\.0\.0"/,
    "домашняя копия заменена без UI",
  );
  assert.equal(rec.notices.length, 0, "notify сказал что-то без UI");
});

// Rule 3: поставка не несёт моста вовсе — это дело establish-mcp, не расширения.
test("refreshHomeBridge: no packaged bridge leaves silently", async () => {
  const box = packageSandbox();
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "5\.0\.0"/,
    "домашняя копия тронута без пакета",
  );
  assert.ok(saidNoneOf(rec), "заговорили о домашнем мосте без пакета");
});

// Rule 4: файл на месте, а версию прочесть нечем — сама починка мертва, и об
// этом обязаны сказать, а не молча оставить старое.
test("refreshHomeBridge: an unreadable packaged version warns and leaves the home copy untouched", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, "#!/usr/bin/env node\n// версии тут нет\n");
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "5\.0\.0"/,
    "домашняя копия тронута при нечитаемой версии",
  );
  assert.match(
    rec.said(),
    /в поставке мост есть, но его версия не читается — домашнюю копию не трогаю/,
  );
});

// Rule 5: домашней копии ещё нет — её заводит establish-mcp, не это правило;
// молчание здесь не отказ, а «нечего сравнивать».
test("refreshHomeBridge: no home copy yet leaves silently and creates nothing", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.deepEqual(readdirSync(box.homeBridgeDir), [], "домашняя копия заведена, хотя её не было");
  assert.ok(saidNoneOf(rec), "заговорили о домашнем мосте при его отсутствии");
});

// Rule 6: байт в байт — говорить не о чем, и трогать нечего.
test("refreshHomeBridge: identical bytes leave the home copy untouched and silent", async () => {
  const box = packageSandbox();
  const bytes = bridgeText("6.0.0");
  writeFileSync(box.packaged, bytes);
  writeFileSync(box.homeBridge, bytes);
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.equal(readFileSync(box.homeBridge, "utf8"), bytes, "байт-в-байт копия переписана");
  assert.ok(saidNoneOf(rec), "заговорили о домашнем мосте при совпавших байтах");
});

// Rule 7: версия дома строго новее — не трогаем (мог быть свежий мост, положенный
// человеком руками), но об этом отказе говорим, а не молчим.
test("refreshHomeBridge: a strictly newer home copy is kept, aloud", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("7.1.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "7\.1\.0"/,
    "домашний мост откачен назад",
  );
  assert.match(rec.said(), /дома мост 7\.1\.0, в поставке 6\.0\.0 — домашний новее, не трогаю/);
});

// Rule 8, главный случай: версии равны, а байты нет. Замена — только поверх явной
// dev-сборки (#147 [145]); дом-выпуск той же версии — и без метки, как выпуски до
// 7.2.8, — не переписывается: иначе мост main прошёл бы мимо релиза по всем машинам.
test("refreshHomeBridge: equal versions replace only a dev home; a release or unmarked home of that version stays", async () => {
  for (const kept of [bridgeText("6.0.0", " — выпуск"), bridgeText("6.0.0", " — до меток", null)]) {
    const box = packageSandbox();
    writeFileSync(box.packaged, bridgeText("6.0.0", " — из ветки А"));
    writeFileSync(box.homeBridge, kept);
    const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
    assert.equal(readFileSync(box.homeBridge, "utf8"), kept, "дом-выпуск переписан той же версией");
    assert.ok(saidNoneOf(rec), "заговорили о подмене, которой нет");
  }
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0", " — из ветки А"));
  writeFileSync(box.homeBridge, bridgeText("6.0.0", " — из ветки Б", "dev"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.equal(
    readFileSync(box.homeBridge, "utf8"),
    readFileSync(box.packaged, "utf8"),
    "домашняя копия не стала зеркалом поставки при разных байтах той же версии",
  );
  assert.match(
    rec.said(),
    /мост дома заменён на привезённый поставкой — версия та же \(6\.0\.0\), байты другие\. Грант не тронут\./,
  );
  assert.doesNotMatch(
    rec.said(),
    /мост дома обновлён/,
    "сказано слово случая версии-скачка, а не совпавшей версии",
  );
});

// Rule 8, случай подъёма версии: текст РАЗНЫЙ — не «версия та же», а стрелка
// старое→новое.
test("refreshHomeBridge: a version bump replaces the home copy with its own wording", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "6\.0\.0"/,
    "домашний мост не обновлён",
  );
  assert.match(
    rec.said(),
    /мост дома обновлён 5\.0\.0 → 6\.0\.0\. Грант не тронут, он лежит рядом отдельными файлами\./,
  );
  assert.doesNotMatch(
    rec.said(),
    /версия та же/,
    "сказано слово случая совпавшей версии, а не версии-скачка",
  );
});

// #6650: a packaged bridge built in a working copy (channel dev) never writes the home —
// neither by a version bump nor by different bytes — and says nothing about it.
test("refreshHomeBridge: a packaged dev build leaves the home copy untouched", async () => {
  const box = packageSandbox();
  for (const [packaged, home] of [
    [bridgeText("6.0.0", "", "dev"), bridgeText("5.0.0")],
    [bridgeText("6.0.0", " — из ветки А", "dev"), bridgeText("6.0.0", " — из ветки Б")],
  ]) {
    writeFileSync(box.packaged, packaged);
    writeFileSync(box.homeBridge, home);
    const rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
    assert.equal(readFileSync(box.homeBridge, "utf8"), home, "dev-сборка переписала дом");
    assert.ok(saidNoneOf(rec), "заговорили о подмене, которой нет");
  }
});

// #147 [140] 2: at an equal version the channel decides — a release packaged bridge
// replaces a dev home (a machine caught as in #6650 is healed).
test("refreshHomeBridge: a release packaged bridge replaces a dev home of the same version", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("6.0.0", "", "dev"));
  await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  assert.equal(readFileSync(box.homeBridge, "utf8"), bridgeText("6.0.0"), "дом остался dev");
});

// Rule 8, побочное условие обеих замен: временный файл — `.tmp-<pid>` — существует
// ровно между записью и rename; после успеха в каталоге не должно остаться ничего,
// кроме итогового iskron-bridge.mjs.
test("refreshHomeBridge: a successful replacement leaves no temp file behind", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0", " — новые байты"));
  writeFileSync(box.homeBridge, bridgeText("6.0.0", " — старые байты", "dev"));
  await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  const left = readdirSync(box.homeBridgeDir);
  assert.deepEqual(left, ["iskron-bridge.mjs"], `каталог держит лишнее: ${left.join(", ")}`);
  // Одного листинга каталога мало: он зелен и там, где подмены нет вовсе —
  // замерено на origin/main, эта проба прошла среди 17 прошедших. Байты и есть
  // то, ради чего проба названа, поэтому их и требуем.
  assert.equal(
    readFileSync(box.homeBridge, "utf8"),
    readFileSync(box.packaged, "utf8"),
    "домашняя копия не стала привезённой — подмены не было",
  );
});

// Rule 9: запись не удалась — временный файл убирается, и об отказе говорят
// вслух, работая тем, что было. Ограда воспроизведена правами каталога: без
// root-байпаса writeFileSync внутрь read-only каталога бросает.
test("refreshHomeBridge: a failed write cleans up the temp file and warns", async () => {
  const box = packageSandbox();
  writeFileSync(box.packaged, bridgeText("6.0.0"));
  writeFileSync(box.homeBridge, bridgeText("5.0.0"));
  const { chmodSync } = await import("node:fs");
  chmodSync(box.homeBridgeDir, 0o555); // read+exec, no write
  let rec;
  try {
    rec = await runRefresh(box, { ISKRON_MCP_READY_WAIT_MS: 1 });
  } finally {
    chmodSync(box.homeBridgeDir, 0o755); // иначе временную директорию потом не убрать
  }
  assert.match(
    readFileSync(box.homeBridge, "utf8"),
    /VERSION = "5\.0\.0"/,
    "домашний мост изменился при отказавшей записи",
  );
  assert.match(rec.said(), /заменить не вышло/);
  assert.deepEqual(
    readdirSync(box.homeBridgeDir),
    ["iskron-bridge.mjs"],
    "временный файл остался после отказа",
  );
});

// ── the session language (graph @nks/nks-dev, node #6806 item 7) ─────────────
// The extension speaks the session language of shared/lang.ts (ISKRON_BRIDGE_LANG,
// ISKRON_BRIDGE_URL, the `server` file): Russian stays byte for byte, English has no Cyrillic.
const CYRILLIC = /\p{Script=Cyrillic}/u;
const SPEECH = {
  en: {
    missing: [
      "Iskron: the bridge was not found — there will be no iskron_* tools in this session. Looked in: ",
      ". Set ISKRON_BRIDGE_PATH or install the bridge with the establish-mcp skill.",
    ],
    listening: "Iskron: the channel is listening",
    dead: () =>
      "Iskron: the channel was closed with code 4002 — the seat went out after idling. To return it — iskron_stand with the same name.",
  },
  ru: {
    missing: [
      "Искрон: мост не найден — тулов iskron_* в этой сессии не будет. Искал: ",
      ". Задай ISKRON_BRIDGE_PATH или поставь мост скиллом establish-mcp.",
    ],
    listening: "Искрон: канал слушает",
    dead: () =>
      "Искрон: канал закрыт кодом 4002 — место погасло по простою. Вернуть его — iskron_stand тем же именем.",
  },
};

for (const [lang, chosen, label] of [
  ["en", { ISKRON_BRIDGE_LANG: "en" }, "ISKRON_BRIDGE_LANG=en"],
  ["en", { ISKRON_BRIDGE_URL: "https://mcp.iskron.ai/" }, "ISKRON_BRIDGE_URL on *.ai"],
  ["ru", { ISKRON_BRIDGE_LANG: "ru" }, "ISKRON_BRIDGE_LANG=ru"],
]) {
  const say = SPEECH[lang];
  test(`${label}: the missing bridge, the listening channel and a seat gone idle are said in ${lang}`, async () => {
    const none = await session({
      ISKRON_BRIDGE_PATH: MISSING_BRIDGE,
      ISKRON_MCP_READY_WAIT_MS: 15000,
      ...chosen,
    });
    try {
      const complaint = none.notices.find((n) => n.level === "error")?.text ?? "";
      assert.ok(complaint.startsWith(say.missing[0]), complaint);
      assert.ok(complaint.endsWith(say.missing[1]), complaint);
      assert.ok(complaint.includes(MISSING_BRIDGE), complaint);
      if (lang === "en") assert.doesNotMatch(none.said(), CYRILLIC, none.said());
    } finally {
      await none.stop();
    }
    const { events, env } = eventsEnv(`speech-${label.replace(/\W+/g, "-")}`, chosen);
    const rec = await session(env);
    try {
      push(events, frame({ type: "hello", pending: 0 }));
      await delay(250);
      assert.deepEqual(rec.statuses.at(-1), { key: "iskron", text: say.listening });
      push(events, { kind: "dead", code: 4002, text: "DOER: close 4002" });
      await delay(250);
      assert.equal(rec.notices.at(-1).text, say.dead());
      assert.equal(rec.messages.at(-1).msg.content, say.dead());
    } finally {
      await rec.stop();
    }
  });
}

test("the bridge the extension raises speaks the session language: accept-language en under ISKRON_BRIDGE_LANG=en, ru under ru", async () => {
  for (const lang of ["en", "ru"]) {
    const fake = await startFakeNks({ pat: "nks_pat_ext" });
    const rec = await session({
      ISKRON_BRIDGE_PATH: BUILT_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_ext",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_MCP_READY_WAIT_MS: 15000,
      ISKRON_BRIDGE_LANG: lang,
    });
    try {
      assert.ok(rec.tools.has("iskron_stand"), [...rec.tools.keys()].join(","));
      assert.deepEqual([...fake.state.acceptLanguage], [lang]);
    } finally {
      await rec.stop();
      await fake.stop();
    }
  }
});
