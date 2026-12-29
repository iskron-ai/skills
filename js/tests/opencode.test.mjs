// Behavioural probe for the OpenCode plugin shipped in
// skills/establish-mcp/scripts/opencode-plugin.js — the door that gives an
// OpenCode 2 session three halves of Iskron: the iskron_* tools under their own
// names (raised over a child iskron-bridge), the live channel, delivered as a
// prompt into the session that holds the standing, and a «/» command for every
// installed skill of the delivery.
//
// The plugin is an ordinary module with a default export {id, setup(ctx)}: the
// probe calls setup with a stand-in context and reads what it registered.
// Three seams keep that honest:
//
//   • the bridge is a REAL child process — tests/fake-bridge.mjs, aimed at by
//     ISKRON_BRIDGE_PATH; the spawn/NDJSON/pagination path is not imitated.
//   • the standing socket is held by the bridge, not the plugin: the channel
//     half only reads the bridge's notifications, and the fake bridge emits
//     those from a file (FB_EVENTS) the probe appends to.
//   • the module is loaded from a COPY in a temp dir, HOME points there too,
//     so the home-copy candidate for the bridge is the probe's to decide.
//
// The shipped file imports nothing: the stand-in context is the whole surface.
// Transforms are replayed the way OpenCode replays them — a reload rebuilds the
// registry from the registered callbacks.
//
// ISKRON_OPENCODE_PLUGIN points the probe at any copy (a past revision, a
// broken one) so it can be shown red before a fix. Run with `make test-opencode`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { test as nodeTest } from "node:test";
import { fileURLToPath } from "node:url";

import { Backlog } from "../bridge/backlog.ts";
import { sharedServer } from "../opencode/shared-server.ts";
import { staleBatch } from "../shared/stalebatch.ts";
import { seenKey, wordSeq } from "./fake-addresses.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import {
  BATCH_MS,
  delay,
  lostMarkers,
  plugin,
  REAL_BRIDGE,
  realBridgesExited,
  SANDBOX,
  stopMarks,
  until,
} from "./opencode-kit.mjs";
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
  delivery,
  directWord,
  graphOther,
  graphPosed,
  idMatrix,
  importantBody,
  importantInFlight,
  joinedMember,
  legacyRoom,
  link,
  ME,
  ME_ID,
  ME_SEAT,
  MY_KARTA,
  OTHER_KEY,
  ownBody,
  personWord,
  PLATFORM,
  progress,
  replyInFlight,
  roleAsked,
  roleInvite,
  roleOnlyAsk,
  roomFrame,
  said as saidFrame,
  saidInFlight,
  SIB,
  siblingMatrix,
  unknownKind,
  withdraw,
  withheld,
} from "./room-frames.mjs";

// Split registrations across files, as in stand.test.mjs, to bound each CI file's runtime.
const PARTS = 3;
const PART = Number(process.env.ISKRON_OPENCODE_PART ?? 1) - 1;
let registered = 0;
const test = (...args) => (registered++ % PARTS === PART ? nodeTest(...args) : undefined);

const FAKE_BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
const RESUMED_WORD = /сам вернул место|мост вернул /;
const LOST_WORD = /слух (?:был )?потерян/;

function bridgeEnv(name, extra = {}) {
  const log = join(SANDBOX, `${name}.log`);
  const reply = join(SANDBOX, `${name}.reply`);
  const events = join(SANDBOX, `${name}.events`);
  writeFileSync(reply, "");
  writeFileSync(events, "");
  return {
    log,
    reply,
    events,
    env: {
      ISKRON_BRIDGE_PATH: FAKE_BRIDGE,
      FB_LOG: log,
      FB_REPLY: reply,
      FB_EVENTS: events,
      ...extra,
    },
  };
}

const pidsOf = (log) =>
  readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => Number(l.split(/\s+/)[1]));
const pidOf = (log) => pidsOf(log)[0];
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The FB_ENV lines a raised bridge has finished writing — the file exists before its line does. */
const envLines = (log) => {
  try {
    return readFileSync(log, "utf8")
      .split("\n")
      .slice(0, -1)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

/** A file a live bridge may read at any moment, replaced whole: a rewrite in place is read empty now and then. */
const rewrite = (path, text) => {
  writeFileSync(`${path}.next`, text);
  renameSync(`${path}.next`, path);
};

const mixedCatalog = ["orient", "channel", "look", "case", "oracle", "collab"].map((name) => ({
  name: "iskron_" + name,
  description: name,
  inputSchema: { type: "object" },
}));
function seedMixedCatalog() {
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "opencode-tools.json"),
    JSON.stringify({ catalogVersion: 2, tools: mixedCatalog }),
  );
}
const BRIDGE_TOOLS = ["iskron_bridge", "iskron_channel", "iskron_orient"];
const names = (rec) => [...rec.tools().keys()].sort();
const serverTools = (rec) => until(() => names(rec).length === 3, "the server's tools", 8000);

// ── tools ────────────────────────────────────────────────────────────────────

test("every bridge tool stands under its own name, with the server's JSON Schema as its input", async () => {
  const b = bridgeEnv("own-names", { FB_PAGINATE: "1" });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    assert.deepEqual(names(rec), BRIDGE_TOOLS);
    const channel = rec.tools().get("iskron_channel");
    assert.equal(channel.description.split("\n")[0], "Живой канал делателя.");
    assert.deepEqual(channel.input.properties.action.enum, ["connect", "mint", "register"]);
    assert.deepEqual(channel.input.required, ["action"]);
    assert.match(rec.said(), /тулов в сессии: 2 \(с сервера\)/);
    const status = await rec.call("iskron_bridge", {}, "s-0").then((r) => r.content);
    assert.match(status, /тулов iskron_\*: 2/);
    assert.match(
      status,
      /сборка: мост v\S+\+[0-9a-f]{8}, плагин v\S+/,
      "the status names both builds — the doer answers which build holds without reading files",
    );
  } finally {
    await rec.stop();
  }
});

// The plugin is the bridge's handshake client, so clientInfo names the plugin,
// not OpenCode: the host's own version rides to the bridge in its environment
// (ctx.app.version), for attrs.harness_version (#6226). No app — none is claimed.
// ctx.app {name, version, channel} — from the types of @opencode/plugin 2.0.4
// (app.d.ts) only; a live OpenCode's ctx.app is not observed.
// A graph-reading tool is called directly, never from a code-mode script: the agent sees the
// server's answer whole, arrows included, not what its own script kept (#10962, #10952).
test("graph-reading tools stand outside code mode; the others stay in it", async () => {
  const b = bridgeEnv("direct-reads");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    assert.equal(rec.tools().get("iskron_orient").options?.codemode, false);
    assert.equal(rec.tools().get("iskron_channel").options?.codemode, undefined);
  } finally {
    await rec.stop();
  }
});

test("the plugin hands OpenCode's own version to the bridge it raises", async () => {
  const envLog = join(SANDBOX, "host-version.env");
  const b = bridgeEnv("host-version", { FB_ENV: envLog });
  const rec = await plugin(b.env, {
    app: { name: "opencode", version: "2.0.18", channel: "latest" },
  });
  try {
    // The tools may already stand from the previous list (cache), before the
    // bridge has written its first line — wait for the bridge, not the tools.
    await until(() => envLines(envLog).length, "the raised bridge");
    const seen = envLines(envLog);
    assert.equal(seen[0]?.harness_version, "2.0.18", JSON.stringify(seen));
  } finally {
    await rec.stop();
  }
  const bareLog = join(SANDBOX, "host-version-bare.env");
  const bare = await plugin(bridgeEnv("host-version-bare", { FB_ENV: bareLog }).env, {
    app: null,
  });
  try {
    await until(() => envLines(bareLog).length, "the raised bridge");
    const seen = envLines(bareLog);
    assert.equal(seen[0]?.harness_version, null, "no app — the plugin claims no version");
    assert.equal(seen[0]?.skills_root, null, "no establish-mcp among the skills — no set is named");
  } finally {
    await bare.stop();
  }
});

// The plugin's bridge is the home copy, outside any set (#6226): the set it
// names in attrs.skills is the one OpenCode loaded establish-mcp from —
// ctx.skill.list(), as the commands read it — and carries the bridge in its scripts/,
// the same mark the skill reads go by (skillread.ts bridgeRoot).
test("the plugin hands the bridge the root of the skill set that carries establish-mcp", async () => {
  const root = join(SANDBOX, "set-root", "skills");
  const path = join(root, "establish-mcp", "SKILL.md");
  mkdirSync(join(dirname(path), "scripts"), { recursive: true });
  writeFileSync(path, "---\nname: establish-mcp\n---\n");
  writeFileSync(join(dirname(path), "scripts", "iskron.mjs"), "");
  const skills = [
    { id: "builtin", name: "builtin", description: "x", path: "/builtin/x.md", content: "" },
    { id: "establish-mcp", name: "establish-mcp", description: "x", path, content: "" },
  ];
  const envLog = join(SANDBOX, "skills-root.env");
  const rec = await plugin(bridgeEnv("skills-root", { FB_ENV: envLog }).env, { skills });
  try {
    await until(() => envLines(envLog).length, "the raised bridge");
    const seen = envLines(envLog);
    assert.equal(seen[0]?.skills_root, root, JSON.stringify(seen));
  } finally {
    await rec.stop();
  }
});

// The machine's shared OpenCode server (graph @nks/nks-dev, node #14886): `opencode serve
// --service` hands the thread of the environment it was raised in to every session of its own.
// The plugin knows its process by its command line and names it to every bridge it raises.
test("the shared server is known by its command line alone", () => {
  assert.equal(sharedServer(["/opencode", "serve", "--service"]), true);
  assert.equal(sharedServer(["/opencode", "serve", "--stdio", "--port", "0"]), false);
  assert.equal(sharedServer(["/opencode", "--session", "ses_x"]), false);
});

test("the plugin of a shared server names it to the bridge it raises", async () => {
  const envLog = join(SANDBOX, "shared-server.env");
  const argv = process.argv;
  // What OpenCode's shared server is started with — read once, at the plugin's setup.
  process.argv = [argv[0], "/opencode", "serve", "--service"];
  const rec = await plugin(bridgeEnv("shared-server", { FB_ENV: envLog }).env).finally(
    () => (process.argv = argv),
  );
  try {
    await until(() => envLines(envLog).length, "the raised bridge");
    assert.equal(envLines(envLog)[0]?.shared_server, "1", JSON.stringify(envLines(envLog)));
  } finally {
    await rec.stop();
  }
});

test("a plugin that is not the shared server erases the name a shell left it", async (t) => {
  const was = process.env.ISKRON_SHARED_SERVER;
  process.env.ISKRON_SHARED_SERVER = "1"; // the shell's word is not this process's
  t.after(() => {
    if (was === undefined) delete process.env.ISKRON_SHARED_SERVER;
    else process.env.ISKRON_SHARED_SERVER = was;
  });
  const envLog = join(SANDBOX, "shared-server-inherited.env");
  const rec = await plugin(bridgeEnv("shared-server-inherited", { FB_ENV: envLog }).env);
  try {
    await until(() => envLines(envLog).length, "the raised bridge");
    assert.equal(envLines(envLog)[0]?.shared_server, null, JSON.stringify(envLines(envLog)));
  } finally {
    await rec.stop();
  }
});

// The server changed its tools under a live bridge (a rollout), and the bridge
// says notifications/tools/list_changed (#5406): the plugin re-reads the list
// and reloads its transforms — the session sees the new tool without a restart.
test("list_changed from the bridge re-reads the tools and reloads them", async () => {
  const toolsFile = join(SANDBOX, "changed-tools.json");
  const flag = join(SANDBOX, "changed-flag");
  const b = bridgeEnv("list-changed", { FB_TOOLS_FILE: toolsFile, FB_CHANGED: flag });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-lc");
    const channel = {
      name: "iskron_channel",
      description: "Живой канал делателя.",
      inputSchema: { type: "object", properties: { action: { type: "string" } } },
    };
    const fresh = {
      name: "iskron_new",
      description: "Новый тул.",
      inputSchema: { type: "object" },
    };
    writeFileSync(toolsFile, JSON.stringify([channel, fresh]));
    writeFileSync(flag, "");
    await until(() => rec.tools().has("iskron_new"), "the new tool after list_changed");
    assert.match(rec.said(), /сервер сменил тулы/);
  } finally {
    await rec.stop();
    rmSync(join(SANDBOX, "auth", "opencode-tools.json"), { force: true });
  }
});

// The bridge runs from the OpenCode server's cwd, not from the session's working
// copy: the plugin hands iskron_stand the session's directory as cwd, and the
// bridge derives the repository part of the name from it (r5 #5108).
test("iskron_stand is given the session's directory as cwd; an explicit cwd is left alone", async () => {
  const calls = join(SANDBOX, "stand-cwd.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stand-cwd", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      {
        name: "iskron_stand",
        description: "Занять стояние одним вызовом.",
        inputSchema: { type: "object", properties: { realm: { type: "string" } } },
      },
      {
        name: "iskron_orient",
        description: "Ориентация.",
        inputSchema: { type: "object", properties: {} },
      },
    ]),
  });
  // SessionInfo of OpenCode 2 carries the directory under location, not at the
  // top (@opencode/plugin 2.0.4) — the shape skill.list mirrors above.
  const rec = await plugin(b.env, {
    sessions: [
      { id: "s-dir", location: { directory: "/work/of/the-session" } },
      // A subagent in its own worktree that stands gets a bridge of its own
      // (#5154) — and so its own name from its own directory; the root's
      // standing is never renamed by it, because it never touches the root's bridge.
      { id: "s-child", parentID: "s-dir", location: { directory: "/tmp/worktree-of-child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "s-dir");
    await rootHolds(rec, b); // ребёнок встаёт только под местом корня (#6550 п.2)
    await rec.call("iskron_orient", {}, "s-dir");
    await rec.call(
      "iskron_stand",
      { realm: "nks-dev", karta: "#931", cwd: "/said/by/agent" },
      "s-dir",
    );
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "s-unknown");
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "s-child");
    // The bridge's own requests (iskron/resume for a session with a directory)
    // ride the same log; here only the tool calls are judged.
    const sent = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => !c.name.startsWith("iskron/"));
    assert.equal(sent[0].name, "iskron_stand");
    assert.equal(
      sent[0].arguments.cwd,
      "/work/of/the-session",
      "the session's directory rides as cwd — the bridge's own cwd is the server's",
    );
    assert.equal(sent[1].name, "iskron_orient");
    assert.equal(sent[1].arguments.cwd, undefined, "other tools get no cwd");
    assert.equal(sent[2].arguments.cwd, "/said/by/agent", "an explicit cwd is not overridden");
    assert.equal(
      sent[3].arguments.cwd,
      undefined,
      "a session without a directory sends none — the bridge falls back to its cwd",
    );
    assert.equal(
      sent[4].arguments.cwd,
      "/tmp/worktree-of-child",
      "a child session that stands does so through a bridge of its own, under its own directory (#5154)",
    );
  } finally {
    await rec.stop();
  }
});

test("a call is proxied to the bridge and its text comes back as the tool's content", async () => {
  const b = bridgeEnv("proxy");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    writeFileSync(b.reply, "Живой ответ графа");
    const out = await rec.call("iskron_orient", {}, "s-1");
    assert.equal(out.content, "Живой ответ графа");
    writeFileSync(b.reply, "__ERROR__ключ не тот");
    await assert.rejects(
      () => rec.call("iskron_channel", { action: "connect" }, "s-1"),
      /ключ не тот/,
      "a refused tool must surface as a thrown error, not as text",
    );
  } finally {
    await rec.stop();
  }
});

test("cleanup kills every bridge the plugin spawned", async () => {
  const b = bridgeEnv("dispose");
  const rec = await plugin(b.env);
  await serverTools(rec);
  await rec.call("iskron_orient", {}, "s-1");
  await rec.call("iskron_orient", {}, "s-2");
  const pids = pidsOf(b.log);
  assert.equal(pids.length, 2, "two root sessions, two bridges");
  assert.ok(pids.every(alive), "the bridges must be running while the plugin lives");
  await rec.stop();
  await until(() => pids.every((p) => !alive(p)), "every bridge to die after cleanup");
});

test("the spare bridge of an idle location is released once the server's list is in, and a later call raises a fresh one", async () => {
  const b = bridgeEnv("spare-idle", { ISKRON_BRIDGE_IDLE_MS: 200, ISKRON_BRIDGE_REAP_MS: 100 });
  const rec = await plugin(b.env);
  try {
    await until(() => /\(с сервера\)/.test(rec.said()), "the server's list");
    const pid = pidOf(b.log);
    await until(() => !alive(pid), "the idle spare to be released", 3000);
    assert.match((await rec.call("iskron_bridge", {}, "s-idle")).content, /мостов живых: 0/);
    writeFileSync(b.reply, "после простоя");
    assert.equal((await rec.call("iskron_orient", {}, "s-idle")).content, "после простоя");
    assert.equal(pidsOf(b.log).length, 2, "a fresh bridge for the session, not the released one");
  } finally {
    await rec.stop();
  }
});

test("no bridge on the machine: no tools, and the plugin says where it looked", async () => {
  const rec = await plugin({ ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") });
  try {
    assert.equal(rec.tools().size, 0);
    assert.match(rec.said(), /мост не найден/);
    assert.match(rec.said(), /no-such-bridge\.mjs/);
    assert.match(rec.said(), /iskron-bridge\.mjs/, "the home copy must be among the candidates");
  } finally {
    await rec.stop();
  }
});

test("a bridge stuck in someone's browser: tools come from the last list at once, a call waits for it", async () => {
  // First a good run to leave a tools list behind.
  const ok = bridgeEnv("cache-fill", { FB_TOOLS: JSON.stringify(mixedCatalog) });
  const filled = await plugin(ok.env);
  await until(() => filled.tools().has("iskron_collab"), "mixed catalog");
  await filled.stop();
  const b = bridgeEnv("cache-use", { FB_MODE: "mute" });
  const rec = await plugin(b.env);
  try {
    assert.deepEqual(
      names(rec),
      ["iskron_bridge", ...mixedCatalog.map((t) => t.name)].sort(),
      "setup must not wait for the bridge",
    );
    assert.match(rec.said(), /из прошлого списка/);
    // The call must not answer before the bridge does — here, never.
    const call = rec.call("iskron_orient", {}, "s-2");
    let settled = false;
    call.then(
      () => (settled = true),
      () => (settled = true),
    );
    await delay(300);
    assert.equal(settled, false, "a call over a mute bridge must keep waiting, not answer");
  } finally {
    await rec.stop();
  }
});

// A first run with a server but no last list (#8742): the server's list comes after the harness
// would build the first catalog; setup holds it, so the first prompt sees the graph tools.
test("first run with a server and no last list: setup waits for the server's list before the first catalog", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-cold-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir; // no opencode-tools.json there
  const b = bridgeEnv("cold-list", { FB_LIST_DELAY_MS: 600 });
  const t0 = Date.now();
  const rec = await plugin(b.env);
  try {
    assert.deepEqual(names(rec), BRIDGE_TOOLS, "the first catalog must carry the server's tools");
    assert.ok(
      Date.now() - t0 < 5000,
      `setup waits for the list, not for the cap: ${Date.now() - t0} ms`,
    );
  } finally {
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
    delete process.env.FB_LIST_DELAY_MS; // the plugin's env stays in the process: later bridges answer at once
  }
});

test("first run with no last list and the server unreachable: a failed first list ends the wait, not the cap", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-cold-net-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir; // no opencode-tools.json there
  const b = bridgeEnv("cold-net", { FB_MODE: "net", FB_NET_UP: join(SANDBOX, "cold-net.up") });
  const t0 = Date.now();
  const rec = await plugin(b.env);
  try {
    assert.ok(Date.now() - t0 < 5000, `setup must not wait for the cap: ${Date.now() - t0} ms`);
    assert.deepEqual(
      names(rec),
      ["iskron_bridge"],
      "no server, no graph tools — the status tool names why",
    );
  } finally {
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
    delete process.env.FB_MODE; // the plugin's env stays in the process
    delete process.env.FB_NET_UP;
  }
});

// Поля ответа по запросу (#6637, #6731): плагин объявляет iskron/structured мосту —
// иначе мост их срезает, как харнесу без ключа; iskron/halts — он подтверждает стоп приказа (#7519).
test("the plugin asks the bridge for response fields in its handshake and declares its halts", async () => {
  const caps = join(SANDBOX, "fields.caps");
  writeFileSync(caps, "");
  const b = bridgeEnv("fields", { FB_INIT_CAPS: caps });
  const rec = await plugin(b.env);
  try {
    await until(() => readFileSync(caps, "utf8").trim(), "the handshake", 8000);
    const seen = readFileSync(caps, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(
      seen[0],
      {
        experimental: {
          "iskron/structured": {},
          "iskron/halts": {},
          "compact-counts": { version: 1 },
          // its wakes close with the missed hints (#6751): the bridge-local key, never the server's
          "iskron/hints-wake": {},
          // the stages of work its calls are told by (#14597): the rest go with the start
          // and that it keeps the start before the agent itself (#14818)
          stages: { calls: ["branch", "edit", "push", "merge", "subagent"], start: "kept" },
        },
      },
      JSON.stringify(seen),
    );
  } finally {
    await rec.stop();
  }
});

// A handshake refused for good (the network, a session the server closed) is
// repeated with a growing pause, not every AUTH_POLL_MS: in the field one bridge
// re-handshook every 2 s for an hour, up to 1607 times.
test("a handshake refused not for a login is repeated with a growing pause, not at the poll rate", async () => {
  const inits = join(SANDBOX, "backoff.inits");
  writeFileSync(inits, "");
  const b = bridgeEnv("backoff", { FB_MODE: "net", FB_INITS: inits, ISKRON_MCP_AUTH_POLL_MS: 50 });
  const rec = await plugin(b.env);
  try {
    await delay(1600);
    const count = readFileSync(inits, "utf8").split("\n").filter(Boolean).length;
    assert.ok(count >= 2, `the handshake is still repeated (${count})`);
    // 50 ms apart would be ~30 in 1.6 s; doubling from 50 ms is 6 at most.
    assert.ok(count <= 8, `the handshake was repeated at the poll rate: ${count} in 1.6 s`);
  } finally {
    await rec.stop();
  }
});

// The pause comes before a repeat, not after it: once the network is back, the
// repeat that succeeds leads to the tools at once instead of sitting out one more
// (growing) pause first.
test("once the network is back, the tools come right after the handshake that succeeds, not a pause later", async () => {
  const inits = join(SANDBOX, "netup.inits");
  const up = join(SANDBOX, "netup.flag");
  writeFileSync(inits, "");
  rmSync(up, { force: true });
  const b = bridgeEnv("netup", {
    FB_MODE: "net",
    FB_NET_UP: up,
    FB_INITS: inits,
    ISKRON_MCP_AUTH_POLL_MS: 200,
  });
  const rec = await plugin(b.env);
  try {
    const count = () => readFileSync(inits, "utf8").split("\n").filter(Boolean).length;
    await until(() => count() >= 5, "five refused handshakes", 8000);
    writeFileSync(up, ""); // the network is back
    const t0 = Date.now();
    await until(() => /тулов в сессии: \d+ \(с сервера\)/.test(rec.said()), "the tools", 10000);
    const waited = Date.now() - t0;
    // Doubling from 200 ms: the pause due now is 3.2 s; a pause after the good
    // handshake would add the rest of the current one on top (~4.8 s in all).
    assert.ok(waited < 4000, `the tools came ${waited} ms after the network was back`);
  } finally {
    await rec.stop();
  }
});

// A bridge that died is replaced at once, not after the retry pause: meanwhile the
// dead one would be the spare a new session gets, and its first call would fail.
test("a spare bridge that died is replaced at once: the next session's call goes through a live bridge", async () => {
  seedMixedCatalog();
  const once = join(SANDBOX, "die-once.flag");
  writeFileSync(once, "");
  const b = bridgeEnv("die-once", { FB_DIE_ONCE: once, ISKRON_MCP_AUTH_POLL_MS: 5000 });
  const rec = await plugin(b.env);
  try {
    await until(
      () => existsSync(b.log) && pidsOf(b.log).length >= 1 && !alive(pidOf(b.log)),
      "the first bridge to die",
    );
    await delay(300); // the plugin sees the death; the retry pause (5 s) is far from over
    const t0 = Date.now();
    const got = await rec.call("iskron_orient", {}, "s-after-death");
    assert.ok(typeof got.content === "string", "the call went through a live bridge");
    assert.ok(Date.now() - t0 < 3000, "the call did not wait for the retry pause");
  } finally {
    await rec.stop();
  }
});

// A bridge with no grant answers every request -32001 «authorization required»
// and keeps its browser flow listening on loopback until the human finishes.
// Stopping it then kills the callback: the login goes through at the server and
// the redirect lands on a refused connection.

test("first run without a grant and without a last list: setup returns at once, iskron_bridge names the login, the tools come after it", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-fresh-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir; // no opencode-tools.json there
  const authed = join(SANDBOX, "first-login.authed");
  const b = bridgeEnv("first-login", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const t0 = Date.now();
  const rec = await plugin(b.env);
  try {
    assert.ok(Date.now() - t0 < 5000, `setup must not wait for the login: ${Date.now() - t0} ms`);
    assert.deepEqual(names(rec), ["iskron_bridge"], "the status tool is there before the login");
    await until(() => /нужен вход/.test(rec.said()), "the login line");
    assert.match(rec.said(), /127\.0\.0\.1:43265\/authorize/, "the line names the login link");
    const status = (await rec.call("iskron_bridge", {}, "s-login")).content;
    assert.match(status, /вход: НЕ ВЫПОЛНЕН/);
    assert.match(
      status,
      /127\.0\.0\.1:43265\/authorize/,
      "the session can learn the address itself",
    );
    assert.match(status, /ssh -L/, "a headless machine is told the way in");
    await delay(400);
    const pid = pidOf(b.log);
    assert.ok(alive(pid), "the bridge holding the browser flow must not be stopped");
    assert.equal(pidsOf(b.log).length, 1, "the login is waited for, not restarted");
    writeFileSync(authed, "");
    writeFileSync(join(authDir, "fake_grant.json"), "{}"); // the grant lands next to the tools cache
    await serverTools(rec);
    writeFileSync(b.reply, "ответ после входа");
    const out = await rec.call("iskron_orient", {}, "s-login");
    assert.equal(out.content, "ответ после входа");
    assert.equal(pidsOf(b.log).length, 1, "the first session takes the bridge that saw the login");
    assert.match((await rec.call("iskron_bridge", {}, "s-login")).content, /вход: есть/);
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// The bridge names the same login's sign-in page with a code (#6570): the
// plugin re-tells the login in its own words and must not drop it — on a
// machine without a browser it is the only way in.
test("a login the bridge also offers from another device: the line and the status name the page with the code", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-device-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "device-login.authed");
  const page = "https://auth.example/device?code=FAKE1234";
  const b = bridgeEnv("device-login", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE: page,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    await until(() => /нужен вход/.test(rec.said()), "the login line");
    assert.ok(rec.said().includes(page), "the line names the page with the code");
    const status = (await rec.call("iskron_bridge", {}, "s-device")).content;
    assert.ok(status.includes(page), "the status names it too");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// A code lives about five minutes; the bridge issues the next one and rewrites
// the login's record beside the grant, or a caller that found it dying puts
// one beside the record. The plugin hears either and asks again — the line and
// the status name the new page, never a dead one.
test("a new code from the bridge: the plugin re-tells the login with the new page", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-device-renew-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "device-renew.authed");
  const deviceFile = join(SANDBOX, "device-renew.page");
  const record = join(authDir, "mcp.example_x.json.auth-pending");
  const first = "https://auth.example/device?code=OLD11111";
  const next = "https://auth.example/device?code=NEW22222";
  writeFileSync(deviceFile, first);
  writeFileSync(record, "{}");
  const b = bridgeEnv("device-renew", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE_FILE: deviceFile,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    await until(() => rec.said().includes(first), "the first page");
    writeFileSync(deviceFile, next);
    writeFileSync(record, JSON.stringify({ device: { link: next } }));
    await until(() => rec.said().includes(next), "the new page in a new line");
    const status = (await rec.call("iskron_bridge", {}, "s-device-renew")).content;
    assert.ok(status.includes(next), "the status names the new page");
    assert.ok(!status.includes(first), "and not the dead one");
    const third = "https://auth.example/device?code=THIRD333";
    writeFileSync(deviceFile, third);
    writeFileSync(`${record}.device`, JSON.stringify({ code: { link: third } }));
    await until(() => rec.said().includes(third), "the code a caller put beside the record");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// No client for sign-in by code on the server (#6619): the bridge offers no code
// and says why — the plugin passes that word on, beside the tunnel and token.
test("no code because the server has no client: the line and the status name the operator's move", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-device-unset-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "device-unset.authed");
  const word =
    "вход по коду на этом сервере не настроен: нет клиента iskron-bridge — ход оператора сервера авторизации";
  const b = bridgeEnv("device-unset", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE_UNSET: word,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    await until(() => /нужен вход/.test(rec.said()), "the login line");
    assert.ok(rec.said().includes(word), `the line names the word: ${rec.said()}`);
    assert.ok(!/с другого устройства/.test(rec.said()), "no page with a code is promised");
    const status = (await rec.call("iskron_bridge", {}, "s-device-unset")).content;
    assert.ok(status.includes(word), "the status names it too");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// The bridge names the code's end and holds the code to it: a code with under a
// minute left is still the one the human was given, and the plugin does not
// ask past it — a new page would make theirs dead. Once the end has passed the
// plugin asks again by itself; the bridge's answer to that is a fresh code.
test("a code with under a minute left stays told: the plugin does not ask for another", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-device-last-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "device-last.authed");
  const deviceFile = join(SANDBOX, "device-last.page");
  const first = "https://auth.example/device?code=LAST1111";
  const next = "https://auth.example/device?code=EARLY222";
  writeFileSync(deviceFile, first);
  writeFileSync(join(authDir, "mcp.example_x.json.auth-pending"), "{}");
  const b = bridgeEnv("device-last", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE_FILE: deviceFile,
    FB_DEVICE_LEFT_S: 30,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    await until(() => rec.said().includes(first), "the first page");
    writeFileSync(deviceFile, next);
    await delay(600);
    assert.ok(!rec.said().includes(next), "no other page while the told one lives");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

test("a code past its end: the plugin asks again and tells the fresh page", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-device-dying-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "device-dying.authed");
  const deviceFile = join(SANDBOX, "device-dying.page");
  const first = "https://auth.example/device?code=DYING111";
  const next = "https://auth.example/device?code=FRESH222";
  writeFileSync(deviceFile, first);
  writeFileSync(join(authDir, "mcp.example_x.json.auth-pending"), "{}");
  const b = bridgeEnv("device-dying", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    FB_DEVICE_FILE: deviceFile,
    FB_DEVICE_LEFT_S: -1,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    await until(() => rec.said().includes(first), "the first page");
    assert.match(rec.said(), /до \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC/, "the line names the end");
    writeFileSync(deviceFile, next);
    await until(() => rec.said().includes(next), "the fresh page, with no record change");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

test("a last list and no grant: tools come from the list, a call refuses with the address instead of hanging, and passes after the login", async () => {
  seedMixedCatalog();
  const authed = join(SANDBOX, "cached-login.authed");
  const b = bridgeEnv("cached-login", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    ISKRON_MCP_AUTH_POLL_MS: 50,
  });
  const rec = await plugin(b.env);
  try {
    assert.match(rec.said(), /из прошлого списка/);
    await until(() => /нужен вход/.test(rec.said()), "the login line");
    await assert.rejects(
      () => rec.call("iskron_orient", {}, "s-cached"),
      /127\.0\.0\.1:43265\/authorize/,
      "a call before the login must hand the agent the address, not wait for a human it cannot reach",
    );
    writeFileSync(authed, "");
    writeFileSync(join(process.env.ISKRON_BRIDGE_AUTH_DIR, "fake_grant.json"), "{}");
    await until(() => /с сервера/.test(rec.said()), "the server's list after the login", 8000);
    writeFileSync(b.reply, "ответ после входа");
    assert.equal((await rec.call("iskron_orient", {}, "s-cached")).content, "ответ после входа");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
  }
});

test("a login met again later in the same process is announced again, not swallowed", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-again-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "again.authed");
  const grant = join(authDir, "fake_grant.json");
  const b = bridgeEnv("again", { FB_MODE: "auth", FB_AUTHED: authed, ISKRON_MCP_AUTH_POLL_MS: 50 });
  const rec = await plugin(b.env);
  const lines = () => (rec.said().match(/нужен вход/g) ?? []).length;
  try {
    await until(() => lines() === 1, "the first login line");
    writeFileSync(authed, "");
    writeFileSync(grant, "{}");
    await serverTools(rec);
    writeFileSync(b.reply, "ответ");
    await rec.call("iskron_orient", {}, "s-first");
    // The grant dies mid-work: the next root session's bridge meets the login again.
    rmSync(authed);
    rmSync(grant);
    await assert.rejects(() => rec.call("iskron_orient", {}, "s-second"), /нужен вход/);
    await until(() => lines() === 2, "the second login line");
    writeFileSync(authed, "");
    writeFileSync(grant, "{}");
    let out = null;
    for (const deadline = Date.now() + 5000; out === null && Date.now() < deadline;) {
      out = await rec.call("iskron_orient", {}, "s-second").catch(() => null);
      if (out === null) await delay(50);
    }
    assert.ok(out, "the second session's call must pass after the login");
    assert.equal(out.content, "ответ");
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// ── channel ──────────────────────────────────────────────────────────────────

const frame = (body) => ({
  type: "message",
  id: "msg-1",
  body,
  provenance: {
    from_standing: "@alari:telegram-bot",
    from_karta_seq: 1226,
    auth: "pat",
    via: "hook",
  },
});
// Synthetic held events here model an explicit caller; service-return probes override automatic.
const event = (kind, extra) =>
  JSON.stringify({ kind, ...(kind === "held" ? { automatic: false } : {}), ...extra }) + "\n";

/**
 * Корень держит место — его мост сказал «held» с местом: только под ним ребёнок
 * встаёт (своим спутником, #6550 п.2). pid — мост корня (по умолчанию первый поднятый).
 */
async function rootHolds(rec, b, { pid = pidOf(b.log), key = "k-root", place = ROOT_PLACE } = {}) {
  appendFileSync(`${b.events}.${pid}`, event("held", { key, place }));
  await until(() => rec.said().includes(`мост держит место ${key}`), `the root's held ${key}`);
}

test("each root session gets its own bridge, and a frame goes to the session whose bridge brought it", async () => {
  const b = bridgeEnv("frame");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-a");
    await rec.call("iskron_channel", { action: "connect" }, "s-b");
    const [pidA, pidB] = pidsOf(b.log);
    assert.ok(pidA && pidB && pidA !== pidB, "two sessions must stand on two bridges");
    appendFileSync(
      `${b.events}.${pidA}`,
      event("frame", { frame: { type: "hello", pending: 0 }, raw: "{}" }),
    );
    await until(() => /канал слушает/.test(rec.said()), "the hello line");
    assert.equal(rec.prompts.length, 0, "hello must not wake the agent");
    appendFileSync(`${b.events}.${pidB}`, event("frame", { frame: frame("для второй"), raw: "" }));
    const first = { ...frame("для первой"), ...delivery("msg-1") };
    appendFileSync(`${b.events}.${pidA}`, event("frame", { frame: first, raw: "" }));
    await until(() => rec.prompts.length === 2, "both frames to be prompted");
    const to = Object.fromEntries(rec.prompts.map((p) => [p.sessionID, p.text]));
    assert.match(to["s-a"], /для первой/);
    assert.match(to["s-b"], /для второй/);
    assert.equal(
      rec.prompts[0].delivery,
      "steer",
      "a live frame steers into the running turn; queue would surface one frame per turn (#5233)",
    );
    assert.equal(
      to["s-a"],
      `роль #1226 (@alari:telegram-bot)\nдля первой\nответ: iskron_channel(action="send", realm=r5, karta=1226, standing=@alari:telegram-bot, in_reply_to=${wordSeq("msg-1")}, text=…)\nкарточек к тебе без ответа: неизвестно`,
      "who speaks and the text once — short (#6081); a direct word names its reply door (#9128)",
    );
  } finally {
    await rec.stop();
  }
});

test("a subagent session works through its root's bridge", async () => {
  const b = bridgeEnv("subagent");
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", time: { updated: 1 } },
      { id: "child", parentID: "root", time: { updated: 2 } },
      { id: "grandchild", parentID: "child", time: { updated: 3 } },
    ],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "root");
    await rec.call("iskron_orient", {}, "child");
    assert.equal(pidsOf(b.log).length, 1, "the child must not raise a bridge of its own");
    // The birth event names the PARENT, not the root: a grandchild announced
    // this way must still resolve to the root's bridge (#5294, finding 4).
    rec.emit({ type: "session.created", data: { sessionID: "child", parentID: "root" } });
    rec.emit({ type: "session.created", data: { sessionID: "grandchild", parentID: "child" } });
    await delay(100);
    await rec.call("iskron_orient", {}, "grandchild");
    assert.equal(pidsOf(b.log).length, 1, "a grandchild must not raise a bridge of its own either");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: { type: "message", body: "x" }, raw: "" }),
    );
    await until(() => rec.prompts.length === 1, "the frame to be prompted");
    assert.equal(
      rec.prompts[0].sessionID,
      "root",
      "the frame goes to the root, never the subagent",
    );
  } finally {
    await rec.stop();
  }
});

// #6574: the count waiting for a prompt is the root's; a subagent's prompt does not carry it away.
test("the root's counts ride the root's next prompt, never a subagent's", async () => {
  const b = bridgeEnv("ride-child");
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", time: { updated: 1 } },
      { id: "child", parentID: "root", time: { updated: 2 } },
    ],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "root");
    const f = progress();
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: f, raw: JSON.stringify(f) }),
    );
    await delay(BATCH_MS * 4);
    assert.equal(rec.prompts.length, 0, "a count wakes no turn");
    const child = await rec.prompt("child", "бриф");
    assert.equal(child, "бриф", `the root's count rode into the subagent's prompt:\n${child}`);
    const earlier = rec.messages("root");
    const root = await rec.promptRaw("root", "go");
    assert.equal(root, "go", "counts do not change the persisted input");
    assert.equal(await rec.context("root", "compaction"), "", "compaction preserves counts");
    assert.equal(
      await rec.context("root", "context", earlier),
      "",
      "an earlier request cannot take a later prompt's counts",
    );
    assert.match(
      await rec.context("root"),
      /^\[iskron\] №7 \(realm="r5"\) «Стенд»: записей 1, тебе 0/,
    );
    assert.equal(await rec.context("root"), "", "counts ride once");
  } finally {
    await rec.stop();
  }
});

test("a frame from a bridge nobody owns yet goes to the freshest root session the plugin has seen", async () => {
  const b = bridgeEnv("root");
  const rec = await plugin(b.env, {
    sessions: [
      { id: "old", time: { updated: 1 } },
      { id: "child", parentID: "old", time: { updated: 9 } },
      { id: "fresh", time: { updated: 5 } },
    ],
  });
  try {
    await serverTools(rec);
    // No session list in OpenCode 2: the plugin learns sessions from session.created.
    rec.emit({ type: "session.created", data: { sessionID: "old" } });
    rec.emit({ type: "session.created", data: { sessionID: "fresh" } });
    await delay(50);
    // A subagent's birth names its parent in the event itself and refreshes that root.
    rec.emit({ type: "session.created", data: { sessionID: "child", parentID: "old" } });
    await delay(50);
    appendFileSync(b.events, event("frame", { frame: { type: "message", body: "x" }, raw: "" }));
    await until(() => rec.prompts.length === 1, "the frame to be prompted");
    assert.equal(
      rec.prompts[0].sessionID,
      "old",
      "the freshest ROOT seen — a subagent is never the addressee",
    );
  } finally {
    await rec.stop();
  }
});

test("a frame for an archived session is logged, never re-addressed to another root", async () => {
  const b = bridgeEnv("archived");
  const sessions = [
    { id: "holder", time: { updated: 1 } },
    { id: "other", time: { updated: 2 } },
  ];
  const gone = new Set();
  const rec = await plugin(b.env, { sessions, gone });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "holder");
    rec.emit({ type: "session.created", data: { sessionID: "other" } });
    await delay(50);
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: frame("живому"), raw: "" }),
    );
    await until(() => rec.prompts.length === 1, "the first frame");
    assert.equal(rec.prompts[0].sessionID, "holder");
    assert.match(rec.said(), /кадр msg-1 вложен в сессию holder/, "delivery is visible in the log");
    // The holder's session goes to the archive behind the agent's back.
    sessions[0].time.archived = Date.now();
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: frame("после архива"), raw: "" }),
    );
    await until(() => /сессия holder закрыта или в архиве/.test(rec.said()), "the refusal");
    assert.equal(rec.prompts.length, 1, "a frame is not redirected into another session");
    // Nothing live at all — the other session is deleted (get throws): still no delivery.
    gone.add("other");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: frame("некуда"), raw: "" }),
    );
    await delay(200);
    assert.equal(rec.prompts.length, 1);
  } finally {
    await rec.stop();
  }
});

test("a frame with no session seen at all is said aloud, not lost silently", async () => {
  const b = bridgeEnv("nobody");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    appendFileSync(b.events, event("frame", { frame: { type: "message", body: "x" }, raw: "" }));
    await until(() => /ВЛОЖИТЬ НЕКУДА/.test(rec.said()), "the loud refusal");
    assert.equal(rec.prompts.length, 0);
    assert.match(rec.said(), /запись дела остаётся в деле \(iskron_case history\)/);
    assert.ok(
      !/истории стояния/.test(rec.said()),
      "no pointer to the channel log the server drops (#7636)",
    );
  } finally {
    await rec.stop();
  }
});

// The end gate: a session the host did not answer about is not known to be live — it may be
// over. The frame is held: no turn opens in it, the word names the session and the frame.
test("a direct word for a session the host did not answer about is held: no turn, a word to stderr", async () => {
  const b = bridgeEnv("unanswered");
  const faults = { getFails: 1000 };
  const rec = await plugin(b.env, {
    sessions: [{ id: "holder", time: { updated: 1 } }],
    faults,
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "holder");
    await delay(50);
    // The lookup fails another way than "no such session" (a storage hiccup, a session still
    // loading): the host said no word of an end — and no word of life.
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: frame("слово без ответа хоста"), raw: "" }),
    );
    await delay(300);
    assert.equal(rec.prompts.length, 0, "no turn in a session not known to be live");
    assert.match(rec.said(), /сессия holder — неизвестно, жива ли/, "the held word");
    assert.doesNotMatch(rec.said(), /закрыта или в архиве/, "an error is not read as an end");
  } finally {
    await rec.stop();
  }
});

test("settled hearing loss and return do not prompt an idle live session", async () => {
  const b = bridgeEnv("quiet-return-17");
  const rec = await plugin(b.env, { sessions: [{ id: "quiet-return-17" }] });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "quiet-return-17");
    const events = `${b.events}.${pidOf(b.log)}`;
    appendFileSync(events, event("lost", { text: "hearing lost 17" }));
    appendFileSync(events, event("resumed", { text: "hearing returned 17" }));
    await until(() => /hearing returned 17/.test(rec.said()), "the return in the log");
    assert.deepEqual(rec.prompts, [], "service loss and return must not wake a turn");
    appendFileSync(events, event("frame", { frame: { type: "message", body: "live word 17" } }));
    await until(() => rec.prompts.length === 1, "a real word wakes the idle session");
    assert.equal(rec.prompts[0].sessionID, "quiet-return-17");
  } finally {
    await rec.stop();
  }
});

// #11338: a delivery event — the plugin reloaded by an update, hearing lost and returned by the
// bridge itself — over several finished sessions that still hold seats opens no turn in any of
// them; the one word an agent gets is a return that failed, and only in its own session.
test("a reload with hearing lost and returned over three idle seated sessions wakes none; only a failed return speaks", async () => {
  const ids = ["fin-1", "fin-2", "fin-3"];
  const sessions = ids.map((id) => ({ id, location: { directory: `/work/${id}` } }));
  const b = bridgeEnv("finished-three");
  const first = await plugin(b.env, { sessions });
  try {
    await serverTools(first);
    for (const id of ids) {
      await first.call("iskron_channel", { action: "connect" }, id);
      const pid = pidsOf(b.log).at(-1);
      appendFileSync(`${b.events}.${pid}`, event("held", { key: `${id}--931--nks-dev` }));
      await until(() => first.said().includes(`мост держит место ${id}--931--nks-dev`), id);
    }
  } finally {
    await first.stop();
  }
  const answer = join(SANDBOX, "finished-three.answer");
  writeFileSync(answer, JSON.stringify({ resumed: true, pending: 0, word: "возврат места" }));
  const before = pidsOf(b.log).length;
  const second = await plugin({ ...b.env, FB_RESUME: answer }, { keepMarker: true, sessions });
  try {
    await serverTools(second);
    await until(() => pidsOf(b.log).length >= before + ids.length, "the bridges back", 10_000);
    for (const pid of pidsOf(b.log).slice(before)) {
      appendFileSync(`${b.events}.${pid}`, event("lost", { text: `hearing lost ${pid}` }));
      appendFileSync(`${b.events}.${pid}`, event("resumed", { text: `hearing back ${pid}` }));
    }
    await delay(800);
    assert.deepEqual(second.prompts, [], "no turn in any finished session");
    assert.deepEqual(second.synthetics, [], "nothing laid into any finished session");
    const pid = pidsOf(b.log).at(-1);
    appendFileSync(`${b.events}.${pid}`, event("return_failed", { text: "место не вернулось" }));
    await until(
      () => second.prompts.length + second.synthetics.length >= 1,
      "the failed return's word",
    );
    await delay(300);
    const words = [...second.prompts, ...second.synthetics];
    assert.equal(words.length, 1, JSON.stringify(words));
    assert.match(words[0].text, /не вернулось/);
  } finally {
    await second.stop();
  }
});

test("an idle-expired seat (4002) is loud: an error line and a prompt that names the move", async () => {
  const b = bridgeEnv("dead");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-holder");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("dead", { code: 4002 }));
    await until(() => rec.prompts.length === 1, "the dead-seat prompt");
    assert.equal(rec.prompts[0].sessionID, "s-holder");
    assert.match(rec.prompts[0].text, /4002 — место погасло по простою/);
    assert.match(rec.prompts[0].text, /iskron_stand тем же именем/);
    assert.doesNotMatch(rec.prompts[0].text, /mint|токен мёртв/, "4002 is no dead token");
    assert.match(rec.said(), /\[iskron\/error\] .*погасло по простою/, "the human must see it too");
  } finally {
    await rec.stop();
  }
});

// #7440 п.2: the owner took the seat off (4001, kind "stopped") — the session's running turn is
// interrupted, its waiting words dropped, and the stop word goes to the human; nothing prompts
// the session, the hearing watch lets it go. #7585: OpenCode admits every synthetic, steer or
// queue, into the session's inbox, and a later turn takes it — so the model reads the stop word
// from the request's context, and only while the session stays stopped: nothing waits in the
// inbox, and after an explicit stand no stale stop word comes.
for (const busy of [true, false])
  test(`the owner's stop of a ${busy ? "busy" : "waiting"} session interrupts its turn and wakes nothing`, async () => {
    const b = bridgeEnv(`stopped-${busy ? "busy" : "idle"}`);
    const rec = await plugin(b.env);
    const system = async (sessionID) => {
      const req = { sessionID, system: [], messages: [] };
      for (const cb of rec.hooks.context ?? []) await cb(req);
      return req.system.map((p) => p.text).join("\n");
    };
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, "s-stop");
      const pid = pidOf(b.log);
      if (busy)
        rec.emit({
          type: "session.status",
          data: { sessionID: "s-stop", status: { type: "busy" } },
        });
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(`${b.events}.${pid}`, event("stopped", { code: 4001, key: "k", text }));
      await until(() => rec.interrupts.length === 1, "the interrupt of the session's turn");
      assert.deepEqual(rec.interrupts[0], { sessionID: "s-stop", resume: false });
      assert.match(rec.said(), /\[iskron\/error\] Искрон: место proba снято/, "the human hears it");
      await delay(100);
      assert.deepEqual(rec.synthetics, [], "the stop word does not wait in the session's inbox");
      assert.match(
        await system("s-stop"),
        /снято \(человеком\) — ты остановлен[\s\S]*iskron_stand/,
        "a turn of the stopped session reads the stop word in its context",
      );
      assert.equal(await system("s-other"), "", "another session reads no stop word");
      // Nothing of the channel wakes the stopped session afterwards: no frame, batch, tact,
      // stale burst, resumed or loud word — until it stands again by an explicit call (held).
      const late = [
        event("frame", { frame: { type: "message", id: "late-1", body: "после стопа" } }),
        tactBurst(9),
        event("backlog", { frames: [{ id: "b1" }], marks: ["b1"], text: "Побудка: кадров 1" }),
        event("stale", { frames: [{ id: "s1" }], text: "Лежалых кадров: 1" }),
        event("resumed", { text: "место возвращено" }),
        event("evicted", { code: 4000, text: "отняли" }),
      ];
      for (const e of late) appendFileSync(`${b.events}.${pid}`, e);
      await delay(400);
      assert.equal(rec.prompts.length, 0, `the stop wakes no turn: ${JSON.stringify(rec.prompts)}`);
      assert.deepEqual(rec.synthetics, [], "nothing lies in the session's inbox");
      assert.doesNotMatch(await system("s-stop"), /connect/, "a stop never calls connect");
      assert.match(rec.said(), /не вложен — сессия s-stop остановлена снятием места/);
      appendFileSync(`${b.events}.${pid}`, event("held", { key: "k", automatic: false }));
      appendFileSync(
        `${b.events}.${pid}`,
        event("frame", { frame: { type: "message", id: "after-stand", body: "снова на месте" } }),
      );
      await until(() => rec.prompts.length === 1, "delivery after an explicit stand");
      assert.equal(rec.prompts[0].sessionID, "s-stop");
      assert.match(rec.prompts[0].text, /снова на месте/);
      assert.equal(await system("s-stop"), "", "no stale stop word after the explicit stand");
      assert.deepEqual(rec.synthetics, [], "no stale stop word after the explicit stand");
    } finally {
      await rec.stop();
    }
  });

test("scoped stop: taking a seat off leaves history and client passive without archive", async () => {
  const b = bridgeEnv("passive-seat");
  const rec = await plugin(b.env, { app: { name: "opencode", version: "2.2.7" } });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "passive-seat");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("stopped", { key: "k", text: "removed" }));
    await until(() => rec.interrupts.length === 1, "interrupt");
    await delay(1500);
    assert.deepEqual(rec.archives, [], "seat removal must not archive or close the client");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("frame", { frame: { type: "message", id: "late", body: "late" } }),
    );
    await delay(200);
    assert.equal(rec.prompts.length, 0, "late frame must not revive the stopped session");
  } finally {
    await rec.stop();
  }
});

test("scoped stop: terminal ack waits for archive and reports archive refusal", async () => {
  const calls = join(SANDBOX, "scoped-archive.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("scoped-archive", { FB_CALLS: calls });
  let open;
  const updateGate = new Promise((r) => (open = r));
  const rec = await plugin(b.env, {
    app: { name: "opencode", version: "2.2.7" },
    sessions: [{ id: "scoped-archive", time: {} }],
    faults: { updateGate, updateFails: true },
  });
  const halted = () => callsIn(calls).filter((c) => c.name === "iskron/halted");
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "scoped-archive");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("stopped", { key: "k", text: "stop", order: "scoped" }),
    );
    await until(() => rec.archives.length === 1, "archive request");
    await delay(200);
    assert.equal(halted().length, 0, "interrupt alone is not a full-stop confirmation");
    open();
    await until(() => halted().length === 1, "failed terminal ack");
    assert.deepEqual(halted()[0].arguments, {
      order: "scoped",
      ok: false,
      code: "interrupt_confirmed_archive_refused",
    });
  } finally {
    open();
    await rec.stop();
  }
});

test("scoped stop: stand in another instance cancels only the pending archive generation", async () => {
  const sid = "scoped-cross-instance";
  const sessions = [{ id: sid, time: {} }];
  let open;
  const gate = new Promise((r) => (open = r));
  const a = bridgeEnv("scoped-cross-A"),
    b = bridgeEnv("scoped-cross-B");
  const app = { name: "opencode", version: "2.2.7" };
  // One root has one owner in the process (#11463): the other instance gets it by a move.
  const A = await plugin(a.env, { app, sessions, location: LOC_A, faults: { updateGate: gate } });
  const B = await plugin(b.env, { app, sessions, location: LOC_B, keepMarker: true });
  try {
    await serverTools(A);
    await serverTools(B);
    await A.call("iskron_channel", { action: "connect" }, sid);
    appendFileSync(
      `${a.events}.${pidOf(a.log)}`,
      event("stopped", { order: "cross-stop", key: "a", text: "stop" }),
    );
    await until(() => A.archives.length === 1, "old archive in flight");
    const moved = { type: "session.moved", data: { sessionID: sid, location: LOC_B } };
    A.emit(moved);
    B.emit(moved);
    await B.call("iskron_channel", { action: "connect" }, sid);
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "b" }));
    await until(() => /мост держит место b/.test(B.said()), "new explicit stand");
    open();
    await until(
      () => B.archives.some((a) => a.archived === false),
      "unarchive queued by the other instance",
    );
    await delay(100);
    assert.equal(
      sessions[0].time.archived,
      undefined,
      "late archive must not overwrite the new stand",
    );
  } finally {
    open();
    await B.stop();
    await A.stop();
  }
});

// #9256: a stopped agent's session closes in the harness, not only its turn — archived on
// OpenCode 2.2 on (not removed: its journal stays readable), out of the archive on an explicit
// stand; an older host or a refused archive is said to the human: the session is left open.
for (const [host, faults] of [
  ["2.2.1", {}],
  ["2.2.1", { updateFails: true }],
  ["2.0.18-probe", {}],
])
  test(`the full stop on OpenCode ${host}${faults.updateFails ? " refusing the archive" : ""} ${host === "2.2.1" && !faults.updateFails ? "archives the session, the stand takes it out" : "says the session is left open"}`, async () => {
    const b = bridgeEnv(`stopped-archive-${host}-${!!faults.updateFails}`);
    const rec = await plugin(b.env, {
      app: { name: "opencode", version: host, channel: "latest" },
      sessions: [{ id: "s-arch", time: {} }],
      faults,
    });
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, "s-arch");
      const pid = pidOf(b.log);
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${pid}`,
        event("stopped", { order: "archive-order", key: "k", text }),
      );
      await until(() => rec.interrupts.length === 1, "the interrupt of the session's turn");
      if (host === "2.2.1" && !faults.updateFails) {
        await until(() => rec.archives.length === 1, "the archive of the stopped session");
        assert.deepEqual(rec.archives[0], { sessionID: "s-arch", archived: true });
        // Archived is not closed (owner, case №2400 [12]): no client found — the window is named open.
        await until(
          () => /s-arch остановлена, но её окно осталось открытым — клиента/.test(rec.said()),
          "the word of the open window",
        );
        appendFileSync(`${b.events}.${pid}`, event("held", { key: "k" }));
        await until(() => rec.archives.length === 2, "out of the archive on the explicit stand");
        assert.deepEqual(rec.archives[1], { sessionID: "s-arch", archived: false });
      } else {
        await until(
          () => /сессия s-arch остановлена, но её окно осталось открытым/.test(rec.said()),
          "the word of the open session",
        );
        if (faults.updateFails) assert.match(rec.said(), /осталось открытым — archive_refused/);
        else assert.equal(rec.archives.length, 0, "an older host is not asked to archive");
      }
    } finally {
      await rec.stop();
    }
  });

// #9256, case №2400 [12]: the stopped root session's client process goes — a TUI opened on exactly
// this session (its command line), or the run whose "serve --stdio" this instance is (the seam
// stands in for process.ppid); a stand-in process takes the SIGTERM, nothing else does: not
// another session's TUI, not a process of another program naming the same session (review of
// PR #618), and none when the session stands again within the close's pause.
const standIn = () => {
  const dir = mkdtempSync(join(SANDBOX, "oc-client-"));
  const script = join(dir, "opencode"); // the program's name, as ps shows it
  writeFileSync(script, "setTimeout(() => {}, 60000);\n");
  return script;
};
// "published": the host publishes the stop's own archive as session.updated (OpenCode does) —
// the plugin's own archive is no end of the session by the archive rule (#11476, review).
for (const mode of ["exit", "published", "ignore", "stand", "unreadable"])
  test(`scoped stop: full terminal ack observes bound client ${mode}`, async () => {
    const sid = `scoped-client-${mode}`;
    const exits = mode === "exit" || mode === "published";
    const script = standIn();
    const oldPath = process.env.PATH;
    if (mode === "ignore")
      writeFileSync(script, "process.on('SIGTERM', () => {}); setTimeout(() => {}, 60000);\n");
    if (mode === "unreadable") {
      const marker = join(dirname(script), "signalled");
      writeFileSync(
        script,
        `process.on('SIGTERM',()=>require('node:fs').writeFileSync(${JSON.stringify(marker)},''));setTimeout(()=>{},60000);\n`,
      );
      writeFileSync(
        join(dirname(script), "ps"),
        `#!/bin/sh\nif [ -f '${marker}' ]; then echo observation-denied >&2; exit 2; fi\nexec /bin/ps "$@"\n`,
        { mode: 0o755 },
      );
      process.env.PATH = dirname(script) + ":" + oldPath;
    }
    const client = spawn(process.execPath, [script, "--session", sid], { stdio: "ignore" });
    const neighbour = spawn(process.execPath, [script, "--session", sid + "-other"], {
      stdio: "ignore",
    });
    const calls = join(SANDBOX, sid + ".calls");
    writeFileSync(calls, "");
    const b = bridgeEnv(sid, { FB_CALLS: calls });
    let open;
    const updateGate = mode === "stand" ? new Promise((r) => (open = r)) : undefined;
    const sessions = [{ id: sid, time: {} }];
    const rec = await plugin(b.env, {
      app: { name: "opencode", version: "2.2.7" },
      sessions,
      faults: { updateGate, publishUpdates: mode === "published" },
    });
    const halted = () => callsIn(calls).filter((c) => c.name === "iskron/halted");
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, sid);
      const events = `${b.events}.${pidOf(b.log)}`;
      appendFileSync(events, event("stopped", { key: "k", text: "stop", order: sid }));
      await until(() => rec.archives.length === 1, "archive started");
      assert.equal(halted().length, 0, "no terminal ack before archive and exit");
      if (mode === "stand") {
        appendFileSync(events, event("held", { key: "k" }));
        await delay(100);
        open();
      }
      await until(() => halted().length === 1, "terminal ack", 10000);
      assert.deepEqual(
        halted()[0].arguments,
        exits
          ? { order: sid, ok: true }
          : {
              order: sid,
              ok: false,
              code: mode === "stand" ? "stop_superseded" : "client_exit_unconfirmed",
            },
      );
      if (exits) {
        await until(() => client.signalCode !== null, "actual child exit");
        assert.equal(client.signalCode, "SIGTERM");
      } else {
        assert.equal(client.signalCode, null, "no false exit or superseded kill");
        if (mode === "stand") {
          await until(() => rec.archives.length === 2, "serialized unarchive");
          await delay(1200);
          assert.equal(sessions[0].time.archived, undefined);
          assert.equal(client.signalCode, null, "old pending close stays cancelled");
        }
      }
      assert.equal(neighbour.signalCode, null, "other session is untouched");
    } finally {
      open?.();
      client.kill("SIGKILL");
      neighbour.kill("SIGKILL");
      await rec.stop();
      process.env.PATH = oldPath;
    }
  });
for (const how of ["tui", "run", "stand again"])
  test(`the full stop closes the session's client — ${how === "tui" ? "a TUI opened with --session" : how === "run" ? "the standalone run" : "not when the session stands again within the pause"}`, async () => {
    const sid = `s-client-${how.replace(/ /g, "-")}`;
    const opencode = standIn();
    const client = spawn(
      process.execPath,
      [opencode, ...(how === "run" ? [] : ["--session", sid])],
      { stdio: "ignore" },
    );
    const other = spawn(process.execPath, [opencode, "--session", `${sid}-other`], {
      stdio: "ignore",
    });
    const foreign = spawn(
      process.execPath,
      ["-e", "setTimeout(() => {}, 60000)", "--", "--session", sid],
      { stdio: "ignore" },
    );
    const exited = (p) => new Promise((r) => p.once("exit", (_c, sig) => r(sig)));
    const gone = exited(client);
    const b = bridgeEnv(
      `stopped-client-${how}`,
      how === "run" ? { ISKRON_OPENCODE_CLIENT_PID: client.pid } : {},
    );
    const rec = await plugin(b.env, {
      app: { name: "opencode", version: "2.2.1", channel: "latest" },
      sessions: [{ id: sid, time: {} }],
    });
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, sid);
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${pidOf(b.log)}`,
        event("stopped", { order: "client-order", key: "k", text }),
      );
      if (how === "stand again") {
        await until(() => rec.archives.length === 1, "the archive of the stopped session");
        appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "k" }));
        assert.equal(
          await Promise.race([gone, delay(2500).then(() => "alive")]),
          "alive",
          "an explicit stand within the pause keeps the client",
        );
        assert.doesNotMatch(rec.said(), /клиент закрыт/);
      } else {
        assert.equal(
          await Promise.race([gone, delay(8000).then(() => "alive")]),
          "SIGTERM",
          "the client takes SIGTERM",
        );
        await until(() => /клиент закрыт/.test(rec.said()), "observed client exit word");
        assert.match(
          rec.said(),
          new RegExp(`сессия ${sid} остановлена, её клиент закрыт \\(pid ${client.pid}\\)`),
        );
      }
      for (const p of [other, foreign]) {
        assert.equal(p.exitCode, null, "no process but the session's client is touched");
        assert.equal(p.signalCode, null, "no process but the session's client is touched");
      }
    } finally {
      for (const p of [client, other, foreign]) p.kill();
      await rec.stop();
    }
  });

// One OpenCode process holding two root seats: the full stop of one archives it and takes its
// seat off, but the shared client is not closed — the other seat lives on, named in the word.
test("the full stop of one of two seated roots of one client archives it and keeps the client", async () => {
  const client = spawn(process.execPath, [standIn()], { stdio: "ignore" });
  const calls = join(SANDBOX, "stopped-shared-client.calls");
  const resume = join(SANDBOX, "stopped-shared-client.resume");
  writeFileSync(calls, "");
  const b = bridgeEnv("stopped-shared-client", {
    ISKRON_OPENCODE_CLIENT_PID: client.pid,
    ISKRON_BRIDGE_WATCH_MS: 300,
    FB_CALLS: calls,
    FB_RESUME: resume,
  });
  const rec = await plugin(b.env, {
    app: { name: "opencode", version: "2.2.1", channel: "latest" },
    sessions: [
      { id: "s-shared-a", time: {} },
      { id: "s-shared-b", time: {} },
    ],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-shared-a");
    await rec.call("iskron_channel", { action: "connect" }, "s-shared-b");
    const [pidA, pidB] = pidsOf(b.log);
    // The hearing watchdog can check either seat before the stop finishes. Its answer
    // must agree with the synthetic held events instead of the fake's default "no seat".
    writeFileSync(
      resume,
      JSON.stringify({
        bySession: {
          "s-shared-a": { holding: true, key: "k-a" },
          "s-shared-b": { holding: true, key: "k-b" },
        },
      }),
    );
    await rootHolds(rec, b, { pid: pidA, key: "k-a", place: { ...ROOT_PLACE, name: "host.a" } });
    await rootHolds(rec, b, { pid: pidB, key: "k-b", place: { ...ROOT_PLACE, name: "host.b" } });
    await until(
      () => callsIn(calls).some((c) => c.name === "iskron/check" && c.pid === pidB),
      "the watchdog check of the other root",
    );
    appendFileSync(
      `${b.events}.${pidA}`,
      event("stopped", { order: "shared-order", key: "k-a", text: "место host.a снято" }),
    );
    await until(() => rec.archives.length === 1, "the archive of the stopped session");
    assert.deepEqual(rec.archives[0], { sessionID: "s-shared-a", archived: true });
    await until(
      () => client.signalCode !== null || /клиент не закрыт/.test(rec.said()),
      "the shared-client stop outcome",
      8000,
    );
    assert.equal(client.signalCode, null, "the shared client is not signalled");
    assert.match(rec.said(), /клиент не закрыт: в нём ещё места host\.b/);
    await delay(500);
    assert.equal(client.signalCode, null, "the shared client stays unsignalled");
    assert.equal(client.exitCode, null, "the shared client is not signalled");
    assert.ok(alive(pidB), "the other seat's bridge lives on");
    assert.doesNotMatch(rec.said(), /клиент закрыт \(pid/);
  } finally {
    client.kill();
    await rec.stop();
  }
});

// Both seats of one client stopped at once: neither keeps the client for the other — both
// sessions archived, the client signalled once, the second close sees it gone without an error.
test("two stops of both seated roots of one client close it once", async () => {
  const script = standIn();
  const terms = join(dirname(script), "terms");
  writeFileSync(
    script,
    `process.on('SIGTERM',()=>{require('node:fs').appendFileSync(${JSON.stringify(terms)},'x\\n');setTimeout(()=>process.exit(0),300)});setTimeout(()=>{},60000);\n`,
  );
  const client = spawn(process.execPath, [script], { stdio: "ignore" });
  const b = bridgeEnv("stopped-both-shared", { ISKRON_OPENCODE_CLIENT_PID: client.pid });
  const rec = await plugin(b.env, {
    app: { name: "opencode", version: "2.2.1", channel: "latest" },
    sessions: [
      { id: "s-both-a", time: {} },
      { id: "s-both-b", time: {} },
    ],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-both-a");
    await rec.call("iskron_channel", { action: "connect" }, "s-both-b");
    const [pidA, pidB] = pidsOf(b.log);
    await rootHolds(rec, b, { pid: pidA, key: "k-a", place: { ...ROOT_PLACE, name: "host.a" } });
    await rootHolds(rec, b, { pid: pidB, key: "k-b", place: { ...ROOT_PLACE, name: "host.b" } });
    appendFileSync(
      `${b.events}.${pidA}`,
      event("stopped", { order: "both-a", key: "k-a", text: "a" }),
    );
    appendFileSync(
      `${b.events}.${pidB}`,
      event("stopped", { order: "both-b", key: "k-b", text: "b" }),
    );
    await until(() => rec.archives.length === 2, "both sessions archived");
    await until(
      () => (rec.said().match(/её клиент закрыт \(pid/g) ?? []).length === 2,
      "both stops report the closed client",
      10000,
    );
    for (const s of ["s-both-a", "s-both-b"])
      assert.match(rec.said(), new RegExp(`сессия ${s} остановлена, её клиент закрыт`));
    assert.doesNotMatch(rec.said(), /клиент не закрыт|осталось открытым/);
    await delay(500);
    assert.equal(readFileSync(terms, "utf8"), "x\n", "the client is signalled exactly once");
  } finally {
    client.kill("SIGKILL");
    await rec.stop();
  }
});

// #7519: a stop order executed by the bridge says the same "stopped" as the owner's 4001 — no
// close code, the order's reason — and the plugin halts the session the same way.
test("the stop by an order halts the session as the stop by taking the seat off", async () => {
  const b = bridgeEnv("stopped-order");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-order");
    rec.emit({ type: "session.status", data: { sessionID: "s-order", status: { type: "busy" } } });
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    const pid = pidOf(b.log);
    appendFileSync(
      `${b.events}.${pid}`,
      event("stopped", { key: "k", reason: "revoked:person", text }),
    );
    await until(() => rec.interrupts.length === 1, "the interrupt of the session's turn");
    assert.deepEqual(rec.interrupts[0], { sessionID: "s-order", resume: false });
    appendFileSync(
      `${b.events}.${pid}`,
      event("frame", { frame: { type: "message", id: "late-o", body: "после приказа" } }),
    );
    await delay(400);
    assert.equal(rec.prompts.length, 0, "nothing wakes the stopped session");
  } finally {
    await rec.stop();
  }
});

// #7519, review in case №669: the order's outcome is the executed interrupt — the plugin tells
// its bridge iskron/halted only once the interrupt answered; a refused one is a refusal with code.
for (const refused of [false, true])
  test(`the stop by an order is confirmed to the bridge only after the interrupt ${refused ? "is refused for good" : "answered"}`, async () => {
    const calls = join(SANDBOX, `halted-${refused}.calls`);
    writeFileSync(calls, "");
    const b = bridgeEnv(`halted-${refused}`, { FB_CALLS: calls });
    let open;
    const interruptGate = new Promise((r) => (open = r));
    const faults = { interruptGate, interruptFails: refused ? Infinity : 0 };
    const rec = await plugin(b.env, { faults });
    const halted = () =>
      readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .filter((c) => c.name === "iskron/halted");
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, "s-halt");
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${pidOf(b.log)}`,
        event("stopped", { key: "k", reason: "revoked:person", text, order: "ord-9" }),
      );
      await until(() => rec.interrupts.length === 1, "the interrupt of the session's turn");
      await delay(300);
      assert.equal(halted().length, 0, "no confirmation while the interrupt is unanswered");
      open();
      await until(() => halted().length === 1, "the confirmation", 8000);
      assert.deepEqual(
        halted()[0].arguments,
        refused
          ? { order: "ord-9", ok: false, code: "interrupt_refused" }
          : { order: "ord-9", ok: false, code: "interrupt_confirmed_archive_missing" },
      );
      if (refused) assert.equal(rec.interrupts.length, 3, "the refusal is final after the tries");
    } finally {
      await rec.stop();
    }
  });

// Review of #7519, second round in case №669: with the channel half down there is no interrupt,
// yet the plugin confirmed the order's stop as executed — a false stopped. It is a refusal.
test("the stop by an order with the channel half down is refused to the bridge, not confirmed", async () => {
  const calls = join(SANDBOX, "halted-down.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("halted-down", { FB_CALLS: calls });
  const rec = await plugin(b.env, { channelDown: true });
  const halted = () => callsIn(calls).filter((c) => c.name === "iskron/halted");
  try {
    assert.match(rec.said(), /channel half down/, "the channel half did not come up");
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-down");
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("stopped", { key: "k", reason: "revoked:person", text, order: "ord-down" }),
    );
    await until(() => halted().length === 1, "the answer to the bridge", 8000);
    assert.deepEqual(halted()[0].arguments, { order: "ord-down", ok: false, code: "channel_down" });
    assert.equal(rec.interrupts.length, 0, "no interrupt without the channel half");
  } finally {
    await rec.stop();
  }
});

test("a stale burst is one prompt into the holder's session, bodies included", async () => {
  const b = bridgeEnv("stale");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-stale");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("stale", {
        frames: [{ id: "s1" }],
        text: "Лежалых кадров: 1\n\nпочта предшественника",
      }),
    );
    await until(() => rec.prompts.length === 1, "the stale prompt");
    assert.equal(rec.prompts[0].sessionID, "s-stale");
    assert.match(rec.prompts[0].text, /почта предшественника/);
    assert.equal(
      rec.prompts[0].delivery,
      "queue",
      "a stale burst is not urgent: it waits for the turn to end",
    );
  } finally {
    await rec.stop();
  }
});

// №4050 [74] (в): a stale batch of withdrawn calls asks nothing — it wakes no turn.
test("a stale batch of a withdrawn invite and its withdrawal wakes no turn", async () => {
  const b = bridgeEnv("stale-calls");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-calls");
    const room = { id: "c0ffee00-0000-4000-8000-000000000002", seq: 2, realm: "@p/q" };
    const line = (entry_id, kind) => ({ entry_id, kind, key: "invite:role-1", fields: {} });
    const frames = [
      { type: "message", id: "f5", room, event_kind: "room.invite", line: line(5, "invite") },
      { type: "message", id: "f8", room, event_kind: "room.withdraw", line: line(8, "withdraw") },
    ];
    const file = `${b.events}.${pidOf(b.log)}`;
    appendFileSync(file, event("stale", { frames, text: "Лежалых кадров: 2\n\nзовёт; отозвано" }));
    // The next batch is the probe's fence: events are taken in order.
    appendFileSync(
      file,
      event("stale", { frames: [{ id: "s2" }], text: "Лежалых кадров: 1\n\nзабор" }),
    );
    await until(() => rec.prompts.some((p) => p.text.includes("забор")), "the fence prompt");
    assert.deepEqual(
      rec.prompts.map((p) => p.text),
      ["Лежалых кадров: 1\n\nзабор"],
      "the withdrawn call woke nothing",
    );
  } finally {
    await rec.stop();
  }
});

test("an eviction is loud in OpenCode: a prompt into the holder's session — the bridge stands beside by itself, take=true by the own-name rule", async () => {
  const b = bridgeEnv("evicted");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-evicted");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("evicted", { code: 4000, text: "ДЕЛАТЕЛЬ: место отняли" }),
    );
    await until(() => rec.prompts.length === 1, "the eviction prompt");
    assert.equal(rec.prompts[0].sessionID, "s-evicted");
    assert.match(rec.prompts[0].text, /канал закрыт кодом 4000, место у другого/);
    assert.match(rec.prompts[0].text, /Мост встаёт рядом на имя\.N со слухом/);
    // Вытеснение — только словом человека: место мёртвого мост закрывает сам (#6976, #7194, #7493).
    assert.match(rec.prompts[0].text, /take=true — только словом человека/);
  } finally {
    await rec.stop();
  }
});

test("a deleted session takes its bridge — and so its standing — down with it", async () => {
  const b = bridgeEnv("forget");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "gone");
    const pid = pidOf(b.log);
    assert.ok(alive(pid));
    rec.emit({ type: "session.deleted", data: { sessionID: "gone" } });
    await until(() => !alive(pid), "the session's bridge to die");
    // The next call from a new session gets a fresh bridge, not the dead one.
    await rec.call("iskron_orient", {}, "next");
    assert.equal(pidsOf(b.log).length, 2);
  } finally {
    await rec.stop();
  }
});

// ── keeping the hearing (graph nks-dev: #5140) ───────────────────────────────

// The field case: the reaper stopped a bridge that held a standing, because the
// plugin learnt of holding only from the local socket's «attached», which the
// bridge never sends it. Now holding is fed by observable events — the answer
// of stand/connect/register, the bridge's own «held», the hello frame — and a
// holding bridge is never reaped for idleness.
test("a bridge that stands is never reaped for idleness: holding comes from the tool's answer, from «held» and from hello — not from a local attach", async () => {
  // Every call below raises a bridge with a handshake (~150 ms): the idle
  // threshold must outlast that, or the word would land on a reaped bridge.
  // The hearing watchdog's first beat is random within WATCH_MS (keep.ts; 5 min by default): now
  // and then it came inside the probe, and the fake's default answer — no seat — gave the holding
  // bridge back to the reaper. The watchdog runs at once here, and its answers agree with what
  // each bridge holds.
  const calls = join(SANDBOX, "hold-keep.calls");
  const resume = join(SANDBOX, "hold-keep.resume");
  const holds = (...sessions) =>
    rewrite(
      resume,
      JSON.stringify({
        bySession: Object.fromEntries(sessions.map((s) => [s, { resumed: false, holding: true }])),
      }),
    );
  writeFileSync(calls, "");
  holds("s-answer", "s-word", "s-hello");
  const b = bridgeEnv("hold-keep", {
    ISKRON_BRIDGE_IDLE_MS: 1000,
    ISKRON_BRIDGE_REAP_MS: 100,
    ISKRON_BRIDGE_WATCH_MS: 300,
    FB_CALLS: calls,
    FB_RESUME: resume,
  });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-answer");
    await rec.call("iskron_orient", {}, "s-word");
    const byWord = pidsOf(b.log).at(-1);
    appendFileSync(`${b.events}.${byWord}`, event("held", { key: "proba--931--nks-dev" }));
    // Each word is taken before the next bridge is raised: its slot does not idle meanwhile.
    await until(() => /мост держит место proba--931--nks-dev/.test(rec.said()), "the held line");
    await rec.call("iskron_orient", {}, "s-hello");
    const byHello = pidsOf(b.log).at(-1);
    appendFileSync(
      `${b.events}.${byHello}`,
      event("frame", { frame: { type: "hello", pending: 0 }, raw: "{}" }),
    );
    await until(() => /канал слушает/.test(rec.said()), "the hello line");
    await rec.call("iskron_orient", {}, "s-idle");
    const [byAnswer, , , idle] = pidsOf(b.log);
    await until(
      () => callsIn(calls).some((c) => c.name === "iskron/check" && c.pid === byAnswer),
      "the watchdog's check of the bridge whose connect succeeded",
    );
    await until(() => !alive(idle), "the idle bridge to be reaped", 4000);
    await delay(300);
    assert.ok(alive(byAnswer), "the bridge whose connect succeeded must survive the idle reaper");
    assert.ok(alive(byWord), "the bridge that said «held» must survive the idle reaper");
    assert.ok(alive(byHello), "the bridge whose hello arrived must survive the idle reaper");
    // «released» hands the bridge back to the reaper.
    holds("s-answer", "s-hello");
    appendFileSync(`${b.events}.${byWord}`, event("released", { text: "снято" }));
    await until(() => !alive(byWord), "a released bridge to be reaped again", 4000);
  } finally {
    await rec.stop();
  }
});

test("a backlog burst — the wake with everything that waited — is one prompt into the holder's session", async () => {
  const b = bridgeEnv("backlog");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-backlog");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("backlog", {
        pending: 2,
        frames: [{ id: "w1" }, { id: "w2" }],
        text: "Побудка: кадров 2 (ожидало в очереди: 2)\n\nпервое\n\nвторое",
      }),
    );
    await until(() => rec.prompts.length === 1, "the backlog prompt");
    assert.equal(rec.prompts[0].sessionID, "s-backlog");
    assert.match(rec.prompts[0].text, /Побудка: кадров 2/);
    assert.match(rec.prompts[0].text, /второе/);
    assert.equal(rec.prompts[0].delivery, "queue");
    assert.match(rec.said(), /пачка побудки \(2\) вложен/);
    await delay(200);
    assert.equal(rec.prompts.length, 1, "one burst, one prompt — never one per frame");
  } finally {
    await rec.stop();
  }
});

// #6569: the attention tact sends one frame an hour, each its own id; the bridge
// hands each on as a wake burst, and the plugin queued every one — a turn that ran
// for hours let four of them pile up in OpenCode's queue and come one after another.
// While the session's turn is busy a tact is not queued: it waits, the next one
// replaces it, and the session going idle brings one — the last. Its provenance is
// wake="look_up" (the api steward's word, not observed on the wire).
const tactBurst = (n) => {
  const f = {
    type: "message",
    id: `tact-${n}`,
    origin: "platform",
    provenance: { via: "platform", wake: "look_up" },
    body: `Час на «вахта ${n}» — подними голову`,
  };
  return event("backlog", { frames: [f], marks: [f.id], text: `Побудка: кадров 1\n\n${f.body}` });
};

test("attention tacts while the session is busy are not queued: idle brings one — the last; other words are not held", async () => {
  const b = bridgeEnv("tact");
  const rec = await plugin(b.env, { inboxIds: true });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-tact");
    const pid = pidOf(b.log);
    rec.emit({ type: "session.status", data: { sessionID: "s-tact", status: { type: "busy" } } });
    await delay(100);
    for (const n of [1, 2, 3]) appendFileSync(`${b.events}.${pid}`, tactBurst(n));
    await delay(400);
    assert.equal(rec.prompts.length, 0, "a tact was queued into a busy session");
    // A burst that is not a tact goes as before, busy or not.
    appendFileSync(
      `${b.events}.${pid}`,
      event("backlog", { frames: [{ id: "w1" }], text: "Побудка: кадров 1\n\nслово" }),
    );
    await until(() => rec.prompts.length === 1, "the burst that is not a tact");
    rec.emit({ type: "session.idle", data: { sessionID: "s-tact" } });
    await until(() => rec.prompts.length === 2, "the tact at idle");
    assert.match(rec.prompts[1].text, /вахта 3/);
    assert.equal(rec.prompts[1].sessionID, "s-tact");
    await delay(300);
    assert.equal(rec.prompts.length, 2, "one tact at idle, not three");
  } finally {
    await rec.stop();
  }
});

// A tact queued while the plugin did not know the turn was busy waits untaken in the
// session's queue — the turn is busy: the next tacts wait behind it, the last one goes at idle.
test("a tact waiting untaken in the session's queue holds back the next ones; idle brings the last", async () => {
  const b = bridgeEnv("tact-queued");
  const rec = await plugin(b.env, { inboxIds: true });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-tact-q");
    const pid = pidOf(b.log);
    appendFileSync(`${b.events}.${pid}`, tactBurst(1));
    await until(() => rec.prompts.length === 1, "the first tact prompt");
    assert.equal(rec.prompts[0].delivery, "queue");
    for (const n of [2, 3]) appendFileSync(`${b.events}.${pid}`, tactBurst(n));
    await delay(400);
    assert.equal(rec.prompts.length, 1, "a tact queued behind one still untaken");
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-tact-q", inboxID: "inbox-1" },
    });
    await delay(200);
    assert.equal(rec.prompts.length, 1, "the take starts the turn — it is busy still");
    rec.emit({ type: "session.idle", data: { sessionID: "s-tact-q" } });
    await until(() => rec.prompts.length === 2, "the last tact at idle");
    assert.match(rec.prompts[1].text, /вахта 3/);
  } finally {
    await rec.stop();
  }
});

// A taken tact prompt starts a turn: the session is busy till idle even when no
// session.status reached the plugin, and the next tact waits for that idle.
test("a tact taken from the queue makes the session busy without session.status; the next one waits for idle", async () => {
  const b = bridgeEnv("tact-taken");
  const rec = await plugin(b.env, { inboxIds: true });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-tact-t");
    const pid = pidOf(b.log);
    appendFileSync(`${b.events}.${pid}`, tactBurst(1));
    await until(() => rec.prompts.length === 1, "the first tact prompt");
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-tact-t", inboxID: "inbox-1" },
    });
    await delay(100);
    appendFileSync(`${b.events}.${pid}`, tactBurst(2));
    await delay(400);
    assert.equal(rec.prompts.length, 1, "a tact queued into the turn the first one started");
    rec.emit({ type: "session.idle", data: { sessionID: "s-tact-t" } });
    await until(() => rec.prompts.length === 2, "the tact at idle");
    assert.match(rec.prompts[1].text, /вахта 2/);
  } finally {
    await rec.stop();
  }
});

// The end of a turn is a signal OpenCode may never give: a held tact waits for it no
// longer than its own bound, counted from the first held — a newer tact does not
// restart it. The bound is longer than the case piles' one.
test("a tact held for a busy session goes past its own bound when no idle comes — the last one", async () => {
  const b = bridgeEnv("tact-silent");
  const rec = await plugin(
    { ...b.env, ISKRON_OPENCODE_PENDING_MS: 200, ISKRON_OPENCODE_WAKE_HOLD_MS: 1200 },
    { inboxIds: true },
  );
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-tact-silent");
    const pid = pidOf(b.log);
    rec.emit({
      type: "session.status",
      data: { sessionID: "s-tact-silent", status: { type: "busy" } },
    });
    await delay(100);
    appendFileSync(`${b.events}.${pid}`, tactBurst(1));
    await delay(500);
    appendFileSync(`${b.events}.${pid}`, tactBurst(2));
    await delay(200);
    assert.equal(rec.prompts.length, 0, "past the case piles' bound the tact still waits");
    await until(() => rec.prompts.length === 1, "the tact after its bound, no idle seen", 3000);
    assert.match(rec.prompts[0].text, /вахта 2/);
  } finally {
    await rec.stop();
  }
});

// Case #1046 → #11362: a silent seat's liveness the server asks the bridge by a control frame,
// never the session. The older message frame with provenance.wake="life_check" opens no turn:
// no prompt, nothing interrupted — idle or busy, root or child.
const lifeCheck = (id = "life-1") => {
  const frame = {
    type: "message",
    id,
    origin: "platform",
    provenance: { via: "platform", auth: "none", wake: "life_check", force: true },
    content_type: "text/plain",
    body: "8 ч нет твоего действия. Если не обновишь статус, будешь погашен: следующая проверка около 14:00Z.",
    to_standing: "@alari:host.repo.opus-5",
  };
  return event("frame", { frame, raw: JSON.stringify(frame) });
};

for (const busy of [false, true])
  test(`an old life check frame into ${busy ? "a busy" : "an idle"} session opens no turn: no prompt, nothing interrupted; a tact after it still wakes`, async () => {
    const b = bridgeEnv(`life-none-${busy}`);
    const rec = await plugin(b.env, { inboxIds: true });
    const s = `s-life-${busy}`;
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, s);
      const pid = pidOf(b.log);
      if (busy)
        rec.emit({ type: "session.status", data: { sessionID: s, status: { type: "busy" } } });
      await delay(100);
      appendFileSync(`${b.events}.${pid}`, lifeCheck());
      await delay(500);
      assert.deepEqual(rec.prompts, [], "the life check opened no turn");
      assert.equal(rec.interrupts.length, 0, "nothing is interrupted");
      appendFileSync(`${b.events}.${pid}`, tactBurst(1));
      if (busy) rec.emit({ type: "session.idle", data: { sessionID: s } });
      await until(() => rec.prompts.length === 1, "the tact");
      assert.match(rec.prompts[0].text, /вахта 1/);
      assert.doesNotMatch(rec.prompts[0].text, /погашен/, "the tact carries no life check");
    } finally {
      await rec.stop();
    }
  });

// A new root session asks its bridge to take back the place of its directory
// before the first call: the record a previous plugin instance left on disk
// (an evicted location, a restart) names the directory, and the bridge finds it.
test("a new root session with a directory asks its bridge to resume that directory's place before the first call, and stands by the answer", async () => {
  const calls = join(SANDBOX, "resume.calls");
  const resume = join(SANDBOX, "resume.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: true,
      key: "k--931--nks-dev",
      pending: 3,
      word: "возврат места с диска",
    }),
  );
  const b = bridgeEnv("resume", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_BRIDGE_IDLE_MS: 200,
    ISKRON_BRIDGE_REAP_MS: 100,
  });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-dir", location: { directory: "/work/of/the-session" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "s-dir");
    const sent = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name !== "iskron/pulse"); // the session's word for the pulse rides beside (#7529)
    assert.equal(sent[0].name, "iskron/resume", "the resume goes first");
    assert.equal(sent[0].arguments.cwd, "/work/of/the-session");
    assert.equal(sent[1].name, "iskron_orient", "the tool call waits for the resume");
    assert.match(rec.said(), /сессия s-dir — возврат места с диска/);
    const pid = pidOf(b.log);
    await delay(600);
    assert.ok(alive(pid), "a resumed place is a held place: the reaper leaves the bridge alone");
    // A session without a directory has nothing to resume by: no request.
    writeFileSync(calls, "");
    await rec.call("iskron_orient", {}, "s-nodir");
    const again = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      again.map((c) => c.name),
      ["iskron_orient"],
      "no directory — no resume request",
    );
  } finally {
    await rec.stop();
  }
});

// The loss of hearing is said into the session, and the keeper brings the
// bridge back: a holding bridge that dies is announced at once, and the next
// tick of the watch raises a fresh bridge that asks to resume the place.
// A place the bridge returns by itself is taken without any move of the agent,
// under a name read from the directory's record — and the directory does not
// tell two places of one role apart (#5366). The taken name goes into the
// session as a prompt, like the loss of hearing; the log line alone is deaf.
// Other places of the directory are not named to it (e2e6: two roots of one folder were
// each named the other's key): the return takes the record this session stood (the
// bridge checks the session), and a foreign key in its word would call it to the foreign.
test("a settled automatic return is not steered into the session", async () => {
  const calls = join(SANDBOX, "resumed.calls");
  const resume = join(SANDBOX, "resumed.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: true,
      key: "brat--931--nks-dev",
      pending: 0,
      word: "возврат места с диска; в том же каталоге записи и других мест: proba--931--nks-dev",
      others: ["proba--931--nks-dev"],
    }),
  );
  const b = bridgeEnv("resumed", { FB_CALLS: calls, FB_RESUME: resume });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-shared", location: { directory: "/work/shared" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "s-shared");
    await delay(300);
    assert.ok(
      !rec.prompts.some((p) => RESUMED_WORD.test(p.text)),
      "a settled return does not wake the model",
    );
  } finally {
    await rec.stop();
  }
});

test("hearing watch starts at a random phase before its full period", async () => {
  const calls = join(SANDBOX, "watch-phase.calls");
  const resume = join(SANDBOX, "watch-phase.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({ holding: true, resumed: true, key: "phase--931--nks-dev" }),
  );
  const b = bridgeEnv("watch-phase", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_BRIDGE_WATCH_MS: 3000,
  });
  const random = Math.random;
  let rec;
  try {
    Math.random = () => 0.5;
    rec = await plugin(b.env, {
      sessions: [{ id: "s-phase", location: { directory: "/work/phase" } }],
    });
  } finally {
    Math.random = random;
  }
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-phase");
    await until(
      () => callsIn(calls).some((c) => c.name === "iskron/check"),
      "the first phased check",
      2200,
    );
  } finally {
    await rec.stop();
  }
});

// The bridge proved the place its own (the session stood it): the word into the session
// does not suspect another's place nor call to release it.
test("a place the bridge proved its own returns without waking the session", async () => {
  const calls = join(SANDBOX, "resumed-own.calls");
  const resume = join(SANDBOX, "resumed-own.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: true,
      key: "proba--931--nks-dev",
      pending: 0,
      word: "возврат места с диска; register",
      own: true,
    }),
  );
  const b = bridgeEnv("resumed-own", { FB_CALLS: calls, FB_RESUME: resume });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-own", location: { directory: "/work/own" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "s-own");
    await delay(300);
    assert.ok(!rec.prompts.some((p) => RESUMED_WORD.test(p.text)));
  } finally {
    await rec.stop();
  }
});

// A record of a pre-upgrade build carries no session: the directory alone does
// not return it (#6017), but the bridge names it, and the plugin says it into
// the session — its holder takes it back by name instead of losing it silently.
test("a place of a pre-session build, not resumed by the directory, is said into the session with the way back by name", async () => {
  const calls = join(SANDBOX, "legacy.calls");
  const resume = join(SANDBOX, "legacy.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: false,
      word: 'своей записи держания для каталога /work/old нет — есть место прежней сборки без сессии: proba — вернуть: iskron_stand(name="proba")',
      legacy: ["proba"],
    }),
  );
  const b = bridgeEnv("legacy", { FB_CALLS: calls, FB_RESUME: resume });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-old", location: { directory: "/work/old" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "s-old");
    await until(
      () => rec.told(["s-old"]).some((p) => /прежней сборки без сессии/.test(p.text)),
      "the legacy place said with the session's next tool reply",
    );
    const word = rec.notes.find((p) => /прежней сборки без сессии/.test(p.text));
    assert.equal(word.sessionID, "s-old");
    assert.deepEqual(rec.prompts, [], "the plugin's word opens no turn");
    assert.match(word.text, /iskron_stand\(name="proba"\)/, "the way back by name is said");
  } finally {
    await rec.stop();
  }
});

// A bridge that dies at every start (a broken install) is raised again with a
// growing pause, not every AUTH_POLL_MS: a flat pause made ~1800 spawns an hour
// (graph nks-dev: case №22).
test("a bridge that dies at every start is raised with a growing pause, not a flat one", async () => {
  const b = bridgeEnv("storm", { FB_MODE: "die", ISKRON_MCP_AUTH_POLL_MS: "50" });
  const rec = await plugin(b.env);
  try {
    await delay(1500);
    const spawns = pidsOf(b.log).length;
    assert.ok(spawns >= 2, `the dead bridge is raised again: ${spawns}`);
    assert.ok(spawns <= 8, `spawns in 1.5 s with a 50 ms base pause: ${spawns}`);
  } finally {
    await rec.stop();
  }
});

// The session's spend goes to the holding session's bridge (graph nks-dev: #6271):
// tokens spent from session.usage.updated, the window's fill from the last
// step, the window's size from the step's model — and nothing without a place.
test("usage events reach the holding session's bridge as iskron/usage, with the model's window", async () => {
  const calls = join(SANDBOX, "usage.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("usage", { FB_CALLS: calls, ISKRON_USAGE_DEBOUNCE_MS: 50 });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-use", location: { directory: "/work/u" } }],
  });
  const usageCalls = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/usage");
  try {
    await serverTools(rec);
    const tok = { input: 900, output: 100, reasoning: 0, cache: { read: 50000, write: 1000 } };
    // No place yet: the numbers have nowhere to go.
    rec.emit({ type: "session.usage.updated", data: { sessionID: "s-use", tokens: tok } });
    await delay(200);
    assert.equal(usageCalls().length, 0, "no place, no call");
    await rec.call("iskron_channel", { action: "connect" }, "s-use");
    const pid = pidOf(b.log);
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "use--931--nks-dev" }));
    await until(() => /мост держит место use--931--nks-dev/.test(rec.said()), "the held line");
    rec.emit({
      type: "session.step.started",
      data: { sessionID: "s-use", model: { id: "m1", providerID: "p" } },
    });
    rec.emit({ type: "session.step.ended", data: { sessionID: "s-use", tokens: tok } });
    rec.emit({ type: "session.usage.updated", data: { sessionID: "s-use", tokens: tok } });
    // The step's own snapshot may go first, before the spend is split (#6401).
    await until(() => usageCalls().some((c) => c.arguments.by_model), "the usage call");
    assert.deepEqual(usageCalls().at(-1).arguments, {
      tokens: 2000,
      input: 900,
      output: 100,
      cache_read: 50000,
      cache_write: 1000,
      model: "p/m1",
      context: 51900,
      window: 200000,
      by_model: { "p/m1": { input: 900, output: 100, cache_read: 50000, cache_write: 1000 } },
    });
    // #6401: the next model's step — the cumulative counters grow, the growth is that model's.
    rec.emit({
      type: "session.step.started",
      data: { sessionID: "s-use", model: { id: "m2", providerID: "p" } },
    });
    const more = { input: 1000, output: 150, reasoning: 10, cache: { read: 60000, write: 1000 } };
    rec.emit({ type: "session.usage.updated", data: { sessionID: "s-use", tokens: more } });
    await until(() => usageCalls().at(-1).arguments.model === "p/m2", "the second model's call");
    assert.deepEqual(usageCalls().at(-1).arguments.by_model, {
      "p/m1": { input: 900, output: 100, cache_read: 50000, cache_write: 1000 },
      "p/m2": { input: 100, output: 60, cache_read: 10000, cache_write: 0 },
    });
  } finally {
    await rec.stop();
  }
});

/** A held session fed by usage events, its iskron/usage arguments as the bridge got them (#6401). */
async function usageStage(name) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, ISKRON_USAGE_DEBOUNCE_MS: 50 });
  const rec = await plugin(b.env, { sessions: [{ id: name, location: { directory: "/work/u" } }] });
  const sent = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/usage")
      .map((c) => c.arguments);
  const tok = (input) => ({ input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
  const emit = (type, data) => rec.emit({ type, data: { sessionID: name, ...data } });
  await serverTools(rec);
  await rec.call("iskron_channel", { action: "connect" }, name);
  appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: `${name}--931--nks-dev` }));
  await until(() => rec.said().includes(`мост держит место ${name}--931--nks-dev`), "held");
  return {
    rec,
    sent,
    step: (id) => emit("session.step.started", { model: id ? { id, providerID: "p" } : {} }),
    use: (input) => emit("session.usage.updated", { tokens: tok(input) }),
    ended: (input) => emit("session.step.ended", { tokens: tok(input) }),
  };
}
const kindsOf = (input) => ({ input, output: 0, cache_read: 0, cache_write: 0 });

// #6401, review: a step whose model is unknown spends for no model — the total keeps it, by_model
// does not — and the next known model starts from the counter at its own step's start.
test("usage: an unknown model's step is credited to no model, the next model counts from its own start", async () => {
  const u = await usageStage("usage-unknown");
  try {
    u.step("m1");
    u.use(100);
    u.step(null);
    u.use(150);
    u.step("m2");
    u.use(200);
    await until(() => u.sent().at(-1)?.input === 200, "the second model's call");
    assert.deepEqual(u.sent().at(-1).by_model, { "p/m1": kindsOf(100), "p/m2": kindsOf(50) });
  } finally {
    await u.rec.stop();
  }
});

// #6401, review: a step's snapshot is the numbers as of that step's end — later growth of the
// same step does not reach into it before it is sent.
test("usage: a step's snapshot is not changed by growth after it", async () => {
  const u = await usageStage("usage-snap");
  try {
    u.step("m1");
    u.use(100);
    u.ended(100);
    u.use(200); // m1's step goes on past its snapshot
    await until(() => u.sent().some((a) => a.input === 200), "the later snapshot");
    const first = u.sent().find((a) => a.input === 100);
    assert.deepEqual(first?.by_model, { "p/m1": kindsOf(100) }, JSON.stringify(u.sent()));
  } finally {
    await u.rec.stop();
  }
});

// The session's word on its turn for the seat's pulse (graph nks-dev: #7529): busy on
// session.status busy, idle with turn_at at the turn's end, interrupted on an interrupt —
// each change to the holding session's bridge as iskron/pulse.
test("turn events reach the holding session's bridge as iskron/pulse: busy, then idle with turn_at", async () => {
  const calls = join(SANDBOX, "pulse.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-pulse", location: { directory: "/work/p" } }],
  });
  const pulses = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/pulse")
      .map((c) => c.arguments);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-pulse");
    const pid = pidOf(b.log);
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "pulse--931--nks-dev" }));
    await until(() => /мост держит место pulse--931--nks-dev/.test(rec.said()), "the held line");
    const status = (type) =>
      rec.emit({ type: "session.status", data: { sessionID: "s-pulse", status: { type } } });
    status("busy");
    await until(() => pulses().some((p) => p.state === "busy"), "the busy word");
    assert.equal(pulses().at(-1).turn_at, undefined, "no turn has ended yet");
    const before = Date.now();
    status("idle");
    await until(() => pulses().at(-1)?.state === "idle", "the idle word");
    const turn = Date.parse(pulses().at(-1).turn_at);
    assert.ok(turn >= before - 5 && turn <= Date.now(), `turn_at at the turn's end: ${turn}`);
    status("busy");
    rec.emit({
      type: "session.execution.interrupted",
      data: { sessionID: "s-pulse", reason: "user" },
    });
    await until(() => pulses().at(-1)?.state === "interrupted", "the interrupt word");
    status("idle");
    await delay(150);
    assert.equal(pulses().at(-1).state, "interrupted", "the idle after an interrupt keeps it");
  } finally {
    await rec.stop();
  }
});

// The work beside the turn (graph nks-dev: #14753): a root whose turn ended while its subagent or
// background command runs says how many are left — the orchestrator keeps a bb runtime by it.
// The shell.* events are as a live OpenCode 2.6.7 sent them on /api/event (#5048).
test("work beside the turn reaches the root's bridge: subagents at any depth and background commands", async () => {
  const calls = join(SANDBOX, "background.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("background", { FB_CALLS: calls });
  const location = { directory: "/work/b" };
  const rec = await plugin(b.env, { sessions: [{ id: "s-root", location }] });
  const last = () => pulsesIn(calls).at(-1)?.background;
  const turn = (sessionID, type) =>
    rec.emit({ type: `session.execution.${type}`, data: { sessionID } });
  const born = (sessionID, parentID) =>
    rec.emit({ type: "session.created", data: { sessionID, parentID, location } });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-root");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "bg--931--nks-dev" }));
    await until(() => /мост держит место bg--931--nks-dev/.test(rec.said()), "the held line");
    turn("s-root", "started");
    born("s-child", "s-root");
    turn("s-child", "started");
    born("s-grand", "s-child");
    turn("s-grand", "started");
    turn("s-root", "succeeded");
    await until(() => last() === 2, "two subagents at work");
    turn("s-child", "succeeded");
    await until(() => last() === 1, "the grandchild still works");
    rec.emit({
      type: "shell.created",
      data: { info: { id: "sh-1", metadata: { sessionID: "s-root" } } },
    });
    await until(() => last() === 2, "a background command beside it");
    rec.emit({ type: "session.deleted", data: { sessionID: "s-grand" } });
    await until(() => last() === 1, "a deleted subagent works no more");
    rec.emit({ type: "shell.exited", data: { id: "sh-1", status: "exited" } });
    await until(() => last() === 0, "nothing left");
    // A deleted child leaves the chain while its own child still runs: the end reaches the root.
    born("s-mid", "s-root");
    born("s-leaf", "s-mid");
    turn("s-leaf", "started");
    await until(() => last() === 1, "the leaf works");
    rec.emit({ type: "session.deleted", data: { sessionID: "s-mid" } });
    turn("s-leaf", "succeeded");
    await until(() => last() === 0, "the leaf's end reaches the root");
  } finally {
    await rec.stop();
  }
});

/** The iskron/pulse calls a bridge got, in order (FB_CALLS). */
const pulsesIn = (calls) =>
  readFileSync(calls, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((c) => c.name === "iskron/pulse")
    .map((c) => c.arguments);

// OpenCode 2.0.28 sends no session.status: a turn is session.execution.started … succeeded, each
// with data {sessionID} alone (observed on the live service, case №607). Busy comes from the start.
test("a turn told only by session.execution.started and succeeded: busy during it, then idle with turn_at", async () => {
  const calls = join(SANDBOX, "pulse-exec.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-exec", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-exec", location: { directory: "/work/p" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-exec");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "exec--931--nks-dev" }));
    await until(() => /мост держит место exec--931--nks-dev/.test(rec.said()), "the held line");
    const turn = (type, extra = {}) => rec.emit({ type, data: { sessionID: "s-exec", ...extra } });
    turn("session.inbox.enqueued", { inboxID: "msg-1", item: { type: "user" } });
    turn("session.execution.started");
    turn("session.inbox.delivered", { inboxID: "msg-1" });
    turn("session.step.started", { assistantMessageID: "a-1", agent: "build" });
    await until(() => pulsesIn(calls).some((p) => p.state === "busy"), "the busy word");
    assert.equal(pulsesIn(calls).at(-1).turn_at, undefined, "no turn has ended yet");
    turn("session.step.ended", { assistantMessageID: "a-1", finish: "stop" });
    const before = Date.now();
    turn("session.execution.succeeded");
    await until(() => pulsesIn(calls).at(-1)?.state === "idle", "the idle word");
    const end = Date.parse(pulsesIn(calls).at(-1).turn_at);
    assert.ok(end >= before - 5 && end <= Date.now(), `turn_at at the turn's end: ${end}`);
  } finally {
    await rec.stop();
  }
});

// A turn heard before the seat (#7529): the session's last word is kept and goes to the bridge
// as soon as it holds the seat — the seat's first turn is not unknown.
test("busy heard before the seat reaches the bridge once it holds the seat", async () => {
  const calls = join(SANDBOX, "pulse-early.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-early", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-early", location: { directory: "/work/p" } }],
  });
  try {
    await serverTools(rec);
    rec.emit({ type: "session.status", data: { sessionID: "s-early", status: { type: "busy" } } });
    await rec.call("iskron_channel", { action: "connect" }, "s-early");
    await delay(150);
    assert.equal(pulsesIn(calls).length, 0, "the busy came before any seat, nothing sent");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "early--931--nks-dev" }));
    await until(() => pulsesIn(calls).length > 0, "the word on the held");
    assert.deepEqual(pulsesIn(calls).at(-1), { state: "busy" });
  } finally {
    await rec.stop();
  }
});

// A steered word enters the turn when the running tool returns (#5048, #4266): read_at comes
// with session.inbox.delivered of its inbox item, not with the prompt's acceptance.
test("a steered frame is read when OpenCode takes its inbox item, not when the prompt is accepted", async () => {
  const calls = join(SANDBOX, "pulse-steer.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-steer", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-steer", location: { directory: "/work/p" } }],
    inboxIds: true,
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-steer");
    const events = `${b.events}.${pidOf(b.log)}`;
    appendFileSync(events, event("held", { key: "steer--931--nks-dev" }));
    await until(() => /мост держит место steer--931--nks-dev/.test(rec.said()), "the held line");
    rec.emit({ type: "session.status", data: { sessionID: "s-steer", status: { type: "busy" } } });
    await until(() => pulsesIn(calls).some((p) => p.state === "busy"), "the busy word");
    appendFileSync(events, event("frame", { frame: frame("слово в ход"), raw: "" }));
    await until(() => rec.prompts.length === 1, "the frame prompted");
    assert.equal(rec.prompts[0].delivery, "steer");
    await delay(150);
    assert.equal(pulsesIn(calls).at(-1).read_at, undefined, "accepted is not read");
    const before = Date.now();
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-steer", inboxID: "inbox-1" },
    });
    await until(() => pulsesIn(calls).at(-1)?.read_at, "read_at on delivered");
    const read = Date.parse(pulsesIn(calls).at(-1).read_at);
    assert.ok(read >= before - 5 && read <= Date.now(), `read_at at the taking: ${read}`);
  } finally {
    await rec.stop();
  }
});

// Inbox items wait by their session: many waiting in other sessions do not push out the first
// one laid, and its taking is still read.
test("a frame's inbox item stays awaited behind more than a hundred waiting in two sessions", async () => {
  const calls = join(SANDBOX, "pulse-many.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-many", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "s-ma", location: { directory: "/work/a" } },
      { id: "s-mb", location: { directory: "/work/b" } },
    ],
    inboxIds: true,
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-ma");
    await rec.call("iskron_channel", { action: "connect" }, "s-mb");
    const [pidA, pidB] = pidsOf(b.log);
    const evA = `${b.events}.${pidA}`;
    const evB = `${b.events}.${pidB}`;
    appendFileSync(evA, event("held", { key: "ma--931--nks-dev" }));
    appendFileSync(evB, event("held", { key: "mb--931--nks-dev" }));
    await until(() => /мост держит место mb--931--nks-dev/.test(rec.said()), "the held lines");
    const laid = (ev, n) =>
      appendFileSync(
        ev,
        event("frame", { frame: { ...frame(`слово ${n}`), id: `m-${n}` }, raw: "" }),
      );
    laid(evA, 0);
    await until(() => rec.prompts.length === 1, "the first frame prompted");
    assert.equal(rec.prompts[0].sessionID, "s-ma");
    for (let n = 1; n <= 120; n++) laid(n % 2 ? evB : evA, n);
    await until(() => rec.prompts.length === 121, "all the frames prompted", 10_000);
    rec.emit({ type: "session.inbox.delivered", data: { sessionID: "s-ma", inboxID: "inbox-1" } });
    await until(() => pulsesIn(calls).some((p) => p.read_at), "read_at for the first one laid");
  } finally {
    await rec.stop();
  }
});

// A word the bridge refused is not kept as told: the turn's end still reaches the bridge — the
// seat is not left busy after the turn.
test("an idle the bridge refused reaches it after all: the seat is not left busy", async () => {
  const calls = join(SANDBOX, "pulse-refused.calls");
  const refuse = join(SANDBOX, "pulse-refused.refuse");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-refused", { FB_CALLS: calls, FB_PULSE_REFUSE: refuse });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-refused", location: { directory: "/work/p" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-refused");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "refused--931--nks-dev" }));
    await until(() => /мост держит место refused--931--nks-dev/.test(rec.said()), "the held line");
    const status = (type) =>
      rec.emit({ type: "session.status", data: { sessionID: "s-refused", status: { type } } });
    status("busy");
    await until(() => pulsesIn(calls).some((p) => p.state === "busy"), "the busy word");
    writeFileSync(refuse, "");
    status("idle");
    await until(() => !existsSync(refuse), "the idle refused");
    assert.equal(pulsesIn(calls).at(-1).state, "busy", "the refused idle is not taken");
    status("idle");
    await until(() => pulsesIn(calls).at(-1)?.state === "idle", "the idle taken after all");
    assert.ok(pulsesIn(calls).at(-1).turn_at, "the turn's end comes with it");
  } finally {
    await rec.stop();
  }
});

// act_at (#7529): the last moment the session's own turn showed movement. Event forms follow the
// installed @opencode/schema dist/event-manifest.d.ts (@opencode/plugin 2.0.4, surface node #5048):
// each carries data.sessionID; *.delta and tool.progress are ephemeral, the rest durable.
const ACT_EVENTS = [
  ["session.tool.input.started", { assistantMessageID: "a-1", id: "t-1", name: "bash" }],
  ["session.tool.input.delta", { assistantMessageID: "a-1", id: "t-1", delta: "{" }],
  ["session.tool.input.ended", { assistantMessageID: "a-1", id: "t-1", text: "{}" }],
  ["session.tool.called", { assistantMessageID: "a-1", id: "t-1", input: {}, executed: false }],
  ["session.tool.progress", { assistantMessageID: "a-1", id: "t-1", metadata: {} }],
  ["session.tool.success", { assistantMessageID: "a-1", id: "t-1", content: [], executed: true }],
  ["session.tool.failed", { assistantMessageID: "a-1", id: "t-2", error: { type: "x" } }],
  ["session.text.started", { assistantMessageID: "a-1", ordinal: 0 }],
  ["session.text.delta", { assistantMessageID: "a-1", ordinal: 0, delta: "сл" }],
  ["session.text.ended", { assistantMessageID: "a-1", ordinal: 0, text: "слово" }],
  ["session.reasoning.started", { assistantMessageID: "a-1", ordinal: 1 }],
  ["session.reasoning.delta", { assistantMessageID: "a-1", ordinal: 1, delta: "м" }],
  ["session.reasoning.ended", { assistantMessageID: "a-1", ordinal: 1, text: "мысль" }],
  ["session.shell.started", { shell: { id: "sh-1", command: "ls", status: "running" } }],
  ["session.shell.ended", { shell: { id: "sh-1", command: "ls", status: "exited" } }],
  ["session.step.ended", { assistantMessageID: "a-1", finish: "stop" }],
  ["session.step.failed", { assistantMessageID: "a-1", error: { type: "x" } }],
];

async function heldPulse(name, extra = {}) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, ...extra });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "s-act", location: { directory: "/work/p" } },
      { id: "s-other", location: { directory: "/work/p" } },
    ],
  });
  await serverTools(rec);
  await rec.call("iskron_channel", { action: "connect" }, "s-act");
  appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: `${name}--931--nks-dev` }));
  await until(() => new RegExp(`мост держит место ${name}--931`).test(rec.said()), "held");
  const emit = (type, data = {}, sessionID = "s-act") =>
    rec.emit({ type, data: { sessionID, ...data } });
  return { rec, calls, emit, pulses: () => pulsesIn(calls) };
}

test("act_at moves with the session's own tool, text, reasoning, shell and step events — deltas too", async () => {
  const { rec, emit, pulses } = await heldPulse("act-moves");
  try {
    emit("session.status", { status: { type: "busy" } });
    await until(() => pulses().some((p) => p.state === "busy"), "the busy word");
    let last = "";
    for (const [type, data] of ACT_EVENTS) {
      await delay(3);
      const before = new Date().toISOString();
      emit(type, data);
      await until(() => (pulses().at(-1)?.act_at ?? "") > last, `${type} moves act_at`);
      last = pulses().at(-1).act_at;
      assert.ok(last >= before, `${type}: act_at ${last} at the event, not before ${before}`);
    }
  } finally {
    await rec.stop();
  }
});

test("act_at stays absent on state, inbox, step aggregate and another session's events", async () => {
  const { rec, emit, pulses } = await heldPulse("act-still");
  try {
    emit("session.inbox.enqueued", { inboxID: "msg-1", item: { type: "user" } });
    emit("session.execution.started");
    emit("session.status", { status: { type: "busy" } });
    emit("session.inbox.delivered", { inboxID: "msg-1" });
    emit("session.inbox.cancelled", { inboxID: "msg-2" });
    emit("session.step.started", { assistantMessageID: "a-1", agent: "build" });
    emit("session.step.streamed", { assistantMessageID: "a-1" });
    // Another session — a sibling, a child without a seat or the keepalive helper — is not this turn.
    for (const [type, data] of ACT_EVENTS) emit(type, data, "s-other");
    emit("session.execution.succeeded");
    await until(() => pulses().at(-1)?.state === "idle", "the idle word");
    await delay(200);
    assert.ok(
      pulses().every((p) => !("act_at" in p)),
      `no act_at without own movement: ${JSON.stringify(pulses())}`,
    );
  } finally {
    await rec.stop();
  }
});

test("one pulse request in flight: a stream behind it folds into one last word with the turn's end", async () => {
  const hold = join(SANDBOX, "act-fold.hold");
  const { rec, emit, pulses } = await heldPulse("act-fold", { FB_PULSE_HOLD: hold });
  try {
    writeFileSync(hold, "");
    emit("session.execution.started");
    await until(() => pulses().length === 1, "the busy word in flight");
    for (let i = 0; i < 30; i++) emit("session.text.delta", { ordinal: 0, delta: `${i}` });
    const end = Date.now();
    emit("session.execution.succeeded");
    await delay(300);
    assert.equal(pulses().length, 1, "nothing more goes while one is in flight");
    rmSync(hold, { force: true });
    await until(() => pulses().length === 2, "the folded word after the answer");
    await delay(300);
    assert.equal(pulses().length, 2, `one last word, not the stream: ${JSON.stringify(pulses())}`);
    const last = pulses().at(-1);
    assert.equal(last.state, "idle", "the turn's end is not lost behind the stream");
    assert.ok(Date.parse(last.turn_at) >= end - 5, "turn_at of the end");
    assert.ok(last.act_at, "act_at of the stream");
  } finally {
    rmSync(hold, { force: true });
    await rec.stop();
  }
});

test("a deleted session's late pulse answer sends nothing more", async () => {
  const hold = join(SANDBOX, "act-forget.hold");
  const { rec, emit, pulses } = await heldPulse("act-forget", { FB_PULSE_HOLD: hold });
  try {
    writeFileSync(hold, "");
    emit("session.execution.started");
    await until(() => pulses().length === 1, "the busy word in flight");
    emit("session.text.delta", { ordinal: 0, delta: "x" });
    rec.emit({ type: "session.deleted", data: { sessionID: "s-act", info: { id: "s-act" } } });
    await delay(100);
    rmSync(hold, { force: true });
    await delay(400);
    assert.equal(
      pulses().length,
      1,
      `the forgotten word stays unsent: ${JSON.stringify(pulses())}`,
    );
  } finally {
    rmSync(hold, { force: true });
    await rec.stop();
  }
});

// An inbox item OpenCode cancelled is waited for no more: cancelled ones do not pile up into an
// overflow, and their later taking is not read.
test("inbox items cancelled by OpenCode are not awaited: no overflow, no read", async () => {
  const calls = join(SANDBOX, "pulse-cancel.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-cancel", { FB_CALLS: calls });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-cancel", location: { directory: "/work/p" } }],
    inboxIds: true,
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-cancel");
    const events = `${b.events}.${pidOf(b.log)}`;
    appendFileSync(events, event("held", { key: "cancel--931--nks-dev" }));
    await until(() => /мост держит место cancel--931--nks-dev/.test(rec.said()), "the held line");
    for (let n = 1; n <= 101; n++) {
      appendFileSync(
        events,
        event("frame", { frame: { ...frame(`слово ${n}`), id: `c-${n}` }, raw: "" }),
      );
      await until(() => rec.prompts.length === n, `frame ${n} prompted`);
      rec.emit({
        type: "session.inbox.cancelled",
        data: { sessionID: "s-cancel", inboxID: `inbox-${n}` },
      });
    }
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-cancel", inboxID: "inbox-1" },
    });
    await delay(200);
    assert.doesNotMatch(rec.said(), /ждут хода уже/, "no overflow of cancelled items");
    assert.ok(!pulsesIn(calls).some((p) => p.read_at), "a cancelled item's taking is not read");
  } finally {
    await rec.stop();
  }
});

// The cancelling may outrun the prompt's answer that names the item: the late answer does not lay
// a cancelled item into the awaited ones.
test("an inbox item cancelled before its prompt's answer is not awaited: no overflow, no read", async () => {
  const calls = join(SANDBOX, "pulse-cancel-early.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("pulse-cancel-early", { FB_CALLS: calls });
  let answer = null;
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-early-cancel", location: { directory: "/work/p" } }],
    inboxIds: true,
    faults: {
      promptWait: (id) =>
        new Promise((r) => {
          answer = { id, r };
        }),
    },
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-early-cancel");
    const events = `${b.events}.${pidOf(b.log)}`;
    appendFileSync(events, event("held", { key: "cearly--931--nks-dev" }));
    await until(() => /мост держит место cearly--931--nks-dev/.test(rec.said()), "the held line");
    for (let n = 1; n <= 101; n++) {
      appendFileSync(
        events,
        event("frame", { frame: { ...frame(`слово ${n}`), id: `ce-${n}` }, raw: "" }),
      );
      await until(() => answer?.id === `inbox-${n}`, `frame ${n} prompted`);
      rec.emit({
        type: "session.inbox.cancelled",
        data: { sessionID: "s-early-cancel", inboxID: `inbox-${n}` },
      });
      await delay(10);
      answer.r();
    }
    await delay(100);
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-early-cancel", inboxID: "inbox-1" },
    });
    await delay(200);
    assert.doesNotMatch(rec.said(), /ждут хода уже/, "no cancelled item awaited");
    assert.ok(!pulsesIn(calls).some((p) => p.read_at), "a cancelled item's taking is not read");
  } finally {
    await rec.stop();
  }
});

test("a holding bridge that dies is announced into its session as lost hearing, and the watch raises a fresh bridge that resumes the place", async () => {
  const calls = join(SANDBOX, "lost.calls");
  const resume = join(SANDBOX, "lost.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      holding: true,
      resumed: true,
      key: "lost--931--nks-dev",
      pending: 1,
      word: "возврат места с диска",
    }),
  );
  const b = bridgeEnv("lost", { FB_CALLS: calls, FB_RESUME: resume, ISKRON_BRIDGE_WATCH_MS: 300 });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-lost", location: { directory: "/work/lost" } }],
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-lost");
    const pid = pidOf(b.log);
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "lost--931--nks-dev" }));
    await until(() => /мост держит место lost--931--nks-dev/.test(rec.said()), "the held line");
    process.kill(pid, "SIGKILL"); // the harness, the OS, an update — not the plugin
    await until(() => /слух потерян/.test(rec.said()), "the human sees the loss");
    await until(() => pidsOf(b.log).length === 2, "the watch to raise a fresh bridge", 5000);
    await until(
      () =>
        readFileSync(calls, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .some(
            (c) =>
              c.name === "iskron/check" &&
              c.arguments.cwd === "/work/lost" &&
              c.arguments.key === "lost--931--nks-dev",
          ),
      "the fresh bridge to be asked to check and resume the place by its key",
      5000,
    );
    await until(
      () => /сторож слуха вернул место сессии s-lost/.test(rec.said()),
      "the return line",
    );
    // The watch's return is the same return without a move of the agent (#5366):
    // the taken name goes into the session, not only into the log.
    assert.ok(!rec.prompts.some((p) => /слух потерян/.test(p.text) || RESUMED_WORD.test(p.text)));
  } finally {
    await rec.stop();
  }
});

test("a bridge stopped by the plugin itself is not a lost hearing, and the watch forgets a deleted session", async () => {
  const b = bridgeEnv("own-stop", { ISKRON_BRIDGE_WATCH_MS: 200 });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-own");
    const pid = pidOf(b.log);
    rec.emit({ type: "session.deleted", data: { sessionID: "s-own" } });
    await until(() => !alive(pid), "the session's bridge to die");
    await delay(700);
    assert.ok(!/слух потерян/.test(rec.said()), "the plugin's own stop is silent");
    assert.equal(rec.prompts.length, 0);
    assert.equal(
      pidsOf(b.log).length,
      1,
      "the watch must not raise a bridge for a deleted session",
    );
  } finally {
    await rec.stop();
  }
});

// #7493: the agent and its seat live one life. A deleted session is the agent's end — its
// bridge is told `end` (it revokes its own seats) before it goes, without a word into the
// session; a reload is an announced absence — `away`, the seat waits for the next instance;
// an interrupted turn (Esc) is neither — the bridge hears nothing and lives on.
async function heldRoot(name, session, ctxOpts = {}, env = {}) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, ...env });
  const rec = await plugin(b.env, ctxOpts);
  await serverTools(rec);
  await rec.call("iskron_channel", { action: "connect" }, session);
  const pid = pidOf(b.log);
  appendFileSync(`${b.events}.${pid}`, event("held", { key: `${name}--931--nks-dev` }));
  await until(() => rec.said().includes(`мост держит место ${name}--931--nks-dev`), "held");
  return { rec, calls, pid };
}

test("a deleted session ends its agent: the bridge is told to end before it goes, and nothing is said into the session", async () => {
  const { rec, calls, pid } = await heldRoot("del-end", "s-del");
  try {
    rec.emit({ type: "session.deleted", data: { sessionID: "s-del" } });
    await until(() => !alive(pid), "the session's bridge to die");
    const sent = callsIn(calls);
    assert.ok(
      sent.some((c) => c.name === "iskron/end" && c.pid === pid),
      `the bridge was told to end:\n${JSON.stringify(sent)}`,
    );
    // The end event the bridge reports by its token (#11362): the harness deleted the session —
    // the end word's kind (#12823).
    assert.deepEqual(
      sent.find((c) => c.name === "iskron/end").arguments,
      { event: "session_deleted", kind: "deleted" },
      "the bridge is told how the session ended",
    );
    assert.ok(!sent.some((c) => c.name === "iskron/away"), "a deletion is no absence");
    assert.equal(rec.prompts.length, 0, "no word into the deleted session");
  } finally {
    await rec.stop();
  }
});

// №677: a revoke the reply's prose reads as gone, without refusal data, is not confirmed —
// the bridge says it apart from failed and the plugin warns: the hold record stays.
test("a deleted session whose seat went only by the reply's prose: the plugin warns the revoke is not confirmed", async () => {
  const { rec, pid } = await heldRoot("del-maybe", "s-maybe", {}, { FB_END_PROBABLY: "del-maybe" });
  try {
    rec.emit({ type: "session.deleted", data: { sessionID: "s-maybe" } });
    await until(() => !alive(pid), "the session's bridge to die");
    await until(
      () =>
        /\[iskron\/warning\] Искрон: сессия удалена, снятие места не подтверждено \(del-maybe\)/.test(
          rec.said(),
        ),
      `the warning:\n${rec.said()}`,
    );
  } finally {
    await rec.stop();
  }
});

test("a plugin reload is an announced absence: the holding root's bridge is told away before it stops, not to end", async () => {
  const { rec, calls, pid } = await heldRoot("reload-away", "s-rel", {
    sessions: [{ id: "s-rel", location: { directory: "/work/rel" } }],
  });
  await rec.stop();
  await until(() => !alive(pid), "the bridge to stop with the plugin");
  const sent = callsIn(calls);
  assert.ok(
    sent.some((c) => c.name === "iskron/away" && c.pid === pid),
    `the bridge was told away:\n${JSON.stringify(sent)}`,
  );
  assert.ok(!sent.some((c) => c.name === "iskron/end"), "a reload is not the agent's end");
});

// №677: before the first `held` the plugin knows no seat of the session — a reload then is
// still an announced absence; the bridge itself keeps a seat its late connect answers.
test("a plugin reload while the root's first connect is in flight: its bridge is told away all the same", async () => {
  const calls = join(SANDBOX, "reload-inflight.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("reload-inflight", { FB_CALLS: calls, FB_CALL_DELAY_MS: 5_000 });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-inf", location: { directory: "/work/inf" } }],
  });
  await serverTools(rec);
  void rec.call("iskron_channel", { action: "connect" }, "s-inf").catch(() => {});
  await until(
    () => callsIn(calls).some((c) => c.arguments?.action === "connect"),
    "the connect sent",
  );
  const pid = pidOf(b.log);
  await rec.stop();
  await until(() => !alive(pid), "the bridge to stop with the plugin");
  const sent = callsIn(calls);
  assert.ok(
    sent.some((c) => c.name === "iskron/away" && c.pid === pid),
    `the bridge was told away:\n${JSON.stringify(sent)}`,
  );
});

// Case №2264: a session deleted before the first `held` is the agent's end all the same — the
// bridge is told `end`, and a seat its late connect answers goes at once, not after the window.
test("a session deleted while the root's first connect is in flight: its bridge is told to end all the same", async () => {
  const calls = join(SANDBOX, "del-inflight.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("del-inflight", { FB_CALLS: calls, FB_CALL_DELAY_MS: 5_000 });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    void rec.call("iskron_channel", { action: "connect" }, "s-dinf").catch(() => {});
    await until(
      () => callsIn(calls).some((c) => c.arguments?.action === "connect"),
      "the connect sent",
    );
    const pid = pidOf(b.log);
    rec.emit({ type: "session.deleted", data: { sessionID: "s-dinf" } });
    await until(() => !alive(pid), "the session's bridge to die");
    const sent = callsIn(calls);
    assert.ok(
      sent.some((c) => c.name === "iskron/end" && c.pid === pid),
      `the bridge was told to end:\n${JSON.stringify(sent)}`,
    );
    assert.ok(!/\[iskron\/warning\]/.test(rec.said()), `no warning:\n${rec.said()}`);
  } finally {
    await rec.stop();
  }
});

test("an interrupted turn (Esc) leaves the seat alone: the bridge hears neither end nor away and lives", async () => {
  const { rec, calls, pid } = await heldRoot("esc-seat", "s-esc");
  try {
    rec.emit({ type: "session.status", data: { sessionID: "s-esc", status: { type: "busy" } } });
    rec.emit({ type: "session.execution.failed", data: { sessionID: "s-esc", error: "aborted" } });
    rec.emit({ type: "session.status", data: { sessionID: "s-esc", status: { type: "idle" } } });
    rec.emit({ type: "session.idle", data: { sessionID: "s-esc" } });
    await delay(500);
    assert.ok(alive(pid), "the session's bridge lives");
    const sent = callsIn(calls).map((c) => c.name);
    assert.ok(!sent.includes("iskron/end") && !sent.includes("iskron/away"), sent.join(", "));
  } finally {
    await rec.stop();
  }
});

// A plugin stopped with a holding bridge (a restart, an evicted location) leaves
// a marker next to the grant; the next instance says the loss aloud into the
// session that held instead of standing silent over an empty board.
test("stopping the plugin with a holding bridge leaves a marker, and the next instance says the loss into the session that held", async () => {
  const calls = join(SANDBOX, "marker.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("marker", { FB_CALLS: calls });
  const first = await plugin(b.env, {
    sessions: [{ id: "s-held", location: { directory: "/work/held" } }],
  });
  await serverTools(first);
  await first.call("iskron_channel", { action: "connect" }, "s-held");
  // The bridge's «held» names the key — the marker carries it for a resume by key.
  appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "proba--931--nks-dev" }));
  await until(() => /мост держит место proba--931--nks-dev/.test(first.said()), "the held line");
  await first.stop();
  assert.equal(lostMarkers().length, 1, "one marker file for this instance");
  const written = JSON.parse(readFileSync(lostMarkers()[0], "utf8"));
  assert.deepEqual(written.entries, [
    { session: "s-held", dir: "/work/held", key: "proba--931--nks-dev", child: false },
  ]);
  writeFileSync(calls, ""); // what the next instance sends, alone
  const second = await plugin(b.env, {
    keepMarker: true,
    sessions: [
      { id: "s-back", location: { directory: "/work/held" } },
      { id: "s-held", location: { directory: "/work/held" } },
    ],
  });
  try {
    assert.match(second.said(), /слух (?:был )?потерян в \d\d:\d\d/);
    assert.match(second.said(), /proba--931--nks-dev/);
    // The seat is returning by itself: the word says wait, not «call iskron_stand now» —
    // a call at the moment of the return met its own reopen as 429 (#7552).
    assert.match(second.said(), /Место возвращается само, кадры придут пачкой — подожди/);
    assert.doesNotMatch(second.said(), /Не вернулось — iskron_stand/);
    assert.equal(lostMarkers().length, 0, "the marker is said once and gone");
    const sentBy = () =>
      readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    // The session that held it resumes by the marker's key, not by directory
    // alone — and at once, without a call of its own (#6137).
    await until(
      () => sentBy().some((c) => c.name === "iskron/resume" && c.arguments.session === "s-held"),
      "the held session's resume",
    );
    assert.deepEqual(sentBy().find((c) => c.name === "iskron/resume").arguments, {
      key: "proba--931--nks-dev",
      cwd: "/work/held",
      session: "s-held",
    });
    await serverTools(second);
    // The return failed: its outcome goes to the holder, not whichever calls first.
    await second.call("iskron_orient", {}, "s-next");
    const roots = ["s-held", "s-next", "s-back"];
    await until(() => second.told(roots).length >= 1, "the loss to be said");
    const loss = second.notes.filter((p) => /не вернулось/.test(p.text));
    assert.deepEqual(
      loss.map((p) => p.sessionID),
      ["s-held"],
      "the failed return goes with its own session's next tool reply",
    );
    assert.deepEqual(second.prompts, [], "the plugin's word opens no turn");
    assert.match(loss[0].text, /iskron_stand/);
    // Another session of the lost directory gets no key: the marker's key is a
    // hint only to the session that held its socket (graph nks-dev: #6017).
    writeFileSync(calls, "");
    await second.call("iskron_orient", {}, "s-back");
    assert.equal(sentBy()[0].name, "iskron/resume");
    assert.deepEqual(sentBy()[0].arguments, { cwd: "/work/held", session: "s-back" });
  } finally {
    await second.stop();
  }
  // A plugin with nothing held leaves no marker.
  assert.equal(lostMarkers().length, 0);
});

// A standing session waits for frames and calls no tool: a return that waits for
// its call never comes, while the loss word promises the place back by itself
// (graph nks-dev: #6137). The next instance takes the place back at once, into
// the session that held it; a place that does not come back is said there too,
// and the session stays under the watch.
async function heldThenStopped(name) {
  const b = bridgeEnv(`${name}-first`);
  const first = await plugin(b.env, {
    sessions: [{ id: "s-held", location: { directory: "/work/held" } }],
  });
  await serverTools(first);
  await first.call("iskron_channel", { action: "connect" }, "s-held");
  appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "proba--931--nks-dev" }));
  await until(() => /мост держит место proba--931--nks-dev/.test(first.said()), "the held line");
  await first.stop();
  assert.equal(lostMarkers().length, 1, "the marker of the stopped instance");
}

test("an ended root's saved seat is not automatically resumed after plugin reload", async () => {
  await heldThenStopped("ended-no-return");
  const id = "s-held";
  const file = `opencode-ended.${createHash("sha256").update(id).digest("hex").slice(0, 16)}.json`;
  writeFileSync(
    join(process.env.ISKRON_BRIDGE_AUTH_DIR, file),
    JSON.stringify({ session: id, at: new Date().toISOString() }),
  );
  const calls = join(SANDBOX, "ended-no-return.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("ended-no-return-second", { FB_CALLS: calls, ISKRON_BRIDGE_WATCH_MS: 100 });
  const rec = await plugin(b.env, {
    keepMarker: true,
    sessions: [{ id, location: { directory: "/work/held" } }],
  });
  try {
    await serverTools(rec);
    await delay(700);
    assert.ok(!callsIn(calls).some((c) => c.name === "iskron/resume" || c.name === "iskron/check"));
    assert.deepEqual(rec.prompts, []);
  } finally {
    await rec.stop();
  }
});

// The host archived the session while the plugin was down: by the end law it ended, though no
// local end mark names it — and it is still readable, so "exists" alone lets a reload resume its
// dead bridge's seat. The end is recorded instead; nothing is resumed, nothing is laid into it.
test("a marker of a session the host archived is never resumed after a reload: the end is recorded, no resume call, no prompt", async () => {
  await heldThenStopped("archived-no-return");
  const calls = join(SANDBOX, "archived-no-return.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("archived-no-return-second", {
    FB_CALLS: calls,
    ISKRON_BRIDGE_WATCH_MS: 100,
  });
  const rec = await plugin(b.env, {
    keepMarker: true,
    sessions: [{ id: "s-held", location: { directory: "/work/held" }, time: { archived: 1 } }],
  });
  try {
    await serverTools(rec);
    await delay(700);
    assert.ok(
      !callsIn(calls).some((c) => c.name === "iskron/resume" || c.name === "iskron/check"),
      "no resume call, no watch",
    );
    assert.deepEqual(rec.prompts, []);
    assert.equal(
      stopMarks().filter((f) => f.includes("opencode-ended")).length,
      1,
      "the end is recorded for every instance, past a reload",
    );
  } finally {
    await rec.stop();
  }
});

const callsIn = (file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

test("BB restart: only the current turn returns the seat, even when the previous session still exists", async () => {
  await heldThenStopped("bb-return");
  const [file] = lostMarkers();
  renameSync(file, file.replace(`.${process.pid}.`, ".99999999."));
  const calls = join(SANDBOX, "bb-return.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("bb-return", { BB_THREAD_ID: "thr_return", FB_CALLS: calls });
  const location = { directory: "/work/held" };
  const next = await plugin(b.env, {
    keepMarker: true,
    sessions: ["s-held", "s-current"].map((id) => ({ id, location })),
  });
  try {
    await serverTools(next);
    await next.call("iskron_channel", { action: "status" }, "s-current");
    const returns = () => callsIn(calls).filter((c) => c.name === "iskron/resume");
    assert.deepEqual(
      returns().map((c) => c.arguments.session),
      ["s-current"],
    );
    await next.call("iskron_channel", { action: "status" }, "s-held");
    assert.equal(returns().at(-1).arguments.key, "proba--931--nks-dev");
  } finally {
    await next.stop();
  }
});

test("the place of a lost marker comes back at once, without a call of the agent, into the session that held it", async () => {
  await heldThenStopped("eager");
  const calls = join(SANDBOX, "eager.calls");
  const resume = join(SANDBOX, "eager.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: true,
      key: "proba--931--nks-dev",
      pending: 2,
      word: "возврат места с диска",
    }),
  );
  const b = bridgeEnv("eager", { FB_CALLS: calls, FB_RESUME: resume });
  const second = await plugin(b.env, {
    keepMarker: true,
    sessions: [{ id: "s-held", location: { directory: "/work/held" } }],
  });
  try {
    // No tool is called in this instance at all.
    await until(
      () =>
        callsIn(calls).some(
          (c) =>
            c.name === "iskron/resume" &&
            c.arguments.key === "proba--931--nks-dev" &&
            c.arguments.session === "s-held",
        ),
      "the resume by the marker's key without a call",
      1000,
    );
    assert.ok(
      !callsIn(calls).some((c) => !c.name.startsWith("iskron/")),
      "no tool call went out — the resume did not wait for one",
    );
    await delay(300);
    assert.ok(!second.prompts.some((p) => LOST_WORD.test(p.text) || RESUMED_WORD.test(p.text)));
  } finally {
    await second.stop();
  }
});

test("a place of a lost marker that does not come back is said into its session with iskron_stand, the watch tries once more and says its outcome too", async () => {
  await heldThenStopped("notback");
  const calls = join(SANDBOX, "notback.calls");
  const resume = join(SANDBOX, "notback.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: false,
      holding: false,
      word: "возвращать нечего — proba--931--nks-dev: hello не пришёл — запись цела",
    }),
  );
  const b = bridgeEnv("notback", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_BRIDGE_WATCH_MS: 300,
  });
  const second = await plugin(b.env, {
    keepMarker: true,
    sessions: [{ id: "s-held", location: { directory: "/work/held" } }],
  });
  try {
    const told = () => second.told(["s-held"]);
    await until(
      () => told().some((p) => /не вернулось/.test(p.text)),
      "the word that the place did not come back",
      1500,
    );
    const word = second.notes.find((p) => /не вернулось/.test(p.text));
    assert.equal(word.sessionID, "s-held");
    assert.match(word.text, /proba--931--nks-dev/, "the place is named");
    assert.match(word.text, /hello не пришёл/, "the bridge's reason is said");
    assert.match(word.text, /iskron_stand/, "the way to stand is said");
    await until(
      () =>
        callsIn(calls).some(
          (c) => c.name === "iskron/check" && c.arguments.key === "proba--931--nks-dev",
        ),
      "the watch to try the place again",
      3000,
    );
    // The watch tries once: its failure is said too, or the session hears nothing more.
    await until(
      () => told().some((p) => /на повторе сторожа/.test(p.text)),
      "the word that the watch's retry failed as well",
      3000,
    );
    const again = second.notes.find((p) => /на повторе сторожа/.test(p.text));
    assert.equal(again.sessionID, "s-held");
    assert.match(again.text, /iskron_stand/);
    assert.deepEqual(second.prompts, [], "the watch's words open no turn");
  } finally {
    await second.stop();
  }
});

// A bridge holding a seat died — not the plugin, so no marker names the loss. The watch raises a
// fresh bridge and the place does not come back: a live idle agent must not stay deaf in silence —
// one word into its session (the bridge's reason, the way to stand), and the watch stays on the
// session; its retries are silent.
test("a lost place that does not come back with no marker: the session hears it once, and the watch stays on it", async () => {
  const calls = join(SANDBOX, "deaf.calls");
  const resume = join(SANDBOX, "deaf.answer");
  writeFileSync(calls, "");
  const answerIs = (x) => writeFileSync(resume, JSON.stringify(x));
  // The place comes back until the loss: a check of the watch that lands before it must not take
  // the place off the slot and so hide the loss from the bridge's death.
  answerIs({
    resumed: true,
    holding: true,
    key: "deaf--931--nks-dev",
    word: "возврат места с диска",
  });
  const b = bridgeEnv("deaf", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_BRIDGE_WATCH_MS: 300,
  });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-deaf", location: { directory: "/work/deaf" } }],
  });
  const checks = () => callsIn(calls).filter((c) => c.name === "iskron/check");
  const heard = () => rec.told(["s-deaf"]).filter((p) => /не вернулось/.test(p.text));
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-deaf");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "deaf--931--nks-dev" }));
    await until(() => /мост держит место deaf--931--nks-dev/.test(rec.said()), "the held line");
    await until(
      () => /сторож слуха вернул место сессии s-deaf/.test(rec.said()),
      "a check of the watch", // the next one is a period away
      5000,
    );
    answerIs({
      holding: false,
      resumed: false,
      word: "возвращать нечего — deaf--931--nks-dev: hello не пришёл — запись цела",
    });
    process.kill(pidOf(b.log), "SIGKILL"); // the harness, the OS, an update — not the plugin
    await until(() => heard().length > 0, "the word that the place did not come back", 5000);
    assert.equal(lostMarkers().length, 0, "no marker names this loss");
    assert.equal(heard()[0].sessionID, "s-deaf");
    assert.match(heard()[0].text, /deaf--931--nks-dev/, "the place is named");
    assert.match(heard()[0].text, /hello не пришёл/, "the bridge's reason is said");
    assert.match(heard()[0].text, /iskron_stand/, "the way to stand is said");
    const seen = checks().length;
    await until(() => checks().length >= seen + 3, "the watch to stay on the session", 5000);
    assert.equal(heard().length, 1, "one word: the watch's retries are silent");
    assert.deepEqual(rec.prompts, [], "hearing lost and not back opens no turn");
  } finally {
    await rec.stop();
  }
});

// The word about a failed return goes into the session at most once per loss: a check failing on
// every period — the bridge dies at each request — is not a model turn on every period. The mark
// goes by a successful check, a stop, a delete — and by a new loss: a place its bridge took again
// and lost before a check saw it is told once again.
test("a failed check is told once per loss: five failed checks are one word, a seat back and lost again — one more", async () => {
  const calls = join(SANDBOX, "once-told.calls");
  const answer = join(SANDBOX, "once-told.answer");
  writeFileSync(calls, "");
  const key = "told--931--nks-dev";
  const dies = { die: true }; // the bridge dies at the request: the return or the check fails
  const back = { resumed: true, holding: true, key, word: "возврат места с диска" };
  const reopened = { holding: false, resumed: false, reopened: true, word: "проба" };
  const answerIs = (x) => writeFileSync(answer, JSON.stringify(x));
  answerIs(back);
  const b = bridgeEnv("once-told", {
    FB_CALLS: calls,
    FB_RESUME: answer,
    ISKRON_BRIDGE_WATCH_MS: 400,
  });
  const rec = await plugin(b.env, {
    sessions: [{ id: "s-told", location: { directory: "/work/told" } }],
  });
  const said = (re) => rec.said().match(re)?.length ?? 0;
  const told = () =>
    rec.told(["s-told"]).filter((p) => /место .* не вернулось|сторож слуха сессии/.test(p.text));
  const held = () => said(/мост держит место told--931--nks-dev/g);
  const resumed = () => said(/сторож слуха вернул место сессии s-told/g);
  const failed = () => said(/сторож слуха сессии s-told/g); // one log line per failed check
  /** `n` failed checks of the watch more than now, then one period more — a word of that one lands there. */
  const periods = async (n) => {
    const from = failed();
    await until(() => failed() >= from + n, `${n} failed checks of the watch`, 8000);
    await delay(600);
  };
  /** The serving bridge dies against the plugin's will; a check of the watch may have killed it first. */
  const lose = () => {
    try {
      process.kill(pidsOf(b.log).at(-1), "SIGKILL");
    } catch {
      /* already gone */
    }
  };
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-told");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key }));
    await until(() => held() >= 1, "the held line");
    await until(() => resumed() >= 1, "a check of the watch", 5000); // the next one is a period away
    // The bridge dies: five checks fail — one word.
    answerIs(dies);
    lose();
    await periods(5);
    assert.equal(told().length, 1, "five failed checks — one word");
    // A check takes the seat back: the loss is over, and nothing is told.
    answerIs(back);
    await until(() => resumed() >= 2, "the seat back by a check", 5000);
    assert.equal(told().length, 1, "a success tells nothing");
    // A new loss: one word more, however many checks fail.
    answerIs(dies);
    lose();
    await periods(2);
    assert.equal(told().length, 2, "a new loss — one word more");
    // The seat does not come back and the bridge stays: it takes the place again and dies before a
    // check saw it — told again all the same.
    answerIs(reopened);
    await until(
      () => said(/сторож слуха переоткрыл сокет сессии s-told/g) >= 1,
      "a live bridge",
      5000,
    );
    const live = pidsOf(b.log).at(-1);
    answerIs(dies);
    const before = held();
    appendFileSync(`${b.events}.${live}`, event("held", { key }));
    await until(() => held() > before, "the place in the bridge's hands again", 1000);
    lose();
    await periods(2);
    assert.equal(told().length, 3, "a place back and lost again before a check — one word more");
  } finally {
    await rec.stop();
  }
});

test("a bridge that gave up reopening its socket: the watch's stuck word reaches the session, once", async () => {
  const calls = join(SANDBOX, "stuck.calls");
  const answer = join(SANDBOX, "stuck.answer");
  writeFileSync(calls, "");
  writeFileSync(
    answer,
    JSON.stringify({
      holding: true,
      key: "k-stuck",
      listening: false,
      reopened: false,
      stuck: true,
      word: "Искрон: доска читает место k-stuck не слушающим и после 3 переоткрытий — больше не рву",
    }),
  );
  const b = bridgeEnv("stuck", { FB_CALLS: calls, FB_RESUME: answer, ISKRON_BRIDGE_WATCH_MS: 150 });
  const rec = await plugin(b.env, { sessions: [{ id: "s-stuck" }] });
  try {
    await serverTools(rec);
    await standsHeld(rec, b, calls, "s-stuck", "k-stuck");
    await until(
      () => callsIn(calls).filter((c) => c.name === "iskron/check").length >= 3,
      "the watch to ask the bridge thrice",
    );
    await delay(200);
    const words = rec.told(["s-stuck"]).filter((p) => /больше не рву/.test(p.text));
    assert.equal(rec.prompts.length, 0, "the stuck word opens no turn");
    assert.deepEqual(
      words.map((p) => p.sessionID),
      ["s-stuck"],
      "the stuck word goes with its own session's next tool reply, once however many times the watch asks",
      `\nlog:\n${rec.said()}\nprompts: ${JSON.stringify(rec.prompts)}`,
    );
  } finally {
    await rec.stop();
  }
});

// OpenCode loads the plugin once per location, a session's tools go through the
// instance of its location, and an update of the delivery reloads every instance
// at once (graph nks-dev: #6626). An instance that took another location's marker
// would take that session's place back by ITS bridge and tell the session «taken
// back», while the session's calls — its busy line too — went by the bridge of its
// own instance, holding nothing. Each instance takes back its own sessions only.
const LOC_A = { directory: "/work/A" };
const LOC_B = { directory: "/work/B" };
const inLoc = (loc, ...ids) => ({
  location: loc,
  sessions: ids.map((id) => ({ id, location: loc })),
});
const backAnswer = (key) => ({ resumed: true, holding: true, key, word: "возврат места с диска" });

/** A session stands, and its bridge says «held» with the key. */
async function standsHeld(rec, b, calls, session, key) {
  await rec.call("iskron_channel", { action: "connect" }, session);
  const pid = callsIn(calls)
    .filter((c) => c.name === "iskron_channel")
    .at(-1).pid;
  appendFileSync(`${b.events}.${pid}`, event("held", { key }));
  await until(() => rec.said().includes(`мост держит место ${key}`), `${key} held`);
}

/** «Taken back by itself» words of an instance, by session, with the key each names. */
const takenBack = (rec) =>
  rec.prompts
    .filter((p) => RESUMED_WORD.test(p.text))
    .map((p) => `${p.sessionID}:${/(?:место |мост вернул )(\S+)/.exec(p.text)?.[1]}`)
    .sort();

/** Two locations' instances come up on one machine after a reload; returns both, once each resumed. */
async function reloadedLocations(name) {
  const calls = join(SANDBOX, `${name}.calls`);
  const resume = join(SANDBOX, `${name}.resume`);
  writeFileSync(calls, "");
  const bySession = { a1: backAnswer("k-a1"), a2: backAnswer("k-a2"), b1: backAnswer("k-b1") };
  writeFileSync(resume, JSON.stringify({ bySession }));
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_RESUME: resume });
  const second = { A: null, B: null, calls };
  second.A = await plugin(b.env, { ...inLoc(LOC_A, "a1", "a2"), keepMarker: true });
  const resumed = (s) => () =>
    callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === s);
  try {
    await until(resumed("a1"), "a1's resume");
    await until(resumed("a2"), "a2's resume");
    await delay(300);
    second.B = await plugin(b.env, { ...inLoc(LOC_B, "b1"), keepMarker: true });
    await until(resumed("b1"), "b1's resume", 8000);
    await delay(300);
    return second;
  } catch (e) {
    await second.A.stop();
    await second.B?.stop();
    throw e;
  }
}

// e2e6: two root sessions of one folder both held places; after the reload each got
// the same «hearing was lost … <both keys>» — each named the other's key. A session's
// word names its own places only.
test("after a reload two roots each hear only their own failed return", async () => {
  const calls = join(SANDBOX, "two-roots.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("two-roots", { FB_CALLS: calls });
  const first = await plugin(b.env, inLoc(LOC_A, "a1", "a2"));
  await serverTools(first);
  await standsHeld(first, b, calls, "a1", "k-a1");
  await standsHeld(first, b, calls, "a2", "k-a2");
  await first.stop();
  const second = await plugin(b.env, { ...inLoc(LOC_A, "a1", "a2"), keepMarker: true });
  try {
    const loss = (s) =>
      second.told([s]).find((p) => p.sessionID === s && /не вернулось/.test(p.text));
    await until(() => loss("a1") && loss("a2"), "the loss word in both");
    assert.match(loss("a1").text, /k-a1/);
    assert.doesNotMatch(loss("a1").text, /k-a2/, "a1 is not named a2's place");
    assert.match(loss("a2").text, /k-a2/);
    assert.doesNotMatch(loss("a2").text, /k-a1/, "a2 is not named a1's place");
  } finally {
    await second.stop();
  }
});

test("a reload of every location's instance at once: each takes back only its own sessions' places, and each session hears only its own return", async () => {
  const calls = join(SANDBOX, "locs-first.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("locs-first", { FB_CALLS: calls });
  const firstA = await plugin(b.env, inLoc(LOC_A, "a1", "a2"));
  const firstB = await plugin(b.env, { ...inLoc(LOC_B, "b1"), keepMarker: true });
  await serverTools(firstA);
  await serverTools(firstB);
  await standsHeld(firstA, b, calls, "a1", "k-a1");
  await standsHeld(firstA, b, calls, "a2", "k-a2");
  await standsHeld(firstB, b, calls, "b1", "k-b1");
  await firstA.stop();
  await firstB.stop();
  assert.equal(lostMarkers().length, 2, "a marker per instance");
  const { A, B, calls: sent } = await reloadedLocations("locs");
  try {
    assert.deepEqual(takenBack(A), [], "settled returns do not wake A's sessions");
    assert.deepEqual(takenBack(B), [], "settled returns do not wake B's session");
    assert.ok(!A.prompts.some((p) => p.sessionID === "b1"), "A says nothing into B's session");
    assert.ok(!B.prompts.some((p) => /^a/.test(p.sessionID)), "B says nothing into A's");
    // The place is bound where the session's calls go: its busy line goes by the bridge that took it back.
    const resumer = callsIn(sent).find(
      (c) => c.name === "iskron/resume" && c.arguments.session === "b1",
    ).pid;
    await serverTools(B);
    await B.call("iskron_orient", {}, "b1");
    assert.equal(
      callsIn(sent).at(-1).pid,
      resumer,
      "b1's call goes by the bridge that holds its place",
    );
  } finally {
    await A.stop();
    await B.stop();
  }
});

// The update itself: the stopped instances are the previous build's, and their
// markers carry no location. Every new instance reads such a file and takes the
// records of its own directory; none takes another location's.
test("a marker of the previous build, without a location: each location's instance takes its own directory's records only", async () => {
  for (const f of lostMarkers()) rmSync(f, { force: true });
  const at = new Date().toISOString();
  const entries = [
    { session: "a1", dir: LOC_A.directory, key: "k-a1", child: false },
    { session: "a2", dir: LOC_A.directory, key: "k-a2", child: false },
    { session: "b1", dir: LOC_B.directory, key: "k-b1", child: false },
  ];
  writeFileSync(
    // pid писавшего — этот процесс: файл живого чужого сервера экземпляр не берёт.
    join(process.env.ISKRON_BRIDGE_AUTH_DIR, `opencode-lost.${process.pid}.legacy.json`),
    JSON.stringify({ at, entries }),
  );
  const { A, B } = await reloadedLocations("locs-legacy");
  try {
    assert.deepEqual(takenBack(A), []);
    assert.deepEqual(takenBack(B), []);
    assert.ok(!A.prompts.some((p) => p.sessionID === "b1"), "A says nothing into B's session");
  } finally {
    await A.stop();
    await B.stop();
  }
});

// Two OpenCode servers on one machine each load the plugin for the same folder (seen
// live on a delivery update: run=85c30e6a and run=f88d2cf2 both loaded iskron.js for
// iskron/skills). The marker of one server's instance is that server's: the other,
// taking it, held the session's place by its bridge while the session called tools
// through its own (#6626 again). A marker of a server that is gone (a restart) is taken.
test("a marker written by another live OpenCode server for the same folder is its own; a gone server's marker is taken", async () => {
  for (const f of lostMarkers()) rmSync(f, { force: true });
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  const tag = createHash("sha256").update(`${LOC_A.directory}\0`).digest("hex").slice(0, 12);
  const file = join(
    process.env.ISKRON_BRIDGE_AUTH_DIR,
    `opencode-lost.@${tag}.${other.pid}.x.json`,
  );
  const entries = [{ session: "a1", dir: LOC_A.directory, key: "k-a1", child: false }];
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), entries }));
  const calls = join(SANDBOX, "other-server.calls");
  const resume = join(SANDBOX, "other-server.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { a1: backAnswer("k-a1") } }));
  const b = bridgeEnv("other-server", { FB_CALLS: calls, FB_RESUME: resume });
  const resumed = () =>
    callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "a1");
  const first = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
  try {
    await serverTools(first);
    await delay(500);
    assert.ok(!resumed(), "the other live server's session is not taken back from here");
    assert.ok(existsSync(file), "its marker is left to it");
  } finally {
    await first.stop();
  }
  other.kill();
  await until(() => !alive(other.pid), "the other server to go");
  const second = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
  try {
    await until(resumed, "the gone server's session taken back");
  } finally {
    await second.stop();
  }
});

// Two servers served one session (seen live 16-17.10): the stdio server stopped
// at 19:51 and its marker stayed — the service's instance of that folder was already up and
// took nothing; six hours later the service's plugin reloaded and the new instance read both
// files. The record of the session from the file read first won, not the latest: the child
// came back on the stdio era's seat (.sub-2) instead of the one it held at the reload
// (.sub-3). The freshest marker's record of a session is the one returned; the file order
// does not decide — both orders are tried, so the probe is red whatever readdir gives.
test("two gone instances' markers name one session: the freshest marker's key is returned, whatever the file order", async () => {
  const tag = createHash("sha256").update(`${LOC_A.directory}\0`).digest("hex").slice(0, 12);
  const gonePid = async () => {
    const p = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
    p.kill();
    await until(() => !alive(p.pid), "a gone writer");
    return p.pid;
  };
  const [p1, p2] = [await gonePid(), await gonePid()];
  const stale = { at: new Date(Date.now() - 6 * 3600_000).toISOString(), key: "k-stale" };
  const fresh = { at: new Date().toISOString(), key: "k-fresh" };
  for (const [first, second] of [
    [stale, fresh],
    [fresh, stale],
  ]) {
    for (const f of lostMarkers()) rmSync(f, { force: true });
    for (const [pid, m, r] of [
      [p1, first, "a"],
      [p2, second, "b"],
    ])
      writeFileSync(
        join(process.env.ISKRON_BRIDGE_AUTH_DIR, `opencode-lost.@${tag}.${pid}.${r}.json`),
        JSON.stringify({
          at: m.at,
          entries: [{ session: "a1", dir: LOC_A.directory, key: m.key, child: false }],
        }),
      );
    const name = `two-gone-${first.key}`;
    const calls = join(SANDBOX, `${name}.calls`);
    const resume = join(SANDBOX, `${name}.resume`);
    writeFileSync(calls, "");
    writeFileSync(resume, JSON.stringify({ bySession: { a1: backAnswer("k-fresh") } }));
    const b = bridgeEnv(name, { FB_CALLS: calls, FB_RESUME: resume });
    const rec = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
    try {
      const asked = () =>
        callsIn(calls).filter((c) => c.name === "iskron/resume" && c.arguments.session === "a1");
      await until(() => asked().length > 0, "a1's resume");
      assert.deepEqual(
        [...new Set(asked().map((c) => c.arguments.key))],
        ["k-fresh"],
        `the freshest marker's key, file "${first.key}" written first`,
      );
      assert.equal(lostMarkers().length, 0, "both markers taken");
    } finally {
      await rec.stop();
    }
  }
});

// Case №954, the era: the marker's `at` is when an instance stopped, not when the session stood on
// the seat. A twin that lived on and stopped LATER names the seat the session stood on EARLIER; the
// entry's stoodAt (the hold record's) decides, the file order and the marker's `at` do not.
test("two gone instances' markers name one session: the entry stood on latest is returned, though the other marker is newer", async () => {
  const tag = createHash("sha256").update(`${LOC_A.directory}\0`).digest("hex").slice(0, 12);
  const gonePid = async () => {
    const p = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
    p.kill();
    await until(() => !alive(p.pid), "a gone writer");
    return p.pid;
  };
  const [p1, p2] = [await gonePid(), await gonePid()];
  const now = Date.now();
  const twin = { at: new Date(now).toISOString(), stoodAt: now - 2 * 3600_000, key: "k-twin" };
  const current = {
    at: new Date(now - 3600_000).toISOString(),
    stoodAt: now - 30 * 60_000,
    key: "k-current",
  };
  for (const [first, second] of [
    [twin, current],
    [current, twin],
  ]) {
    for (const f of lostMarkers()) rmSync(f, { force: true });
    for (const [pid, m, r] of [
      [p1, first, "a"],
      [p2, second, "b"],
    ])
      writeFileSync(
        join(process.env.ISKRON_BRIDGE_AUTH_DIR, `opencode-lost.@${tag}.${pid}.${r}.json`),
        JSON.stringify({
          at: m.at,
          entries: [
            { session: "a1", dir: LOC_A.directory, key: m.key, child: false, stoodAt: m.stoodAt },
          ],
        }),
      );
    const name = `era-${first.key}`;
    const calls = join(SANDBOX, `${name}.calls`);
    const resume = join(SANDBOX, `${name}.resume`);
    writeFileSync(calls, "");
    writeFileSync(resume, JSON.stringify({ bySession: { a1: backAnswer("k-current") } }));
    const b = bridgeEnv(name, { FB_CALLS: calls, FB_RESUME: resume });
    const rec = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
    try {
      const asked = () =>
        callsIn(calls).filter((c) => c.name === "iskron/resume" && c.arguments.session === "a1");
      await until(() => asked().length > 0, "a1's resume");
      assert.deepEqual(
        [...new Set(asked().map((c) => c.arguments.key))],
        ["k-current"],
        `the seat stood on latest, file "${first.key}" written first`,
      );
    } finally {
      await rec.stop();
    }
  }
});

// A pid is reused: a process under the writer's pid that STARTED after the marker was
// written is not its writer — the marker is taken (#147 [100]: the author by the
// process start against the marker, not by the file's age).
test("a marker whose pid now belongs to a process started after it was written is taken", async () => {
  for (const f of lostMarkers()) rmSync(f, { force: true });
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  const tag = createHash("sha256").update(`${LOC_A.directory}\0`).digest("hex").slice(0, 12);
  const file = join(
    process.env.ISKRON_BRIDGE_AUTH_DIR,
    `opencode-lost.@${tag}.${other.pid}.y.json`,
  );
  const entries = [{ session: "a1", dir: LOC_A.directory, key: "k-a1", child: false }];
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), entries }));
  const old = (Date.now() - 11 * 60_000) / 1000;
  utimesSync(file, old, old);
  const calls = join(SANDBOX, "reused-pid.calls");
  const resume = join(SANDBOX, "reused-pid.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { a1: backAnswer("k-a1") } }));
  const b = bridgeEnv("reused-pid", { FB_CALLS: calls, FB_RESUME: resume });
  const rec = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
  try {
    await until(
      () => callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "a1"),
      "the stale marker taken",
    );
  } finally {
    other.kill();
    await rec.stop();
  }
});

// The writer still lives — it started before the marker — so the marker is its own however
// old: an age bound would hand a live server's sessions to this instance (#147 [100]).
// Pid 1 started at boot, before any marker.
test("a marker whose writer still lives is never taken, however old", async () => {
  for (const f of lostMarkers()) rmSync(f, { force: true });
  const tag = createHash("sha256").update(`${LOC_A.directory}\0`).digest("hex").slice(0, 12);
  const file = join(process.env.ISKRON_BRIDGE_AUTH_DIR, `opencode-lost.@${tag}.1.z.json`);
  const entries = [{ session: "a1", dir: LOC_A.directory, key: "k-a1", child: false }];
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), entries }));
  // «Давно» — но не раньше старта pid 1: свежая машина CI загружена минуты назад, и маркер
  // старше её загрузки был бы записан до своего автора (CI #316: pid 1 моложе 11 минут).
  const { processStart } = await import("../opencode/procstart.ts");
  const boot = processStart(1);
  assert.ok(boot, "pid 1's start is known on this platform");
  const old = Math.max(Date.now() - 11 * 60_000, boot + 3000) / 1000;
  utimesSync(file, old, old);
  const calls = join(SANDBOX, "old-author.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("old-author", { FB_CALLS: calls });
  const rec = await plugin(b.env, { ...inLoc(LOC_A, "a1"), keepMarker: true });
  try {
    await serverTools(rec);
    await delay(500);
    assert.ok(
      !callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "a1"),
      "the living writer's session is not taken back from here",
    );
    assert.ok(existsSync(file), "its marker is left to it");
  } finally {
    rmSync(file, { force: true });
    await rec.stop();
  }
});

// The session's own place (by its key, or stood by it) is held by another live
// bridge: the resume takes nothing, and the session is told so with the way back —
// not left to believe the place is its own (#6626). The way is iskron_stand by the
// name, no take: the bridge tells its own session's former bridge from another
// session's itself — not the agent's memory, not the human (#6702, #6706).
test("a session whose own place another live bridge holds is told the return failed, and that iskron_stand by the name sorts it without take", async () => {
  const resume = join(SANDBOX, "elsewhere.resume");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: false,
      elsewhere: ["k-own"],
      word: "возвращать нечего — k-own: держит живой мост",
    }),
  );
  const calls = join(SANDBOX, "elsewhere.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("elsewhere", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_RESUME_PATIENCE_MS: 1200,
  });
  const rec = await plugin(b.env, inLoc(LOC_A, "s1"));
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "s1");
    const told = () => rec.told(["s1"]);
    await until(() => told().some((p) => /держит другой мост/.test(p.text)), "the word to s1");
    const word = rec.notes.find((p) => /держит другой мост/.test(p.text));
    assert.equal(word.sessionID, "s1");
    assert.match(word.text, /k-own[\s\S]*iskron_stand тем же именем, take не нужен/);
    assert.match(
      word.text,
      /своё место сессии вернётся, у чужого мост встанет рядом на имя.N со слухом/,
    );
    assert.doesNotMatch(word.text, /take=true/);
    assert.ok(!rec.prompts.some((p) => RESUMED_WORD.test(p.text)));
    // The word comes once, after the wait for the other socket to go — not per attempt.
    const resumes = callsIn(calls).filter((c) => c.name === "iskron/resume").length;
    assert.ok(resumes > 1, `the resume waited for the other bridge's socket: ${resumes}`);
    assert.equal(told().filter((p) => /держит другой мост/.test(p.text)).length, 1);
    assert.deepEqual(rec.prompts, [], "the word opens no turn");
  } finally {
    await rec.stop();
  }
});

// OpenCode moves a session between folders (#6550 rule 3; event session.moved with
// data.location — @opencode/protocol). The session's tools then go through the
// instance of its new folder: the old instance puts out its bridge (the hold record
// stays), the new one takes the place back by the session at once.
test("a session moved to another folder: the old location's instance lets its place go, the new one takes it back at once and says so", async () => {
  const calls = join(SANDBOX, "move.calls");
  const resume = join(SANDBOX, "move.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { s1: backAnswer("k-s1") } }));
  const b = bridgeEnv("move", { FB_CALLS: calls, FB_RESUME: resume, ISKRON_MOVE_ADOPT_MS: 200 });
  const A = await plugin(b.env, inLoc(LOC_A, "s1"));
  const B = await plugin(b.env, { ...inLoc(LOC_B), keepMarker: true });
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "s1", "k-s1");
    const oldPid = callsIn(calls)
      .filter((c) => c.name === "iskron_channel")
      .at(-1).pid;
    const moved = { type: "session.moved", data: { sessionID: "s1", location: LOC_B } };
    // The session now lives in B's folder — both instances read it there.
    A.ctx.session.get = async ({ sessionID }) => ({ id: sessionID, location: LOC_B });
    B.ctx.session.get = A.ctx.session.get;
    const saidBefore = A.prompts.length;
    A.emit(moved);
    B.emit(moved);
    await until(() => !alive(oldPid), "the old instance's bridge of s1 to go");
    const back = () =>
      callsIn(calls).find(
        (c) => c.name === "iskron/resume" && c.arguments.session === "s1" && c.pid !== oldPid,
      );
    await until(back, "the new instance's resume of s1");
    assert.equal(back().arguments.cwd, LOC_B.directory, "asked by its new folder and session");
    await delay(300);
    assert.deepEqual(takenBack(B), [], "the settled return does not wake s1");
    assert.deepEqual(
      A.prompts.slice(saidBefore),
      [],
      "the old instance says nothing after the move",
    );
    // The live new instance also takes the move's marker — and takes the place once.
    await until(() => lostMarkers().length === 0, "the move's marker taken");
    await delay(300);
    const resumes = callsIn(calls).filter(
      (c) => c.name === "iskron/resume" && c.arguments.session === "s1" && c.pid !== oldPid,
    );
    assert.equal(resumes.length, 1, "one return, not two");
    assert.equal(takenBack(B).length, 0);
  } finally {
    await A.stop();
    await B.stop();
  }
});

// Case №147 (#5048), seen live on OpenCode 2.0.24: an instance per SPELLING of a folder
// (/tmp/A and /private/tmp/A), and a session's hooks and tool calls reach only the instance
// of its own spelling. So the place is that instance's: the marker it leaves is taken by
// the instance of the same spelling, never by a twin — even a twin that came up first —
// and a move between the two spellings is a move between instances. A link and its target
// stand in for the two spellings.
const spellings = (name) => {
  const real = mkdtempSync(join(SANDBOX, `${name}-real-`));
  const link = `${real}-link`;
  symlinkSync(real, link);
  return { LINK: { directory: link }, REAL: { directory: real } };
};

test("two spellings of one folder: a spelling's marker is taken by that spelling's instance, not by a twin up first", async () => {
  const { LINK, REAL } = spellings("spell");
  const calls = join(SANDBOX, "spell.calls");
  const resume = join(SANDBOX, "spell.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { t1: backAnswer("k-t1") } }));
  const b = bridgeEnv("spell", { FB_CALLS: calls, FB_RESUME: resume });
  const sessions = [{ id: "t1", location: LINK }]; // t1 lives in the link's spelling
  const first = await plugin(b.env, { location: LINK, sessions });
  await serverTools(first);
  await standsHeld(first, b, calls, "t1", "k-t1");
  await first.stop();
  const before = callsIn(calls).length;
  const resumes = () =>
    callsIn(calls)
      .slice(before)
      .filter((c) => c.name === "iskron/resume" && c.arguments.session === "t1");
  const twin = await plugin(b.env, { location: REAL, sessions, keepMarker: true });
  let own = null;
  try {
    await delay(600);
    assert.deepEqual(resumes(), [], "the twin up first does not take the link's marker");
    own = await plugin(b.env, { location: LINK, sessions, keepMarker: true });
    await until(() => resumes().length === 1, "t1's place back by its own spelling");
    await delay(300);
    assert.equal(resumes().length, 1, "once");
  } finally {
    await twin.stop();
    await own?.stop();
  }
});

test("two spellings of one folder: a move from one spelling to the other hands the place to the other's instance", async () => {
  const { LINK, REAL } = spellings("spell-move");
  const calls = join(SANDBOX, "spell-move.calls");
  const resume = join(SANDBOX, "spell-move.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { m1: backAnswer("k-m1") } }));
  const b = bridgeEnv("spell-move", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    ISKRON_MOVE_ADOPT_MS: 200,
  });
  const A = await plugin(b.env, inLoc(LINK, "m1"));
  const B = await plugin(b.env, { ...inLoc(REAL), keepMarker: true });
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "m1", "k-m1");
    const oldPid = callsIn(calls)
      .filter((c) => c.name === "iskron_channel")
      .at(-1).pid;
    A.ctx.session.get = async ({ sessionID }) => ({ id: sessionID, location: REAL });
    B.ctx.session.get = A.ctx.session.get;
    const moved = { type: "session.moved", data: { sessionID: "m1", location: REAL } };
    A.emit(moved);
    B.emit(moved);
    await until(() => /перенесена в/.test(A.said()), "the link's instance lets the place go");
    await until(() => !alive(oldPid), "its bridge of m1 to go");
    await until(
      () =>
        callsIn(calls).some(
          (c) => c.name === "iskron/resume" && c.arguments.session === "m1" && c.pid !== oldPid,
        ),
      "the target's instance takes it back",
    );
  } finally {
    await A.stop();
    await B.stop();
  }
});

// The instance of a spelling unloaded with a place (keepalive off or failed) is not
// reloaded until a request comes to that spelling — at night, hours. A live twin of the
// folder wakes it by moving the session into its own folder: seen live, the one call of the
// plugin surface that boots an unloaded spelling without a turn. The woken instance takes
// the marker at setup; the twin never holds the place. The probe plays OpenCode's part:
// on the move it loads the woken instance.
test("a spelling unloaded with a place: its live twin wakes it by a move into its own folder, and the place comes back once, by the woken instance", async () => {
  const { LINK, REAL } = spellings("wake");
  const calls = join(SANDBOX, "wake.calls");
  const resume = join(SANDBOX, "wake.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { w1: backAnswer("k-w1") } }));
  const b = bridgeEnv("wake", { FB_CALLS: calls, FB_RESUME: resume, ISKRON_WAKE_MS: 1500 });
  const sessions = [{ id: "w1", location: LINK }];
  const A = await plugin(b.env, { location: LINK, sessions });
  const twin = await plugin(b.env, { location: REAL, sessions, keepMarker: true });
  let woken = null;
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "w1", "k-w1");
    const before = callsIn(calls).length;
    const resumes = () =>
      callsIn(calls)
        .slice(before)
        .filter((c) => c.name === "iskron/resume" && c.arguments.session === "w1");
    await A.cleanup(); // the link's spelling unloaded
    await until(() => twin.moves.length === 1, "the twin's wake");
    assert.deepEqual(twin.moves[0], {
      sessionID: "w1",
      directory: LINK.directory,
      delivery: "queue",
    });
    assert.deepEqual(resumes(), [], "the twin does not take the place itself");
    woken = await plugin(b.env, { location: LINK, sessions, keepMarker: true });
    await until(() => resumes().length === 1, "the place back by the woken instance");
    await until(() => /поднят заново/.test(twin.said()), "the twin sees the marker taken");
    assert.equal(resumes().length, 1, "once");
    assert.equal(twin.moves.length, 1, "one wake");
    assert.ok(!twin.prompts.some((p) => /отпущено/.test(p.text)), "no word of loss");
  } finally {
    await woken?.stop();
    await twin.stop();
    A.restore();
  }
});

test("a spelling unloaded with a place and the wake fails: the twin says so loudly and tells the session to stand again", async () => {
  const { LINK, REAL } = spellings("wake-fail");
  const calls = join(SANDBOX, "wake-fail.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("wake-fail", { FB_CALLS: calls, ISKRON_WAKE_MS: 1500 });
  const sessions = [{ id: "w2", location: LINK }];
  const A = await plugin(b.env, { location: LINK, sessions });
  const twin = await plugin(b.env, {
    location: REAL,
    sessions,
    keepMarker: true,
    faults: { moveFails: true },
  });
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "w2", "k-w2");
    await A.cleanup();
    await until(() => /не поднят — move refused/.test(twin.said()), "the loud line");
    assert.match(twin.said(), /\[iskron\/error\][^\n]*выгружен с местом \(k-w2\)/);
    // The word rides w2's next tool reply, no turn of the plugin's own (#11359).
    await until(() => twin.told(["w2"]).some((p) => p.sessionID === "w2"), "the word for w2");
    const word = twin.notes.find((p) => p.sessionID === "w2").text;
    assert.match(word, /место k-w2 отпущено[\s\S]*iskron_stand/);
    assert.deepEqual(
      twin.prompts.filter((p) => p.sessionID === "w2"),
      [],
      "the twin's word opens no turn",
    );
  } finally {
    await twin.stop();
    A.restore();
    for (const f of lostMarkers()) rmSync(f, { force: true });
  }
});

// Cold review of #341: the wake is a move, and a move is not free — the twin checks
// first. The spelling up again by itself (a person's request, a reload) or its marker
// already taken — nothing to wake.
test("a spelling unloaded with a place: no wake when the marker is taken or the spelling is up again by itself", async () => {
  const { LINK, REAL } = spellings("wake-skip");
  const calls = join(SANDBOX, "wake-skip.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("wake-skip", { FB_CALLS: calls, ISKRON_WAKE_MS: 10_000 });
  const sessions = [{ id: "w3", location: LINK }];
  const twin = await plugin(b.env, { location: REAL, sessions, keepMarker: true });
  const unloaded = []; // stopped, their stderr capture given back in reverse at the end
  let again = null;
  try {
    for (const up of [false, true]) {
      const A = await plugin(b.env, { location: LINK, sessions });
      unloaded.push(A);
      await serverTools(A);
      await standsHeld(A, b, calls, "w3", `k-w3-${up}`);
      await A.cleanup(); // the pause before the wake is 1 s here
      if (up) again = await plugin(b.env, { location: LINK, sessions, keepMarker: true });
      else for (const f of lostMarkers()) rmSync(f, { force: true }); // taken by another
      await delay(1600);
      assert.deepEqual(twin.moves, [], up ? "the spelling is up again" : "the marker is taken");
    }
  } finally {
    await again?.stop();
    for (const r of unloaded.reverse()) r.restore();
    await twin.stop();
    for (const f of lostMarkers()) rmSync(f, { force: true });
  }
});

// A marker of another LIVE server of the same folder is never taken by this one
// (takeLostMarker, otherLive): it does not count as the woken spelling's marker left
// untaken — or the twin would say «place let go» about a place that came back.
test("the wake's check ignores a marker of another live server of the same folder", async () => {
  const { LINK, REAL } = spellings("wake-other");
  const calls = join(SANDBOX, "wake-other.calls");
  const resume = join(SANDBOX, "wake-other.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { w4: backAnswer("k-w4") } }));
  const b = bridgeEnv("wake-other", { FB_CALLS: calls, FB_RESUME: resume, ISKRON_WAKE_MS: 1500 });
  const sessions = [{ id: "w4", location: LINK }];
  const A = await plugin(b.env, { location: LINK, sessions });
  const twin = await plugin(b.env, { location: REAL, sessions, keepMarker: true });
  const other = spawn("sleep", ["30"], { stdio: "ignore" });
  let woken = null;
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "w4", "k-w4");
    await A.cleanup();
    const mine = lostMarkers().find((f) => basename(f).includes(`.${process.pid}.`));
    const otherTag = basename(mine).split(".")[1];
    await delay(1100); // the other server's start lies before its marker's write
    writeFileSync(
      join(process.env.ISKRON_BRIDGE_AUTH_DIR, `opencode-lost.${otherTag}.${other.pid}.x.json`),
      JSON.stringify({ at: new Date().toISOString(), entries: [{ session: "zz", key: "k-zz" }] }),
    );
    await until(() => twin.moves.length === 1, "the twin's wake");
    woken = await plugin(b.env, { location: LINK, sessions, keepMarker: true });
    await until(() => /поднят заново/.test(twin.said()), "the twin sees its marker taken");
    assert.doesNotMatch(twin.said(), /не поднят/, "no word of a place let go");
  } finally {
    other.kill();
    await woken?.stop();
    await twin.stop();
    A.restore();
    for (const f of lostMarkers()) rmSync(f, { force: true });
  }
});

// #6695: the parent moves its child session alone into another folder (OpenCode
// session_move); the child's calls now reach the instance of the NEW folder, which
// holds no slot of the root — and iskron_stand(satellite_of) was refused «the root holds
// no place» while the parent held it. The root is found in the process registry, and
// the child stands as a satellite of its place, as before the move.
test("a child moved alone into another folder stands as a satellite of the parent's place held by the parent folder's instance", async () => {
  const calls = join(SANDBOX, "kid-moved.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("kid-moved", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const sessions = [
    { id: "p1", location: LOC_A },
    { id: "k1", parentID: "p1", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  try {
    await until(() => A.tools().has("iskron_stand"), "the stand tool", 8000);
    await until(() => B.tools().has("iskron_stand"), "the stand tool in B", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "p1");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "k1");
    const stand = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1);
    assert.equal(stand.arguments.satellite_of, ROOT_PLACE.name, "a satellite of the root's place");
    assert.notEqual(stand.pid, rootPid, "by a bridge of its own");
    const resumes = callsIn(calls).filter(
      (c) => c.name === "iskron/resume" && c.arguments.session === "p1" && c.pid !== rootPid,
    );
    assert.deepEqual(resumes, [], "the child's instance does not take the parent's place back");
  } finally {
    await B.stop();
    await A.stop();
  }
});

test("a child moved alone into another folder whose parent's place is held by no instance of this process: an honest refusal", async () => {
  const calls = join(SANDBOX, "kid-far.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("kid-far", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const sessions = [
    { id: "p2", location: LOC_A },
    { id: "k2", parentID: "p2", location: LOC_B },
  ];
  const B = await plugin(b.env, { location: LOC_B, sessions });
  try {
    await until(() => B.tools().has("iskron_stand"), "the stand tool", 8000);
    await assert.rejects(
      B.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "k2"),
      /перенесена в другой каталог[\s\S]*родитель в другом процессе/,
    );
    assert.ok(
      !callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "p2"),
      "no return of the parent's place from the child's folder",
    );
  } finally {
    await B.stop();
  }
});

// Re-review of #341: «foreign» is decided on every call, not kept in the root's slot of
// the child's folder. The parent standing later is heard at once (no stale refusal), and
// a dead bridge of that slot is replaced without taking the parent's place back — the
// child's instance never returns the root's place.
test("a moved child's foreign root is decided per call: the parent standing later is seen, and a dead bridge of the root's slot never takes the parent's place back", async () => {
  const calls = join(SANDBOX, "kid-percall.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("kid-percall", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "p3", location: LOC_A },
    { id: "k3", parentID: "p3", location: LOC_B },
  ];
  const parentResumes = () =>
    callsIn(calls).filter((c) => c.name === "iskron/resume" && c.arguments.session === "p3");
  const B = await plugin(b.env, { location: LOC_B, sessions });
  let A = null;
  try {
    await until(() => B.tools().has("iskron_look"), "the tools", 8000);
    await B.call("iskron_look", { realm: "nks-dev", node_id: "1" }, "k3");
    const readPid = callsIn(calls).find((c) => c.name === "iskron_look").pid;
    process.kill(readPid, "SIGKILL");
    await until(() => !alive(readPid), "the root slot's bridge in B to die");
    await B.call("iskron_look", { realm: "nks-dev", node_id: "1" }, "k3");
    await assert.rejects(B.call("iskron_stand", { realm: "nks-dev" }, "k3"), /перенесена/);
    await delay(300);
    assert.deepEqual(parentResumes(), [], "B never asks the parent's place back");
    A = await plugin(b.env, { location: LOC_A, sessions, keepMarker: true });
    await until(() => A.tools().has("iskron_stand"), "the stand tool in A", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "p3");
    const rootPid = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "k3");
    const stand = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1);
    assert.equal(stand.arguments.satellite_of, ROOT_PLACE.name, "the parent's place is seen now");
  } finally {
    await A?.stop();
    await B.stop();
  }
});

// Re-review of #341: the case of #6695 itself — the child STOOD as a satellite in A,
// then was moved alone into B. A kept its satellite and B raised a second one on the same
// root's place: an orphan on the board, or the first one evicted with a false «КОНЧЕН»
// to the parent. The move hands the satellite over as a reload does: A pauses it, writes
// the marker with B's tag and lets it go; B takes the place back by key, the same satellite.
test("a satellite child moved alone into another folder: its satellite is handed over — one bridge, the place not taken off, no «КОНЧЕН», its writes go by it", async () => {
  const calls = join(SANDBOX, "kid-hand.calls");
  const resume = join(SANDBOX, "kid-hand.resume");
  writeFileSync(calls, "");
  const answer = { resumed: true, holding: true, key: "k-sub", word: "место возвращено" };
  writeFileSync(resume, JSON.stringify({ bySession: { k4: answer } }));
  const b = bridgeEnv("kid-hand", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS, FB_RESUME: resume });
  const sessions = [
    { id: "p4", location: LOC_A },
    { id: "k4", parentID: "p4", location: LOC_A },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  try {
    await until(() => A.tools().has("iskron_case"), "the tools", 8000);
    await until(() => B.tools().has("iskron_case"), "the tools in B", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "p4");
    const rootPid = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await A.call("iskron_stand", { realm: "nks-dev" }, "k4");
    const childPid = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1).pid;
    const sub = { ...ROOT_PLACE, name: SUB };
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: sub }));
    await until(() => /мост держит место k-sub/.test(A.said()), "the child's held word");
    await A.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, "k4");
    // The parent moves k4 alone into B's folder.
    const movedGet = async ({ sessionID }) =>
      sessionID === "k4"
        ? { id: "k4", parentID: "p4", location: LOC_B }
        : { id: sessionID, location: LOC_A };
    A.ctx.session.get = movedGet;
    B.ctx.session.get = movedGet;
    const moved = { type: "session.moved", data: { sessionID: "k4", location: LOC_B } };
    A.emit(moved);
    B.emit(moved);
    const back = () =>
      callsIn(calls).find(
        (c) => c.name === "iskron/resume" && c.arguments.session === "k4" && c.pid !== childPid,
      );
    await until(back, "B takes the child's place back", 8000);
    const newPid = back().pid;
    assert.deepEqual(back().arguments, { key: "k-sub", session: "k4" }, "by its key");
    await until(() => !alive(childPid), "A's satellite to go");
    const suspends = callsIn(calls).filter((c) => c.name === "iskron/suspend");
    assert.deepEqual(
      suspends.map((c) => c.pid),
      [childPid],
      "A paused it, not ended it",
    );
    const start = readFileSync(b.log, "utf8")
      .trim()
      .split("\n")
      .find((l) => Number(l.split(/\s+/)[1]) === newPid);
    assert.match(start, /--satellite/, "the same satellite of the root's place");
    // A child's call in B right away goes by the handed satellite, not a second one.
    await B.call("iskron_stand", { realm: "nks-dev", status: "в новой папке" }, "k4");
    await B.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "k4");
    assert.equal(saidBy(callsIn(calls)), newPid, "its write goes by the handed satellite");
    const sats = readFileSync(b.log, "utf8")
      .trim()
      .split("\n")
      .filter((l) => /--satellite/.test(l));
    assert.equal(sats.length, 2, "A's satellite and its handover — no third bridge");
    assert.ok(
      !callsIn(calls).some(
        (c) => c.name === "iskron_channel" && ["revoke", "leave"].includes(c.arguments?.action),
      ),
      "the place is not taken off",
    );
    await delay(300);
    assert.deepEqual([...ends(A), ...ends(B)], [], "no «КОНЧЕН» to the parent");
  } finally {
    await B.stop();
    await A.stop();
  }
});

// The instance of the new folder is often made by the move itself and loads AFTER
// session.moved (seen live: POST /api/session/{id}/move on serve) — it never sees
// the event. The old instance leaves a marker tagged with the NEW location; the new
// instance takes it at setup and takes the place back at once, without a call.
test("a session moved into a folder whose instance loads after the event: the place comes back at once from the old instance's marker", async () => {
  const calls = join(SANDBOX, "move-late.calls");
  const resume = join(SANDBOX, "move-late.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { s1: backAnswer("k-s1") } }));
  const b = bridgeEnv("move-late", { FB_CALLS: calls, FB_RESUME: resume });
  const A = await plugin(b.env, inLoc(LOC_A, "s1"));
  let B = null;
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "s1", "k-s1");
    A.ctx.session.get = async ({ sessionID }) => ({ id: sessionID, location: LOC_B });
    A.emit({ type: "session.moved", data: { sessionID: "s1", location: LOC_B } });
    await until(() => lostMarkers().length === 1, "the marker for the new folder");
    writeFileSync(calls, "");
    B = await plugin(b.env, { ...inLoc(LOC_B, "s1"), keepMarker: true });
    await until(
      () => callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "s1"),
      "the return without a call",
      3000,
    );
    assert.ok(!callsIn(calls).some((c) => !c.name.startsWith("iskron/")), "no tool call needed");
    await delay(300);
    assert.deepEqual(takenBack(B), [], "the settled return does not wake s1");
    assert.ok(!B.prompts.some((p) => LOST_WORD.test(p.text)), "a move is no lost hearing");
  } finally {
    await A.stop();
    await B?.stop();
  }
});

// A live instance of the new folder takes the move's marker a moment after the event
// (moves.ts). Stopped within that moment, it takes nothing: the next marker of its
// folder belongs to the instance that comes after it, not to a stopped keeper.
test("an instance stopped right after a move into its folder takes no later marker of that folder", async () => {
  const calls = join(SANDBOX, "move-stopped.calls");
  const resume = join(SANDBOX, "move-stopped.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { s1: backAnswer("k-s1") } }));
  const b = bridgeEnv("move-stopped", { FB_CALLS: calls, FB_RESUME: resume });
  const A = await plugin(b.env, inLoc(LOC_A, "s1"));
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "s1", "k-s1");
    A.ctx.session.get = async ({ sessionID }) => ({ id: sessionID, location: LOC_B });
    const ADOPT_MS = 3000;
    const C = await plugin({ ...b.env, ISKRON_MOVE_ADOPT_MS: ADOPT_MS }, inLoc(LOC_B, "s9"));
    C.emit({ type: "session.moved", data: { sessionID: "s9", location: LOC_B } });
    const moment = Date.now() + ADOPT_MS;
    await delay(0);
    await C.stop();
    A.emit({ type: "session.moved", data: { sessionID: "s1", location: LOC_B } });
    await until(() => lostMarkers().length === 1, "the marker for the new folder");
    assert.ok(Date.now() < moment, "the marker lay before the stopped instance's moment");
    await delay(moment + 300 - Date.now());
    assert.equal(lostMarkers().length, 1, "the marker waits for the next instance of B");
  } finally {
    await A.stop();
  }
});

// Without the event at the old instance, a take from the new folder evicts the old
// bridge — that is the session's own bridge taking its place: no «taken away» word.
test("an eviction of a session that moved to another folder is not said into it as «taken away»", async () => {
  const calls = join(SANDBOX, "move-evict.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("move-evict", { FB_CALLS: calls });
  const A = await plugin(b.env, inLoc(LOC_A, "s1"));
  try {
    await serverTools(A);
    await standsHeld(A, b, calls, "s1", "k-s1");
    const pid = callsIn(calls)
      .filter((c) => c.name === "iskron_channel")
      .at(-1).pid;
    A.ctx.session.get = async ({ sessionID }) => ({ id: sessionID, location: LOC_B });
    const before = A.prompts.length;
    appendFileSync(`${b.events}.${pid}`, event("evicted", { code: 4000, text: "отняли" }));
    await until(() => /занято из её новой папки/.test(A.said()), "the log line");
    await delay(200);
    assert.deepEqual(A.prompts.slice(before), [], "no «taken away» word into the moved session");
  } finally {
    await A.stop();
  }
});

// A parent moved to another folder: OpenCode leaves its children where they were
// (seen live). A satellite child's errand outlives the move (#8991; #6550 rules 3-4):
// its bridge, seat and lead stay with the old folder's instance, its writes go by its
// own bridge, the parent gets no «moved» word; no root bridge is raised there for the
// moved parent (#6626). The parent's revoke from the new folder goes to the platform.
test("a parent moved with a satellite child: the child keeps its bridge, seat and errand in the old folder, and the parent's revoke from the new one is sent", async () => {
  const calls = join(SANDBOX, "move-kids.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("move-kids", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const kids = (loc) => ({
    location: loc,
    sessions: [
      { id: "root", location: loc },
      { id: "child", parentID: "root", location: loc },
    ],
  });
  const A = await plugin(b.env, kids(LOC_A));
  let B = null;
  try {
    await until(() => A.tools().has("iskron_case"), "the tools", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    await rootHolds(A, b);
    await A.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = callsIn(calls)
      .filter((c) => c.name === "iskron_stand")
      .at(-1).pid;
    const sub = { ...ROOT_PLACE, name: SUB };
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: sub }));
    await until(() => /мост держит место k-sub/.test(A.said()), "the child's held word");
    // Only the root moves; the child stays in the old folder.
    const where = { root: LOC_B, child: LOC_A };
    const get = async ({ sessionID }) => ({
      id: sessionID,
      location: where[sessionID],
      ...(sessionID === "child" ? { parentID: "root" } : {}),
    });
    A.ctx.session.get = get;
    A.emit({ type: "session.moved", data: { sessionID: "root", location: LOC_B } });
    await until(() => lostMarkers().length === 1, "the marker for the new folder");
    const marked = readFileSync(lostMarkers()[0], "utf8");
    assert.match(marked, /"session":\s*"root"/);
    assert.doesNotMatch(marked, /"session":\s*"child"/, "the child does not travel by the marker");
    await delay(300);
    assert.ok(alive(childPid), "the child's bridge lives on in its folder");
    assert.deepEqual(
      A.synthetics.filter((s) => s.sessionID === "root").map((s) => s.text),
      [],
      "no word of an end to the parent",
    );
    const pids = pidsOf(b.log).length;
    const before = callsIn(calls).length;
    await A.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child");
    await A.call("iskron_look", {}, "child");
    const went = callsIn(calls).slice(before);
    assert.deepEqual(
      went.map((c) => [c.name, c.pid]),
      [
        ["iskron_case", childPid],
        ["iskron_look", childPid],
      ],
      "the child's calls go by its own bridge",
    );
    assert.equal(pidsOf(b.log).length, pids, "no bridge raised here for the moved parent");
    B = await plugin(b.env, { ...kids(LOC_B), keepMarker: true });
    B.ctx.session.get = get;
    await until(() => B.tools().has("iskron_case"), "B's tools", 8000);
    const sent = callsIn(calls).length;
    await B.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    assert.ok(
      callsIn(calls)
        .slice(sent)
        .some((c) => c.name === "iskron_channel" && c.arguments.action === "revoke"),
      "the revoke went to the platform",
    );
  } finally {
    await A.stop();
    await B?.stop();
  }
});

// The move without the event at the old instance: its reload must not take back the
// place of a session that now lives in another folder — that is #6626 again.
test("a reload after a session moved away: the old folder's instance does not take its place back", async () => {
  const calls = join(SANDBOX, "moved-away.calls");
  const resume = join(SANDBOX, "moved-away.resume");
  writeFileSync(calls, "");
  writeFileSync(resume, JSON.stringify({ bySession: { s1: backAnswer("k-s1") } }));
  const b = bridgeEnv("moved-away", { FB_CALLS: calls, FB_RESUME: resume });
  const first = await plugin(b.env, inLoc(LOC_A, "s1"));
  await serverTools(first);
  await standsHeld(first, b, calls, "s1", "k-s1");
  await first.stop();
  writeFileSync(calls, "");
  const second = await plugin(b.env, {
    location: LOC_A,
    sessions: [{ id: "s1", location: LOC_B }],
    keepMarker: true,
  });
  try {
    await serverTools(second);
    await delay(500);
    assert.ok(
      !callsIn(calls).some((c) => c.name === "iskron/resume" && c.arguments.session === "s1"),
      "no resume of the moved session by the old folder's instance",
    );
    assert.ok(!second.prompts.some((p) => p.sessionID === "s1"), "no word into it from here");
  } finally {
    await second.stop();
  }
});

// The keeper's check must not count as activity: a slot whose bridge no longer
// holds anything is reaped for idleness like any other, and leaves the watch.
test("the watch does not refresh idleness: a slot whose bridge holds nothing is reaped and leaves the watch", async () => {
  const resume = join(SANDBOX, "unheld.answer");
  writeFileSync(resume, JSON.stringify({ holding: false, resumed: false, word: "места нет" }));
  const b = bridgeEnv("unheld", {
    FB_RESUME: resume,
    ISKRON_BRIDGE_WATCH_MS: 150,
    ISKRON_BRIDGE_IDLE_MS: 600,
    ISKRON_BRIDGE_REAP_MS: 100,
  });
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-unheld");
    const pid = pidOf(b.log);
    appendFileSync(
      `${b.events}.${pid}`,
      event("released", { key: "proba--931--nks-dev", text: "снято" }),
    );
    await until(() => !alive(pid), "the unheld bridge to be reaped despite the watch", 4000);
    await delay(500);
    assert.equal(
      pidsOf(b.log).length,
      1,
      "the watch has let the session go — no bridge is raised for it",
    );
  } finally {
    await rec.stop();
  }
});

// The plugin's stop must give the bridge time to clear the busy line: the
// bridge publishes an empty status with a 3 s ceiling, and a hard kill at 2 s
// left a busy line on the board over an empty place (r5 #5140).
test("stopping the plugin lets the real bridge clear the busy line before the hard kill", async () => {
  const fake = await startFakeNks({ pat: "nks_pat_plugin" });
  const rec = await plugin({
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_plugin",
    ISKRON_BRIDGE_NO_BROWSER: "1",
  });
  let stopped = false;
  try {
    await until(() => rec.tools().has("iskron_stand"), "the bridge's own tool", 15000);
    const out = await rec.call(
      "iskron_stand",
      { realm: "nks-dev", karta: 931, name: "proba", status: "работаю" },
      "s-real",
    );
    assert.match(out.content, /занятость @\S+: работаю/, out.content);
    assert.equal(fake.state.status, "работаю");
    // Against the real bridge the status names a real version on both sides;
    // the fake bridge carries no VERSION and only proves the shape (v?+hash).
    assert.match(
      (await rec.call("iskron_bridge", {}, "s-real")).content,
      /сборка: мост v\d+\.\d+\.\d+\+[0-9a-f]{8}, плагин v\d+\.\d+\.\d+/,
      "both builds carry a real version when the bridge is the real one",
    );
    await fake.control({ statusDelayMs: 2500 }); // slower than the old 2 s kill, faster than the bridge's 3 s ceiling
    stopped = true;
    await rec.stop();
    await until(
      () => fake.state.status === "",
      "the busy line to be cleared by the leaving bridge",
      8000,
    );
  } finally {
    if (!stopped) await rec.stop();
    await fake.stop();
  }
});

// mcp 0.111.0 (#6819): the server says list_changed in the SSE of the next
// answer — here to the real bridge's own calls under iskron_stand. The bridge
// passes it on, and the plugin re-reads and reloads the tools.
test("list_changed in the SSE of the real bridge's answers reloads the plugin's tools", async () => {
  const fake = await startFakeNks({ pat: "nks_pat_plugin" });
  const rec = await plugin({
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_plugin",
    ISKRON_BRIDGE_NO_BROWSER: "1",
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the bridge's own tool", 15000);
    assert.ok(!rec.tools().has("iskron_batch"));
    await fake.control({ richTools: true, list_changed: true });
    const out = await rec.call(
      "iskron_stand",
      { realm: "nks-dev", karta: 931, name: "proba" },
      "s-lc-real",
    );
    assert.match(out.content, /стояние/, out.content);
    await until(() => rec.tools().has("iskron_batch"), "the new list after list_changed", 8000);
  } finally {
    await rec.stop();
    await fake.stop();
  }
});

// ── commands ─────────────────────────────────────────────────────────────────

test("every skill of the delivery's set with `slash: true` becomes a «/» command that loads the skill and hands over the human's words", async () => {
  const dir = mkdtempSync(join(SANDBOX, "skills-"));
  // Another delivery's set in its own root (#6815 item 5): its bridge skill carries its own bridge.
  const other = mkdtempSync(join(SANDBOX, "other-skills-"));
  const skill = (id, head, root = dir) => {
    mkdirSync(join(root, id));
    const path = join(root, id, "SKILL.md");
    writeFileSync(path, `---\n${head}\n---\n# ${id}\n`);
    return { id, name: id, description: `Дверь ${id}. Вторая фраза.`, path, content: "" };
  };
  const carrier = (root, file) => {
    const s = skill("establish-mcp", 'name: establish-mcp\ndescription: "мост"', root);
    mkdirSync(join(root, "establish-mcp", "scripts"));
    writeFileSync(join(root, "establish-mcp", "scripts", file), "");
    return s;
  };
  const skills = [
    carrier(dir, "iskron.mjs"),
    skill("iskron", 'name: iskron\nslash: true\ndescription: "Дверь"'),
    skill("plain", 'name: plain\ndescription: "Без слеша"'),
    carrier(other, "other.mjs"),
    skill("alien", 'name: alien\nslash: true\ndescription: "Чужая дверь"', other),
    {
      id: "opencode",
      name: "opencode",
      description: "builtin",
      path: "/builtin/opencode.md",
      content: "",
    },
  ];
  const rec = await plugin({ ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") }, { skills });
  try {
    assert.deepEqual(
      [...rec.commands().keys()],
      ["iskron"],
      "another delivery's skill is no command",
    );
    const cmd = rec.commands().get("iskron");
    assert.equal(cmd.description, "Дверь iskron.");
    await cmd.execute({
      sessionID: "s-h",
      prompt: { text: "  что висит?  ", files: [] },
      delivery: "steer",
    });
    assert.equal(rec.prompts.length, 1);
    assert.equal(rec.prompts[0].sessionID, "s-h");
    assert.equal(rec.prompts[0].delivery, "steer");
    assert.deepEqual(rec.prompts[0].files, [], "the prompt's attachments travel along");
    assert.equal(rec.prompts[0].text, "  что висит?  ", "command arguments remain human input");
    assert.equal(await rec.context("s-h"), "", "a queued command does not affect an earlier turn");
    assert.equal(await rec.promptRaw("s-h", rec.prompts[0].text), "  что висит?  ");
    const ordinary = rec.messages("s-h");
    assert.equal(
      await rec.context("s-h"),
      "",
      "identical ordinary input cannot take the command header",
    );
    assert.equal(
      await rec.promptRaw("s-h", rec.prompts[0].text, { metadata: rec.prompts[0].metadata }),
      "  что висит?  ",
    );
    assert.equal(
      await rec.context("s-h", "context", ordinary),
      "",
      "an earlier request cannot take a later admission's word",
    );
    assert.equal(await rec.context("s-h", "compaction"), "");
    assert.equal(
      await rec.context("other-command-session"),
      "",
      "command header stays in its session",
    );
    const commandSystem = await rec.context("s-h");
    assert.match(commandSystem, /[Зз]агрузи.*`iskron` инструментом `?skill`?/);
    assert.match(commandSystem, /человека/);
    assert.equal(await rec.context("s-h"), "", "command header is one shot");
    const prompt = rec.ctx.session.prompt;
    rec.ctx.session.prompt = async ({ sessionID, text, metadata }) => {
      for (const cb of rec.hooks.prompt ?? [])
        await cb({
          sessionID,
          messageID: "refused-message",
          prompt: { text },
          metadata,
          delivery: "queue",
        });
      throw new Error("command admission refused");
    };
    await assert.rejects(
      cmd.execute({ sessionID: "s-h", prompt: { text: "refused" }, delivery: "queue" }),
      /command admission refused/,
    );
    rec.ctx.session.prompt = prompt;
    assert.equal(await rec.promptRaw("s-h", "refused"), "refused");
    assert.equal(await rec.context("s-h"), "", "a refused command leaves no stale header");
    for (const admittedBeforeMove of [false, true]) {
      const sessionID = `command-move-${admittedBeforeMove}`;
      await cmd.execute({ sessionID, prompt: { text: "same input" }, delivery: "queue" });
      const queued = rec.prompts.at(-1);
      if (admittedBeforeMove)
        await rec.promptRaw(sessionID, queued.text, { metadata: queued.metadata });
      rec.emit({
        type: "session.moved",
        data: { sessionID, location: { directory: join(SANDBOX, "command-moved") } },
      });
      await delay(30);
      if (!admittedBeforeMove)
        await rec.promptRaw(sessionID, queued.text, { metadata: queued.metadata });
      assert.equal(
        await rec.context(sessionID),
        "",
        `move clears the command header, admitted before move: ${admittedBeforeMove}`,
      );
    }
    // A skill installed later shows up after skill.updated.
    skills.push(skill("design", 'name: design\nslash: true\ndescription: "Проектирование"'));
    rec.emit({ type: "skill.updated", data: {} });
    await until(() => rec.commands().has("design"), "the new command");
  } finally {
    await rec.stop();
  }
});

// ── reading the delivery's skill files (graph nks-dev: #6847) ────────────────

test("a delivery skill's files outside the working copy are read without an ask — reading only, only inside that skill", async () => {
  // As installed by `npx skills add --global`: the set in .agents/skills, a harness
  // directory of symlinks to it; OpenCode lists the skills by their canonical paths
  // and names the ask by the path as the tool got it.
  const home = mkdtempSync(join(SANDBOX, "skill-reads-"));
  const set = join(home, ".agents", "skills");
  const skill = (id, head, root = set) => {
    mkdirSync(join(root, id, "references"), { recursive: true });
    const path = join(root, id, "SKILL.md");
    writeFileSync(path, `---\n${head}\n---\n# ${id}\n`);
    writeFileSync(join(root, id, "references", "phrasebook.md"), "# phrasebook\n");
    return { id, name: id, description: id, path: realpathSync(path), content: "" };
  };
  /** The skill that carries the delivery's bridge; bridge=false — the skill without it. */
  const carrier = (root, bridge = true) => {
    const s = skill("establish-mcp", 'name: establish-mcp\nslash: true\ndescription: "x"', root);
    mkdirSync(join(root, "establish-mcp", "scripts"));
    if (bridge) writeFileSync(join(root, "establish-mcp", "scripts", "iskron.mjs"), "");
    return s;
  };
  // A flat root is shared by every set installed into it; the lock beside it names the sources.
  mkdirSync(set, { recursive: true });
  writeFileSync(
    join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      skills: {
        "establish-mcp": { source: "iskron-ai/skills" },
        iskron: { source: "iskron-ai/skills" },
        design: { source: "iskron-ai/skills" },
        foreign: { source: "someone/else" },
      },
    }),
  );
  // Another root: a foreign set whose own establish-mcp carries no bridge.
  const elsewhere = join(home, "elsewhere", "skills");
  // A root with no lock (a hand-filled directory): nothing proves what set a skill is of.
  const plugged = join(home, "plugged", "skills");
  // A root whose lock is there but does not parse: a refusal, not a lockless root.
  const broken = join(home, "broken", "skills");
  mkdirSync(broken, { recursive: true });
  writeFileSync(join(home, "broken", ".skill-lock.json"), '{"version":3,"skills":{');
  // A root whose lock does not name the bridge's source: the bridge was laid there by hand.
  const partial = join(home, "partial", "skills");
  mkdirSync(partial, { recursive: true });
  writeFileSync(
    join(home, "partial", ".skill-lock.json"),
    JSON.stringify({ skills: { stray: { source: "someone/else" } } }),
  );
  const skills = [
    carrier(set),
    skill("iskron", 'name: iskron\nslash: true\ndescription: "door"'),
    skill("design", 'name: design\nslash: true\ndescription: "a delivery skill with a link out"'),
    skill("foreign", 'name: foreign\nslash: true\ndescription: "of another source"'),
    carrier(elsewhere, false),
    skill("alien", 'name: alien\nslash: true\ndescription: "of another root"', elsewhere),
    carrier(plugged),
    skill("kin", 'name: kin\nslash: true\ndescription: "of a lockless set"', plugged),
    carrier(partial),
    skill("stray", 'name: stray\nslash: true\ndescription: "of a lock without"', partial),
    carrier(broken),
    skill("torn", 'name: torn\nslash: true\ndescription: "of a broken lock"', broken),
    {
      id: "opencode",
      name: "opencode",
      description: "builtin",
      path: "/builtin/opencode.md",
      content: "",
    },
  ];
  // A SKILL.md with `slash: true` at a repository's root: the root is not the skill's directory.
  const repo = join(home, "repo");
  mkdirSync(repo);
  writeFileSync(join(repo, "SKILL.md"), '---\nname: wide\nslash: true\ndescription: "x"\n---\n');
  writeFileSync(join(repo, "notes.md"), "x");
  skills.push({
    id: "wide",
    name: "wide",
    description: "x",
    path: join(repo, "SKILL.md"),
    content: "",
  });
  mkdirSync(join(home, ".claude", "skills"), { recursive: true });
  symlinkSync(join(set, "iskron"), join(home, ".claude", "skills", "iskron"));
  const outside = join(home, "secrets");
  mkdirSync(outside);
  writeFileSync(join(outside, "key"), "x");
  const linked = join(set, "design", "references");
  symlinkSync(join(outside, "key"), join(linked, "leak.md"));
  symlinkSync(outside, join(linked, "out"));
  symlinkSync(join(outside, "gone"), join(linked, "dangling.md"));

  const refs = join(set, "iskron", "references");
  // The session's directory — a relative path of a tool is resolved from it.
  const work = join(home, "work");
  mkdirSync(work);
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") },
    { skills, location: { directory: work } },
  );
  try {
    const ext = "external_directory";
    const read = (path) => rec.ask("read", { path }, ext, [`${dirname(path)}/*`]);
    // OpenCode resolves "~/…" and a relative path itself and names the ask by the result.
    const named = (path, abs) => rec.ask("read", { path }, ext, [`${dirname(abs)}/*`]);
    const viaHome = `~/${basename(home)}/.agents/skills/iskron/references/phrasebook.md`;
    assert.equal(
      await named(viaHome, join(refs, "phrasebook.md")),
      "allow",
      "a path through ~ is read",
    );
    assert.equal(
      await named("../.agents/skills/iskron/references/phrasebook.md", join(refs, "phrasebook.md")),
      "allow",
      "and a path relative to the session's directory",
    );
    assert.equal(
      await named("../secrets/key", join(outside, "key")),
      "ask",
      "a relative path out of the skills keeps its ask",
    );
    assert.equal(
      await read(join(refs, "phrasebook.md")),
      "allow",
      "a reference of a delivery skill is read",
    );
    assert.equal(await read(join(set, "iskron", "SKILL.md")), "allow", "and its own SKILL.md");
    assert.equal(
      await read(join(home, ".claude", "skills", "iskron", "references", "phrasebook.md")),
      "allow",
      "and the same file through the harness's symlink",
    );
    assert.equal(
      await rec.ask("glob", { pattern: "*.md", path: refs }, ext, [`${refs}/*`]),
      "allow",
      "a glob inside the skill",
    );
    assert.equal(
      await rec.ask("grep", { pattern: "phrase", path: refs }, ext, [`${refs}/*`]),
      "allow",
      "a grep inside the skill",
    );

    assert.equal(
      await rec.ask("write", { path: join(refs, "x.md"), content: "x" }, ext, [`${refs}/*`]),
      "ask",
      "a write into the skill keeps its ask",
    );
    assert.equal(
      await rec.ask("bash", { command: `cat ${refs}/phrasebook.md` }, ext, [`${refs}/*`]),
      "ask",
      "so does the shell",
    );
    assert.equal(
      await read(join(outside, "key")),
      "ask",
      "a path outside the skills keeps its ask",
    );
    assert.equal(
      await read(join(linked, "leak.md")),
      "ask",
      "and so does a symlink out of a skill",
    );
    assert.equal(
      await read(join(linked, "out", "key")),
      "ask",
      "and a path through a directory symlink out of it",
    );
    assert.equal(
      await read(join(linked, "phrasebook.md")),
      "allow",
      "the rest of that skill is read",
    );
    // A path not there is judged by its nearest existing part: the read then answers
    // «not found», not a refused ask.
    assert.equal(await read(join(refs, "missing.md")), "allow", "a missing file inside a skill");
    const methods = join(set, "iskron", "methods");
    assert.equal(
      await rec.ask("glob", { pattern: "*.md", path: methods }, ext, [`${methods}/*`]),
      "allow",
      "a glob in a missing directory inside a skill",
    );
    assert.equal(
      await read(join(linked, "out", "missing")),
      "ask",
      "a missing file behind a symlink out keeps its ask",
    );
    assert.equal(
      await read(join(linked, "dangling.md")),
      "ask",
      "so does a dangling symlink — it is there, its target is not",
    );
    assert.equal(
      await read(`${refs}/nope/../phrasebook.md`),
      "ask",
      "a missing part that climbs keeps its ask",
    );
    assert.equal(
      await read(`${linked}/out/../phrasebook.md`),
      "ask",
      "so does a climb after a symlink out — the file system climbs from its target",
    );
    assert.equal(
      await read(join(home, "nowhere", "missing.md")),
      "ask",
      "a missing path outside the skills keeps its ask",
    );
    assert.equal(
      await read(join(set, "foreign", "references", "phrasebook.md")),
      "ask",
      "a skill of another source in the shared root keeps its ask, `slash: true` or not",
    );
    assert.equal(
      await read(join(elsewhere, "alien", "references", "phrasebook.md")),
      "ask",
      "so does a `slash: true` skill of a root without the delivery's bridge",
    );
    assert.equal(
      await rec.ask("glob", { pattern: "**/*", path: linked }, ext, [`${linked}/*`]),
      "ask",
      "a glob in a skill with a symlink out keeps its ask — it would follow the link",
    );
    assert.equal(
      await rec.ask("grep", { pattern: "x", path: join(set, "design") }, ext, [
        `${join(set, "design")}/*`,
      ]),
      "ask",
      "and so does a grep",
    );
    assert.equal(
      await read(join(plugged, "kin", "references", "phrasebook.md")),
      "ask",
      "a lockless root opens no other skill, though it carries the bridge — no source is proven",
    );
    // A hand install (no lock): the bridge skill is told by the bridge it carries.
    assert.equal(
      await read(join(plugged, "establish-mcp", "references", "phrasebook.md")),
      "allow",
      "a lockless root opens its bridge skill — the one that carries the bridge",
    );
    assert.equal(
      await read(join(broken, "torn", "references", "phrasebook.md")),
      "ask",
      "a lock that does not parse opens nothing",
    );
    assert.equal(
      await read(join(broken, "establish-mcp", "SKILL.md")),
      "ask",
      "not even the bridge skill beside it",
    );
    assert.equal(
      await read(join(set, "establish-mcp", "scripts", "iskron.mjs")),
      "allow",
      "and so is the bridge skill itself",
    );
    assert.equal(
      await read(join(partial, "stray", "references", "phrasebook.md")),
      "ask",
      "a root whose lock does not name the bridge's source opens nothing",
    );
    // One call id for two calls (two sessions of one instance): the ask cannot tell them apart.
    const before = (sessionID, tool, input) =>
      Promise.all(
        (rec.hooks["tool.execute.before"] ?? []).map((cb) =>
          cb({ tool, sessionID, agent: "build", messageID: "m", id: "twice", input }),
        ),
      );
    await before("b", "write", { filePath: join(refs, "x.md"), content: "x" });
    await before("a", "read", { filePath: join(refs, "phrasebook.md") });
    const twice = {
      sessionID: "b",
      action: ext,
      resources: [`${refs}/*`],
      effect: "ask",
      source: { type: "tool", messageID: "m", id: "twice" },
    };
    for (const cb of rec.hooks["permission.evaluate"] ?? []) await cb(twice);
    assert.equal(twice.effect, "ask", "a call id met twice opens nothing");
    // A call id this instance met once, asked for by another session (whose tool hooks fired
    // in another instance): the call is not that session's.
    const once = (sessionID, tool, input) =>
      Promise.all(
        (rec.hooks["tool.execute.before"] ?? []).map((cb) =>
          cb({ tool, sessionID, agent: "build", messageID: "m", id: "once", input }),
        ),
      );
    await once("a", "read", { filePath: join(refs, "phrasebook.md") });
    const stranger = {
      sessionID: "b",
      action: ext,
      resources: [`${refs}/*`],
      effect: "ask",
      source: { type: "tool", messageID: "m", id: "once" },
    };
    for (const cb of rec.hooks["permission.evaluate"] ?? []) await cb(stranger);
    assert.equal(stranger.effect, "ask", "an ask of another session than the call's opens nothing");
    const own = { ...stranger, sessionID: "a", effect: "ask" };
    for (const cb of rec.hooks["permission.evaluate"] ?? []) await cb(own);
    assert.equal(own.effect, "allow", "the same ask of the call's own session is lifted");
    assert.equal(
      await rec.ask("read", { path: join(set, "phrasebook.md") }, ext, [`${set}/*`]),
      "ask",
      "the set's directory itself is wider than a skill",
    );
    assert.equal(
      await rec.ask("glob", { pattern: "../../*", path: refs }, ext, [`${refs}/*`]),
      "ask",
      "a glob climbing out of the skill keeps its ask",
    );
    assert.equal(
      await rec.ask("glob", { pattern: "{..,x}/*", path: refs }, ext, [`${refs}/*`]),
      "ask",
      "so does a climb spelled in braces",
    );
    assert.equal(
      await rec.ask("grep", { pattern: "x", path: refs, include: "../../*" }, ext, [`${refs}/*`]),
      "ask",
      "and a grep whose include climbs out",
    );
    assert.equal(
      await read(join(repo, "notes.md")),
      "ask",
      "a SKILL.md with `slash: true` in a wider directory opens nothing",
    );
    assert.equal(
      await rec.ask("read", { path: join(refs, "phrasebook.md") }, ext, [`${refs}/*`], "deny"),
      "deny",
      "an explicit deny stays a deny",
    );
    assert.equal(
      await rec.ask("read", { path: join(refs, "phrasebook.md") }, "read", [
        join(refs, "phrasebook.md"),
      ]),
      "ask",
      "only the external_directory check is touched",
    );
    // The skill list fails at the ask: the hook throws nothing, the ask stays.
    rec.ctx.skill.list = async () => {
      throw new Error("list down");
    };
    assert.equal(
      await rec.ask("read", { path: join(refs, "phrasebook.md") }, ext, [`${refs}/*`]),
      "ask",
      "a skill list that fails keeps the ask, and the hook does not throw",
    );
  } finally {
    await rec.stop();
  }
});

// Where npx skills 1.7.1 keeps its lock (getSkillLockPath, getLocalLockPath): the global
// root ~/.agents/skills — in $XDG_STATE_HOME/skills/.skill-lock.json when that is set,
// else beside the root; a project's <dir>/.agents/skills — in <dir>/skills-lock.json.
test("a delivery skill is told by the lock where the earlier installer lays it — the XDG state lock, the project lock", async () => {
  const h = mkdtempSync(join(SANDBOX, "lock-places-"));
  const SET = "iskron-ai/skills";
  const skill = (root, id) => {
    mkdirSync(join(root, id, "references"), { recursive: true });
    const path = join(root, id, "SKILL.md");
    writeFileSync(path, `---\nname: ${id}\ndescription: "x"\n---\n`);
    writeFileSync(join(root, id, "references", "a.md"), "a\n");
    if (id === "establish-mcp") {
      mkdirSync(join(root, id, "scripts"));
      writeFileSync(join(root, id, "scripts", "iskron.mjs"), "");
    }
    return { id, name: id, description: "x", path: realpathSync(path), content: "" };
  };
  const global = join(h, ".agents", "skills");
  const project = join(h, "proj", ".agents", "skills");
  const other = join(h, "other", "skills");
  const lock = (skills) => JSON.stringify({ version: 3, skills });
  mkdirSync(join(h, "state", "skills"), { recursive: true });
  writeFileSync(
    join(h, "state", "skills", ".skill-lock.json"),
    lock({
      "establish-mcp": { source: SET },
      iskron: { source: SET },
      odd: { source: SET },
      foreign: { source: "someone/else" },
    }),
  );
  const skills = [
    skill(global, "establish-mcp"),
    skill(global, "iskron"),
    skill(global, "foreign"),
    skill(project, "establish-mcp"),
    skill(project, "kin"),
    skill(project, "stray"),
    skill(other, "establish-mcp"),
    skill(other, "odd"),
  ];
  writeFileSync(
    join(h, "proj", "skills-lock.json"),
    JSON.stringify({
      version: 1,
      skills: {
        "establish-mcp": { source: SET, sourceType: "github" },
        kin: { source: SET, sourceType: "github" },
        stray: { source: "someone/else", sourceType: "github" },
      },
    }),
  );
  const saved = { HOME: process.env.HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
  const rec = await plugin({ ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") }, { skills });
  try {
    process.env.HOME = h;
    process.env.XDG_STATE_HOME = join(h, "state");
    const read = (path) =>
      rec.ask("read", { filePath: path }, "external_directory", [`${dirname(path)}/*`]);
    const ref = (root, id) => join(root, id, "references", "a.md");
    assert.equal(
      await read(ref(global, "iskron")),
      "allow",
      "the global root by the XDG state lock",
    );
    assert.equal(await read(ref(global, "foreign")), "ask", "another source in it keeps its ask");
    assert.equal(
      await read(ref(project, "kin")),
      "allow",
      "a project's root by its skills-lock.json",
    );
    assert.equal(await read(ref(project, "stray")), "ask", "another source there keeps its ask");
    assert.equal(
      await read(ref(other, "odd")),
      "ask",
      "the XDG state lock speaks only for the global root",
    );
    delete process.env.XDG_STATE_HOME;
    assert.equal(
      await read(ref(global, "iskron")),
      "ask",
      "without XDG_STATE_HOME the lock is beside the root — and there is none",
    );
  } finally {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    await rec.stop();
  }
});

// The bridge's own record of the flat set (#14570) is read before any installer's lock.
test("a delivery skill is told by the bridge's own record: reads and the palette, no lock needed", async () => {
  const h = realpathSync(mkdtempSync(join(SANDBOX, "own-record-")));
  const root = join(h, ".agents", "skills");
  const skill = (id) => {
    mkdirSync(join(root, id, "references"), { recursive: true });
    const path = join(root, id, "SKILL.md");
    writeFileSync(path, `---\nname: ${id}\nslash: true\ndescription: "x"\n---\n`);
    writeFileSync(join(root, id, "references", "a.md"), "a\n");
    return { id, name: id, description: "x", path, content: "" };
  };
  const skills = [skill("establish-mcp"), skill("iskron"), skill("foreign")];
  mkdirSync(join(root, "establish-mcp", "scripts"));
  writeFileSync(join(root, "establish-mcp", "scripts", "iskron.mjs"), "");
  const origin = { version: "1.0.0", tree: "a".repeat(40), links: [] };
  mkdirSync(join(h, ".iskron-bridge"));
  writeFileSync(
    join(h, ".iskron-bridge", "skills.json"),
    JSON.stringify({
      format: 1,
      source: "iskron-ai/skills",
      version: "1.0.0",
      skills: Object.fromEntries(
        ["establish-mcp", "iskron"].map((n) => [n, { ...origin, path: join(root, n) }]),
      ),
    }),
  );
  const saved = { HOME: process.env.HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
  process.env.HOME = h;
  delete process.env.XDG_STATE_HOME;
  const rec = await plugin({ ISKRON_BRIDGE_PATH: join(SANDBOX, "no-such-bridge.mjs") }, { skills });
  try {
    const read = (id) => {
      const path = join(root, id, "references", "a.md");
      return rec.ask("read", { filePath: path }, "external_directory", [`${dirname(path)}/*`]);
    };
    assert.equal(await read("iskron"), "allow");
    assert.equal(await read("foreign"), "ask", "a neighbour in the shared root keeps its ask");
    assert.deepEqual([...rec.commands().keys()].sort(), ["establish-mcp", "iskron"]);
  } finally {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    await rec.stop();
  }
});

// Keep the sandbox's auth dir existing for the cache tests that run first.
mkdirSync(process.env.ISKRON_BRIDGE_AUTH_DIR, { recursive: true });

// ── one standing per bridge (graph nks-dev: #5154) ───────────────────────────

// A subagent runs in a CHILD session of the root that stands; through the
// root's bridge its own iskron_stand replaced the parent's place. Now a child's
// standing call raises a bridge of its own: the root's bridge keeps its place,
// the child's frames go to the child, its revoke and its death touch only its
// own bridge; a child that only reads still goes through the root's bridge.
test("a child session that stands gets a bridge of its own: the root keeps its place, frames and revoke stay with the child, a reading child inherits the root's bridge", async () => {
  const calls = join(SANDBOX, "child.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("child", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      {
        name: "iskron_stand",
        description: "Занять стояние одним вызовом.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "iskron_channel",
        description: "Живой канал делателя.",
        inputSchema: { type: "object", properties: { action: { type: "string" } } },
      },
      { name: "iskron_orient", description: "Ориентация.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child-worktree" } },
      { id: "reader", parentID: "root", location: { directory: "/work/reader" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    const rootPid = pidOf(b.log);
    await rootHolds(rec, b);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child");
    assert.equal(pidsOf(b.log).length, 2, "the child's standing raises a bridge of its own");
    const childPid = pidsOf(b.log)[1];
    await rec.call("iskron_orient", {}, "child");
    await rec.call("iskron_orient", {}, "reader");
    await rec.call("iskron_channel", { action: "revoke", karta: "#931" }, "child");
    assert.equal(pidsOf(b.log).length, 2, "a reading child raises nothing");
    const sent = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => !c.name.startsWith("iskron/"));
    // Which bridge served what is judged by the pid each fake bridge stamps on the call.
    const who = (pid) => (pid === rootPid ? "root" : pid === childPid ? "child" : "?");
    assert.deepEqual(
      sent.map((c) => [
        c.name,
        c.arguments.action ?? c.arguments.karta ?? "",
        c.arguments.cwd,
        who(c.pid),
      ]),
      [
        ["iskron_stand", "#2816", "/work/root", "root"],
        ["iskron_stand", "#931", "/work/child-worktree", "child"],
        ["iskron_orient", "", undefined, "child"],
        ["iskron_orient", "", undefined, "root"],
        ["iskron_channel", "revoke", undefined, "child"],
      ],
      "the child stands under its own directory through its own bridge; the reader's read is served by the root's",
    );
    // Which bridge got what: the fake logs per process only through events, so
    // judge by the frames — a frame on the child's bridge lands in the child.
    appendFileSync(`${b.events}.${childPid}`, event("frame", { frame: frame("ребёнку"), raw: "" }));
    appendFileSync(`${b.events}.${rootPid}`, event("frame", { frame: frame("корню"), raw: "" }));
    await until(() => rec.prompts.length === 2, "both frames");
    const to = Object.fromEntries(rec.prompts.map((p) => [p.sessionID, p.text]));
    assert.match(to.child, /ребёнку/);
    assert.match(to.root, /корню/);
    // The child's end takes its own bridge down and only its own.
    rec.emit({ type: "session.deleted", data: { sessionID: "child" } });
    await until(() => !alive(childPid), "the child's bridge to die");
    assert.ok(alive(rootPid), "the root's bridge — and so its place — survives the child");
    await rec.call("iskron_orient", {}, "reader");
    assert.equal(pidsOf(b.log).length, 2, "the reader still inherits the root's bridge");
  } finally {
    await rec.stop();
  }
});

// A subagent leads its case with a place of its own (#6002, the owner's word):
// when the root holds a place, the child's bridge is raised as a SATELLITE of it
// (`--satellite`), its iskron_stand carries satellite_of = the root's place, and
// the role is the one the child names — only an unnamed role falls back to the
// root's. The root's place is learnt from the bridge's «held» word.
test("a child session of a standing root raises its bridge as a satellite of the root's place, in the role it names or else the root's", async () => {
  const calls = join(SANDBOX, "satellite.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("satellite", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
      { id: "second", parentID: "root", location: { directory: "/work/second" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    const rootPid = pidOf(b.log);
    const place = { realm: "@nks/nks-dev", karta: "2816", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { pid: rootPid, place });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "child");
    await rec.call("iskron_stand", { realm: "nks-dev" }, "second");
    const starts = readFileSync(b.log, "utf8").trim().split("\n");
    assert.equal(starts.length, 3, starts.join("\n"));
    assert.doesNotMatch(starts[0], /--satellite/, "the root's bridge is a session bridge");
    for (const s of starts.slice(1))
      assert.match(s, /--satellite/, "a child's bridge is a satellite");
    const stands = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron_stand")
      .map((c) => [c.arguments.karta, c.arguments.satellite_of]);
    assert.deepEqual(stands, [
      ["#2816", undefined],
      ["#48", "host.repo.opus-5"],
      ["2816", "host.repo.opus-5"],
    ]);
  } finally {
    await rec.stop();
  }
});

// After an eviction the busy line still goes by iskron_stand(status) (#6509,
// #5035), and its answer is a success — but a success of the busy line is not
// holding: the hearing is with another holder. The plugin must not mark the slot
// holding again (a stop would then leave a loss marker for a place it does not
// hear, and the idle reaper would spare it), and a satellite child is still not
// handed the root's role for its status call.
test("an evicted satellite seat is not holding: no loss marker for it, and its busy line is refused, never sent under the root's role", async () => {
  const calls = join(SANDBOX, "evicted-status.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("evicted-status", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  let stopped = false;
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    const place = { realm: "@nks/nks-dev", karta: "2816", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { place });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "child");
    const childPid = pidsOf(b.log)[1];
    const sub = { realm: "@nks/nks-dev", karta: "48", name: "host.repo.opus-5.sub-1" };
    await rootHolds(rec, b, { pid: childPid, key: "k-sub", place: sub }); // слово «held» ребёнка
    appendFileSync(
      `${b.events}.${childPid}`,
      event("evicted", { code: 4000, text: "ДЕЛАТЕЛЬ: место отняли" }),
    );
    // A satellite seat taken away ends the lead (#147 [140]): its busy line is refused, not
    // sent at all — under the root's role or any other.
    await until(() => endsSaid(rec).length === 1, "the evicted lead's end");
    await assert.rejects(
      rec.call("iskron_stand", { realm: "nks-dev", status: "после отъёма" }, "child"),
      /вытеснено другим держателем — поручение кончено/,
    );
    const busy = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron_stand" && c.arguments.status);
    assert.deepEqual(busy, [], "no busy line sent for the evicted seat");
    await rec.stop();
    stopped = true;
    const keys = lostMarkers().flatMap(
      (f) => JSON.parse(readFileSync(f, "utf8")).entries?.map((e) => e.key) ?? [],
    );
    assert.ok(keys.includes("k-root"), `the root still holds: ${JSON.stringify(keys)}`);
    assert.ok(!keys.includes("k-sub"), `the evicted child is not holding: ${JSON.stringify(keys)}`);
  } finally {
    if (!stopped) await rec.stop();
    for (const f of lostMarkers()) rmSync(f, { force: true });
  }
});

// The busy line goes by iskron_stand(status) on the seat the bridge holds (#6509):
// a satellite standing in a role of its own that calls iskron_stand(realm, status)
// must not be handed the root's role — the bridge would take it for another seat
// and go the full way of taking one. The plugin still names satellite_of.
test("a satellite child holding its seat calls iskron_stand with status only: the plugin adds satellite_of but not the root's role", async () => {
  const calls = join(SANDBOX, "satellite-status.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("satellite-status", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    const place = { realm: "@nks/nks-dev", karta: "2816", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { place });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#48" }, "child");
    const childPid = pidsOf(b.log)[1];
    const sub = { realm: "@nks/nks-dev", karta: "48", name: "host.repo.opus-5.sub-1" };
    await rootHolds(rec, b, { pid: childPid, key: "k-sub", place: sub }); // слово «held» ребёнка
    await rec.call("iskron_stand", { realm: "nks-dev", status: "спутник пишет" }, "child");
    const stands = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron_stand")
      .map((c) => [c.arguments.karta, c.arguments.satellite_of, c.arguments.status]);
    assert.deepEqual(stands.at(-1), [undefined, "host.repo.opus-5", "спутник пишет"]);
    // Один список с мостом (shared/busyargs.ts): room_karta — занятие места, и
    // роль корня подставляется, как у всякого вызова занятия.
    await rec.call(
      "iskron_stand",
      { realm: "nks-dev", status: "стучу", room_karta: "#1226" },
      "child",
    );
    const withRoom = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron_stand")
      .at(-1);
    assert.equal(withRoom.arguments.karta, "2816", "room_karta is not a busy-line argument");
  } finally {
    await rec.stop();
  }
});

// A lead subagent (#6625, the steward's form): a child that stood a place of its
// own lives until the outcome of its errand, not until the end of its turn.
// OpenCode keeps the child session alive after a turn, and a frame of its case
// wakes ITS session; the end is an explicit act — its own leave, the launcher's
// revoke of its place, the session's deletion, or the ceiling of a forgotten
// child — and on that end the plugin lays the result into the parent as a
// synthetic marked as the end. The events' form is from the types of
// @opencode/schema (plugin 2.0.4): data.sessionID; data.text of session.text.ended.
// Tools that declare an action argument, as the server's do: only theirs «?» is help.
const ASKING = [
  "iskron_case",
  "iskron_channel",
  "iskron_realm",
  "iskron_org",
  "iskron_me",
  "iskron_history",
];
const fakeTools = (names) =>
  JSON.stringify(
    names.map((name) => ({
      name,
      description: "Тул.",
      inputSchema: ASKING.includes(name)
        ? { type: "object", properties: { action: { type: "string" } } }
        : { type: "object" },
    })),
  );
const LEAD_NAMES = ["iskron_stand", "iskron_channel", "iskron_case", "iskron_look"];
const LEAD_TOOLS = fakeTools(LEAD_NAMES);
const ROOT_PLACE = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
const SUB = "host.repo.opus-5.sub-1";
const SUB_PLACE = { ...ROOT_PLACE, name: SUB };

/** A root holding a place and a child standing as its satellite on a bridge of its own; dir — the instance's and both sessions' directory. */
async function leadChild(
  name,
  env = {},
  root = ROOT_PLACE,
  subName = SUB,
  dir = undefined,
  ctxOpts = {},
) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS, ...env });
  const rec = await plugin(b.env, {
    ...ctxOpts,
    location: dir ? { directory: dir } : undefined,
    sessions: [
      { id: "root", location: { directory: dir ?? "/work/root" } },
      { id: "child", parentID: "root", location: { directory: dir ?? "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = pidOf(b.log);
    await rootHolds(rec, b, { pid: rootPid, place: root });
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(b.log)[1];
    const sub = { ...root, name: subName };
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: sub }));
    await until(() => /мост держит место k-sub/.test(rec.said()), "the child's held word");
    return { b, rec, rootPid, childPid, calls, sent: () => sentCalls(calls) };
  } catch (e) {
    await rec.stop(); // a failed setup must not keep the probe's process alive
    throw e;
  }
}

/** One turn of the child: started, its text, ended. */
function turn(rec, text, sessionID = "child") {
  rec.emit({ type: "session.execution.started", data: { sessionID } });
  if (text) rec.emit({ type: "session.text.ended", data: { sessionID, ordinal: 0, text } });
  rec.emit({ type: "session.execution.succeeded", data: { sessionID } });
}

/** The turn that carried a bare call settles: the call's dispatch is live-turn evidence (#1237),
 * so the end it asks for waits for this settlement. */
const settle = (rec, sessionID = "child") =>
  rec.emit({ type: "session.execution.succeeded", data: { sessionID } });

/** The plugin's former end word into the parent — gone (#11362 п.6): none may appear. */
const ends = (rec) => rec.synthetics.filter((s) => / КОНЧЕН —/.test(s.text));
/** The child's end as the plugin journals it, «<why>» each: the parent hears of it from the server. */
const endsSaid = (rec) =>
  [...rec.said().matchAll(/субагент \S+ кончен — ([^;\n]*); родителю/g)].map((m) => m[1]);

// The host archived a lead child while the plugin was down: it ended, though no local end mark
// names it and the session is still readable — its satellite's seat is not returned to it.
test("a marker seat of a satellite child the host archived is not returned after a reload: no resume call, no prompt", async () => {
  const { rec: first } = await leadChild("archived-child");
  await first.stop();
  assert.equal(lostMarkers().length, 1, "the marker of the stopped instance");
  const calls = join(SANDBOX, "archived-child-second.calls");
  const answer = join(SANDBOX, "archived-child-second.answer");
  writeFileSync(calls, "");
  writeFileSync(answer, JSON.stringify({ resumed: true, holding: true, key: "k-root" }));
  const b = bridgeEnv("archived-child-second", {
    FB_CALLS: calls,
    FB_TOOLS: LEAD_TOOLS,
    FB_RESUME: answer,
  });
  const rec = await plugin(b.env, {
    keepMarker: true,
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      {
        id: "child",
        parentID: "root",
        location: { directory: "/work/child" },
        time: { archived: 1 },
      },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await delay(700);
    assert.ok(
      !callsIn(calls).some((c) => c.arguments?.key === "k-sub"),
      "no resume call for the child's seat",
    );
    assert.deepEqual(rec.prompts, []);
    assert.equal(
      stopMarks().filter((f) => f.includes("opencode-ended")).length,
      1,
      "the child's end is recorded",
    );
  } finally {
    await rec.stop();
  }
});

test("the end of a child's turn ends nothing: its bridge lives, a frame of its case wakes its session and never the root, and the parent hears it is a turn, not the result", async () => {
  const { b, rec, rootPid, childPid } = await leadChild("lead-turn", {
    ISKRON_BRIDGE_WATCH_MS: 200,
  });
  try {
    turn(rec, "жду соседа по делу");
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "root" } });
    await delay(700); // more than three ticks of the hearing watch
    assert.ok(alive(childPid), "the child's bridge lives past the end of its turn");
    assert.ok(alive(rootPid), "the root's end of execution takes nothing down");
    await until(() => rec.synthetics.length === 1, "the word about the turn");
    assert.equal(rec.synthetics[0].sessionID, "root");
    assert.match(
      rec.synthetics[0].text,
      /сдал ход, не поручение[\s\S]*standing="host\.repo\.opus-5\.sub-1"/,
    );
    assert.equal(ends(rec).length, 0, "a turn is not the end");
    appendFileSync(
      `${b.events}.${childPid}`,
      event("frame", { frame: frame("сосед ответил"), raw: "" }),
    );
    await until(() => rec.prompts.length === 1, "the frame of the child's case");
    assert.equal(rec.prompts[0].sessionID, "child", "the frame wakes the child's own session");
    assert.match(rec.prompts[0].text, /сосед ответил/);
    turn(rec, "второй ход");
    await delay(300);
    assert.equal(rec.synthetics.length, 1, "the parent is told about the first turn only");
    assert.ok(
      !rec.prompts.some((p) => p.sessionID === "root"),
      "the root got no frame of the child",
    );
  } finally {
    await rec.stop();
  }
});

// Esc of a lead child's own turn only interrupts the turn (#7493, the owner's word in №607
// [41]): the errand lives — no «КОНЧЕН», its bridge, place and cases stay, a frame of its case
// still wakes it. Other interruptions (shutdown, superseded) are no end either.
test("a lead child whose own turn is interrupted by the user (Esc) lives on: the turn is cut, not the errand", async () => {
  const { b, rec, childPid } = await leadChild("lead-cancel", { ISKRON_CASCADE_MS: 400 });
  try {
    for (const reason of ["superseded", "user"]) {
      rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
      rec.emit({ type: "session.execution.interrupted", data: { sessionID: "child", reason } });
    }
    await delay(900); // past the cascade window: no parent's cancel came
    assert.ok(alive(childPid), "the child's bridge lives past its Esc");
    assert.equal(ends(rec).length, 0, "Esc is no end");
    assert.ok(
      !rec.synthetics.some((s) => /прерван/.test(s.text)),
      "a lead's own interruption is no word to the parent",
    );
    await rec.call("iskron_case", { realm: "nks-dev", action: "say", room: "#7" }, "child");
    appendFileSync(
      `${b.events}.${childPid}`,
      event("frame", { frame: frame("сосед ответил"), raw: "" }),
    );
    await until(
      () => rec.prompts.some((p) => p.sessionID === "child" && /сосед ответил/.test(p.text)),
      "the frame waking the child after its Esc",
    );
  } finally {
    await rec.stop();
  }
});

// #9046 (OpenCode 2.2.0, seen in the session's journal): each frame of its case woke the idle
// lead, and each woken turn failed at once — the model's provider refused its sign-in. Nobody
// told the parent for an hour. A failed turn is a word to the parent without a wake, once per
// run of failures; the errand lives, a frame still wakes the child.
test("a lead child's failed turn is told to its parent once per run of failures, with a wake; the errand lives", async () => {
  const { b, rec, childPid } = await leadChild("lead-failed");
  const failed = () => rec.synthetics.filter((s) => /ход субагента .* упал/.test(s.text));
  const fail = () => {
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    rec.emit({
      type: "session.execution.failed",
      data: {
        sessionID: "child",
        error: { type: "provider.internal", message: "OAuth session expired" },
      },
    });
  };
  try {
    turn(rec, "PRE сдан");
    await until(() => rec.synthetics.length === 1, "the turn word");
    fail();
    await until(() => failed().length === 1, "the failure word in the parent");
    const word = failed()[0];
    assert.equal(word.sessionID, "root");
    assert.match(word.text, /OAuth session expired/);
    assert.match(word.text, /standing="host\.repo\.opus-5\.sub-1"/);
    assert.equal(
      word.resume,
      true,
      "the failure wakes the parent: it takes over now, not on its next turn",
    );
    fail();
    await delay(300);
    assert.equal(failed().length, 1, "a failure in a row is not repeated");
    assert.equal(ends(rec).length, 0, "a failed turn is no end");
    assert.ok(alive(childPid), "the child's bridge lives");
    turn(rec, "снова работаю");
    fail();
    await until(() => failed().length === 2, "a failure after a good turn is told again");
    appendFileSync(
      `${b.events}.${childPid}`,
      event("frame", { frame: frame("POST команда"), raw: "" }),
    );
    await until(
      () => rec.prompts.some((p) => p.sessionID === "child" && /POST команда/.test(p.text)),
      "the frame still wakes the child",
    );
  } finally {
    await rec.stop();
  }
});

// #147 [150], e2e10 on OpenCode 2.0.22: the human cancels the PARENT's turn while the child
// runs (background=false) — OpenCode's task tool interrupts the child too, with the same
// reason «user» (subagent.ts: onInterrupt → sessions.interrupt(child)). That is a dropped
// turn, not the child's end: it keeps its place and cases, the parent gets one word,
// unwoken. Both orders of the two events are cascades.
for (const order of ["parent first", "child first"])
  test(`a lead child whose turn is cut by the cancel of its parent's turn (${order}) lives on — a dropped turn, not an end`, async () => {
    const { b, rec, childPid } = await leadChild(`lead-cascade-${order.split(" ")[0]}`, {
      ISKRON_CASCADE_MS: 600,
    });
    const cut = (sessionID) =>
      rec.emit({ type: "session.execution.interrupted", data: { sessionID, reason: "user" } });
    try {
      rec.emit({ type: "session.execution.started", data: { sessionID: "root" } });
      rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
      if (order === "parent first") cut("root");
      cut("child");
      if (order === "child first") {
        await delay(100);
        cut("root");
      }
      await until(
        () => rec.synthetics.some((s) => /прерван твоей отменой/.test(s.text)),
        "the word",
      );
      await delay(900);
      assert.ok(alive(childPid), "the child's bridge lives — its place stays");
      assert.equal(ends(rec).length, 0, "no end");
      const word = rec.synthetics.find((s) => /прерван твоей отменой/.test(s.text));
      assert.equal(word.sessionID, "root");
      assert.equal(word.resume, false, "the word does not wake the parent");
      await rec.call("iskron_case", { realm: "nks-dev", action: "say", room: "#7" }, "child");
      // №147 [156]: after the dropped turn a frame of its case still wakes the child's session.
      const f = event("frame", { frame: frame("сосед ответил"), raw: "" });
      appendFileSync(`${b.events}.${childPid}`, f);
      await until(
        () => rec.prompts.some((p) => p.sessionID === "child" && /сосед ответил/.test(p.text)),
        "the frame waking the child after the dropped turn",
      );
    } finally {
      await rec.stop();
    }
  });

// #147 [140] 1а: a satellite place the platform takes away (evicted 4000, gone idle 4002) or
// its owner takes off (stopped 4001, #7440) ends the lead like a revoke — the parent hears of it
// from the server (child_ended, #11362 п.6) — instead of a bridge without a place the reaper puts
// out half an hour later. A stop also interrupts the child's running turn.
for (const kind of ["evicted", "dead", "stopped"])
  test(`a lead child whose satellite place is ${kind} is ended, not left to the reaper — no plugin word into the parent`, async () => {
    const { b, rec, childPid } = await leadChild(`lead-${kind}`);
    try {
      const code = { dead: 4002, stopped: 4001, evicted: 4000 }[kind];
      const text = `ДЕЛАТЕЛЬ: канал закрыт кодом ${code} — токен мёртв. Зови connect`;
      appendFileSync(`${b.events}.${childPid}`, event(kind, { code, text }));
      await until(() => !alive(childPid), "the placeless child's bridge to go");
      await until(() => endsSaid(rec).length === 1, "the child's end");
      assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
      assert.match(endsSaid(rec)[0], /место-спутник/);
      assert.doesNotMatch(
        endsSaid(rec)[0],
        /токен мёртв/,
        "a 4001 after a revoke is no dead token",
      );
      if (kind !== "evicted") assert.match(endsSaid(rec)[0], /отозвано/);
      assert.equal(rec.synthetics.filter((s) => s.sessionID === "root").length, 0);
      if (kind === "stopped")
        assert.deepEqual(
          rec.interrupts,
          [{ sessionID: "child", resume: false }],
          "the stop interrupts the child's turn",
        );
      else assert.deepEqual(rec.interrupts, [], "only a stop interrupts");
      // e2e ada1ff7: the ended child was handed the bridge's «call connect» and woken for a turn.
      await delay(200);
      const toChild = [...rec.prompts, ...rec.synthetics].filter((p) => p.sessionID === "child");
      assert.deepEqual(
        toChild,
        [],
        "no channel word is laid into the ended child, nothing wakes it",
      );
      const refused = rec.call("iskron_stand", { realm: "nks-dev" }, "child");
      await assert.rejects(refused, kind === "evicted" ? /вытеснено/ : /отозвано/);
      await assert.rejects(refused, (e) => !/запустивший отпустил/.test(e.message));
    } finally {
      await rec.stop();
    }
  });

// Review of #7440 п.2: the stop interrupted only the stopped session — its descendants' running
// turns went on — and the delivery ban looked at the final root only, so a grandchild under a
// stopped child kept getting frames. root → child → grand, each standing on a bridge of its own.
async function lineage(name, seat = (s) => `${ROOT_PLACE.name}.${s}`) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
      { id: "grand", parentID: "child", location: { directory: "/work/grand" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    rec.emit({ type: "session.created", data: { sessionID: "child", parentID: "root" } });
    rec.emit({ type: "session.created", data: { sessionID: "grand", parentID: "child" } });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    await rootHolds(rec, b, { pid: pidOf(b.log) });
    const pids = { root: pidOf(b.log) };
    for (const [i, s] of [
      [1, "child"],
      [2, "grand"],
    ]) {
      await rec.call("iskron_stand", { realm: "nks-dev" }, s);
      pids[s] = pidsOf(b.log)[i];
      const place = { ...ROOT_PLACE, name: seat(s, i) };
      appendFileSync(`${b.events}.${pids[s]}`, event("held", { key: `k-${s}`, place }));
      await until(() => rec.said().includes(`мост держит место k-${s}`), `${s}'s held word`);
    }
    return { b, rec, pids };
  } catch (e) {
    await rec.stop();
    throw e;
  }
}

for (const [stop, cut, hears] of [
  ["root", ["root", "child", "grand"], null],
  ["child", ["child", "grand"], "root"],
])
  test(`the owner's stop of the ${stop} interrupts the turns of all its descendants and no frame reaches them`, async () => {
    const { b, rec, pids } = await lineage(`stop-lineage-${stop}`);
    try {
      const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(`${b.events}.${pids[stop]}`, event("stopped", { code: 4001, key: "k", text }));
      await until(() => /ты остановлен/.test(rec.said()), "the stop word");
      await delay(200);
      const before = rec.prompts.length;
      for (const s of ["root", "child", "grand"])
        if (alive(pids[s]))
          appendFileSync(
            `${b.events}.${pids[s]}`,
            event("frame", { frame: frame(`после стопа ${s}`), raw: "" }),
          );
      await delay(500);
      const got = rec.prompts.slice(before).map((p) => p.sessionID);
      assert.deepEqual(got, hears ? [hears] : [], `only a session outside the stop hears: ${got}`);
      assert.deepEqual(
        rec.interrupts.map((i) => i.sessionID).sort(),
        [...cut].sort(),
        "the stopped session and each descendant, none else",
      );
      assert.ok(
        rec.interrupts.every((i) => i.resume === false),
        JSON.stringify(rec.interrupts),
      );
    } finally {
      await rec.stop();
    }
  });

// Review of #7519, second round in case №669: a stop order to a lead's satellite seat ended the
// lead at once and took its bridge down before the interrupt answered — the confirmation had no
// pipe left. The interrupt and its iskron/halted come first, the lead's bridge goes after.
test("a stop order to a lead's satellite seat is confirmed by its bridge before that bridge goes down", async () => {
  let open;
  const faults = { interruptGate: new Promise((r) => (open = r)) };
  const lead = await leadChild("order-satellite", {}, ROOT_PLACE, SUB, undefined, { faults });
  const { b, rec, childPid, calls } = lead;
  const named = (name) => callsIn(calls).filter((c) => c.name === name);
  try {
    const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(
      `${b.events}.${childPid}`,
      event("stopped", { key: "k", reason: "revoked:person", text, order: "ord-sat" }),
    );
    await until(() => rec.interrupts.some((i) => i.sessionID === "child"), "the child's interrupt");
    await delay(400);
    assert.ok(alive(childPid), "the lead's bridge lives while its interrupt is unanswered");
    assert.equal(named("iskron/end").length, 0, "the lead's run is not ended before the answer");
    assert.equal(
      named("iskron/halted").length,
      0,
      "no confirmation while the interrupt is unanswered",
    );
    open();
    await until(() => named("iskron/halted").length === 1, "the confirmation", 8000);
    assert.deepEqual(named("iskron/halted")[0].arguments, {
      order: "ord-sat",
      ok: false,
      code: "interrupt_confirmed_archive_missing",
    });
    assert.equal(named("iskron/halted")[0].pid, childPid, "by the lead's own bridge");
    await until(() => !alive(childPid), "the lead's bridge down after the confirmation", 8000);
  } finally {
    open();
    await rec.stop();
  }
});

// Review of #7440, third round: the delivery ban lived in one plugin instance's memory, while
// OpenCode loads an instance per location — a child in another folder, served by another
// instance, woke on the next frame after its root's stop. The stop goes by seats: the
// child's satellite is taken down in its own instance, and the ban lies on disk for all.
test("the owner's stop of a root in one instance takes down its child's satellite in another folder's instance, and no frame wakes the child", async () => {
  const calls = join(SANDBOX, "stop-two.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stop-two", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root", location: LOC_A },
    { id: "child", parentID: "root", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = callsIn(calls).at(-1).pid;
    assert.notEqual(childPid, rootPid, "the child stands by a bridge of its own");
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => /мост держит место k-sub/.test(B.said()), "the child's held word");
    const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${rootPid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => A.interrupts.length === 1, "the root's interrupt");
    await delay(300);
    if (alive(childPid))
      appendFileSync(
        `${b.events}.${childPid}`,
        event("frame", { frame: frame("после стопа корня"), raw: "" }),
      );
    await delay(500);
    // The takedown is the other instance's, read off the stop on disk: waited for, not timed.
    const ended = () => callsIn(calls).some((c) => c.name === "iskron/end" && c.pid === childPid);
    await until(ended, "the child's satellite taken down by its own bridge", 8000).catch(() => {});
    const woke = B.prompts.filter((p) => p.sessionID === "child");
    assert.deepEqual(woke, [], "no frame wakes the child under the stopped root");
    assert.ok(ended(), "the child's satellite is taken down by its own bridge");
    assert.deepEqual(
      callsIn(calls).find((c) => c.name === "iskron/end" && c.pid === childPid).arguments,
      { event: "subagent_ended" },
      "the child's bridge is told a subagent ended (#11362)",
    );
    await until(() => B.interrupts.length > 0, "the child's interrupt", 8000).catch(() => {});
    assert.deepEqual(
      B.interrupts,
      [{ sessionID: "child", resume: false }],
      "the child's turn is interrupted in its own instance",
    );
  } finally {
    await B.stop();
    await A.stop();
  }
});

// Review of #7519, fourth round in case №669: the order's confirmation waited only for the
// interrupts of its own instance — a child in another folder, cut by that folder's instance,
// was still running (or its interrupt refused for good) when the bridge heard stopped (#7510).
for (const refused of [false, true])
  test(`a stop order to a root is confirmed only after its child's interrupt in another folder's instance ${refused ? "is refused for good" : "answered"}`, async () => {
    const calls = join(SANDBOX, `halted-two-${refused}.calls`);
    writeFileSync(calls, "");
    const b = bridgeEnv(`halted-two-${refused}`, { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
    const sessions = [
      { id: "root", location: LOC_A },
      { id: "child", parentID: "root", location: LOC_B },
    ];
    let open;
    const faults = {
      interruptGate: new Promise((r) => (open = r)),
      interruptFails: refused ? Infinity : 0,
    };
    const A = await plugin(b.env, { location: LOC_A, sessions });
    const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true, faults });
    const halted = () => callsIn(calls).filter((c) => c.name === "iskron/halted");
    try {
      await until(
        () => A.tools().has("iskron_case") && B.tools().has("iskron_case"),
        "tools",
        8000,
      );
      await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
      const rootPid = callsIn(calls).at(-1).pid;
      await rootHolds(A, b, { pid: rootPid });
      await B.call("iskron_stand", { realm: "nks-dev" }, "child");
      const childPid = callsIn(calls).at(-1).pid;
      appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
      await until(() => /мост держит место k-sub/.test(B.said()), "the child's held word");
      const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${rootPid}`,
        event("stopped", { key: "k", reason: "revoked:person", text, order: "ord-two" }),
      );
      await until(() => A.interrupts.length === 1, "the root's interrupt");
      await until(() => B.interrupts.length === 1, "the child's interrupt in its own instance");
      await delay(400);
      assert.equal(halted().length, 0, "no confirmation while the child's interrupt is unanswered");
      open();
      await until(() => halted().length === 1, "the confirmation", 8000);
      assert.deepEqual(
        halted()[0].arguments,
        refused
          ? { order: "ord-two", ok: false, code: "interrupt_refused" }
          : { order: "ord-two", ok: false, code: "interrupt_confirmed_archive_missing" },
      );
      assert.equal(halted()[0].pid, rootPid, "by the root's bridge");
      if (refused)
        assert.equal(B.interrupts.length, 3, "the child's refusal is final after the tries");
    } finally {
      open();
      await B.stop();
      await A.stop();
    }
  });

// Review of #7519, fifth round in case №669: the confirmation read the descendants once, before
// its wait — a child born while it waited was not waited for, the bridge heard stopped first.
test("a stop order's confirmation waits for a child born while it waits", async () => {
  const calls = join(SANDBOX, "halted-late.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("halted-late", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root-late", location: LOC_A },
    { id: "child-late", parentID: "root-late", location: LOC_B },
    { id: "late", parentID: "root-late", location: LOC_A },
  ];
  let openChild, openLate;
  const faultsA = {};
  const faultsB = { interruptGate: new Promise((r) => (openChild = r)) };
  const A = await plugin(b.env, { location: LOC_A, sessions, faults: faultsA });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true, faults: faultsB });
  const halted = () => callsIn(calls).filter((c) => c.name === "iskron/halted");
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root-late");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev" }, "child-late");
    const childPid = callsIn(calls).at(-1).pid;
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => /мост держит место k-sub/.test(B.said()), "the child's held word");
    const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(
      `${b.events}.${rootPid}`,
      event("stopped", { key: "k", reason: "revoked:person", text, order: "ord-late" }),
    );
    await until(() => A.interrupts.length === 1, "the root's interrupt");
    await until(() => B.interrupts.length === 1, "the child's interrupt in its own instance");
    faultsA.interruptGate = new Promise((r) => (openLate = r));
    A.emit({ type: "session.created", data: { sessionID: "late", parentID: "root-late" } });
    await delay(200);
    openChild();
    await until(
      () => A.interrupts.some((i) => i.sessionID === "late"),
      "the late child's interrupt",
      8000,
    );
    await delay(400);
    assert.equal(
      halted().length,
      0,
      "no confirmation while the late child's interrupt is unanswered",
    );
    openLate();
    await until(() => halted().length === 1, "the confirmation", 8000);
    assert.deepEqual(halted()[0].arguments, {
      order: "ord-late",
      ok: false,
      code: "interrupt_confirmed_archive_missing",
    });
  } finally {
    openChild();
    openLate?.();
    await B.stop();
    await A.stop();
  }
});

// The same round: the cap ended the confirmation but left its wait in the process's registry,
// past the instance's stop too — a descendant nobody cuts held it for good.
for (const how of ["cap", "stop"])
  test(`a stop order's wait for an interrupt leaves the process's registry ${how === "cap" ? "past the confirmation's cap" : "with its instance's stop"}`, async () => {
    const id = `root-wait-${how}`;
    const calls = join(SANDBOX, `halted-wait-${how}.calls`);
    writeFileSync(calls, "");
    const b = bridgeEnv(`halted-wait-${how}`, {
      FB_CALLS: calls,
      FB_TOOLS: LEAD_TOOLS,
      ...(how === "cap" ? { ISKRON_OPENCODE_HALT_CAP_MS: 300 } : {}),
    });
    let open;
    const faults = { interruptGate: new Promise((r) => (open = r)) };
    const A = await plugin(b.env, { location: LOC_A, sessions: [{ id, location: LOC_A }], faults });
    const waits = () => globalThis.__iskronCutWaiters?.get(id)?.size ?? 0;
    let down = false;
    try {
      await until(() => A.tools().has("iskron_case"), "tools", 8000);
      await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, id);
      const pid = callsIn(calls).at(-1).pid;
      await rootHolds(A, b, { pid });
      const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${pid}`,
        event("stopped", { key: "k", reason: "revoked:person", text, order: `ord-${how}` }),
      );
      await until(() => A.interrupts.length === 1, "the root's interrupt");
      await until(() => waits() === 1, "the confirmation waits for the interrupt");
      if (how === "cap") await until(() => waits() === 0, "no wait past the cap", 3000);
      else {
        down = true;
        await A.stop();
        assert.equal(waits(), 0, "no wait of a stopped instance");
      }
    } finally {
      open();
      if (!down) await A.stop();
    }
  });

// The ban survives a plugin reload: the next instance reads it from disk, and nothing reaches
// the stopped session until it stands again by an explicit call (held).
test("after a plugin reload no frame reaches the stopped session until it stands again", async () => {
  const b = bridgeEnv("stop-reload");
  const first = await plugin(b.env);
  let next = null;
  try {
    await serverTools(first);
    await first.call("iskron_channel", { action: "connect" }, "s-stop");
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => first.interrupts.length === 1, "the interrupt of the session's turn");
    await first.cleanup();
    next = await plugin(b.env, { keepMarker: true });
    await serverTools(next);
    await next.call("iskron_channel", { action: "list" }, "s-stop");
    const pid = pidsOf(b.log).at(-1);
    appendFileSync(
      `${b.events}.${pid}`,
      event("frame", { frame: { type: "message", id: "late", body: "после перезагрузки" } }),
    );
    await delay(500);
    assert.deepEqual(next.prompts, [], "the reloaded plugin wakes no stopped session");
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "k" }));
    appendFileSync(
      `${b.events}.${pid}`,
      event("frame", { frame: { type: "message", id: "after-stand", body: "снова на месте" } }),
    );
    await until(() => next.prompts.length === 1, "delivery after an explicit stand");
    assert.match(next.prompts[0].text, /снова на месте/);
  } finally {
    await next?.stop();
    first.restore();
  }
});

// #9256: a leave frees the seat and nothing brings it back in the background — a plugin reload
// returns no seat to the session that left, and a late frame opens no turn in it.
test("after a leave and a plugin reload, the session that left gets no background return and no turn", async () => {
  const calls = join(SANDBOX, "leave-reload.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("leave-reload", { FB_CALLS: calls });
  const sessions = [{ id: "s-left", location: { directory: "/work/left" } }];
  const first = await plugin(b.env, { sessions });
  try {
    await serverTools(first);
    await first.call("iskron_channel", { action: "connect" }, "s-left");
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("held", { key: "left--931--nks-dev" }));
    await until(() => /мост держит место left--931--nks-dev/.test(first.said()), "the held line");
    await first.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "s-left");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("released", { key: "left--931--nks-dev", text: "ушёл с места" }),
    );
    await delay(200);
  } finally {
    await first.stop();
  }
  writeFileSync(calls, "");
  const second = await plugin(b.env, { keepMarker: true, sessions });
  try {
    await serverTools(second);
    await delay(600);
    const resumes = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/resume" && c.arguments?.key === "left--931--nks-dev");
    assert.deepEqual(resumes, [], "no return of the seat it left");
    assert.deepEqual(second.prompts, [], "no turn in the session that left");
  } finally {
    await second.stop();
  }
});

// Review of #7585: the stop word lived only in the channel instance while the stop outlives a
// reload (halts.ts) — the reloaded plugin let the stopped session's next turn go without it. The
// word lies with the stop, in the registry and on disk; a record from before it reads the
// general stop word; a held takes it away with the stop.
test("after a plugin reload a turn of the stopped session still reads the stop word, until it stands again", async () => {
  const b = bridgeEnv("stop-word-reload");
  const first = await plugin(b.env);
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
  let next = null;
  const system = async (rec, sessionID) => {
    const req = { sessionID, system: [], messages: [] };
    for (const cb of rec.hooks.context ?? []) await cb(req);
    return req.system.map((p) => p.text).join("\n");
  };
  try {
    await serverTools(first);
    await first.call("iskron_channel", { action: "connect" }, "s-word");
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${pidOf(b.log)}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => first.interrupts.length === 1, "the interrupt of the session's turn");
    await first.cleanup();
    next = await plugin(b.env, { keepMarker: true });
    await serverTools(next);
    assert.match(
      await system(next, "s-word"),
      /место proba снято \(человеком\) — ты остановлен[\s\S]*iskron_stand/,
      "the reloaded plugin's context of the stopped session carries its stop word",
    );
    // A new process: only the disk record is left.
    globalThis.__iskronHalts?.delete("s-word");
    assert.match(
      await system(next, "s-word"),
      /место proba снято \(человеком\)/,
      "the stop word is read from the disk record",
    );
    // A record laid before the word was kept: the general stop word.
    const old = { session: "s-old", at: new Date().toISOString(), id: "old-stop" };
    writeFileSync(join(dir, `opencode-stopped.${hash("s-old")}.json`), JSON.stringify(old));
    assert.match(
      await system(next, "s-old"),
      /ты остановлен[\s\S]*iskron_stand/,
      "a record without the word reads the general stop word",
    );
    await next.call("iskron_channel", { action: "list" }, "s-word");
    appendFileSync(`${b.events}.${pidsOf(b.log).at(-1)}`, event("held", { key: "k" }));
    await until(() => /мост держит место k\b/.test(next.said()), "the held word");
    assert.equal(await system(next, "s-word"), "", "no stop word after the explicit stand");
    assert.equal(
      stopMarks().filter((f) => f.endsWith(`${hash("s-word")}.json`)).length,
      0,
      "the held removes the stop with its word",
    );
  } finally {
    await next?.stop();
    first.restore();
    rmSync(join(dir, `opencode-stopped.${hash("s-old")}.json`), { force: true });
  }
});

// Review of #7440, sixth round: a refused removal of the stop's record on held was swallowed —
// the session took a seat explicitly and stayed banned, silently. The registry lifts the ban
// always; the refusal is loud and the record is rewritten as lifted, so a reload reads no ban.
test("a held whose stop record the disk will not remove lifts the ban all the same, loudly, and rewrites the record as lifted", async () => {
  const b = bridgeEnv("stop-unlifted");
  const first = await plugin(b.env);
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  try {
    await serverTools(first);
    await first.call("iskron_channel", { action: "connect" }, "s-lift");
    const pid = pidOf(b.log);
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${pid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => first.interrupts.length === 1, "the interrupt of the session's turn");
    chmodSync(dir, 0o500);
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "k" }));
    appendFileSync(
      `${b.events}.${pid}`,
      event("frame", { frame: { type: "message", id: "lift-1", body: "снова на месте" } }),
    );
    await until(() => first.prompts.length === 1, "delivery after an explicit stand");
    assert.match(
      first.said(),
      /\[iskron\/warning\] Искрон: сессия s-lift снова на месте, запрет снят, но запись остановки на диске не удалена \([^)]+\) — она переписана как снятая/,
    );
    // The process registry outlives a reload in this probe: the record itself is what a reload reads.
    const hash = createHash("sha256").update("s-lift").digest("hex").slice(0, 16);
    const record = JSON.parse(readFileSync(join(dir, `opencode-stopped.${hash}.json`), "utf8"));
    assert.equal(record.session, "s-lift");
    assert.ok(record.lifted, `the record is rewritten as lifted: ${JSON.stringify(record)}`);
  } finally {
    chmodSync(dir, 0o700);
    await first.stop();
  }
});

// Review of #7440, seventh round: a held lifted the session's ban for good — its stop record was
// never read again, so a later stop another process laid on the same home went unheard and the
// root and its child kept getting frames. A held lifts only the stops not newer than itself.
test("a stop laid on disk after the session's held bans it and its child again", async () => {
  const calls = join(SANDBOX, "stop-late.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stop-late", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root-l", location: LOC_A },
    { id: "child-l", parentID: "root-l", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  const send = (pid, id) =>
    appendFileSync(`${b.events}.${pid}`, event("frame", { frame: { ...frame(id), id }, raw: "" }));
  const woke = (rec, session) => rec.prompts.filter((p) => p.sessionID === session);
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root-l");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid }); // the root's held lifts what stood before it
    await B.call("iskron_stand", { realm: "nks-dev" }, "child-l");
    const childPid = callsIn(calls).at(-1).pid;
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => /мост держит место k-sub/.test(B.said()), "the child's held word");
    send(rootPid, "before-root");
    send(childPid, "before-child");
    await until(
      () => woke(A, "root-l").length === 1 && woke(B, "child-l").length === 1,
      "frames before the late stop",
    );
    await delay(20);
    const hash = createHash("sha256").update("root-l").digest("hex").slice(0, 16);
    writeFileSync(
      join(dir, `opencode-stopped.${hash}.json`),
      JSON.stringify({ session: "root-l", at: new Date().toISOString() }),
    );
    send(rootPid, "after-root");
    send(childPid, "after-child");
    await delay(800);
    assert.equal(woke(A, "root-l").length, 1, "no frame wakes the root under the late stop");
    assert.equal(woke(B, "child-l").length, 1, "no frame wakes the child under the late stop");
  } finally {
    await B.stop();
    await A.stop();
  }
});

// Review of #7440, fifth round: a late case record after the stop gathered into a pile of counts,
// and the next prompt of the human carried that count into the stopped session before any held.
test("a late case record after the stop rides no prompt into the stopped session until it stands again", async () => {
  const b = bridgeEnv("stop-ride");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-ride");
    const pid = pidOf(b.log);
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${pid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => rec.interrupts.length === 1, "the interrupt of the session's turn");
    appendFileSync(`${b.events}.${pid}`, lines([progress(301, "late")]));
    await delay(BATCH_MS * 4);
    assert.equal(await rec.promptRaw("s-ride", "ход"), "ход", "persisted input is unchanged");
    const stoppedSystem = await rec.context("s-ride");
    assert.match(stoppedSystem, /остановлен/);
    assert.ok(!stoppedSystem.includes("записей"), "no count rides into a stopped session");
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "k" }));
    appendFileSync(`${b.events}.${pid}`, lines([progress(311, "after")]));
    await delay(BATCH_MS * 4);
    assert.equal(await rec.prompt("s-ride", "ход"), `ход\n\n${countOf(1, 310)}`);
  } finally {
    await rec.stop();
  }
});

// Review of #7440, fifth round: a refused write of the stop's record left the ban in one
// instance's memory, silently — another instance kept waking the stopped root's child. The ban
// is shared by the process's instances, and the refusal is loud.
test("a stop the disk refuses still bans the child in another instance, and the refusal is loud", async () => {
  const calls = join(SANDBOX, "stop-unwritten.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stop-unwritten", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root-u", location: LOC_A },
    { id: "child-u", parentID: "root-u", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root-u");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev" }, "child-u");
    const childPid = callsIn(calls).at(-1).pid;
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => /мост держит место k-sub/.test(B.said()), "the child's held word");
    chmodSync(dir, 0o500);
    const text = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
    appendFileSync(`${b.events}.${rootPid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => A.interrupts.length === 1, "the root's interrupt");
    await delay(300);
    if (alive(childPid))
      appendFileSync(
        `${b.events}.${childPid}`,
        event("frame", { frame: frame("после стопа корня"), raw: "" }),
      );
    await delay(500);
    const woke = B.prompts.filter((p) => p.sessionID === "child-u");
    assert.deepEqual(woke, [], "no frame wakes the child under the stopped root");
    assert.match(
      A.said(),
      /\[iskron\/warning\] Искрон: остановка сессии root-u не записана на диск/,
    );
  } finally {
    chmodSync(dir, 0o700);
    await B.stop();
    await A.stop();
  }
});

// Review of #7440, fourth round: the cut was marked done before the interrupt answered, so a
// refused interrupt was never tried again and the running turn went on under a taken seat.
// A refusal is retried, a bounded number of times; a success ends the retries.
for (const [fails, calls] of [
  [1, 2],
  [Infinity, 3],
])
  test(`a stop whose interrupt is refused ${fails === 1 ? "once retries it" : "every time gives up after a bounded number of tries"}`, async () => {
    const b = bridgeEnv(`stop-retry-${calls}`);
    const rec = await plugin(b.env, { faults: { interruptFails: fails } });
    try {
      await serverTools(rec);
      await rec.call("iskron_channel", { action: "connect" }, "s-stop");
      const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
      appendFileSync(
        `${b.events}.${pidOf(b.log)}`,
        event("stopped", { code: 4001, key: "k", text }),
      );
      await until(() => rec.interrupts.length === calls, `${calls} interrupts`, 8000);
      await delay(1500);
      assert.equal(rec.interrupts.length, calls, "no interrupt after a success or past the bound");
      assert.ok(
        rec.interrupts.every((i) => i.sessionID === "s-stop" && i.resume === false),
        JSON.stringify(rec.interrupts),
      );
    } finally {
      await rec.stop();
    }
  });

// Review of #7440, eighth round: the first stop's interrupt still unanswered survived the held —
// the second stop skipped its cut as in flight, and the first answer marked the second stop cut.
// A held starts a new stop; an answer counts only for its own stop, and the next one follows it.
test("a second stop after a held while the first stop's interrupt is unanswered interrupts the turn again", async () => {
  const b = bridgeEnv("stop-again");
  let release;
  const faults = { interruptGate: new Promise((r) => (release = r)) };
  const rec = await plugin(b.env, { faults });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-stop");
    const pid = pidOf(b.log);
    const text = "место proba снято (человеком) — ты остановлен: работу кончи, место не занимай";
    const stops = () => rec.said().split(text).length - 1;
    appendFileSync(`${b.events}.${pid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => rec.interrupts.length === 1, "the first stop's interrupt");
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "k" }));
    await until(() => /мост держит место k/.test(rec.said()), "the held word");
    appendFileSync(`${b.events}.${pid}`, event("stopped", { code: 4001, key: "k", text }));
    await until(() => stops() === 2, "the second stop's word");
    release();
    await until(() => rec.interrupts.length === 2, "the second stop's interrupt");
    await delay(800);
    assert.equal(rec.interrupts.length, 2, "one interrupt per stop");
  } finally {
    release();
    await rec.stop();
  }
});

// Review of #7440, ninth round: the root's held renewed the stop of the root only — its child's
// turn stayed marked cut, and the root's second stop did not interrupt the child. A cut belongs
// to the stops over the session's chain: each new stop of an ancestor interrupts every descendant.
const STOP_TEXT = "место снято (человеком) — ты остановлен: работу кончи, место не занимай";
const heldWords = (rec, key) => rec.said().split(`мост держит место ${key}`).length - 1;

test("the root's second stop after its held interrupts its child's turn again", async () => {
  const calls = join(SANDBOX, "stop-chain.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stop-chain", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root-c", location: { directory: "/work/root" } },
      { id: "child-c", parentID: "root-c", location: { directory: "/work/root" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    rec.emit({ type: "session.created", data: { sessionID: "child-c", parentID: "root-c" } });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root-c");
    const pid = pidOf(b.log);
    await rootHolds(rec, b, { pid });
    const stop = () =>
      appendFileSync(
        `${b.events}.${pid}`,
        event("stopped", { code: 4001, key: "k", text: STOP_TEXT }),
      );
    stop();
    await until(() => rec.interrupts.length === 2, "the first stop's interrupts");
    appendFileSync(`${b.events}.${pid}`, event("held", { key: "k-root", place: ROOT_PLACE }));
    await until(() => heldWords(rec, "k-root") === 2, "the root's held again");
    stop();
    await until(() => rec.interrupts.length >= 4, "the second stop's interrupts", 3000).catch(
      () => {},
    );
    await delay(300);
    assert.deepEqual(
      rec.interrupts.map((i) => i.sessionID),
      ["root-c", "child-c", "root-c", "child-c"],
    );
  } finally {
    await rec.stop();
  }
});

// The same across instances: the root in one folder, the child and its own child in another. The
// first stop took the child's satellite down for good, so the second stop finds no seat of it
// there — the child's and the grandchild's turns are interrupted all the same.
test("the root's second stop after its held interrupts its descendants' turns again in another instance", async () => {
  const calls = join(SANDBOX, "stop-chain-two.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("stop-chain-two", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root-t", location: LOC_A },
    { id: "child-t", parentID: "root-t", location: LOC_B },
    { id: "grand-t", parentID: "child-t", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    B.emit({ type: "session.created", data: { sessionID: "child-t", parentID: "root-t" } });
    B.emit({ type: "session.created", data: { sessionID: "grand-t", parentID: "child-t" } });
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root-t");
    const rootPid = callsIn(calls).at(-1).pid;
    await rootHolds(A, b, { pid: rootPid });
    await B.call("iskron_stand", { realm: "nks-dev" }, "child-t");
    const childPid = callsIn(calls).at(-1).pid;
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: SUB_PLACE }));
    await until(() => heldWords(B, "k-sub") === 1, "the child's held word");
    const stop = () =>
      appendFileSync(
        `${b.events}.${rootPid}`,
        event("stopped", { code: 4001, key: "k", text: STOP_TEXT }),
      );
    stop();
    await until(
      () => B.interrupts.length === 2,
      "the first stop's interrupts in the child's instance",
    );
    appendFileSync(`${b.events}.${rootPid}`, event("held", { key: "k-root", place: ROOT_PLACE }));
    await until(() => heldWords(A, "k-root") === 2, "the root's held again");
    stop();
    await until(() => A.interrupts.length === 2, "the second stop's interrupt of the root");
    await until(() => B.interrupts.length >= 4, "the second stop's interrupts", 3000).catch(
      () => {},
    );
    await delay(300);
    const got = B.interrupts.map((i) => i.sessionID);
    assert.deepEqual(
      A.interrupts.map((i) => i.sessionID),
      ["root-t", "root-t"],
    );
    assert.deepEqual(
      [got.slice(0, 2).sort(), got.slice(2).sort()],
      [
        ["child-t", "grand-t"],
        ["child-t", "grand-t"],
      ],
      `each stop interrupts the child and the grandchild once: ${got}`,
    );
  } finally {
    await B.stop();
    await A.stop();
  }
});

// e2e12 (№147): the parent was told «место снято» while the child's revoke had failed. The
// child's bridge ends its run (iskron/end), and places not revoked come as a correction — the
// one word of the plugin's own at an end (no seat end of the server to tell of), not waking.
test("a lead child's end: a place its bridge could not revoke comes as a correction that does not wake the parent", async () => {
  const { rec, childPid } = await leadChild("lead-unrevoked", { FB_END_FAILED: SUB });
  try {
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go");
    const fix = () => rec.synthetics.find((s) => /место не снято/.test(s.text));
    await until(fix, "the correction in the parent");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.equal(fix().sessionID, "root");
    assert.match(fix().text, /место не снято \(сеть\): host\.repo\.opus-5\.sub-1/);
    assert.equal(fix().resume, false, "the correction does not wake the parent");
  } finally {
    await rec.stop();
  }
});

// #11232: every satellite of a session is `.sub-1`, so a revoke by that name is refused (and
// without karta refused before that). The correction names the seat by its graph, role and id.
test("a lead child's end: the correction names the seat left by its id and role, not by the repeated name", async () => {
  const id = "r5/s1001";
  const seats = JSON.stringify([{ realm: "@nks/nks-dev", karta: "931", name: SUB, id }]);
  const { rec, childPid } = await leadChild("lead-unrevoked-id", {
    FB_END_FAILED: SUB,
    FB_END_SEATS: seats,
  });
  try {
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go");
    const fix = () => rec.synthetics.find((s) => /место не снято/.test(s.text));
    await until(fix, "the correction in the parent");
    assert.match(
      fix().text,
      /action="revoke", realm="r5", karta="931", standing="s1001"/,
      fix().text,
    );
    assert.doesNotMatch(fix().text, /standing="[^"]*sub-|channel=/, fix().text);
  } finally {
    await rec.stop();
  }
});

test("a lead child's end with its place revoked: no word of the plugin's into the parent", async () => {
  const { rec, childPid } = await leadChild("lead-revoked");
  try {
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    await delay(300);
    assert.deepEqual(
      rec.synthetics.filter((s) => s.sessionID === "root"),
      [],
      "nothing of the plugin's in the parent",
    );
  } finally {
    await rec.stop();
  }
});

// CI after the word went first: the bridge's iskron/end takes seconds (a revoke with its
// retry), and a call of the ended child in that window went out by its satellite — after
// «КОНЧЕН». The child is ended from the word on: its writes are refused, none reaches a bridge.
for (const kind of ["leave", "evicted"])
  test(`a lead child ended by ${kind} is refused from «КОНЧЕН» on, while its bridge still ends its run`, async () => {
    const { b, rec, childPid, sent } = await leadChild(`lead-sealed-${kind}`, {
      FB_END_DELAY_MS: 1500,
    });
    try {
      if (kind === "leave")
        await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
      else appendFileSync(`${b.events}.${childPid}`, event("evicted", { code: 4000, text: "x" }));
      if (kind === "leave") settle(rec);
      await until(() => endsSaid(rec).length === 1, "the child's end");
      assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
      assert.ok(alive(childPid), "the child's bridge still ends its run");
      const before = sent().length;
      await assert.rejects(
        rec.call("iskron_case", { realm: "nks-dev", action: "say", room: "#7" }, "child"),
        /Отказано \(плагин\)/,
      );
      // Встать снова в этом окне нельзя (#6550 п.4): stand, connect, register — тот же отказ.
      const again =
        kind === "evicted"
          ? /вытеснено другим держателем — поручение кончено/
          : /кончена — поручение кончено/;
      await assert.rejects(
        rec.call("iskron_stand", { realm: "nks-dev", status: "после конца" }, "child"),
        again,
      );
      await assert.rejects(rec.call("iskron_stand", { realm: "nks-dev" }, "child"), again);
      for (const action of ["connect", "register"])
        await assert.rejects(
          rec.call("iskron_channel", { realm: "nks-dev", action }, "child"),
          again,
        );
      assert.equal(sent().length, before, "no call of the ended child reached a bridge");
    } finally {
      await rec.stop();
    }
  });

// OpenCode 2.0.22 unloads a location after 60 min without durable session events, and
// the place goes with the plugin — frames and wakes never come until the next request.
// While a place is held the plugin lays one located event itself: a child of the place's
// session, created and removed at once (an update of the session's metadata carries no
// location from the plugin and was seen not to keep the location: evicted at 61 min) —
// only after a quiet stretch, never without a place.
// Under the whole suite's load the event loop stalls: the quiet stretch (1.2 s) is twelve times
// the activity's beat, so a stall does not read as quiet, and the keepalive is waited for long
// past its stretch — the claim is that it comes, not how soon.
test("keepalive: a held place creates and removes a child of its session after a quiet stretch; no place or fresh activity — nothing", async () => {
  // The seat watcher (keep.ts) asks the bridge on a random first beat within WATCH_MS (5 min by
  // default): the fake bridge, with no answer prepared, says it holds nothing, and the held place
  // is no holder — no keepalive for good. That beat came inside the probe now and then (the 30 s
  // timeout). The watcher runs at once here, and the bridge's answer agrees with its held event.
  const resume = join(SANDBOX, "keepalive.resume");
  writeFileSync(resume, JSON.stringify({ resumed: false, holding: true, key: "k-root" }));
  const b = bridgeEnv("keepalive", {
    FB_TOOLS: LEAD_TOOLS,
    FB_RESUME: resume,
    ISKRON_BRIDGE_WATCH_MS: 300,
  });
  const env = { ...b.env, ISKRON_KEEPALIVE_MS: 1200 };
  const rec = await plugin(env);
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await delay(1600); // past the stretch
    assert.deepEqual(rec.updates, [], "no place — the location is not held");
    // A turn in the session is the durable activity itself: no event of ours while it goes.
    // A turn runs under its location: its events carry the envelope that extends the term.
    const at = { directory: "/work/root" };
    const step = () =>
      rec.emit({ type: "session.step.ended", location: at, data: { sessionID: "root" } });
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    step();
    const busy = setInterval(step, 100);
    await rootHolds(rec, b);
    await delay(1600); // the activity lasts past the stretch
    clearInterval(busy);
    assert.deepEqual(rec.updates, [], "fresh activity — nothing laid");
    await until(
      () => rec.updates.length > 1,
      "the keepalive after the quiet stretch",
      30_000,
    ).catch((e) => {
      throw new Error(`${e.message}\nupdates: ${JSON.stringify(rec.updates)}\n${rec.said()}`);
    });
    assert.equal(rec.updates[0].create?.parentID, "root", "a child of the place's session");
    assert.deepEqual(rec.updates[1], { remove: { sessionID: "ka-1" } }, "removed at once");
    assert.deepEqual(rec.prompts, [], "the session is not prompted");
  } finally {
    await rec.stop();
  }
});

// Cold review of #334: a remove that fails twice leaves the helper session — it is
// remembered and removed on the next tick, and the word says the term WAS extended;
// a create answer without an id is said loudly instead of passing in silence.
test("keepalive: a helper session not removed is said honestly and removed on the next tick; an answer without an id is loud", async () => {
  const run = async (name, faults) => {
    // The watcher's beat agrees with the held event, as in the probe above.
    const resume = join(SANDBOX, `${name}.resume`);
    writeFileSync(resume, JSON.stringify({ resumed: false, holding: true, key: "k-root" }));
    const b = bridgeEnv(name, { FB_TOOLS: LEAD_TOOLS, FB_RESUME: resume });
    const rec = await plugin({ ...b.env, ISKRON_KEEPALIVE_MS: 300 }, { faults });
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    await rootHolds(rec, b);
    return rec;
  };
  const rec = await run("keepalive-leftover", { removeFails: 2 });
  try {
    const removes = () => rec.updates.filter((u) => u.remove?.sessionID === "ka-1");
    await until(() => removes().length === 3, "two failed removes, then the next tick's");
    assert.match(rec.said(), /каталог продлён, служебная сессия ka-1 не удалена[\s\S]*повторю/);
    assert.doesNotMatch(rec.said(), /каталог не продлён/);
  } finally {
    await rec.stop();
  }
  const blind = await run("keepalive-noid", { createNoId: true });
  try {
    await until(
      () => /id служебной сессии из ответа create не разобран/.test(blind.said()),
      "the loud word",
    );
    assert.match(blind.said(), /\[iskron\/error\]/);
    assert.ok(!blind.updates.some((u) => u.remove), "nothing to remove without an id");
  } finally {
    await blind.stop();
  }
});

// Re-review of #334: with cleanup ahead of the extension, a remove that never succeeds
// (or no remove at all) stopped the creates — the location went at the next term, in
// silence. The extension goes every term whatever the cleanup does, and nothing rejects.
test("keepalive: a remove that always fails or is absent never stops the extension; no unhandled rejection", async () => {
  const rejections = [];
  const onRejection = (e) => rejections.push(e);
  process.on("unhandledRejection", onRejection);
  try {
    for (const [name, faults] of [
      ["keepalive-refused", { removeFails: Infinity }],
      ["keepalive-noremove", { noRemove: true }],
    ]) {
      const b = bridgeEnv(name, { FB_TOOLS: LEAD_TOOLS });
      const rec = await plugin({ ...b.env, ISKRON_KEEPALIVE_MS: 200 }, { faults });
      try {
        await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
        await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
        await rootHolds(rec, b);
        const creates = () => rec.updates.filter((u) => u.create).length;
        await until(() => creates() >= 4, `${name}: a create every term`);
        if (faults.noRemove) {
          const said = rec.said().match(/нет remove/g) ?? [];
          assert.equal(said.length, 1, "no remove — said once, loudly");
          assert.match(rec.said(), /\[iskron\/error\][^\n]*нет remove/);
        } else assert.doesNotMatch(rec.said(), /такт продления каталога сорвался/);
      } finally {
        await rec.stop();
      }
    }
    await delay(100);
    assert.deepEqual(rejections, [], "no unhandled rejection");
  } finally {
    process.off("unhandledRejection", onRejection);
  }
});

// The helper session's own session.created is not the root's activity: it must not
// make its root the freshest one, where frames of a bridge nobody owns go.
test("keepalive: the helper session's birth does not refresh its root for ownerless frames", async () => {
  const b = bridgeEnv("keepalive-seen");
  const rec = await plugin(b.env, {
    sessions: [
      { id: "old", time: { updated: 1 } },
      { id: "fresh", time: { updated: 5 } },
      { id: "ka-x", parentID: "old" },
    ],
  });
  try {
    await serverTools(rec);
    rec.emit({ type: "session.created", data: { sessionID: "old" } });
    await delay(50); // seen is stamped in ms: apart, or a tie keeps the first
    rec.emit({ type: "session.created", data: { sessionID: "fresh" } });
    await delay(50);
    const title = "iskron: каталог держит место";
    rec.emit({ type: "session.created", data: { sessionID: "ka-x", parentID: "old", title } });
    await delay(50);
    appendFileSync(b.events, event("frame", { frame: { type: "message", body: "x" }, raw: "" }));
    await until(() => rec.prompts.length === 1, "the frame to be prompted");
    assert.equal(rec.prompts[0].sessionID, "fresh", "the helper's birth refreshed no root");
  } finally {
    await rec.stop();
  }
});

// The bridge cuts the base of a satellite's name under the server's 48-sign limit
// (bridge/satellite.ts): a root place longer than 42 signs gives «<cut base>.sub-1».
// The plugin knows its satellite by the bridge's own rule, not by a prefix.
test("a satellite of a root place with a long name — its base cut by the bridge — is still its satellite: its end takes it down", async () => {
  const root = { ...ROOT_PLACE, name: "host-machine.a-very-long-repository-name.opus-5-5" };
  const cut = `${root.name.slice(0, 48 - ".sub-1".length).replace(/[-._]+$/, "")}.sub-1`;
  assert.ok(!cut.startsWith(`${root.name}.sub-`), "the probe's name is cut indeed");
  const { rec, childPid } = await leadChild("lead-long", {}, root, cut);
  try {
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the satellite's bridge to go with its end");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.doesNotMatch(rec.said(), /не спутником/, "taken down as a satellite");
  } finally {
    await rec.stop();
  }
});

test("a child that leaves its place by the outcome is ended at its turn's end: its bridge goes, no plugin word into the parent, its writes are refused", async () => {
  const { rec, childPid, sent } = await leadChild("lead-leave");
  try {
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    await delay(300);
    assert.ok(alive(childPid), "a leave said mid-turn waits for the turn's end and its text");
    rec.emit({
      type: "session.text.ended",
      data: { sessionID: "child", text: "Итог: мост починен." },
    });
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "child" } });
    await until(() => !alive(childPid), "the child's bridge to go with its leave");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /^ушёл с места по исходу$/);
    assert.ok(
      !rec.synthetics.some((s) => /сдал ход/.test(s.text)),
      "the last turn is the end, not a turn",
    );
    const before = sent().length;
    await assert.rejects(
      rec.call("iskron_case", { action: "say" }, "child"),
      /дочерняя сессия кончена/,
    );
    assert.equal(sent().length, before, "the refused write reached no bridge");
  } finally {
    await rec.stop();
  }
});

test("a one-shot child launched into a case is ended by leaving that case — and not by leaving another", async () => {
  const calls = join(SANDBOX, "lead-oneshot.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("lead-oneshot", {
    FB_CALLS: calls,
    FB_TOOLS: LEAD_TOOLS,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "#2816" }, "root");
    await until(() => /мост держит место/.test(rec.said()), "the root's held word");
    await rec.prompt("child", "start @nks/nks-dev #48 дело №77\nБриф: проверь.");
    const childPid = pidsOf(b.log)[1];
    await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "join", room: "#80" }, "child");
    await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "leave", room: "#80" }, "child");
    await delay(300);
    assert.ok(alive(childPid), "leaving another case is not the outcome");
    await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "leave", room: "№77" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go with leaving its case");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /вышел из дела №77 по исходу/);
  } finally {
    await rec.stop();
  }
});

// A leave without a room leaves every case — the whole outcome, like a leave of the place.
// #6550 rule 2 (variant A, the owner's choice): a subagent speaks only by its own
// satellite. The three cases of the scouting: a root holding no place — the child's
// stand is refused, not an ordinary place; a child that never stood — its write is
// refused whether the root holds a place (it would be signed by the parent's) or not;
// its reads go by the root's bridge.
async function childUnder(name, rootHolds, more = []) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_TOOLS: fakeTools([...LEAD_NAMES, ...more]) });
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
  });
  await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
  if (rootHolds) {
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    appendFileSync(
      `${b.events}.${pidOf(b.log)}`,
      event("held", { key: "k-root", place: ROOT_PLACE }),
    );
    await until(() => /мост держит место k-root/.test(rec.said()), "the root's held word");
  } else await rec.call("iskron_look", { realm: "nks-dev", node_id: "1" }, "root");
  return { rec, calls, b };
}

test("rule 2: under a root holding no place, a child's stand is refused aloud — no ordinary place, no bridge of its own", async () => {
  const { rec, calls, b } = await childUnder("rule2-stand", false);
  try {
    const bridges = pidsOf(b.log).length;
    await assert.rejects(
      rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child"),
      /место родителя неизвестно/,
    );
    assert.equal(pidsOf(b.log).length, bridges, "no bridge raised for the child");
    assert.ok(!callsIn(calls).some((c) => c.name === "iskron_stand"), "no stand went out");
  } finally {
    await rec.stop();
  }
});

// #6550 rule 6: a session without a confirmed place does not get the human's identity as
// its own — not by the root's bridge either: iskron_me and the admin's reads of people
// are refused to a child without a satellite; graph reads still go by the root's bridge.
test("rule 6: a child without a satellite is refused the human's identity — iskron_me, admin's people reads — while it reads the graph", async () => {
  const { rec, calls } = await childUnder("rule6-identity", true, [
    "iskron_me",
    "iskron_admin",
    "iskron_org",
  ]);
  try {
    const before = callsIn(calls).length;
    for (const [name, action] of [
      ["iskron_me", "whoami"],
      ["iskron_me", "kartas"],
      ["iskron_admin", "search_users"],
      ["iskron_admin", "access"],
      ["iskron_admin", "list_members"],
      ["iskron_admin", "user_webhooks"],
      ["iskron_org", "list"],
      ["iskron_org", "get"],
      ["iskron_org", "realms"],
      ["iskron_org", "list_members"],
      ["iskron_org", "list_grants"],
    ])
      await assert.rejects(
        rec.call(name, { realm: "nks-dev", action }, "child"),
        /личность человека/,
        `${name} ${action}`,
      );
    assert.equal(callsIn(calls).length, before, "no identity read reached a bridge");
    await rec.call("iskron_me", { action: "?" }, "child"); // справка — не личность
    await rec.call("iskron_org", { action: "?" }, "child");
    await rec.call("iskron_look", { realm: "nks-dev", node_id: "42" }, "child");
    assert.equal(
      callsIn(calls).at(-1).name,
      "iskron_look",
      "the graph is read by the root's bridge",
    );
    await rec.call("iskron_me", { action: "whoami" }, "root"); // корню — своё
  } finally {
    await rec.stop();
  }
});

// A scout without a satellite reads the case and the channel (seen live: read and history
// were refused as writes, 7.2.3). It reads by the root's bridge — and a case history must
// not move the ROOT's cursor: the plugin sends it with keep_cursor.
test("rule 2: a child without a satellite reads the case and the channel by the root's bridge, the root's cursor untouched; its say is refused", async () => {
  const { rec, calls } = await childUnder("rule2-reads", true);
  try {
    const reads = [
      ["iskron_case", { realm: "nks-dev", action: "read", room: "#77" }],
      ["iskron_case", { realm: "nks-dev", action: "history", room: "#77" }],
      ["iskron_case", { realm: "nks-dev", action: "mine" }],
      ["iskron_case", { realm: "nks-dev", action: "?" }],
      ["iskron_channel", { realm: "nks-dev", action: "history" }],
      ["iskron_channel", { realm: "nks-dev", action: "sessions" }],
    ];
    for (const [name, args] of reads) await rec.call(name, args, "child");
    const sent = callsIn(calls).filter(
      (c) => c.name === "iskron_case" || c.name === "iskron_channel",
    );
    assert.equal(sent.length, reads.length, "every read went out");
    const history = sent.find((c) => c.name === "iskron_case" && c.arguments.action === "history");
    assert.equal(history.arguments.keep_cursor, true, "the root's cursor is not moved");
    await assert.rejects(
      rec.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77", text: "x" }, "child"),
      /только своим местом-спутником/,
    );
  } finally {
    await rec.stop();
  }
});

for (const rootHolds of [true, false])
  test(`rule 2: a child that never stood cannot write by the root's bridge (root ${rootHolds ? "holding a place" : "without a place"}); it reads by it`, async () => {
    const { rec, calls } = await childUnder(`rule2-write-${rootHolds}`, rootHolds);
    try {
      const before = callsIn(calls).length;
      await assert.rejects(
        rec.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child"),
        rootHolds ? /ушёл бы местом родителя host\.repo\.opus-5/ : /место родителя неизвестно/,
      );
      assert.equal(callsIn(calls).length, before, "the refused write reached no bridge");
      await rec.call("iskron_look", { realm: "nks-dev", node_id: "42" }, "child");
      assert.equal(callsIn(calls).at(-1).name, "iskron_look", "the read goes by the root's bridge");
    } finally {
      await rec.stop();
    }
  });

// Case №147 [106]: «?» is help only for a tool that declares action; elsewhere the server
// drops the stray argument and runs the write — by the root's bridge, signed by its place.
test('rule 2: a child without a satellite is refused a stray action "?" on a tool without action; the case\'s "?" goes by the root\'s bridge', async () => {
  const { rec, calls } = await childUnder("rule2-ask", true, [
    "iskron_update",
    "iskron_add_phenomenon",
  ]);
  try {
    const before = callsIn(calls).length;
    for (const tool of ["iskron_update", "iskron_add_phenomenon"])
      await assert.rejects(
        rec.call(tool, { realm: "nks-dev", action: "?" }, "child"),
        /ушёл бы местом родителя host\.repo\.opus-5/,
      );
    assert.equal(callsIn(calls).length, before, "the refused writes reached no bridge");
    await rec.call("iskron_case", { realm: "nks-dev", action: "?" }, "child");
    assert.equal(callsIn(calls).at(-1).name, "iskron_case", "the help goes by the root's bridge");
  } finally {
    await rec.stop();
  }
});

test("iskron_room does not join or end a child's errand case", async () => {
  const { rec, childPid } = await leadChild("lead-no-room-synonym", {
    FB_TOOLS: fakeTools([...LEAD_NAMES, "iskron_room"]),
  });
  try {
    await rec.call("iskron_room", { action: "join", room: "№80" }, "child");
    await rec.call("iskron_case", { action: "join", room: "№77" }, "child");
    for (const args of [{ action: "leave", room: "№77" }, { action: "leave" }]) {
      await rec.call("iskron_room", args, "child");
      await delay(300);
      assert.ok(alive(childPid), "iskron_room must not end the satellite");
      assert.equal(ends(rec).length, 0, "no errand outcome sent to the parent");
    }
    await rec.call("iskron_case", { action: "leave", room: "№77" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "iskron_case to end the child's errand");
    await until(() => endsSaid(rec).length === 1, "the child's end by the case leave");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
  } finally {
    await rec.stop();
  }
});

test("iskron_room reads are not case reads by the parent's bridge or after an errand ends", async () => {
  const { rec } = await childUnder("reads-no-room-synonym", true, ["iskron_room"]);
  try {
    for (const action of ["read", "history", "mine", "at"])
      await assert.rejects(
        rec.call("iskron_room", { action, room: "№77" }, "child"),
        /только своим местом-спутником/,
      );
    await rec.call("iskron_case", { action: "history", room: "№77" }, "child");
  } finally {
    await rec.stop();
  }
  const lead = await leadChild("ended-no-room-synonym", {
    FB_TOOLS: fakeTools([...LEAD_NAMES, "iskron_room"]),
  });
  try {
    await lead.rec.call("iskron_case", { action: "leave" }, "child");
    settle(lead.rec);
    await until(() => !alive(lead.childPid), "the child's bridge to end");
    for (const action of ["read", "history", "mine", "at"])
      await assert.rejects(lead.rec.call("iskron_room", { action }, "child"), /сессия кончена/);
    await lead.rec.call("iskron_case", { action: "history", room: "№77" }, "child");
  } finally {
    await lead.rec.stop();
  }
});

test("a child's case leave without a room ends it", async () => {
  const { rec, childPid } = await leadChild("lead-leave-all");
  try {
    await rec.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, "child");
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go with leaving all its cases");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /ушёл из дел по исходу/);
  } finally {
    await rec.stop();
  }
});

// #7505: the plugin answered «отпущен» while the seat stayed on the board «живой · слушает» —
// taken off only by a second revoke with the role. The child ends first (its bridge leaves its
// cases and revokes), then the launcher's own revoke goes to the platform by the launcher's
// bridge with the seat's role: one word takes the seat off. Nothing is laid into the child.
test("the launcher's revoke of its child's place ends the child for good: the child's end, then the launcher's revoke with the role on the platform; no word into the child, and it cannot stand again", async () => {
  const { b, rec, rootPid, childPid, sent } = await leadChild("lead-release");
  try {
    rec.emit({ type: "session.text.ended", data: { sessionID: "child", text: "наполовину" } });
    await delay(50); // the child's text is taken before the launcher's later word
    const word = await rec.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    await until(() => !alive(childPid), "the child's bridge to go on the launcher's word");
    assert.ok(alive(rootPid), "the launcher's bridge stays");
    const revokes = sent().filter((c) => c.pid === rootPid && c.arguments.action === "revoke");
    assert.equal(revokes.length, 1, "the launcher's revoke went to the platform once");
    assert.deepEqual(
      [revokes[0].arguments.standing, revokes[0].arguments.karta],
      [`@me:${SUB}`, ROOT_PLACE.karta],
      "the revoke names the seat and its role",
    );
    assert.match(word.content, /отпущен[\s\S]*место снято/);
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /отпущен словом запустившего/);
    await delay(200);
    assert.deepEqual(
      [...rec.prompts, ...rec.synthetics].filter((p) => p.sessionID === "child"),
      [],
      "no word into the released child — it would wake it",
    );
    const bridges = pidsOf(b.log).length;
    await assert.rejects(
      rec.call("iskron_stand", { realm: "nks-dev" }, "child"),
      /отпустил эту дочернюю сессию/,
    );
    await assert.rejects(rec.call("iskron_case", { action: "say" }, "child"), /отпустил/);
    assert.equal(pidsOf(b.log).length, bridges, "no bridge raised for the released child");
    await delay(300);
    assert.equal(endsSaid(rec).length, 1, "it is not a lead again");
  } finally {
    await rec.stop();
  }
});

// #7621, #7505: the child's bridge could not end its seat and named it by its id; the name is
// `.sub-1`, which a newer satellite may hold by now. The launcher's revoke goes by that id — the
// child's own seat — never by the name.
test("the launcher's revoke of a seat its child's bridge left names the child's seat id, not the repeated name", async () => {
  const id = "r5/s1002";
  const seats = JSON.stringify([{ ...ROOT_PLACE, name: SUB, id }]);
  const { rec, rootPid, childPid, sent } = await leadChild("lead-release-id", {
    FB_END_FAILED: SUB,
    FB_END_SEATS: seats,
  });
  try {
    const word = await rec.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    await until(() => !alive(childPid), "the child's bridge to go");
    const revokes = sent().filter((c) => c.pid === rootPid && c.arguments.action === "revoke");
    assert.equal(revokes.length, 1, JSON.stringify(revokes));
    // standing=s<N> in the seat's own graph; `channel` names a channel, never a seat (#15404).
    assert.equal(revokes[0].arguments.standing, "s1002", JSON.stringify(revokes[0]));
    assert.equal(revokes[0].arguments.realm, "r5", JSON.stringify(revokes[0]));
    assert.equal(revokes[0].arguments.channel, undefined, JSON.stringify(revokes[0]));
    assert.equal(revokes[0].arguments.karta, ROOT_PLACE.karta);
    assert.match(word.content, /отпущен/);
  } finally {
    await rec.stop();
  }
});

test("the launcher's revoke the platform refuses is a loud refusal of the launcher's call, not «отпущен»", async () => {
  const { b, rec, childPid } = await leadChild("lead-release-refused");
  try {
    writeFileSync(`${b.reply}.iskron_channel`, "__ERROR__403 нет права на это место");
    await assert.rejects(
      rec.call("iskron_channel", { realm: "nks-dev", action: "revoke", standing: SUB }, "root"),
      /место НЕ снято[\s\S]*403 нет права/,
    );
    await until(() => !alive(childPid), "the child is ended all the same");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
  } finally {
    await rec.stop();
  }
});

// Review of №652 (P2): any refusal saying «не найден» passed for a seat already off — a missing
// role or graph too. Only the api's word about the seat itself (404 without a rule, 410,
// standing_not_held) is «already off»; the rest is a loud «место НЕ снято».
test("the launcher's revoke refused for a missing role is loud — «не найден» prose is no seat already off; only the seat's own refusal is", async () => {
  const { b, rec } = await leadChild("lead-release-role-missing");
  try {
    writeFileSync(
      `${b.reply}.iskron_channel`,
      "__REFUSAL__404 karta_not_found Роль #931 не найдена",
    );
    await assert.rejects(
      rec.call("iskron_channel", { realm: "nks-dev", action: "revoke", standing: SUB }, "root"),
      /место НЕ снято[\s\S]*Роль #931 не найдена/,
    );
  } finally {
    await rec.stop();
  }
  const gone = await leadChild("lead-release-seat-gone");
  try {
    writeFileSync(`${gone.b.reply}.iskron_channel`, "__REFUSAL__404 - Место не найдено");
    const word = await gone.rec.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: SUB },
      "root",
    );
    assert.match(word.content, /отпущен[\s\S]*место снято/);
  } finally {
    await gone.rec.stop();
  }
});

// api 0.124.0 (#7599): a revoke of a seat that is not there is refused by rule — 404
// standing_not_found or 410 standing_already_ended; both are «already off», not «НЕ снято».
for (const [status, rule] of [
  [404, "standing_not_found"],
  [410, "standing_already_ended"],
])
  test(`the launcher's revoke refused ${status} ${rule} (api 0.124.0) is «отпущен», the seat off — no «НЕ снято»`, async () => {
    const { b, rec } = await leadChild(`lead-release-${rule}`);
    try {
      writeFileSync(`${b.reply}.iskron_channel`, `__REFUSAL__${status} ${rule} Rejected.`);
      const word = await rec.call(
        "iskron_channel",
        { realm: "nks-dev", action: "revoke", standing: SUB },
        "root",
      );
      assert.match(word.content, /отпущен[\s\S]*место снято/);
      assert.doesNotMatch(word.content, /НЕ снято/);
    } finally {
      await rec.stop();
    }
  });

// #7599 (live run): the child's bridge revoked its seat at its run's end, then the launcher's
// revoke met «no standing named …» and the plugin said «место НЕ снято… повтори», nesting the
// platform's list of the role's seats with a revoke for the launcher's own main seat. A seat the
// child's bridge revoked itself is not revoked again; a real refusal names only the satellite.
const ROLE_SEATS = `\nМеста роли #931:\n- ${ROOT_PLACE.name} (id 77): iskron_channel(action="revoke", channel="77")`;

test("the launcher's revoke after the child's bridge revoked its seat itself: no second revoke, «отпущен», no «НЕ снято» and no foreign call", async () => {
  const { b, rec, rootPid, childPid, sent } = await leadChild("lead-release-self-off", {
    FB_END_REVOKED: `${SUB_PLACE.realm}|#${SUB_PLACE.karta}|${SUB}`,
  });
  try {
    writeFileSync(`${b.reply}.iskron_channel`, `__ERROR__no standing named ${SUB}${ROLE_SEATS}`);
    const word = await rec.call(
      "iskron_channel",
      { realm: SUB_PLACE.realm, action: "revoke", standing: SUB },
      "root",
    );
    assert.match(word.content, /отпущен[\s\S]*место снято/);
    await until(() => !alive(childPid), "the child's bridge to go");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    await delay(300);
    const launcher = sent().filter((c) => c.pid === rootPid && c.arguments.action === "revoke");
    assert.deepEqual(launcher, [], "the seat its bridge revoked is not revoked again");
    const words = rec.synthetics.filter((s) => s.sessionID === "root").map((s) => s.text);
    assert.doesNotMatch(words.join("\n"), /НЕ снято|не снято|повтори|channel="77"/);
  } finally {
    await rec.stop();
  }
});

// №3622 F1: simulated end receipt, not a live API envelope. Receipt shape is the
// 7.34.1 fake-bridge iskron/end contract; r5 is the caller spelling in №3621 [10].
// The receipt confirms this exact seat. Bare refusal prose by itself confirms nothing.
for (const realm of [SUB_PLACE.realm, "r5"])
  test(`3622 F1 confirmed canonical end receipt with caller realm ${realm}`, async () => {
    const { b, rec, rootPid, childPid, sent } = await leadChild(
      `3622-f1-${realm === "r5" ? "short" : "canonical"}`,
      {
        FB_END_REVOKED: `${SUB_PLACE.realm}|#${SUB_PLACE.karta}|${SUB}`,
      },
    );
    try {
      writeFileSync(`${b.reply}.iskron_channel`, `__ERROR__no standing named ${SUB}`);
      const result = await rec
        .call("iskron_channel", { realm, action: "revoke", standing: SUB }, "root")
        .then(
          (word) => ({ word }),
          (error) => ({ error }),
        );
      await until(() => !alive(childPid), "the confirmed child's bridge to end");
      assert.deepEqual(
        sent().filter((c) => c.pid === rootPid && c.arguments.action === "revoke"),
        [],
        "F1: a confirmed end of this seat must not send a second revoke for its r5 alias",
      );
      assert.ifError(result.error);
      assert.doesNotMatch(result.word.content, /НЕ снято|висит|повтори/);
    } finally {
      await rec.stop();
    }
  });

test("3622 F1 no end confirmation and no-such-name prose remains unknown", async () => {
  const { b, rec } = await leadChild("3622-f1-unknown", { FB_END_FAILED: SUB });
  try {
    writeFileSync(`${b.reply}.iskron_channel`, `__ERROR__no standing named ${SUB}`);
    await assert.rejects(
      rec.call("iskron_channel", { realm: "r5", action: "revoke", standing: SUB }, "root"),
      /место НЕ снято[\s\S]*no standing named/,
      "bare prose without a confirmed end receipt must not become proof of removal",
    );
  } finally {
    await rec.stop();
  }
});

// №3622 F2: a late cleanup of run A addressed by A's session leaves run B, now on A's
// reused .sub-N name, alive. A revoke by the name itself is the current holder's —
// a name is no generation on the wire (№3713), so that case is no probe here.
test("3622 F2 late cleanup of run A by its session leaves reused-name run B alive", async () => {
  const runA = "ses_3622_11111111-1111-4111-8111-111111111111";
  const runB = "ses_3622_22222222-2222-4222-8222-222222222222";
  const reused = { ...SUB_PLACE, name: `${ROOT_PLACE.name}.sub-3` };
  const b = bridgeEnv("3622-f2-session", { FB_TOOLS: LEAD_TOOLS });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: runA, parentID: "root", location: { directory: "/work/child" } },
      { id: runB, parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    await rootHolds(rec, b);
    await rec.call("iskron_stand", { realm: "nks-dev" }, runA);
    const pidA = pidsOf(b.log)[1];
    appendFileSync(`${b.events}.${pidA}`, event("held", { key: "k-run-a", place: reused }));
    await until(() => /мост держит место k-run-a/.test(rec.said()), "A held");
    await rec.call("iskron_channel", { realm: reused.realm, action: "leave" }, runA);
    settle(rec, runA);
    await until(() => !alive(pidA), "A ended before B starts");
    await rec.call("iskron_stand", { realm: "nks-dev" }, runB);
    const pidB = pidsOf(b.log)[2];
    appendFileSync(`${b.events}.${pidB}`, event("held", { key: "k-run-b", place: reused }));
    await until(() => /мост держит место k-run-b/.test(rec.said()), "B held same name");
    await rec.call(
      "iskron_channel",
      { realm: reused.realm, action: "revoke", standing: runA },
      "root",
    );
    assert.ok(
      alive(pidB),
      "F2: late cleanup owned by A must not close B's bridge at the reused name",
    );
    await assert.doesNotReject(
      rec.call("iskron_stand", { realm: "nks-dev" }, runB),
      "F2: B must not be sealed by cleanup of A",
    );
  } finally {
    await rec.stop();
  }
});

test("a real refusal of the launcher's revoke is loud, and its hint names only the satellite — never the launcher's own seat from the platform's list", async () => {
  const { b, rec } = await leadChild("lead-release-refused-list", { FB_END_FAILED: SUB });
  try {
    writeFileSync(
      `${b.reply}.iskron_channel`,
      `__REFUSAL__404 karta_not_found Роль #931 не найдена${ROLE_SEATS}`,
    );
    const err = await rec
      .call("iskron_channel", { realm: "nks-dev", action: "revoke", standing: SUB }, "root")
      .then(
        () => assert.fail("the refusal must be loud"),
        (e) => e,
      );
    assert.match(err.message, /место НЕ снято[\s\S]*Роль #931 не найдена/);
    assert.match(err.message, new RegExp(`standing="${SUB.replace(/\./g, "\\.")}"`));
    assert.doesNotMatch(err.message, /channel="77"|id 77/);
    assert.doesNotMatch(err.message, /host\.repo\.opus-5(?!\.sub-1)/, "the launcher's own seat");
  } finally {
    await rec.stop();
  }
});

// №680 review: a busy line alone is one only while the child's bridge holds a seat — the first
// stand with a status takes the seat and names the child's model; and when the harness names
// no model (session.get fails), the satellite has none — not the agent's word for it.
test("a child's first stand with a status names its model, and so does a status in a graph it holds no seat in, but not one in a graph it holds a seat beside in; a harness without the model gives none, not the agent's", async () => {
  const calls = join(SANDBOX, "sat-model.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("sat-model", {
    FB_CALLS: calls,
    FB_TOOLS: LEAD_TOOLS,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const mute = { id: "c2", parentID: "root" };
  // The harness's answer for c2 fails where the model is read: session.get refused it.
  Object.defineProperty(mute, "model", {
    get: () => {
      throw new Error("session.get refused");
    },
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", model: { id: "claude-opus-5-5" } },
      { id: "c1", parentID: "root", model: { id: "gpt-6.1-sol" } },
      mute,
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "#931" }, "root");
    await until(() => /мост держит место/.test(rec.said()), "the root's held word");
    const stand = (s, a) => rec.call("iskron_stand", { realm: "@nks/nks-dev", ...a }, s);
    await stand("c1", { status: "чиню" });
    await until(() => (rec.said().match(/мост держит место/g) ?? []).length > 1, "c1 held");
    await stand("c1", { status: "дальше" });
    // A seat in another graph: the bridge takes it on the full path — with the model.
    await stand("c1", { realm: "@nks/drugoy", karta: "#931", status: "там" });
    // Now a seat beside the one in @nks/nks-dev: a status there again is the busy line alone.
    await stand("c1", { realm: "@nks/drugoy", status: "там же" });
    await stand("c2", { model: "agent-says" });
    const sat = readFileSync(calls, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron_stand" && c.arguments.satellite_of)
      .map((c) => [c.arguments.status ?? null, c.arguments.model ?? null]);
    assert.deepEqual(sat, [
      ["чиню", "gpt-6.1-sol"],
      ["дальше", null],
      ["там", "gpt-6.1-sol"],
      ["там же", null],
      [null, null],
    ]);
  } finally {
    await rec.stop();
  }
});

// #7505 (1): the child handed in its outcome and left its case; the launcher's word sent in the
// middle of its work and held until its turn's end went into its session and woke it — it came
// back with the same seat into the case. From the leave on, nothing goes into the child's session:
// not a frame, a case pile, a wake-up or stale batch, nor a tact held for its busy turn.
test("an ended lead is woken by nothing: frames, piles, batches and a held tact after its leave go to the journal", async () => {
  const { b, rec, childPid } = await leadChild("lead-ended-quiet", {}, ROOT_PLACE, SUB);
  const own = (p) => p.sessionID === "child";
  try {
    rec.emit({ type: "session.status", data: { sessionID: "child", status: { type: "busy" } } });
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    await delay(100);
    appendFileSync(`${b.events}.${childPid}`, tactBurst(1)); // waits for the busy turn's end
    await delay(200);
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave" }, "child");
    for (const e of [
      event("frame", { frame: frame("слово запустившего посреди работы"), raw: "" }),
      event("frame", { frame: addressed(601, ME, "defer"), raw: "" }),
      event("backlog", { frames: [{ id: "w1" }], text: "Побудка: кадров 1\n\nслово" }),
      event("stale", { text: "лежалое слово" }),
    ])
      appendFileSync(`${b.events}.${childPid}`, e);
    await delay(BATCH_MS * 4);
    rec.emit({ type: "session.text.ended", data: { sessionID: "child", text: "Итог: готово." } });
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "child" } });
    rec.emit({ type: "session.idle", data: { sessionID: "child" } });
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    await until(() => !alive(childPid), "the child's bridge to go");
    await delay(300);
    assert.deepEqual(
      [...rec.prompts, ...rec.synthetics].filter(own),
      [],
      "nothing laid into the ended child",
    );
    assert.match(rec.said(), /не вложен — субагент сессии child кончен/);
    assert.match(rec.said(), /запись дела остаётся в деле \(iskron_case history\)/);
    assert.ok(
      !rec.said().includes("iskron_channel history"),
      "no pointer to the channel log the server drops (#7636)",
    );
  } finally {
    await rec.stop();
  }
});

// Review of №652 (P1): a nested lead's outcome went to its parent straight as a waking synthetic,
// past the channel's ban — the launcher revoked the child, the grandchild ended, and its «КОНЧЕН»
// woke the ended child. An ended parent gets nothing; the plugin has no end word of its own any
// more (#11362 п.6) — the grandchild's end lays nothing anywhere.
test("a grandchild's end under an ended child lays nothing into the child, nor a plugin word anywhere", async () => {
  const { rec, pids } = await lineage(
    "lead-grand-outcome",
    (_, i) => `${ROOT_PLACE.name}.sub-${i}`,
  );
  const child = (p) => p.sessionID === "child";
  try {
    await rec.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    await until(() => !alive(pids.child), "the child's bridge to go on the launcher's word");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    rec.emit({ type: "session.text.ended", data: { sessionID: "grand", text: "Итог внука." } });
    await delay(50);
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave" }, "grand");
    settle(rec, "grand");
    await until(() => !alive(pids.grand), "the grandchild's bridge to go with its leave");
    await until(() => endsSaid(rec).length === 2, "the grandchild's end");
    await delay(300);
    assert.deepEqual(
      [...rec.prompts, ...rec.synthetics].filter(child),
      [],
      "nothing laid into the ended child — it would wake it",
    );
    assert.deepEqual(ends(rec), [], "no plugin end word anywhere");
  } finally {
    await rec.stop();
  }
});

// Review of №652, round 6 (P1): «ended» lived in one plugin instance, while OpenCode holds an
// instance per location (#4266) — the grandchild served by another location's instance laid its
// outcome into its revoked parent's session with resume. The end is seen by every instance.
test("a grandchild in another location's instance ends after its parent's revoke: nothing into the ended parent, no plugin word anywhere", async () => {
  const calls = join(SANDBOX, "lead-grand-two.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("lead-grand-two", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const sessions = [
    { id: "root", location: LOC_A },
    { id: "child", parentID: "root", location: LOC_A },
    { id: "grand", parentID: "child", location: LOC_B },
  ];
  const A = await plugin(b.env, { location: LOC_A, sessions });
  const B = await plugin(b.env, { location: LOC_B, sessions, keepMarker: true });
  const child = (p) => p.sessionID === "child";
  try {
    await until(() => A.tools().has("iskron_case") && B.tools().has("iskron_case"), "tools", 8000);
    A.emit({ type: "session.created", data: { sessionID: "child", parentID: "root" } });
    B.emit({ type: "session.created", data: { sessionID: "grand", parentID: "child" } });
    await A.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    await rootHolds(A, b, { pid: callsIn(calls).at(-1).pid });
    const pids = {};
    for (const [i, s, rec] of [
      [1, "child", A],
      [2, "grand", B],
    ]) {
      await rec.call("iskron_stand", { realm: "nks-dev" }, s);
      pids[s] = callsIn(calls).at(-1).pid;
      const place = { ...ROOT_PLACE, name: `${ROOT_PLACE.name}.sub-${i}` };
      appendFileSync(`${b.events}.${pids[s]}`, event("held", { key: `k-${s}`, place }));
      await until(() => rec.said().includes(`мост держит место k-${s}`), `${s}'s held word`);
    }
    await A.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    await until(() => !alive(pids.child), "the child's bridge to go on the launcher's word");
    await until(() => endsSaid(A).length === 1, "the child's end");
    B.emit({ type: "session.text.ended", data: { sessionID: "grand", text: "Итог внука B." } });
    await delay(50);
    await B.call("iskron_case", { realm: "nks-dev", action: "leave" }, "grand");
    settle(B, "grand");
    await until(() => !alive(pids.grand), "the grandchild's bridge to go with its leave");
    // A's capture holds B's lines too (opencode-kit chains them): both ends, in either instance.
    await until(() => endsSaid(A).length === 2, "the grandchild's end");
    await delay(300);
    assert.deepEqual(
      [...A.prompts, ...A.synthetics, ...B.prompts, ...B.synthetics].filter(child),
      [],
      "nothing laid into the child ended in the other instance",
    );
    assert.deepEqual([...ends(A), ...ends(B)], [], "no plugin end word anywhere");
  } finally {
    await B.stop();
    await A.stop();
  }
});

// The end survives a plugin reload: the next instance reads it from disk; only a new explicit
// stand of the session lifts it.
test("a lead's end survives a plugin reload: a word about its subagent in the next instance goes past it to the live root", async () => {
  const { rec } = await leadChild("lead-end-reload");
  let first = rec;
  let next = null;
  try {
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    first = null;
    await rec.stop();
    for (const f of lostMarkers()) rmSync(f, { force: true }); // the root's return is not under test
    globalThis.__iskronEnded?.clear(); // as in a new process: only the record is read
    const b = bridgeEnv("lead-end-reload-next", { FB_TOOLS: LEAD_TOOLS });
    const dir = { directory: "/work/child" };
    next = await plugin(b.env, {
      keepMarker: true,
      location: dir,
      sessions: [
        { id: "root", location: { directory: "/work/root" } },
        { id: "child", parentID: "root", location: dir },
        { id: "grand", parentID: "child", location: dir },
      ],
    });
    await until(() => next.tools().has("iskron_case"), "the tools", 8000);
    // A word about the ended child's own subagent (waits.ts) — the teller reads the end from disk.
    next.emit({
      type: "session.execution.interrupted",
      data: { sessionID: "grand", reason: "shutdown" },
    });
    await until(() => next.synthetics.length === 1, "the word about the grandchild");
    await delay(300);
    assert.deepEqual(
      [...next.prompts, ...next.synthetics].filter((p) => p.sessionID === "child"),
      [],
      "nothing laid into the child ended before the reload",
    );
    assert.equal(next.synthetics[0].sessionID, "root", "the word goes to the live root");
  } finally {
    await next?.stop();
    await first?.stop();
  }
});

// #7505 (3): a word of the launcher to its working lead, with a stack that would hold it for
// the next turn, entered only after the child's outcome. It steers the running turn; the same
// stack from anyone else still goes the pile's way.
const launcher = { kind: "standing", standing: `@me:${ROOT_PLACE.name}`, name: "запустивший" };
/** A deferred case word addressed to the lead; author — its launcher, or undefined for another. */
const said = (entry_id, author, body) =>
  roomFrame("said", {
    entry_id,
    key: "said",
    stack: "defer",
    author,
    envelope: { addressee: ME },
    body,
  });

test("the launcher's word to its lead mid-turn steers the turn whatever its stack; another's addressed word keeps the pile", async () => {
  const { b, rec, childPid } = await leadChild("lead-steer-word");
  try {
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    appendFileSync(
      `${b.events}.${childPid}`,
      event("frame", { frame: said(611, launcher, "поправка запустившего"), raw: "" }),
    );
    await until(() => rec.prompts.some((p) => /поправка запустившего/.test(p.text)), "the word");
    const word = rec.prompts.find((p) => /поправка запустившего/.test(p.text));
    assert.deepEqual([word.sessionID, word.delivery], ["child", "steer"]);
    appendFileSync(
      `${b.events}.${childPid}`,
      event("frame", { frame: said(612, undefined, "слово соседа"), raw: "" }),
    );
    await until(() => rec.prompts.length === 2, "the neighbour's pile");
    assert.equal(rec.prompts[1].delivery, "queue", "another's deferred word keeps the pile");
  } finally {
    await rec.stop();
  }
});

/** The bridge's own wake-up window (backlog.ts) closed over the frames — its event as the bridge writes it. */
function wakeBatch(frames) {
  const window = new Backlog(() => false);
  let out = null;
  window.open(frames.length, (ev) => (out = ev));
  for (const f of frames) window.note(f);
  window.flushNow();
  return event("backlog", out);
}

// Review of №652, round 4 (P1): the launcher's word gathered with another's frame into the
// bridge's wake-up window left as a queued batch — after the lead's turn, able to wake it past
// its end. A batch with the launcher's word steers the running turn whole; a batch of others'
// frames stays queued; an ended lead gets neither.
test("a wake-up batch with the launcher's word steers its lead's turn; others' batch is queued; an ended lead gets none", async () => {
  const { b, rec, childPid } = await leadChild("lead-steer-batch");
  const own = () => rec.prompts.filter((p) => p.sessionID === "child");
  try {
    rec.emit({ type: "session.status", data: { sessionID: "child", status: { type: "busy" } } });
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    appendFileSync(
      `${b.events}.${childPid}`,
      wakeBatch([
        said(621, undefined, "слово соседа"),
        said(622, launcher, "поправка запустившего"),
      ]),
    );
    await until(() => own().length === 1, "the batch with the launcher's word");
    assert.match(own()[0].text, /поправка запустившего/);
    assert.match(own()[0].text, /слово соседа/, "the batch goes whole");
    assert.equal(own()[0].delivery, "steer", "the launcher's word in a batch steers the turn");
    appendFileSync(`${b.events}.${childPid}`, wakeBatch([said(623, undefined, "ещё сосед")]));
    await until(() => own().length === 2, "the batch of others' frames");
    assert.equal(own()[1].delivery, "queue", "a batch without the launcher's word stays queued");
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave" }, "child");
    appendFileSync(
      `${b.events}.${childPid}`,
      wakeBatch([said(624, launcher, "поздняя поправка"), said(625, undefined, "поздний сосед")]),
    );
    await until(() => /не вложен — субагент сессии child кончен/.test(rec.said()), "the journal");
    settle(rec); // the deferred end releases only after the late batch had its journal word
    await delay(300);
    assert.equal(own().length, 2, "nothing laid into the ended lead");
  } finally {
    await rec.stop();
  }
});

/** The bridge's stale batch (stalebatch.ts) over the frames — its event as the bridge writes it. */
function staleOf(frames) {
  const { text, keys } = staleBatch(frames, () => false);
  return event("stale", { frames, marks: keys, text });
}

// Round 5 of №652: the stale batch with the launcher's word still went queue — after the lead's
// turn, able to wake it past its end. One rule for every batch: with the launcher's word — steer.
test("a stale batch with the launcher's word steers its lead's turn; others' stale batch is queued", async () => {
  const { b, rec, childPid } = await leadChild("lead-steer-stale");
  const own = () => rec.prompts.filter((p) => p.sessionID === "child");
  try {
    rec.emit({ type: "session.status", data: { sessionID: "child", status: { type: "busy" } } });
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    appendFileSync(
      `${b.events}.${childPid}`,
      staleOf([said(631, undefined, "лежалый сосед"), said(632, launcher, "лежалая поправка")]),
    );
    await until(() => own().length === 1, "the stale batch with the launcher's word");
    assert.match(own()[0].text, /лежалая поправка/);
    assert.match(own()[0].text, /лежалый сосед/, "the batch goes whole");
    assert.equal(
      own()[0].delivery,
      "steer",
      "the launcher's word in a stale batch steers the turn",
    );
    appendFileSync(`${b.events}.${childPid}`, staleOf([said(633, undefined, "ещё лежалый")]));
    await until(() => own().length === 2, "the stale batch of others' frames");
    assert.equal(
      own()[1].delivery,
      "queue",
      "a stale batch without the launcher's word stays queued",
    );
  } finally {
    await rec.stop();
  }
});

// Review of №652, round 6 (P1): every satellite of a chain stands by the root's seat, and the
// launcher was read from it — the child's word to its own grandchild went queue, the root's
// steered. The launcher is the immediate parent session and its seat.
test("root → child → grand: the child's word to its grandchild steers its turn, the root's word is another's", async () => {
  const { b, rec, pids } = await lineage("lead-launcher-chain");
  const own = () => rec.prompts.filter((p) => p.sessionID === "grand");
  const byChild = { kind: "standing", standing: `@me:${ROOT_PLACE.name}.child`, name: "ребёнок" };
  try {
    rec.emit({ type: "session.status", data: { sessionID: "grand", status: { type: "busy" } } });
    rec.emit({ type: "session.execution.started", data: { sessionID: "grand" } });
    appendFileSync(
      `${b.events}.${pids.grand}`,
      event("frame", { frame: said(641, byChild, "поправка ребёнка"), raw: "" }),
    );
    await until(() => own().length === 1, "the child's word");
    assert.match(own()[0].text, /поправка ребёнка/);
    assert.equal(own()[0].delivery, "steer", "its launcher's word steers the grandchild's turn");
    appendFileSync(
      `${b.events}.${pids.grand}`,
      event("frame", { frame: said(642, launcher, "слово корня"), raw: "" }),
    );
    await until(() => own().length === 2, "the root's word");
    assert.equal(own()[1].delivery, "queue", "the root is not the grandchild's launcher");
    appendFileSync(
      `${b.events}.${pids.grand}`,
      wakeBatch([said(643, undefined, "сосед"), said(644, byChild, "ещё поправка ребёнка")]),
    );
    await until(() => own().length === 3, "the batch with the child's word");
    assert.equal(own()[2].delivery, "steer", "a batch with its launcher's word steers too");
  } finally {
    await rec.stop();
  }
});

// #7234: the child of two cases was ended by leaving the first it joined, mid-errand.
test("a lead child in two cases is not ended by leaving the first — only by leaving the last", async () => {
  const { rec, childPid } = await leadChild("lead-two-cases");
  try {
    for (const room of ["#77", "#80"])
      await rec.call("iskron_case", { realm: "nks-dev", action: "join", room }, "child");
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave", room: "№77" }, "child");
    await delay(300);
    assert.ok(alive(childPid), "leaving the first of two cases is no outcome");
    assert.equal(ends(rec).length, 0);
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave", room: "#80" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go with its last case");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /вышел из дела №80 по исходу/);
  } finally {
    await rec.stop();
  }
});

// Review of №652 (P1): the cases were keyed by number alone — №77 of two graphs was one case,
// and leaving it in one graph ended the errand in the other. A case is (graph, number).
test("a lead child in case №77 of two graphs is not ended by leaving it in one — only by leaving both", async () => {
  const { rec, childPid } = await leadChild("lead-two-graphs");
  try {
    await rec.call("iskron_case", { action: "join", room: "#77" }, "child"); // the seat's graph
    await rec.call(
      "iskron_case",
      { realm: "@nks/methodology", action: "join", room: "77" },
      "child",
    );
    await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "leave", room: "№77" }, "child");
    await delay(300);
    assert.ok(alive(childPid), "leaving №77 of one graph is no outcome while №77 of another lives");
    assert.equal(ends(rec).length, 0);
    await rec.call(
      "iskron_case",
      { realm: "@nks/methodology", action: "leave", room: "#77" },
      "child",
    );
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to go with its last case");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
  } finally {
    await rec.stop();
  }
});

// Review of №652, rounds 2 and 3: the plugin cannot tell by a spelling (r5, r6, @nks/nks-dev,
// slug) whether two cases are one. Whether a leave was the last is the platform's word: after
// it the plugin asks iskron_case mine through the child's bridge (the fake models the cases
// by graph identity, FB_REALMS).
const caseRun = async (name, steps, env = {}) => {
  const { rec, childPid } = await leadChild(name, env);
  try {
    for (const [action, realm, ended] of steps) {
      await rec.call("iskron_case", { realm, action, room: "#77" }, "child");
      if (ended) {
        settle(rec); // the leave rode in a live turn; its settlement is the end's release
        await until(() => !alive(childPid), `the child's bridge to go with ${action} ${realm}`);
        await until(() => endsSaid(rec).length === 1, "the child's end");
        assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
      } else if (action === "leave") {
        await delay(300);
        assert.ok(alive(childPid), `${action} ${realm} is no outcome`);
        assert.equal(ends(rec).length, 0);
      }
    }
  } finally {
    await rec.stop();
  }
};

test("a lead child in r5 №77 and @nks/methodology №77: leaving methodology is no end, leaving r5 is", () =>
  caseRun("lead-kinds-a", [
    ["join", "r5"],
    ["join", "@nks/methodology"],
    ["leave", "@nks/methodology"],
    ["leave", "r5", true],
  ]));

test("a lead child joined in r5 №77 ends by leaving @nks/nks-dev №77 — one graph, another spelling", () =>
  caseRun("lead-kinds-b", [
    ["join", "r5"],
    ["leave", "@nks/nks-dev", true],
  ]));

test("leaving @nks/nks-dev №77 takes the r5 entry, not @nks/methodology's — the end with methodology", () =>
  caseRun("lead-kinds-c", [
    ["join", "r5"],
    ["join", "@nks/methodology"],
    ["leave", "@nks/nks-dev"],
    ["leave", "@nks/methodology", true],
  ]));

test("a lead child in r5 №77 and r6 №77 is not ended by leaving @nks/nks-dev №77 — r6 is another graph", () =>
  caseRun("lead-aliases-1", [
    ["join", "r5"],
    ["join", "r6"],
    ["leave", "@nks/nks-dev"],
    ["leave", "r6", true],
  ]));

test("a lead child joined by r5 and @nks/nks-dev — one case — ends by leaving it once", () =>
  caseRun("lead-aliases-2", [
    ["join", "r5"],
    ["join", "@nks/nks-dev"],
    ["leave", "@nks/nks-dev", true],
  ]));

test("a lead child in №77 of two @-addressed graphs ends only by leaving both", () =>
  caseRun("lead-two-at-graphs", [
    ["join", "@nks/nks-dev"],
    ["join", "@nks/methodology"],
    ["leave", "@nks/nks-dev"],
    ["leave", "@nks/methodology", true],
  ]));

// The platform did not answer whether a case is left: the errand does not end on a guess — a
// false end is worse than an unfinished one; the launcher gets a warning that does not wake it.
test("the platform's mine refused after a lead's last leave: no end, a warning to the launcher without a wake", async () => {
  const { b, rec, childPid, sent } = await leadChild("lead-mine-fails");
  try {
    writeFileSync(`${b.reply}.mine`, "__ERROR__Отказано (503): нет связи");
    await rec.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, "child");
    await rec.call("iskron_case", { realm: "nks-dev", action: "leave", room: "#77" }, "child");
    await until(() => rec.synthetics.some((s) => /последнее ли/.test(s.text)), "the warning");
    const warn = rec.synthetics.find((s) => /последнее ли/.test(s.text));
    assert.equal(warn.sessionID, "root");
    assert.equal(warn.resume, false, "the warning does not wake the launcher");
    assert.match(warn.text, /revoke/);
    await delay(300);
    assert.ok(alive(childPid), "no end without the platform's word");
    assert.equal(ends(rec).length, 0);
    const asked = sent().find((c) => c.name === "iskron_case" && c.arguments.action === "mine");
    assert.equal(asked.arguments.relation, "participant");
    assert.equal(asked.pid, childPid, "asked through the child's own bridge");
  } finally {
    await rec.stop();
  }
});

// #6550 rule 4 (the owner's word, №147 [128]): no idle ceiling — waiting for a human is
// not being forgotten; the end is an explicit act only. The former knob, set short, ends nothing.
test("a lead child idle with no turn and no frame is never ended by the plugin — no ceiling, even with the former knob set short", async () => {
  const { rec, childPid } = await leadChild("lead-no-ceiling", { ISKRON_LEAD_IDLE_MS: 500 });
  try {
    turn(rec, "жду ответа человека");
    await delay(2500);
    assert.ok(alive(childPid), "the waiting child's bridge lives");
    assert.equal(ends(rec).length, 0, "no end without an explicit act");
  } finally {
    await rec.stop();
  }
});

test("a deleted lead child session: its bridge goes and the parent gets the end", async () => {
  const { rec, childPid } = await leadChild("lead-deleted");
  try {
    rec.emit({ type: "session.deleted", data: { sessionID: "child" } });
    await until(() => !alive(childPid), "the child's bridge to go with its session");
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.match(endsSaid(rec)[0], /сессия субагента удалена/);
  } finally {
    await rec.stop();
  }
});

// Two subagents of one launcher in one case (#6625): a word of A to B wakes only
// B's session; A's bridge gets the same record as a word not to it — a count, no
// prompt; the launcher gets nothing. A's leave ends A and leaves B standing.
test("two children of one parent in one case: A's word to B wakes only B, neither A nor the parent gets it; A's leave leaves B alone", async () => {
  const calls = join(SANDBOX, "lead-pair.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("lead-pair", { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS });
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "A", parentID: "root" }, { id: "B", parentID: "root" }],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = pidOf(b.log);
    await rootHolds(rec, b, { pid: rootPid });
    const seat = {};
    for (const [s, n] of [
      ["A", 1],
      ["B", 2],
    ]) {
      await rec.call("iskron_stand", { realm: "nks-dev" }, s);
      const pid = pidsOf(b.log).at(-1);
      const place = { ...ROOT_PLACE, name: `${ROOT_PLACE.name}.sub-${n}` };
      appendFileSync(`${b.events}.${pid}`, event("held", { key: `k-${s}`, place }));
      await until(() => rec.said().includes(`мост держит место k-${s}`), `${s}'s held word`);
      await rec.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, s);
      seat[s] = { pid, addr: `@me:${place.name}` };
    }
    const word = (to) => ({
      ...addressed(301, seat.B.addr),
      to_standing: to,
      to_standing_id: to,
    });
    appendFileSync(
      `${b.events}.${seat.B.pid}`,
      event("frame", { frame: word(seat.B.addr), raw: "" }),
    );
    appendFileSync(
      `${b.events}.${seat.A.pid}`,
      event("frame", { frame: word(seat.A.addr), raw: "" }),
    );
    await until(() => rec.prompts.length === 1, "the word in B's session");
    await delay(BATCH_MS * 4);
    assert.deepEqual(
      rec.prompts.map((p) => p.sessionID),
      ["B"],
      "only B is woken; A and the parent get nothing",
    );
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "A");
    settle(rec, "A");
    await until(() => !alive(seat.A.pid), "A's bridge to go with its leave");
    await until(() => endsSaid(rec).length === 1, "A's end");
    assert.match(rec.said(), /субагент \S+\.sub-1 кончен/);
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    await delay(300);
    assert.ok(alive(seat.B.pid), "B stands on");
    assert.deepEqual(
      rec.prompts.map((p) => p.sessionID),
      ["B"],
      "A's leave wakes nobody",
    );
  } finally {
    await rec.stop();
  }
});

// A plugin reload is not a child's end (#6625, #6550 p.3): the stopped instance
// pauses the child's bridge (iskron/suspend) — the place and its cases wait — and
// writes the child's key, the root's place and its errand's case into the marker;
// the next instance raises the child the same satellite bridge and takes the place
// back by key, without a word to the child: its session waits on. The tie to the
// parent is the session's parentID (OpenCode's Session), as at the first start.
/**
 * The bridge that carried the child's last iskron_case say. Not the last line of the
 * calls file: the root's own return (iskron/resume after the late marker, keep.ts) may
 * land after the say on another bridge — a race the probe used to lose under load.
 */
const saidBy = (calls) =>
  calls.filter((c) => c.name === "iskron_case" && c.arguments?.action === "say").at(-1)?.pid;

async function reloadedChild(name, env = {}, gone = null, firstTurn = false) {
  const calls = join(SANDBOX, `${name}.calls`);
  const resume = join(SANDBOX, `${name}.resume`);
  writeFileSync(calls, "");
  const answer = { resumed: true, holding: true, key: "k-sub", word: "место возвращено" };
  writeFileSync(resume, JSON.stringify({ bySession: { child: answer } }));
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS, FB_RESUME: resume, ...env });
  const sessions = [
    { id: "root", location: { directory: "/work/root" } },
    { id: "child", parentID: "root", location: { directory: "/work/child" } },
  ];
  const first = await plugin(b.env, { sessions });
  await until(() => first.tools().has("iskron_case"), "the tools", 8000);
  await first.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
  const rootPid = pidOf(b.log);
  await rootHolds(first, b, { pid: rootPid });
  await first.call("iskron_stand", { realm: "nks-dev" }, "child");
  const childPid = pidsOf(b.log)[1];
  const sub = { ...ROOT_PLACE, name: SUB };
  appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: sub }));
  await until(() => /мост держит место k-sub/.test(first.said()), "the child's held word");
  await first.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, "child");
  if (firstTurn) {
    turn(first, "жду соседа");
    await until(() => first.synthetics.some((s) => /сдал ход/.test(s.text)), "the first turn word");
  }
  await first.stop();
  const all = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  // gone — сессии, которые второй экземпляр не прочтёт (ctx.session.get бросает): возврата им нет.
  const second = await plugin(b.env, { keepMarker: true, sessions, ...(gone ? { gone } : {}) });
  if (gone) return { b, first, second, childPid, all };
  try {
    const back = () =>
      all().find((c) => c.name === "iskron/resume" && c.arguments.session === "child");
    await until(back, "the child's place asked back", 8000);
    return { b, first, second, childPid, newPid: back().pid, back: back(), all };
  } catch (e) {
    await second.stop();
    throw e;
  }
}

test("marker-child: a reload pauses the child's bridge and the next instance takes its place back by key, quietly — the child stays a lead, writes by its own bridge, ends by its leave", async () => {
  const { b, second, childPid, newPid, back, all } = await reloadedChild("reload-child");
  try {
    assert.deepEqual(
      all()
        .filter((c) => c.name === "iskron/suspend")
        .map((c) => c.pid),
      [childPid],
      "the stopped instance paused the child's bridge, and only it",
    );
    assert.deepEqual(back.arguments, { key: "k-sub", session: "child" });
    assert.notEqual(newPid, childPid);
    const start = readFileSync(b.log, "utf8")
      .trim()
      .split("\n")
      .find((l) => Number(l.split(/\s+/)[1]) === newPid);
    assert.match(start, /--satellite/, "the same satellite of the root's place");
    await delay(300);
    assert.ok(!second.prompts.some((p) => p.sessionID === "child"), "no word wakes the child");
    assert.deepEqual(second.synthetics, [], "the parent is told nothing: the child goes on");
    await second.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child");
    assert.equal(saidBy(all()), newPid, "the child's write goes by its own new bridge");
    await second.call("iskron_case", { realm: "nks-dev", action: "leave", room: "№77" }, "child");
    settle(second);
    await until(() => !alive(newPid), "the child's bridge to go with leaving its errand's case");
    await until(() => endsSaid(second).length === 1, "the child's end");
    assert.match(endsSaid(second)[0], /вышел из дела №77 по исходу/);
    assert.deepEqual(ends(second), [], "no plugin end word into the parent");
  } finally {
    await second.stop();
  }
});

// astra on 7.2.6 (№164): mid-run, after a plugin reload, the child's write, busyness and
// leave were refused «место родителя неизвестно» — they went by the root's bridge. The
// next instance may load before the stopped one lays its marker (inferred): the child's
// first call takes that late marker, waits for its own satellite and goes by it.
test("marker-child: a marker laid after the next instance loaded is taken at the child's call — its write and leave go by its own satellite", async () => {
  const name = "reload-late";
  const calls = join(SANDBOX, `${name}.calls`);
  const resume = join(SANDBOX, `${name}.resume`);
  writeFileSync(calls, "");
  const answer = { resumed: true, holding: true, key: "k-sub", word: "место возвращено" };
  writeFileSync(resume, JSON.stringify({ bySession: { child: answer } }));
  const b = bridgeEnv(name, { FB_CALLS: calls, FB_TOOLS: LEAD_TOOLS, FB_RESUME: resume });
  const sessions = [
    { id: "root", location: { directory: "/work/root" } },
    { id: "child", parentID: "root", location: { directory: "/work/child" } },
  ];
  const first = await plugin(b.env, { sessions });
  await until(() => first.tools().has("iskron_case"), "the tools", 8000);
  await first.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
  await rootHolds(first, b, { pid: pidOf(b.log) });
  await first.call("iskron_stand", { realm: "nks-dev" }, "child");
  const childPid = pidsOf(b.log)[1];
  const sub = { ...ROOT_PLACE, name: SUB };
  appendFileSync(`${b.events}.${childPid}`, event("held", { key: "k-sub", place: sub }));
  await until(() => /мост держит место k-sub/.test(first.said()), "the child's held word");
  await first.call("iskron_case", { realm: "nks-dev", action: "join", room: "#77" }, "child");
  const second = await plugin(b.env, { keepMarker: true, sessions });
  await first.stop(); // the marker lands after the next instance is up
  const all = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  try {
    await until(() => second.tools().has("iskron_case"), "the tools", 8000);
    await second.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child");
    const back = all().find((c) => c.name === "iskron/resume" && c.arguments.session === "child");
    assert.ok(back, "the child's place asked back by key");
    assert.equal(saidBy(all()), back.pid, "the child's write goes by its own satellite");
    await second.call("iskron_case", { realm: "nks-dev", action: "leave", room: "№77" }, "child");
    settle(second);
    // first.stop() unhooked second's stderr capture (opencode-kit): the end is read off the calls.
    const ended = () => all().some((c) => c.name === "iskron/end" && c.pid === back.pid);
    await until(ended, "the child's run ended by its own satellite");
    await delay(300);
    assert.deepEqual(ends(second), [], "no plugin end word into the parent");
  } finally {
    await second.stop();
  }
});

// A child whose session the next instance cannot read (deleted, or ctx.session.get
// failing for a while) is not taken back — and is ended: its write is refused,
// never served by the root's bridge (#6361).
test("marker-child: a child whose session cannot be read after a reload is ended — its write is refused, not sent by the root's bridge", async () => {
  const { second, all } = await reloadedChild("reload-unread", {}, new Set(["child"]));
  try {
    await until(() => second.tools().has("iskron_case"), "the tools", 8000);
    await delay(300);
    const before = all().length;
    await assert.rejects(
      second.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child"),
      /дочерняя сессия кончена/,
    );
    assert.equal(all().length, before, "the refused write reached no bridge");
    assert.ok(!all().some((c) => c.name === "iskron/resume" && c.arguments.session === "child"));
  } finally {
    await second.stop();
  }
});

// The previous bridge leaves by its own bye, and its socket of the child's place may
// live on for seconds: the new child bridge waits for it to go — not a count of
// attempts — and says nothing to the child meanwhile: no «take it back» that the
// next attempt would make false, and no end of the child with its place whole.
test("marker-child: while the previous bridge still holds the child's socket, the return waits for it silently and then takes the place", async () => {
  const answers = join(SANDBOX, "reload-wait.answers");
  const elsewhere = {
    resumed: false,
    elsewhere: ["k-sub"],
    word: "возвращать нечего — k-sub: держит живой мост",
  };
  writeFileSync(answers, JSON.stringify({ bySession: { child: elsewhere } }));
  const { second, all, newPid } = await reloadedChild("reload-wait", {
    FB_RESUME: answers,
    ISKRON_CHILD_BACK_PAUSE_MS: 150,
  });
  try {
    await delay(1500); // more than every attempt by count
    const answer = { resumed: true, holding: true, key: "k-sub", word: "место возвращено" };
    // An attempt already logged may read this answer: wait for the return, not one more attempt.
    rewrite(answers, JSON.stringify({ bySession: { child: answer } }));
    await until(
      () => /сессия child — место возвращено/.test(second.said()),
      "the return after the socket went",
      8000,
    );
    await delay(300);
    const toChild = [...second.prompts, ...second.synthetics].filter(
      (p) => p.sessionID === "child",
    );
    assert.deepEqual(toChild, [], "not a word to the child while it waits");
    assert.deepEqual(second.synthetics, [], "the parent is told nothing: the child goes on");
    await second.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child");
    assert.equal(saidBy(all()), newPid, "the child writes by its own bridge again");
  } finally {
    await second.stop();
  }
});

// #9241: the observed plugin exhausted four quick `none` replies. The fixture models
// that reply, not a proven daemon death-window cause (resume.ts distinguishes elsewhere).
test("marker-child: #9241 a none reply lasting over five seconds does not end the child before its return deadline", async () => {
  const answers = join(SANDBOX, "reload-none.answers");
  writeFileSync(answers, JSON.stringify({ bySession: { child: { resumed: false } } }));
  const { second, all, newPid } = await reloadedChild("reload-none", {
    FB_RESUME: answers,
    ISKRON_CHILD_BACK_MS: 9000,
    ISKRON_CHILD_BACK_PAUSE_MS: 100,
  });
  try {
    await delay(5500);
    assert.deepEqual(second.synthetics, [], "a temporary none has not ended the child");
    rewrite(
      answers,
      JSON.stringify({
        bySession: {
          child: {
            resumed: true,
            holding: true,
            key: "k-sub",
            word: "место возвращено",
          },
        },
      }),
    );
    await until(
      () => /сессия child — место возвращено/.test(second.said()),
      "the delayed return",
      4000,
    );
    assert.ok(
      !second.prompts.some((p) => p.sessionID === "child"),
      "the return is silent to the child",
    );
    assert.deepEqual(second.synthetics, [], "the parent hears no false end");
    await second.call("iskron_case", { realm: "nks-dev", action: "say", room: "#77" }, "child");
    assert.equal(saidBy(all()), newPid, "the returned satellite authors its own write");
  } finally {
    await second.stop();
  }
});

test("marker-child: #9241 a seat still absent at the return deadline ends with a word to its parent", async () => {
  const answers = join(SANDBOX, "reload-none-expired.answers");
  writeFileSync(answers, JSON.stringify({ bySession: { child: { resumed: false } } }));
  const { second, all } = await reloadedChild("reload-none-expired", {
    FB_RESUME: answers,
    ISKRON_CHILD_BACK_MS: 1500,
    ISKRON_CHILD_BACK_PAUSE_MS: 100,
  });
  try {
    await until(
      () => second.synthetics.some((p) => /по ключу не вернулось/.test(p.text)),
      "the bounded failure word",
      4000,
    );
    const words = second.synthetics.filter((p) => /по ключу не вернулось/.test(p.text));
    assert.equal(words.length, 1);
    assert.equal(words[0].sessionID, "root");
    assert.ok(!second.prompts.some((p) => p.sessionID === "child"), "no steer to the child");
    // The deadline retries the return until the term; the old build gave up after four asks.
    const asked = all().filter(
      (c) => c.name === "iskron/resume" && c.arguments.session === "child",
    ).length;
    assert.ok(asked > 4, `the deadline asked more than the old four tries (asked ${asked})`);
  } finally {
    await second.stop();
  }
});

// The children's places come back quietly by their own bridges: the root's loss
// word names the root's places only — a child's key there would call the root to
// take back a place that is not its own.
test("marker-child: the root's failed return names its own place, never its children's", async () => {
  const { second } = await reloadedChild("reload-word");
  try {
    const loss = () =>
      second.told(["root", "sub", "child"]).find((p) => /не вернулось/.test(p.text));
    await until(loss, "the failed return in the root");
    assert.equal(loss().sessionID, "root");
    assert.match(loss().text, /k-root/);
    assert.doesNotMatch(loss().text, /k-sub|sub-1/, "no child's place in the root's word");
  } finally {
    await second.stop();
  }
});

// The parent was told the child's first turn before the reload; the next instance
// knows it from the marker and does not tell it again on the child's next turn.
test("marker-child: a parent told of the child's first turn is not told again after a reload", async () => {
  const { second } = await reloadedChild("reload-noted", {}, null, true);
  try {
    turn(second, "ход после перезагрузки");
    await delay(400);
    assert.ok(
      !second.synthetics.some((s) => /сдал ход/.test(s.text)),
      "no second «turn, not the errand» word",
    );
  } finally {
    await second.stop();
  }
});

// OpenCode's own notice of a child's turn — `<subagent … state="completed">`, a
// synthetic into the parent (or the task tool's result) — reads as «done». The
// plugin cannot catch it, but the "context" hook (SessionContext of @opencode/plugin
// 2.0.x: system and messages are mutable) reaches every request the model reads:
// for a live lead named by such a notice, a system word says it is a turn.
test("OpenCode's «completed» notice of a live lead child's turn gets the plugin's word in the request's system; a plain subagent and an ended lead get none", async () => {
  const { rec } = await leadChild("lead-notice");
  const ask = async (...messages) => {
    const req = { sessionID: "root", system: [], messages };
    for (const cb of rec.hooks.context ?? []) await cb(req);
    return req.system.map((p) => p.text);
  };
  const notice = (id) => `<subagent sessionID="${id}" state="completed" description="x">\nжду\n`;
  try {
    assert.equal(rec.hooks.context?.length, 1, "the plugin hooks the request's context");
    assert.equal(rec.hooks.compaction?.length, 1, "and the compaction's");
    turn(rec, "жду соседа");
    const said = await ask(
      { role: "user", content: [{ type: "text", text: notice("child") }] },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            id: "t",
            name: "task",
            result: { type: "text", value: notice("other") },
          },
        ],
      },
    );
    assert.equal(said.length, 1, "one word: the plain subagent «other» gets none");
    assert.match(said[0], /sessionID="child"[\s\S]*конец ХОДА host\.repo\.opus-5\.sub-1/);
    const byTool = await ask({
      role: "tool",
      content: [
        {
          type: "tool-result",
          id: "t",
          name: "task",
          result: { type: "text", value: notice("child") },
        },
      ],
    });
    assert.equal(byTool.length, 1, "the task tool's result is read too");
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => endsSaid(rec).length === 1, "the child's end");
    assert.deepEqual(ends(rec), [], "no plugin end word into the parent");
    assert.deepEqual(
      await ask({ role: "user", content: [{ type: "text", text: notice("child") }] }),
      [],
      "an ended lead's notice is left as it is: its end has been said",
    );
  } finally {
    await rec.stop();
  }
});

// A word of the child's bridge — a backlog burst, a stale pile, a lost hearing —
// is the child's: with its session gone it is said aloud, never re-addressed to a root.
test("a closed root's late frame never wakes another live root", async () => {
  const gone = new Set();
  const b = bridgeEnv("closed-root");
  const rec = await plugin(b.env, {
    sessions: [{ id: "closed" }, { id: "live" }],
    gone,
  });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "closed");
    const closedPid = pidOf(b.log);
    await rec.call("iskron_orient", {}, "live");
    gone.add("closed");
    appendFileSync(`${b.events}.${closedPid}`, event("lost", { text: "late closed-session word" }));
    await delay(400);
    assert.ok(
      !rec.prompts.some((p) => p.text.includes("late closed-session word")),
      JSON.stringify(rec.prompts),
    );
  } finally {
    await rec.stop();
  }
});

test("a deleted root is recorded ended and its late frame is not delivered", async () => {
  const b = bridgeEnv("deleted-root");
  const rec = await plugin(b.env, { sessions: [{ id: "deleted" }] });
  try {
    await serverTools(rec);
    await rec.call("iskron_orient", {}, "deleted");
    const pid = pidOf(b.log);
    rec.emit({ type: "session.deleted", data: { sessionID: "deleted" } });
    await until(
      () =>
        readdirSync(process.env.ISKRON_BRIDGE_AUTH_DIR).some((f) =>
          f.startsWith("opencode-ended."),
        ),
      "the persisted end",
    );
    appendFileSync(`${b.events}.${pid}`, event("lost", { text: "late deleted-session word" }));
    await delay(300);
    assert.ok(!rec.prompts.some((p) => p.text.includes("late deleted-session word")));
  } finally {
    await rec.stop();
  }
});

test("a backlog, a stale pile and a lost hearing of a child whose session is gone never reach the root", async () => {
  const gone = new Set();
  const b = bridgeEnv("lead-leak", { FB_TOOLS: LEAD_TOOLS });
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
    gone,
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    await rootHolds(rec, b);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child");
    const [, childPid] = pidsOf(b.log);
    gone.add("child");
    for (const [kind, extra] of [
      ["backlog", { text: "пачка побудки ребёнка", frames: [{}] }],
      ["stale", { text: "лежалые ребёнка" }],
      ["lost", { text: "слух ребёнка потерян" }],
    ])
      appendFileSync(`${b.events}.${childPid}`, event(kind, extra));
    await until(
      () =>
        (rec.said().match(/корню не переадресую/g) ?? []).length >= 2 &&
        /слух ребёнка потерян/.test(rec.said()),
      "two refusals and the logged hearing loss",
    );
    await delay(200);
    assert.deepEqual(rec.prompts, [], "the root must not receive the child's words");
  } finally {
    await rec.stop();
  }
});

// Each session's spend goes to its own place (#6401): the child's to its
// satellite by its own bridge, the root's to the root's — never the child's
// numbers to the root. The child's end (#6625: its leave) hands the snapshot the
// debounce holds over at once, before the child's bridge goes with its place.
test("usage: a child's spend reaches its own bridge at its end, before the bridge goes; the root's stays the root's", async () => {
  const calls = join(SANDBOX, "usage-child.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("usage-child", {
    FB_CALLS: calls,
    ISKRON_USAGE_DEBOUNCE_MS: 600000,
    FB_TOOLS: LEAD_TOOLS,
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  const usageCalls = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name === "iskron/usage");
  const tok = (input) => ({ input, output: 10, reasoning: 5, cache: { read: 100, write: 1 } });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = pidOf(b.log);
    const place = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { pid: rootPid, place });
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(b.log)[1];
    const sub = { ...place, name: "host.repo.opus-5.sub-1" };
    await rootHolds(rec, b, { pid: childPid, key: "k-sub", place: sub }); // слово «held» ребёнка
    for (const [sessionID, input] of [
      ["root", 1000],
      ["child", 200],
    ]) {
      const model = { id: `m-${sessionID}`, providerID: "p" };
      rec.emit({ type: "session.step.started", data: { sessionID, model } });
      rec.emit({ type: "session.usage.updated", data: { sessionID, tokens: tok(input) } });
    }
    await delay(200);
    assert.equal(usageCalls().length, 0, "the debounce holds both snapshots");
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to end with its leave");
    const child = usageCalls().filter((c) => c.pid === childPid);
    assert.deepEqual(child.at(-1)?.arguments, {
      tokens: 216,
      input: 200,
      output: 15,
      cache_read: 100,
      cache_write: 1,
      model: "p/m-child",
      by_model: { "p/m-child": { input: 200, output: 15, cache_read: 100, cache_write: 1 } },
    });
    rec.emit({ type: "session.execution.succeeded", data: { sessionID: "root" } });
    await until(() => usageCalls().some((c) => c.pid === rootPid), "the root's snapshot");
    const root = usageCalls().filter((c) => c.pid === rootPid);
    assert.deepEqual(
      root.map((c) => [c.arguments.input, c.arguments.model]),
      [[1000, "p/m-root"]],
      "the root's place gets the root's numbers only",
    );
  } finally {
    await rec.stop();
  }
});

// Review of #297, p.2: a snapshot already handed to the bridge is in flight when
// the child ends. The last one waits for its answer and goes after it — never
// overtaking it, never left behind when the child's bridge goes (faf654b did both).
test("usage: the child's end waits for the snapshot in flight, then sends the last one", async () => {
  const calls = join(SANDBOX, "usage-flight.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("usage-flight", {
    FB_CALLS: calls,
    FB_USAGE_DELAY_MS: 1500,
    ISKRON_USAGE_DEBOUNCE_MS: 50,
    FB_TOOLS: LEAD_TOOLS,
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  const usageLines = () =>
    readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.name.startsWith("iskron/usage"));
  const tok = (input) => ({ input, output: 10, reasoning: 5, cache: { read: 100, write: 1 } });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = pidOf(b.log);
    const place = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { pid: rootPid, place });
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(b.log)[1];
    const sub = { ...place, name: "host.repo.opus-5.sub-1" };
    await rootHolds(rec, b, { pid: childPid, key: "k-sub", place: sub }); // слово «held» ребёнка
    rec.emit({ type: "session.usage.updated", data: { sessionID: "child", tokens: tok(200) } });
    await until(() => usageLines().length > 0, "the first snapshot in flight");
    rec.emit({ type: "session.usage.updated", data: { sessionID: "child", tokens: tok(300) } });
    await delay(20); // the event is taken before the leave, as a turn's events precede its tool call
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to end with its leave", 8000);
    assert.deepEqual(
      usageLines()
        .filter((c) => c.pid === childPid)
        .map((c) => [c.name, c.arguments.input]),
      [
        ["iskron/usage", 200],
        ["iskron/usage:answered", 200],
        ["iskron/usage", 300],
        ["iskron/usage:answered", 300],
      ],
    );
  } finally {
    await rec.stop();
  }
});

// A child resumed after its run ended (the field case, case №66 [7133], [7138]):
// its slot is gone, and a call without a mark went by the root's bridge — a
// join, line or say signed with the root's place, a leave took the root out of
// the case. A call that needs a place is refused aloud with the way back; a
// read goes by the root's bridge, it signs nothing; iskron_stand raises the
// child a bridge of its own again, and its writes go by it.
async function endedChild(name, more = []) {
  const calls = join(SANDBOX, `${name}.calls`);
  writeFileSync(calls, "");
  const b = bridgeEnv(name, {
    FB_CALLS: calls,
    FB_TOOLS: fakeTools(["iskron_stand", "iskron_case", "iskron_look", "iskron_channel", ...more]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_case"), "the tools", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const rootPid = pidOf(b.log);
    const place = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { pid: rootPid, place });
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(b.log)[1];
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await until(() => !alive(childPid), "the child's bridge to end with its leave");
    return { b, rec, rootPid, sent: () => sentCalls(calls) };
  } catch (e) {
    await rec.stop(); // a failed setup must not keep the probe's process alive
    throw e;
  }
}

test("a child whose run ended is refused aloud on a call that needs a place — never by the root's bridge; a read goes by the root's", async () => {
  const { rec, rootPid, sent } = await endedChild("ended-write");
  try {
    const before = sent().length;
    await assert.rejects(
      rec.call("iskron_case", { realm: "nks-dev", action: "leave", room: "№1" }, "child"),
      /эта дочерняя сессия кончена[\s\S]*iskron_stand\(realm, karta, satellite_of="host\.repo\.opus-5"\)/,
    );
    assert.equal(sent().length, before, "the refused call reached no bridge");
    await rec.call("iskron_look", { realm: "nks-dev", node_id: "1" }, "child");
    const read = sent().at(-1);
    assert.equal(read?.name, "iskron_look");
    assert.equal(read?.pid, rootPid, "a read goes by the root's bridge");
  } finally {
    await rec.stop();
  }
});

// Reads of the account tools sign nothing and go by the root's bridge; their
// writing actions are refused like any call that needs a place (#6361).
test("a child whose run ended reads realms and history by the root's bridge, not itself or its orgs; their writing actions are refused", async () => {
  const { rec, rootPid, sent } = await endedChild("ended-reads", [
    "iskron_realm",
    "iskron_org",
    "iskron_me",
    "iskron_history",
  ]);
  try {
    const reads = [
      ["iskron_realm", "list"],
      ["iskron_history", "node"],
    ];
    for (const [tool, action] of reads) {
      await rec.call(tool, { action }, "child");
      assert.deepEqual([sent().at(-1)?.name, sent().at(-1)?.pid], [tool, rootPid], action);
    }
    const before = sent().length;
    // Себя мостом корня кончившийся ребёнок не читает: личность — человека (#6550 п.6).
    for (const [tool, action] of [
      ["iskron_me", "whoami"],
      ["iskron_org", "list"],
      ["iskron_org", "list_members"],
    ])
      await assert.rejects(rec.call(tool, { action }, "child"), /личность человека/, action);
    for (const [tool, action] of [
      ["iskron_realm", "create"],
      ["iskron_org", "add_member"],
      ["iskron_me", "set_handle"],
      ["iskron_history", "restore_node"],
    ])
      await assert.rejects(rec.call(tool, { action }, "child"), /кончена[\s\S]*iskron_stand/);
    assert.equal(sent().length, before, "no refused call reached a bridge");
  } finally {
    await rec.stop();
  }
});

// Case №147 [106]: a stray «?» on a tool without action is no help but the write itself.
test('a child whose run ended is refused a stray action "?" on a tool without action; the case\'s "?" goes by the root\'s bridge', async () => {
  const { rec, rootPid, sent } = await endedChild("ended-ask", [
    "iskron_update",
    "iskron_add_phenomenon",
  ]);
  try {
    const before = sent().length;
    for (const tool of ["iskron_update", "iskron_add_phenomenon"])
      await assert.rejects(
        rec.call(tool, { realm: "nks-dev", action: "?" }, "child"),
        /кончена[\s\S]*iskron_stand/,
      );
    assert.equal(sent().length, before, "no refused call reached a bridge");
    await rec.call("iskron_case", { realm: "nks-dev", action: "?" }, "child");
    assert.deepEqual([sent().at(-1)?.name, sent().at(-1)?.pid], ["iskron_case", rootPid]);
  } finally {
    await rec.stop();
  }
});

// A deleted session leaves no mark behind: the plugin forgets it whole.
test("a deleted child session takes its run-ended mark with it", async () => {
  const { rec, sent } = await endedChild("ended-deleted");
  try {
    rec.emit({ type: "session.deleted", data: { sessionID: "child" } });
    await delay(200);
    const before = sent().length;
    // Пометки конца нет; удалённая сессия теперь отказана до slotFor и не поднимет новый мост.
    await assert.rejects(rec.call("iskron_case", { action: "say" }, "child"), (e) => {
      assert.doesNotMatch(e.message, /кончена/, "the run-ended mark is gone");
      assert.match(e.message, /сессия остановлены; новая посадка запрещена/);
      return true;
    });
    assert.equal(sent().length, before);
  } finally {
    await rec.stop();
  }
});

test("a child whose run ended stands again on a bridge of its own, and its writes go by it", async () => {
  const { b, rec, rootPid, sent } = await endedChild("ended-stand");
  try {
    await assert.rejects(rec.call("iskron_case", { action: "say" }, "child"), /кончена/);
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const fresh = pidsOf(b.log)[2];
    assert.ok(fresh && fresh !== rootPid && alive(fresh), "a new bridge of the child's own");
    assert.match(readFileSync(b.log, "utf8").trim().split("\n")[2], /--satellite/);
    await rec.call("iskron_case", { action: "say" }, "child");
    assert.equal(sent().at(-1)?.pid, fresh, "the write goes by the child's new bridge");
  } finally {
    await rec.stop();
  }
});

// interrupted is not an end of the run (#6361): its meaning is not observed, and
// a steer — the plugin's own way to put a frame into a turn — may be one.
test("an interrupted execution of a child session takes nothing down", async () => {
  const b = bridgeEnv("run-interrupted", {
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "root");
    const place = { realm: "@nks/nks-dev", karta: "931", name: "host.repo.opus-5" };
    await rootHolds(rec, b, { place });
    await rec.call("iskron_stand", { realm: "nks-dev" }, "child");
    const childPid = pidsOf(b.log)[1];
    rec.emit({ type: "session.execution.interrupted", data: { sessionID: "child" } });
    await delay(700);
    assert.ok(alive(childPid), "the child's bridge lives through an interruption");
  } finally {
    await rec.stop();
  }
});

// A subagent launched with a case (#6078, the owner's word): the child session
// whose FIRST prompt begins «start <graph> <role> <case №N>» stands as a satellite
// of the root's place in the named role and joins the case — inside the prompt
// hook, so before the model reads a word — and the model reads the plugin's word
// right under the launch line. The case goes to the wire as «#N».
const STAND_AND_CASE = JSON.stringify([
  { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
  { name: "iskron_case", description: "Дело.", inputSchema: { type: "object" } },
]);
const sentCalls = (file) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((c) => c.name.startsWith("iskron_")); // tool calls, not the bridge's own iskron/resume

test("a child session whose first prompt is a launch line with a case stands as the root's satellite and joins the case before the model reads", async () => {
  const calls = join(SANDBOX, "launch.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("launch", {
    FB_CALLS: calls,
    FB_TOOLS: STAND_AND_CASE,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "@nks/nks-dev", karta: "#2816" }, "root");
    // Форма OpenCode 2.0.16 (наблюдено живым прогоном): тул subagent ставит свою строку
    // перед промптом, и строка запуска приходит второй.
    const read = await rec.prompt(
      "child",
      "You are a subagent spawned by another session.\nstart @nks/nks-dev #48 дело №77\nБриф: почини мост.",
    );
    const after = sentCalls(calls).slice(1);
    assert.deepEqual(
      after.map((c) => [c.name, c.arguments]),
      [
        [
          "iskron_stand",
          {
            realm: "@nks/nks-dev",
            karta: "#48",
            satellite_of: "host.repo.opus-5",
            cwd: "/work/child",
          },
        ],
        ["iskron_case", { action: "join", realm: "@nks/nks-dev", room: "#77" }],
      ],
      "stand as the root's satellite in the named role, then join the case — before the hook returns",
    );
    assert.notEqual(
      after[0].pid,
      sentCalls(calls)[0].pid,
      "the child stands on a bridge of its own",
    );
    // Вызов агента — работа (числовой id); строка запуска — служебный ход плагина (#6510).
    assert.equal(typeof sentCalls(calls)[0].id, "number", "the agent's own call");
    assert.ok(
      after.every((c) => String(c.id).startsWith("iskron-service-")),
      `launch calls are marked as service moves: ${JSON.stringify(after.map((c) => c.id))}`,
    );
    assert.equal(
      read,
      "You are a subagent spawned by another session.\n" +
        "start @nks/nks-dev #48 дело №77\n" +
        "Бриф: почини мост.\n" +
        "Искрон: встал host.repo.opus-5.sub-1, вошёл в дело №77: перескажи бриф через say с to запустившему и in_reply_to на поручение; адрес неизвестен — прочти участников. Ход и исход — line своего ключа, без дубля say.",
    );
  } finally {
    await rec.stop();
  }
});

// The launch line goes the same rule 2 as the child's own iskron_stand: under a root
// holding no place it raises no bridge and takes no ordinary place — the refusal is
// said into the prompt, before the model reads.
test("a launch line under a root holding no place is refused aloud: no child bridge, no ordinary place", async () => {
  const calls = join(SANDBOX, "launch-noplace.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("launch-noplace", { FB_CALLS: calls, FB_TOOLS: STAND_AND_CASE });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_case", { realm: "@nks/nks-dev", action: "mine" }, "root");
    const bridges = pidsOf(b.log).length;
    const read = await rec.prompt("child", "start @nks/nks-dev #48 дело №77\nБриф: почини мост.");
    assert.match(read, /не встал[: —]+Отказано \(плагин\)[^\n]*место родителя неизвестно/);
    assert.equal(pidsOf(b.log).length, bridges, "no bridge raised for the child");
    assert.ok(!sentCalls(calls).some((c) => c.name === "iskron_stand"), "no stand went out");
  } finally {
    await rec.stop();
  }
});

test("without a launch line a child's prompt is left as it was: no stand, no join, no bridge of its own", async () => {
  const calls = join(SANDBOX, "no-launch.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("no-launch", { FB_CALLS: calls, FB_TOOLS: STAND_AND_CASE });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root" },
      { id: "plain", parentID: "root" },
      { id: "human", parentID: "root" },
      { id: "later", parentID: "root" },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    assert.equal(rec.hooks.prompt?.length, 1, "the plugin listens to prompts");
    const plain = "Сделай обзор дифа.";
    assert.equal(await rec.prompt("plain", plain), plain);
    // A launch line with a human's place, not a case, is the door skill's to run.
    const human = "start @nks/nks-dev #48 @dmitry:main";
    assert.equal(await rec.prompt("human", human), human);
    // Only the FIRST prompt launches.
    assert.equal(await rec.prompt("later", "привет"), "привет");
    assert.equal(await rec.prompt("later", "start r5 #48 #77"), "start r5 #48 #77");
    // A root is the door skill's to launch.
    assert.equal(await rec.prompt("root", "start r5 #48 #77"), "start r5 #48 #77");
    assert.deepEqual(sentCalls(calls), []);
    await until(() => existsSync(b.log), "the plugin's own bridge");
    assert.equal(pidsOf(b.log).length, 1, "only the plugin's own bridge was started");
  } finally {
    await rec.stop();
  }
});

test("on an English server (*.ai) the launch line reads «case №N» and the word about entering is English", async () => {
  const calls = join(SANDBOX, "launch-en.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("launch-en", {
    FB_CALLS: calls,
    FB_TOOLS: STAND_AND_CASE,
    FB_STAND_HELD: "host.repo.opus-5",
    ISKRON_BRIDGE_URL: "https://mcp.iskron.ai/",
  });
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    // Ребёнок встаёт только спутником места корня (#6550 п.2): корень стоит первым.
    await rec.call("iskron_stand", { realm: "r5", karta: "#2816" }, "root");
    // The plugin speaks the session language too (#6806 item 7): English on a *.ai server.
    await until(() => /the bridge holds the seat/.test(rec.said()), "the root's held word");
    const read = await rec.prompt("child", "start r5 #48 case №77 from @me:lead");
    assert.equal(
      read,
      "start r5 #48 case №77 from @me:lead\n" +
        "Iskron: seated host.repo.opus-5.sub-1, entered case №77: restate the brief by say with to the launcher and in_reply_to the assignment; unknown address — read the participants. Progress and outcome — line by your key, no duplicate say.",
    );
    assert.deepEqual(
      sentCalls(calls)
        .slice(1)
        .map((c) => c.arguments.room ?? c.name),
      ["iskron_stand", "#77"],
    );
  } finally {
    await rec.stop();
  }
});

test("a refused join comes back as words in the prompt, and the place stays", async () => {
  const calls = join(SANDBOX, "launch-refused.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("launch-refused", {
    FB_CALLS: calls,
    FB_TOOLS: STAND_AND_CASE,
    FB_STAND_HELD: "host.repo.opus-5",
  });
  writeFileSync(`${b.reply}.iskron_case`, "__ERROR__дело #77 не найдено в этом графе");
  const rec = await plugin(b.env, {
    sessions: [{ id: "root" }, { id: "child", parentID: "root" }],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "r5", karta: "#2816" }, "root");
    await until(() => /мост держит место/.test(rec.said()), "the root's held word");
    // The tail «from <seat>» is pi's: here the parent is known, and the tail does no harm.
    const read = await rec.prompt("child", "start r5 #48 case #77 from @me:lead");
    assert.equal(
      read,
      "start r5 #48 case #77 from @me:lead\n" +
        "Искрон: встал host.repo.opus-5.sub-1; в дело №77 не вошёл — дело #77 не найдено в этом графе. Место остаётся.",
      "the child stands the root's satellite",
    );
    assert.deepEqual(
      sentCalls(calls)
        .slice(1)
        .map((c) => [c.name, c.arguments.action]),
      [
        ["iskron_stand", undefined],
        ["iskron_case", "join"],
      ],
      "nothing takes the place back after the refusal",
    );
    const child = pidsOf(b.log).at(-1);
    assert.ok(alive(child), "the child's bridge still holds its place");
  } finally {
    await rec.stop();
  }
});

// A child's place can outlive the child: OpenCode sends no «subagent finished»
// event, so the child's bridge keeps holding. A frame on that place must not be
// re-addressed to the root — there stands another standing (#5167): it is said
// aloud instead; a case record stays in its case.
test("a frame on the place of a child session that is gone is not re-addressed to the root: loud, and left in the history", async () => {
  const gone = new Set();
  const b = bridgeEnv("child-gone", {
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/root" } },
      { id: "child", parentID: "root", location: { directory: "/work/child" } },
    ],
    gone,
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    await rootHolds(rec, b);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child");
    const [rootPid, childPid] = pidsOf(b.log);
    assert.ok(rootPid && childPid, "two bridges");
    gone.add("child"); // the subagent's session is no more; its bridge still holds
    appendFileSync(`${b.events}.${childPid}`, event("frame", { frame: frame("ребёнку"), raw: "" }));
    await until(() => /корню не переадресую/.test(rec.said()), "the loud line");
    await delay(200);
    assert.equal(rec.prompts.length, 0, "the root must not receive the child's frame");
    assert.match(rec.said(), /запись дела остаётся в деле \(iskron_case history\)/);
    assert.ok(
      !rec.said().includes("iskron_channel history"),
      "no pointer to the channel log the server drops (#7636)",
    );
    // The root's own frames still reach the root.
    appendFileSync(`${b.events}.${rootPid}`, event("frame", { frame: frame("корню"), raw: "" }));
    await until(() => rec.prompts.length === 1, "the root's frame");
    assert.equal(rec.prompts[0].sessionID, "root");
  } finally {
    await rec.stop();
  }
});

// Two standing calls of one child in one batch of tools (iskron_stand and a
// register at once) must share ONE child bridge: a second bridge overwritten
// in the map would be seen by no reaper, no stop() and no marker, yet hold a
// place on the board.
test("two simultaneous standing calls of one child session share one child bridge", async () => {
  const calls = join(SANDBOX, "child-race.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("child-race", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
      {
        name: "iskron_channel",
        description: "Канал.",
        inputSchema: { type: "object", properties: { action: { type: "string" } } },
      },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/race" } },
      { id: "child", parentID: "root", location: { directory: "/work/race" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    await rootHolds(rec, b);
    await Promise.all([
      rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child"),
      rec.call("iskron_channel", { action: "register", karta: "#931" }, "child"),
    ]);
    assert.equal(pidsOf(b.log).length, 2, "one bridge for the child, however many calls at once");
    const childPid = pidsOf(b.log)[1];
    const served = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.arguments?.karta === "#931")
      .map((c) => c.pid);
    assert.deepEqual(
      served,
      [childPid, childPid],
      "both calls were served by the same child bridge",
    );
  } finally {
    await rec.stop();
  }
});

// A fresh child bridge may meet the login: the call must hand the address
// back at once, as the root's path does, never hang on a human it cannot reach.
test("a child bridge raised into a pending login answers with the login address instead of hanging", async () => {
  const authDir = mkdtempSync(join(SANDBOX, "auth-child-"));
  const prevAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  const authed = join(SANDBOX, "child-login.authed");
  writeFileSync(authed, "");
  writeFileSync(join(authDir, "fake_grant.json"), "{}");
  const b = bridgeEnv("child-login", {
    FB_MODE: "auth",
    FB_AUTHED: authed,
    ISKRON_MCP_AUTH_POLL_MS: 50,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/login" } },
      { id: "child", parentID: "root", location: { directory: "/work/login" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    await rootHolds(rec, b);
    rmSync(authed); // the grant dies before the child stands
    await assert.rejects(
      () => rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child"),
      /нужен вход/,
      "the child's call must refuse with the address, not wait",
    );
    assert.equal(pidsOf(b.log).length, 2, "the child bridge is raised and kept for the login");
    writeFileSync(authed, "");
    writeFileSync(join(authDir, "fake_grant.json"), "{ }");
    let out = null;
    for (const deadline = Date.now() + 5000; out === null && Date.now() < deadline;) {
      out = await rec
        .call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child")
        .catch(() => null);
      if (out === null) await delay(50);
    }
    assert.ok(out, "the child's call passes after the login");
    assert.equal(
      pidsOf(b.log).length,
      2,
      "the same child bridge served it — the login was waited for, not restarted",
    );
  } finally {
    writeFileSync(authed, "");
    await rec.stop();
    process.env.ISKRON_BRIDGE_AUTH_DIR = prevAuth;
  }
});

// The loss marker of an instance whose root AND child both held places in one
// directory: the child's record must not become the root's hint, or the root
// would come back onto the child's place after a restart.
test("a child's held place in the loss marker is flagged and never hints the root's return", async () => {
  const calls = join(SANDBOX, "marker-child.calls");
  writeFileSync(calls, "");
  const b = bridgeEnv("marker-child", {
    FB_CALLS: calls,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
      { name: "iskron_orient", description: "Ориентация.", inputSchema: { type: "object" } },
    ]),
  });
  const sessions = [
    { id: "root", location: { directory: "/work/same" } },
    { id: "child", parentID: "root", location: { directory: "/work/same" } },
  ];
  const first = await plugin(b.env, { sessions });
  await until(() => first.tools().has("iskron_stand"), "the stand tool", 8000);
  await first.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
  await rootHolds(first, b, { key: "root--2816--nks-dev" }); // ребёнок — только спутником (#6550 п.2)
  await first.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child");
  const [, childPid] = pidsOf(b.log);
  appendFileSync(`${b.events}.${childPid}`, event("held", { key: "child--931--nks-dev" }));
  await until(
    () => /мост держит место child--931--nks-dev/.test(first.said()),
    "the child's held line",
  );
  await first.stop();
  const written = JSON.parse(readFileSync(lostMarkers()[0], "utf8"));
  assert.deepEqual(
    written.entries.sort((x, y) => x.session.localeCompare(y.session)),
    [
      {
        session: "child",
        dir: "/work/same",
        key: "child--931--nks-dev",
        child: true,
        of: ROOT_PLACE,
      },
      { session: "root", dir: "/work/same", key: "root--2816--nks-dev", child: false },
    ],
  );
  writeFileSync(calls, "");
  const second = await plugin(b.env, { keepMarker: true, sessions });
  try {
    await until(() => second.tools().has("iskron_orient"), "the tools", 8000);
    await second.call("iskron_orient", {}, "root");
    const sent = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.arguments?.session !== "child"); // the child takes its own place back (#6625)
    assert.equal(sent[0].name, "iskron/resume");
    assert.deepEqual(
      sent[0].arguments,
      { key: "root--2816--nks-dev", cwd: "/work/same", session: "root" },
      "the root resumes by ITS key — the child's record of the same directory is no hint",
    );
  } finally {
    await second.stop();
  }
});

// A child bridge that dies is replaced by a child bridge — never by the root's:
// the child's next call must be served by a new child pid, and the replacement
// asks to resume the child's place by its key at once, not on the watch's tick.
test("a dead child bridge is replaced by a fresh child bridge that resumes the child's place by key, and never by the root's bridge", async () => {
  const calls = join(SANDBOX, "child-dead.calls");
  const resume = join(SANDBOX, "child-dead.answer");
  writeFileSync(calls, "");
  writeFileSync(
    resume,
    JSON.stringify({
      resumed: true,
      key: "child--931--nks-dev",
      pending: 0,
      word: "возврат места с диска",
    }),
  );
  const b = bridgeEnv("child-dead", {
    FB_CALLS: calls,
    FB_RESUME: resume,
    FB_TOOLS: JSON.stringify([
      { name: "iskron_stand", description: "Стояние.", inputSchema: { type: "object" } },
      { name: "iskron_orient", description: "Ориентация.", inputSchema: { type: "object" } },
    ]),
  });
  const rec = await plugin(b.env, {
    sessions: [
      { id: "root", location: { directory: "/work/dead" } },
      { id: "child", parentID: "root", location: { directory: "/work/dead" } },
    ],
  });
  try {
    await until(() => rec.tools().has("iskron_stand"), "the stand tool", 8000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#2816" }, "root");
    await rootHolds(rec, b);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: "#931" }, "child");
    const [rootPid, childPid] = pidsOf(b.log);
    // The shared fake resume answer also named this key to the root; wait for the child's new event.
    const beforeChildHeld = rec.said().length;
    appendFileSync(`${b.events}.${childPid}`, event("held", { key: "child--931--nks-dev" }));
    await until(
      () => /мост держит место child--931--nks-dev/.test(rec.said().slice(beforeChildHeld)),
      "the child's held line",
    );
    process.kill(childPid, "SIGKILL"); // the child's bridge dies — not the plugin's doing
    await until(() => !alive(childPid), "the child's bridge to die");
    writeFileSync(calls, "");
    await rec.call("iskron_orient", {}, "child");
    const sent = readFileSync(calls, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((c) => c.name !== "iskron/pulse"); // the session's word for the pulse rides beside (#7529)
    const fresh = pidsOf(b.log)[2];
    assert.ok(
      fresh && fresh !== rootPid && fresh !== childPid,
      "a third bridge, the child's replacement",
    );
    assert.deepEqual(
      sent.map((c) => [c.name, c.pid === rootPid ? "root" : c.pid === fresh ? "child'" : "?"]),
      [
        ["iskron/resume", "child'"],
        ["iskron_orient", "child'"],
      ],
      "the replacement resumes the child's place first, then serves the read — the root's bridge sees nothing",
    );
    assert.deepEqual(
      sent[0].arguments,
      { key: "child--931--nks-dev", session: "child" },
      "a child resumes by key only, never by the shared directory",
    );
    assert.match(rec.said(), /сессия child — возврат места с диска/);
    assert.ok(alive(rootPid), "the root's bridge is untouched");
  } finally {
    await rec.stop();
  }
});

// ── room frames (api 0.71.0: envelope flattened ahead of provenance and body) ──

/** Строка счёта дела проб без адресованных месту (#6574). */
const countOf = (n, since, zachin = "Стенд") =>
  `№7 (realm="r5") «${zachin}»: записей ${n}, тебе 0; ` +
  `целиком — iskron_case(realm="r5", action="history", room="7", since="${since}").\nкарточек к тебе без ответа: неизвестно`;

test("a room frame to me reaches the agent short: case, entry, words, who, no answer call; a word to all queues as a count, a platform record with no author is the platform's", async () => {
  const b = bridgeEnv("room");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-room");
    const [pid] = pidsOf(b.log);
    const said = { ...saidFrame("interrupt", 41), addressee: ME };
    appendFileSync(`${b.events}.${pid}`, event("frame", { frame: said, raw: "" }));
    await until(() => rec.prompts.length === 1, "the room frame to be prompted");
    assert.equal(rec.prompts[0].delivery, "steer", "said to me with stack=interrupt steers");
    const text = rec.prompts[0].text;
    assert.match(
      text,
      /^№7 \(realm="r5"\) «Стенд» \[41\] слово от @aleksei:probe\n/,
      "the case, the entry, the kind in words and a doer's role, by via+auth",
    );
    assert.doesNotMatch(text, /ответ:/, "delivery asks no answer (#6574)");

    const closed = roomFrame("closed", {
      entry_id: 42,
      author: PLATFORM,
      fields: { reason: "consensus" },
      status: "closed",
    });
    appendFileSync(`${b.events}.${pid}`, event("frame", { frame: closed, raw: "" }));
    await until(() => rec.prompts.length === 2, "the platform record to be prompted");
    assert.equal(rec.prompts[1].delivery, "steer", "closed steers into the running turn");
    assert.match(
      rec.prompts[1].text,
      /^№7 \(realm="r5"\) «Стенд» \[42\] дело закрыто: consensus — платформа\nкарточек к тебе без ответа: неизвестно$/,
      "a room record without an author is the platform speaking, and waits no answer",
    );

    appendFileSync(
      `${b.events}.${pid}`,
      event("frame", { frame: saidFrame("defer", 43), raw: "" }),
    );
    await delay(BATCH_MS * 4);
    assert.equal(rec.prompts.length, 2, "a word to all prompts nothing: counts wake no turn");
    assert.equal(
      await rec.prompt("s-room", "ход"),
      `ход\n\n${countOf(1, 42)}`,
      "a word to all is a count riding the next prompt, its text behind the history pointer",
    );
  } finally {
    await rec.stop();
  }
});

// English Iskron (#6080): a bridge aimed at a *.ai server speaks English in what
// it writes itself — the case frame's header, the kind words, the case batch —
// with the names of the norm (#6075): case, ledger line «[was] [did] = verdict».
// The frames below carry Latin data only, so any Cyrillic left is the plugin's own.
const ALEX = { kind: "standing", standing: "@alex:probe", name: "Alex", karta: { seq: 48 } };
const latin = (f) => ({ ...f, room: { ...f.room, zachin: "Bench" } });
const CYRILLIC = /[а-яё]/i;

for (const [server, en] of [
  ["https://mcp.iskron.ai/", true],
  ["https://mcp.iskron.ru/", false],
]) {
  test(`a plugin whose bridge looks at ${server} writes the case frame header and batch ${en ? "in English, without Cyrillic" : "in Russian, as before"}`, async () => {
    const b = bridgeEnv(`lang-${en ? "en" : "ru"}`);
    const rec = await plugin({ ...b.env, ISKRON_BRIDGE_URL: server });
    try {
      await until(() => rec.tools().has("iskron_channel"), "the channel tool", 8000);
      await rec.call("iskron_channel", { action: "connect" }, "s-lang");
      const [pid] = pidsOf(b.log);
      const send = async (frame, i) => {
        appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
        await until(() => rec.prompts.length === i, `prompt ${i}`);
        return rec.prompts[i - 1].text;
      };
      const word = await send(
        latin({
          ...roomFrame("said", { author: ALEX, stack: "interrupt", body: "look at 41" }),
          addressee: ME,
        }),
        1,
      );
      const progressed = latin(
        roomFrame("progress", {
          author: ALEX,
          key: "tests",
          line: { done: "probes green", verdict: "partial", note: "no network" },
        }),
      );
      appendFileSync(
        `${b.events}.${pid}`,
        event("frame", { frame: progressed, raw: JSON.stringify(progressed) }),
      );
      await delay(BATCH_MS * 4);
      assert.equal(rec.prompts.length, 1, "a count wakes no turn");
      const line = (await rec.prompt("s-lang", "go")).replace(/^go\n\n/, "");
      // #6574: a ledger line not to the seat is a count riding the next prompt; its words stay in history.
      if (en) {
        assert.doesNotMatch(word, CYRILLIC, word);
        assert.doesNotMatch(line, CYRILLIC, line);
        assert.match(word, /^case №7 \(realm="r5"\) «Bench» \[\d+\] message from @alex:probe\n/);
        assert.doesNotMatch(word, /answer:/);
        assert.match(
          line,
          /^case №7 \(realm="r5"\) «Bench»: 1 records, yours 0; in full — iskron_case\(/,
        );
      } else {
        assert.match(word, /^№7 \(realm="r5"\) «Bench» \[\d+\] слово от @alex:probe\n/);
        assert.doesNotMatch(word, /ответ:/);
        assert.match(line, /^№7 \(realm="r5"\) «Bench»: записей 1, тебе 0; целиком — /);
      }
      assert.doesNotMatch(line, /probes green/);
    } finally {
      await rec.stop();
    }
  });
}

// The dictionary of room kinds (#5851): event_kind decides, stack counts only on said.
test("room kinds: closing steers a busy agent despite stack=defer and says who may object; progress and an unknown kind queue; said follows its stack", async () => {
  const b = bridgeEnv("room-kinds");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-kinds");
    const [pid] = pidsOf(b.log);
    const send = async (frame, i) => {
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
      await until(() => rec.prompts.length === i, `prompt ${i}`);
      return rec.prompts[i - 1];
    };
    const c = closing();
    const p1 = await send(c, 1);
    assert.equal(p1.delivery, "steer", "closing interrupts the running turn, stack=defer or not");
    assert.match(
      p1.text,
      /ведущий @aleksei:probe предлагает закрыть дело до 2026-09-23T10:05:00Z; свидетельства: 41/,
    );
    assert.match(p1.text, /ты можешь возразить — iskron_case\(action="object", in_reply_to=50\)/);
    assert.match(p1.text, /^№7 \(realm="r5"\) «Стенд» \[50\] /, "the case and the entry lead");
    assert.match(
      p1.text,
      /\nсделано, см\. 41\nкарточек к тебе без ответа: неизвестно$/,
      "the body passes through once, closing waits no say",
    );

    // #6574: records not to the seat are a count, whatever their stack — and a
    // batch of counts alone prompts nothing: it rides the next prompt.
    const quiet = async (frame) => {
      const n = rec.prompts.length;
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
      await delay(BATCH_MS * 4);
      assert.equal(rec.prompts.length, n, `${frame.event_kind} prompted on its own`);
    };
    await quiet(progress());
    await quiet(unknownKind()); // never interrupts, even with stack=interrupt
    await quiet(saidFrame("interrupt", 62)); // a word to all with stack=interrupt
    await quiet(saidFrame("defer", 63));

    // An invite to my ROLE (api 0.89.6): the key carries the role node id, the line's karta my seq.
    const r1 = await send(roleInvite(68), 2);
    assert.equal(r1.delivery, "steer", "an invite to my role interrupts");
    assert.match(
      r1.text,
      /^№7 \(realm="r5"\) «Стенд»: записей 5, тебе 1; [^\n]*since="43"\)\.\n/,
      "the counts waiting ride in front of the next prompt, the invite under them (#9654)",
    );
    assert.match(r1.text, /\n\[68\] @aleksei:probe зовёт 🚚 Поставщик плитки в дело/);
    assert.doesNotMatch(r1.text, /пробы зелёные|род weather мосту неизвестен|стопкой/);
    await quiet(roleInvite(69, MY_KARTA + 1)); // an invite to another role
    const otherRealm = roleInvite(70);
    otherRealm.line.fields.karta.realm = "@alari/other";
    await quiet(otherRealm); // my role's seq in another graph is not my role
    const r4 = await send(withdraw(71), 3);
    assert.equal(r4.delivery, "queue", "a withdrawn invite batches, even when it was mine");
    assert.match(r4.text, /^№7 \(realm="r5"\) «Стенд»: записей 3, тебе 1; /);
    assert.match(r4.text, /приглашение отозвано, отзывает @aleksei:probe/);

    const p6 = await send(roomFrame("invite", { entry_id: 64, key: `invite:${ME_ID}` }), 4);
    assert.equal(p6.delivery, "steer", "an invite to my own standing id interrupts");
    assert.match(p6.text, new RegExp(`@aleksei:probe зовёт ${ME_ID} в дело`));
    await quiet(
      roomFrame("invite", {
        entry_id: 65,
        key: "invite:5744a929-982c-4efe-88ff-480ab66f61b8",
        fields: { standing: { name: "Прораб", standing: "@other:x" } },
      }),
    );
    await quiet(roomFrame("opened", { entry_id: 66 }));
    const p9 = await send(roomFrame("invite", { entry_id: 67, key: "invite:@tester:proba" }), 5);
    assert.equal(p9.delivery, "steer", "an invite to my own standing address interrupts too");
    assert.match(
      p9.text,
      /^№7 \(realm="r5"\) «Стенд»: записей 3, тебе 1; [^\n]*\n\[67\] /,
      "the invite to another and opened, the invite to me under them (#9654)",
    );
    assert.doesNotMatch(p9.text, /Прораб/, "an invite to someone else is a count, no words");
    // may_object carries standing ids only: my address there is not me, another id is not me.
    const notMine = closing();
    notMine.line.fields.may_object = ["@tester:proba", "9b2e4d6f-1a3c-4e5b-9d7f-0c2e4a6b8d1f"];
    const p10 = await send(notMine, 6);
    assert.equal(p10.delivery, "steer", "closing interrupts even when I may not object");
    assert.match(p10.text, /возражать не тебе/);
    assert.doesNotMatch(p10.text, /ты можешь возразить/);
  } finally {
    await rec.stop();
  }
});

// A question in the case (Э1 contract, graph nks-dev #6867; the bridge's share — #6868):
// the answer to my question steers the waiting agent at once (#6655); the same
// kinds to others prompt nothing; the withdrawal and the choice question words.
test("question kinds: an answer to my seat steers; an answer to another and a withdrawal ride the next prompt", async () => {
  const b = bridgeEnv("room-asks");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-asks");
    const [pid] = pidsOf(b.log);
    const push = (frame) =>
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
    const send = async (frame, i) => {
      push(frame);
      await until(() => rec.prompts.length === i, `prompt ${i}`);
      return rec.prompts[i - 1];
    };
    const quiet = async (frame) => {
      const n = rec.prompts.length;
      push(frame);
      await delay(BATCH_MS * 4);
      assert.equal(rec.prompts.length, n, `${frame.event_kind} prompted on its own`);
    };
    const options = [
      { id: "now", label: "Сейчас" },
      { id: "later", label: "После обеда", context: "после выкладки api" },
    ];
    const q = await send(ask(90, MY_KARTA, { form: "choice", options, recommendation: {} }), 1);
    assert.equal(q.delivery, "queue", "a question to my role comes in words, not interrupting");
    assert.match(q.text, /варианты: now «Сейчас», later «После обеда» \(после выкладки api\)/);
    assert.doesNotMatch(q.text, /рекомендация/, "no recommendation — no words for it");
    await quiet(ask(95, MY_KARTA + 1, {}, OTHER_KEY));
    await quiet(answer(96, 95, BORIS));
    await quiet(askWithdrawn(98, 95)); // a question to another withdrawn
    // …withdrawn by a person's place (window, bot): still a count, not a person's word.
    const byPerson = askWithdrawn(94, 95); // its own record: one entry number is one record
    byPerson.provenance = { ...byPerson.provenance, user_karta_seq: 48 };
    await quiet(byPerson);
    const a = await send(answer(91, 90, ME, { choice: "later" }), 2);
    assert.equal(a.delivery, "steer", "the answer to my question wakes me now");
    assert.match(
      a.text,
      /^№7 \(realm="r5"\) «Стенд»: записей 5, тебе 1; /,
      "the others ride as a count",
    );
    assert.match(
      a.text,
      /\n\[91\] @dmitry:phone \(человек\) отвечает на \[90\]: later; «после обеда»/,
    );
    assert.doesNotMatch(a.text, /снят|@boris/);
    // A question to my seat (fields.to.standing) is mine even when its role is not mine.
    const toSeat = ask(97, MY_KARTA + 1);
    toSeat.line.fields.to.standing = { ...ME_SEAT, standing: ME, name: "proba" };
    const s = await send(toSeat, 3);
    assert.equal(s.delivery, "queue", "a question to my seat comes in words");
    assert.match(s.text, /спрашивает роль 🚚 Поставщик плитки \(место @tester:proba\)/);
    // Only the named seat is the addressee (#6574): another seat of my account in my role,
    // a seat of another account, my role without a seat — not mine.
    const sibling = ask(100, MY_KARTA, {}, OTHER_KEY);
    sibling.line.fields.to.standing = { id: "id-sibling", standing: "@tester:other" };
    await quiet(sibling);
    const foreign = ask(101, MY_KARTA, {}, OTHER_KEY);
    foreign.line.fields.to.standing = { id: "id-boris", standing: BORIS };
    await quiet(foreign);
    const roleOnly = ask(103, MY_KARTA, {}, OTHER_KEY);
    delete roleOnly.line.fields.to.standing;
    await quiet(roleOnly);
    // The bridge decided the frame (asks_decided): the plugin does not re-decide it by its
    // own memory — not addressed by the bridge, a count, though it would close 97 here.
    await quiet({ ...askWithdrawn(98, 97), asks_decided: true });
    // The withdrawal of the question to me open on the key (97) is mine, in words, without a wake.
    const w = await send(askWithdrawn(99, 97), 4);
    assert.equal(w.delivery, "queue", "a withdrawn question to me batches");
    assert.match(
      w.text,
      /вопрос \[97\] снят: \[выкат: сегодня\?\] \[снят: выкатили иначе\] = slop/,
    );
    // «Accepted» on my answer is mine, in words, without a wake.
    const k = await send(ack(102, 91, ME), 5);
    assert.equal(k.delivery, "queue", "an ack to me batches");
    assert.match(k.text, /ответ \[91\] принят: «выкатываю после обеда»/);
  } finally {
    await rec.stop();
  }
});

// auto — a platform record to the parent about its child case (#5893 §4.2, #4925),
// and link: not to the seat — a count each (#6574), never interrupting.
test("room kinds: auto records about a child case and link prompt nothing — one count rides the next prompt, without their words", async () => {
  const b = bridgeEnv("room-auto");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-auto");
    const [pid] = pidsOf(b.log);
    for (const frame of [
      auto("child_closed"),
      auto("child_late_objection", 82),
      auto("all_nodes_done", 83),
      link("parent"),
    ]) {
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
      await delay(BATCH_MS * 4);
    }
    assert.equal(rec.prompts.length, 0, "a child's news is no call to act: no prompt of its own");
    const rode = await rec.prompt("s-auto", "ход");
    assert.equal(rode, `ход\n\n${countOf(4, 79)}`, "one count of the case rides the next prompt");
  } finally {
    await rec.stop();
  }
});

// A word in two phases (#5893 §4.5b): not to the seat — a count, no prompt of
// its own (#6574); the body of a word to me follows its stack, whole.
test("room kinds: a said in flight, bodies and aborts not to me prompt nothing and ride as a count; the body of a word to me steers", async () => {
  const b = bridgeEnv("room-body");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-body");
    const [pid] = pidsOf(b.log);
    const put = async (frame) => {
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
      await delay(BATCH_MS * 4);
    };
    await put(saidInFlight(54));
    await put(bodyFrame(55, 54));
    assert.equal(rec.prompts.length, 0, "a word to all in two phases prompts nothing");
    await put({ ...bodyFrame(61, 60, "текст моего слова"), stack: "interrupt", addressee: ME });
    assert.equal(rec.prompts.length, 1);
    const loudP = rec.prompts[0];
    assert.equal(loudP.delivery, "steer", "body of a word to me with stack=interrupt steers");
    assert.match(
      loudP.text,
      /^№7 \(realm="r5"\) «Стенд»: записей 3, тебе 1; [^\n]*since="53"\)\.\n/,
    );
    assert.match(loudP.text, /\n\[61\] текст слова \[60\] от @aleksei:probe/);
    assert.match(
      loudP.text,
      /\nтекст моего слова\nкарточек к тебе без ответа: неизвестно$/,
      "the word's text passes through whole",
    );
    assert.doesNotMatch(
      loudP.text,
      /текст второй фазы/,
      "the text of a word to all stays in history",
    );
    await put(bodyAborted(57, 56));
    await put(bodyLapsed(59, 58));
    await put(saidFrame("interrupt", 62));
    assert.equal(
      rec.prompts.length,
      1,
      "aborts and a word to all prompt nothing, whatever the stack",
    );
    assert.equal(await rec.prompt("s-body", "ход"), `ход\n\n${countOf(3, 56)}`);
  } finally {
    await rec.stop();
  }
});

// A case burst was one queue prompt per frame, and OpenCode hands the queue out one
// prompt per turn: on a live case the lag reached an hour and a half, and direct
// words stood in the same queue behind it.
// Ключи разные: строки одного ключа свернулись бы в последнюю (#6718).
const caseBurst = (from, n) =>
  Array.from({ length: n }, (_, i) => progress(from + i, `key-${from + i}`));
const lines = (frames) =>
  frames.map((frame) => event("frame", { frame, raw: JSON.stringify(frame) })).join("");

test("ten case frames in a row not to the seat prompt nothing: one count of the case with the history pointer rides the next prompt, no line per frame", async () => {
  const b = bridgeEnv("case-burst");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-burst");
    const [pid] = pidsOf(b.log);
    appendFileSync(`${b.events}.${pid}`, lines(caseBurst(201, 10)));
    await delay(BATCH_MS * 6);
    assert.equal(rec.prompts.length, 0, "a burst of counts wakes no turn");
    // #6574: records not to the seat — one count per case, no text, no envelopes.
    assert.equal(await rec.prompt("s-burst", "ход"), `ход\n\n${countOf(10, 200)}`);
    assert.equal(await rec.prompt("s-burst", "ещё"), "ещё", "the count rides once");
  } finally {
    await rec.stop();
  }
});

// An addressed word not to me (#6081): no body, no steer; #6574: a count of the case.

/**
 * Кадры в мост сессии; ждать, пока промптов станет n, и ещё окна — лишнего не
 * пришло; rode — что прочтёт модель в следующем промпте «ход» (счёт попутно).
 */
async function asidePrompts(name, frames, n) {
  const b = bridgeEnv(name);
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, `s-${name}`);
    const [pid] = pidsOf(b.log);
    appendFileSync(`${b.events}.${pid}`, lines(frames));
    await until(() => rec.prompts.length >= n, `${n} prompt(s)`);
    await delay(BATCH_MS * 4);
    const prompts = [...rec.prompts];
    prompts.rode = await rec.prompt(`s-${name}`, "ход");
    return prompts;
  } finally {
    await rec.stop();
  }
}

// Contract #7334 → #7333: graph inbox is input to the next turn, not a steer.
for (const mode of ["deliver", "stop", "write-error", "restart"]) {
  test(`notified receipt: real bridge OpenCode actual admitted context ${mode}`, () =>
    notifiedContext(mode));
}
async function notifiedContext(mode) {
  const previous = Object.fromEntries(
    ["ISKRON_BRIDGE_AUTH_DIR", "ISKRON_BRIDGE_DAEMON"].map((k) => [k, process.env[k]]),
  );
  const fake = await startFakeNks({ pat: "nks_pat_receipt" });
  await fake.control({ richTools: true });
  const dir = mkdtempSync(join(SANDBOX, "receipt-"));
  const auth = join(dir, "auth");
  const env = {
    ISKRON_BRIDGE_PATH: REAL_BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: "nks_pat_receipt",
    ISKRON_BRIDGE_AUTH_DIR: auth,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
  };
  let rec = await plugin(env, { location: { directory: dir } });
  try {
    await until(() => rec.tools().has("iskron_channel"), "tools", 15000);
    await rec.call("iskron_stand", { realm: "nks-dev", karta: 931, name: "proba" }, "receipt");
    const old = graphPosed("receipt-old", 9);
    const latest = graphPosed("receipt-latest", 10);
    Object.assign(latest.body, { vimarsha_version: 2, vimarsha_name: "ACTUAL_CONTEXT_LATEST" });
    for (const f of [old, latest]) await fake.control({ ws_send: JSON.stringify(f) });
    const folder = join(auth, "standings");
    await until(
      () => readdirSync(folder).some((f) => f.endsWith(".graph-retirements.json")),
      "sidecar",
    );
    await delay(300);
    const marks = () =>
      readdirSync(folder)
        .filter((f) => f.endsWith(".seen"))
        .flatMap((f) => readFileSync(join(folder, f), "utf8").split("\n"));
    assert.ok(!marks().includes(seenKey("ev:10")), "notification is not actual context");
    assert.ok(!marks().includes(seenKey("ev:9")));
    assert.equal(rec.prompts.length, 0);
    const ledger = join(
      folder,
      readdirSync(folder).find((f) => f.endsWith(".graph-retirements.json")),
    );
    assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries.length, 1);
    if (mode === "restart") {
      await rec.stop();
      await fake.control({ places: [{ karta: "931", name: "proba", listening: false }] });
      rec = await plugin(env, { location: { directory: dir } });
      await until(() => rec.tools().has("iskron_channel"), "restarted tools", 15000);
      await rec.call("iskron_stand", { realm: "nks-dev", karta: 931, name: "proba" }, "receipt");
      for (const f of [old, latest, old])
        await fake.control({ ws_send: JSON.stringify({ ...f, id: `restart-${f.id}` }) });
      await delay(300);
      assert.ok(!marks().includes(seenKey("ev:10")));
      assert.ok(!marks().includes(seenKey("ev:9")));
      assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries[0].eventKey, seenKey("ev:10"));
    }
    if (mode === "stop") {
      await fake.control({ ws_close: 4001, ws_close_reason: "revoked:person" });
      await delay(300);
      assert.ok(!marks().includes(seenKey("ev:10")));
      assert.ok(!marks().includes(seenKey("ev:9")));
      assert.deepEqual(JSON.parse(readFileSync(ledger, "utf8")).entries, []);
      return;
    }
    const seen = ledger.slice(0, -".graph-retirements.json".length);
    await rec.promptRaw("receipt", "unchanged", { messageID: "receipt-user" });
    if (mode === "write-error") {
      mkdirSync(seen);
      await assert.rejects(() => rec.context("receipt"), /EISDIR|directory/);
      assert.equal(JSON.parse(readFileSync(ledger, "utf8")).entries.length, 1);
      rmSync(seen, { recursive: true });
      await rec.promptRaw("receipt", "retry", { messageID: "receipt-retry" });
    }
    const context = await rec.context("receipt");
    assert.match(context, /ACTUAL_CONTEXT_LATEST/);
    assert.ok(marks().includes(seenKey("ev:10")));
    await fake.control({ ws_send: JSON.stringify({ ...old, id: "receipt-old-replay" }) });
    await until(() => marks().includes(seenKey("ev:9")), "retired after actual context");
  } finally {
    await rec.stop();
    await fake.stop();
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function graphContext(name, frames, stopped = false) {
  const b = bridgeEnv(name);
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    const sid = `s-${name}`;
    await rec.call("iskron_channel", { action: "connect" }, sid);
    const [pid] = pidsOf(b.log);
    appendFileSync(`${b.events}.${pid}`, lines(frames));
    await delay(BATCH_MS * 4);
    if (stopped) {
      appendFileSync(`${b.events}.${pid}`, event("stopped", { text: "GRAPH_STOP" }));
      await delay(BATCH_MS * 4);
      appendFileSync(`${b.events}.${pid}`, event("held", { key: "k", automatic: false }));
      await delay(BATCH_MS * 4);
    }
    const input = "ход";
    const messageID = `user-${name}`;
    assert.equal(await rec.promptRaw(sid, input, { messageID }), input);
    const messages = rec.messages(sid);
    assert.equal(messages.at(-1).content[0].text, input, "stored user is unchanged");
    assert.equal(await rec.context(sid, "context", []), "", "no other message drains inbox");
    const rode = await rec.context(sid, "context", messages);
    assert.equal(await rec.context(sid, "context", messages), "", "context is one shot");
    if (!stopped) {
      appendFileSync(`${b.events}.${pid}`, lines(frames));
      await delay(BATCH_MS * 4);
      assert.equal(await rec.promptRaw(sid, "ещё", { messageID: `again-${name}` }), "ещё");
      assert.equal(await rec.context(sid), "", "replayed event stays read in a new turn");
    }
    const prompts = [...rec.prompts];
    prompts.rode = rode;
    return prompts;
  } finally {
    await rec.stop();
  }
}

test("graph inbox contract: OpenCode stop drops pending graph before an explicit return", async () => {
  const got = await graphContext("graph-stop", [graphPosed("stopped-graph", 733310)], true);
  assert.equal(got.length, 0);
  assert.doesNotMatch(got.rode, /5829/);
});

test("graph inbox contract: OpenCode keeps distinct graph and question identities", async () => {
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
  const got = await graphContext("graph-distinct", frames);
  assert.equal(got.length, 0);
  for (let i = 0; i < 3; i++) assert.match(got.rode, new RegExp(`DISTINCT_${i}`));
});

test("graph inbox contract: OpenCode case-pile flush never drains pending graph text", async () => {
  const got = await graphContext("graph-beside-ask", [graphPosed("g-beside", 733314), ask(90)]);
  assert.match(got.rode, /5829/, "case-pile timer must leave graph for next-turn context");
  assert.ok(
    got.every((p) => !p.text.includes("5829")),
    "graph starts no prompt of its own",
  );
});

test("graph inbox contract: posed_to waits for the next OpenCode turn without steering", async () => {
  const prompts = await graphContext("graph-next-turn", [graphPosed("g-next", 733301)]);
  assert.equal(prompts.length, 0, "posed_to must not start or interrupt a turn");
  assert.match(prompts.rode, /5829/, "the pending question must enter the next turn");
});

test("graph inbox contract: OpenCode folds updates of one question into the latest", async () => {
  const first = graphPosed("g-first", 733302);
  first.body.vimarsha_name = "GRAPH_OLD_VERSION";
  const last = graphPosed("g-last", 733303);
  Object.assign(last.body, {
    vimarsha_version: 2,
    vimarsha_name: "GRAPH_LAST_VERSION",
    reason: "updated",
  });
  const prompts = await graphContext("graph-fold", [first, last]);
  assert.match(prompts.rode, /GRAPH_LAST_VERSION/, "latest update must wait for the next turn");
  assert.doesNotMatch(
    prompts.rode,
    /GRAPH_OLD_VERSION/,
    "superseded question must not enter the turn",
  );
  assert.equal(prompts.length, 0, "neither update may steer");
});

for (const graphFirst of [true, false]) {
  test(`graph inbox contract: OpenCode deduplicates event_id, graph first=${graphFirst}`, async () => {
    const graph = graphPosed(`g-copy-${graphFirst}`, 733304);
    const room = { ...progress(733304), event_id: 733304 };
    const prompts = await graphContext(
      `graph-copy-${graphFirst}`,
      graphFirst ? [graph, room] : [room, graph],
    );
    assert.doesNotMatch(prompts.rode, /записей/, "the room copy must not add a second event count");
    assert.match(prompts.rode, /5829/, "the graph event must enter the next turn");
    assert.equal((prompts.rode.match(/5829/g) ?? []).length, 1, "event body occurs once");
    assert.equal(prompts.length, 0, "duplicate events must not steer");
  });
}

test("(а) an addressed word not to me with stack interrupt prompts nothing: a count without its body rides the next prompt", async () => {
  const prompts = await asidePrompts("aside-one", [addressed(80)], 0);
  assert.equal(prompts.length, 0, "a word not to me never steers, nor queues on its own");
  assert.equal(prompts.rode, `ход\n\n${countOf(1, 79)}`);
});

test("(а2) an addressed word whose addressee has left the case (addressee_left) stays its addressee's: a count, no text", async () => {
  const prompts = await asidePrompts("aside-left", [addressedLeft(89)], 0);
  assert.equal(prompts.length, 0);
  assert.equal(prompts.rode, `ход\n\n${countOf(1, 88)}`);
});

// Точный адрес (#6574, дело №1249): соседнее место моей роли и учётки — не я.
test("records to a sibling seat of my role and account prompt nothing: one count, тебе 0, none of their text", async () => {
  const { frames, hidden } = siblingMatrix();
  const prompts = await asidePrompts("sibling-seat", frames, 0);
  assert.equal(prompts.length, 0, JSON.stringify(prompts.map((p) => p.text)));
  assert.match(prompts.rode, new RegExp(`записей ${frames.length}, тебе 0;`));
  for (const s of hidden)
    assert.ok(!prompts.rode.includes(s), `«${s}» reached another seat:\n${prompts.rode}`);
});

// Дело №1249: зов чужой роли на мой вопрос и его отзыв — адрес записи роль, не я (#6574).
test("a platform call of another role in reply to my question, and its withdrawal, prompt nothing: тебе 0", async () => {
  const calls = [roleAsked(97, 99, 90), roleAsked(98, 99, 97, true)];
  const prompts = await asidePrompts("role-asked", calls, 0);
  assert.equal(prompts.length, 0, JSON.stringify(prompts.map((p) => p.text)));
  assert.match(prompts.rode, /записей 2, тебе 0;/);
  assert.doesNotMatch(prompts.rode, /зовёт/);
});

// #8281: from_person API — первый признак слова человека; без него и без старых — счёт.
test("a person's word with from_person and no user_karta_seq steers as a person's; without it, a count", async () => {
  const prompts = await asidePrompts("from-person", [personWord(110), personWord(111, false)], 1);
  assert.equal(prompts.length, 1, JSON.stringify(prompts.map((p) => p.text)));
  assert.equal(prompts[0].delivery, "steer");
  assert.match(
    prompts[0].text,
    /^№7 \(realm="r5"\) «Стенд» \[110\] слово от @dmitry:phone \(человек\)\n/,
  );
  assert.match(prompts[0].text, /СЛОВО-ЧЕЛОВЕКА-110\nкарточек к тебе без ответа: неизвестно$/);
  assert.match(prompts.rode, /записей 1, тебе 0/);
  assert.doesNotMatch(prompts.rode, /СЛОВО-ЧЕЛОВЕКА-111/);
});

// Дело №1249, #6974: снятие зова моей роли доходит месту роли, выбранному API, — как сам зов.
test("the withdrawal of the platform's call of my role reaches me: тебе 1 and the withdrawal line", async () => {
  const prompts = await asidePrompts("role-withdrawn", [roleAsked(98, MY_KARTA, 97, true)], 1);
  const text = [...prompts.map((p) => p.text), prompts.rode].join("\n");
  assert.match(text, /записей 1, тебе 1/);
  assert.match(text, /\[98\] приглашение отозвано/);
});

// Проба B (#6867): вопрос только роли — текст одному месту, выбранному API (поле предположено).
test("B: a question to my role alone, the api's choice another seat or none, prompts nothing: a count, тебе 0", async () => {
  const prompts = await asidePrompts("role-only", [roleOnlyAsk(72, SIB), roleOnlyAsk(73)], 0);
  assert.equal(prompts.length, 0, JSON.stringify(prompts.map((p) => p.text)));
  assert.match(prompts.rode, /записей 2, тебе 0;/);
  assert.doesNotMatch(prompts.rode, /ВОПРОС-РОЛИ/);
});

test("B control: a question to my role alone with me the api's choice comes in words", async () => {
  const prompts = await asidePrompts(
    "role-chosen",
    [roleOnlyAsk(74, { ...ME_SEAT, standing: ME })],
    1,
  );
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].text, /ВОПРОС-РОЛИ-74/);
});

// Проба C (дело №1249 [19]): место сличается по id; строка addressee — лишь без id, null — ничего.
test("C: the seat is matched by id: a null or another's addressee string with my id is mine; my string with another's id is not", async () => {
  const { mine, theirs } = idMatrix();
  const prompts = await asidePrompts("by-id", [...theirs, ...mine], 1);
  const text = [...prompts.map((p) => p.text), prompts.rode].join("\n");
  assert.match(text, new RegExp(`записей ${mine.length + theirs.length}, тебе ${mine.length}`));
  for (const f of mine)
    assert.ok(text.includes(`ID-${f.entry_id}`), `mine [${f.entry_id}] lost:\n${text}`);
  for (const f of theirs)
    assert.ok(!text.includes(`ID-${f.entry_id}`), `[${f.entry_id}] leaked:\n${text}`);
});

// Строки работы одного ключа сворачиваются в последнюю (#6718): счёт — после свёртки, сменённые — числом.
test("progress lines of one key fold into the last: the count names the superseded; bad and the word to me stay", async () => {
  const bad = roomFrame("progress", {
    entry_id: 47,
    key: "tests",
    line: { done: "упало", verdict: "bad" },
  });
  const frames = [progress(44), progress(45), progress(46), bad, addressed(48, ME)];
  const prompts = await asidePrompts("fold", frames, 1);
  assert.equal(prompts.length, 1, "only the word to me prompts");
  assert.match(
    prompts[0].text,
    /тайное слово 48\nкарточек к тебе без ответа: неизвестно$/,
    "the word to me whole",
  );
  assert.match(
    prompts.rode,
    /^ход\n\n№7 \(realm="r5"\) «Стенд»: записей 2, тебе 0, сменённых строк ключа 2; /,
  );
});

// Одно событие — инбоксом роли и записью дела с event_id конверта (#6563): копия дела,
// ждущая в пачке, вынимается кадром инбокса — событие входит один раз (#5842).
test("a case copy of an event waiting in the pile is taken out by its inbox frame: no count rides on", async () => {
  const frames = [{ ...progress(60), event_id: 5 }, graphPosed("g-5", 5)];
  const prompts = await graphContext("event-copy", frames);
  assert.equal(prompts.length, 0, "the inbox frame starts no prompt");
  assert.match(prompts.rode, /5829/, "the question enters separate next-turn context");
  assert.doesNotMatch(prompts.rode, /записей/, "no count of the case copy rides along");
});

test("(б) three addressed words of one pair in a row are one count «записей 3»", async () => {
  const prompts = await asidePrompts(
    "aside-run",
    [81, 82, 83].map((id) => addressed(id)),
    0,
  );
  assert.equal(prompts.length, 0);
  assert.equal(prompts.rode, `ход\n\n${countOf(3, 80)}`);
});

test("(в) an addressed word to me with stack interrupt steers at once and whole, no answer call; the count before it rides on", async () => {
  const prompts = await asidePrompts("aside-mine", [addressed(86), addressed(87, ME)], 1);
  assert.equal(prompts.length, 1, "only the word to me prompts");
  assert.equal(prompts[0].delivery, "steer");
  assert.match(
    prompts[0].text,
    /слово от @aleksei:probe[^\n]*\nтайное слово 87\nкарточек к тебе без ответа: неизвестно$/,
  );
  assert.equal(prompts.rode, `ход\n\n${countOf(1, 85)}`);
});

test("(г) a word without an addressee between two asides is not to me either: one count of three", async () => {
  const frames = [
    addressed(90, BORIS, "defer"),
    saidFrame("defer", 91),
    addressed(92, BORIS, "defer"),
  ];
  const prompts = await asidePrompts("aside-plain", frames, 0);
  assert.equal(prompts.length, 0);
  assert.equal(prompts.rode, `ход\n\n${countOf(3, 89)}`);
});

test("(д) an addressed word not to me in flight and then its body with stack interrupt: one count, no body, no prompt", async () => {
  const prompts = await asidePrompts(
    "aside-body",
    [addressedInFlight(94), addressedBody(95, 94)],
    0,
  );
  assert.equal(prompts.length, 0, "the body does not steer apart");
  assert.equal(prompts.rode, `ход\n\n${countOf(2, 93)}`);
});

// A word in two phases addressed to the seat by a reply or as important: its
// said in flight promises the text, so the body brings it; the echo of my own
// word is not addressed to me.
test("(ж) the body of a reply to me and of an important word comes as text; the body of my own word is a count", async () => {
  const prompts = await asidePrompts(
    "two-phase-mine",
    [
      replyInFlight(54),
      bodyFrame(55, 54, "ответ мне второй фазой"),
      importantInFlight(56),
      importantBody(57, 56),
      ownBody(59, 58),
    ],
    1,
  );
  assert.equal(prompts.length, 1);
  const text = prompts[0].text;
  assert.match(text, /^№7 \(realm="r5"\) «Стенд»: записей 5, тебе 4; /, text);
  assert.match(text, /\n\[55\] текст слова \[54\] [^\n]*: ответ мне второй фазой\n/, text);
  assert.match(
    text,
    /\n\[57\] текст слова \[56\] [^\n]*: важное тело 56\nкарточек к тебе без ответа: неизвестно$/,
    text,
  );
  assert.doesNotMatch(text, /моё тело 58/, text);
});

test("(е) a word whose body the platform withheld (body_withheld) counts with the rest", async () => {
  const prompts = await asidePrompts("aside-withheld", [addressed(97), withheld(98)], 0);
  assert.equal(prompts.length, 0);
  assert.equal(prompts.rode, `ход\n\n${countOf(2, 96)}`);
});

// A short frame (#6081, the owner's word): 1–3 lines, no raw JSON, the text once;
// a burst to me carries a count head and a line per record to me (#6574).
test("a lone case frame to me is short: a said's text once, no JSON, «in reply to»; a burst is a count head, lines only for what is mine", async () => {
  const reply = { ...saidFrame("interrupt", 62), addressee: ME };
  reply.in_reply_to = 60;
  const mineDefer = { ...saidFrame("defer", 86), addressee: ME };
  const prompts = await asidePrompts(
    "short-frame",
    [reply, progress(44), joinedMember(85), mineDefer],
    2,
  );
  const word = prompts.find((p) => p.delivery === "steer").text;
  assert.equal(word.split("слово со стопкой interrupt").length - 1, 1, word);
  assert.match(
    word,
    /^№7 \(realm="r5"\) «Стенд» \[62\] слово от @aleksei:probe[^\n]*в ответ на \[60\]\n/,
  );
  assert.ok(!word.includes('{"'), word);
  const batch = prompts.find((p) => p.delivery === "queue").text.split("\n");
  assert.match(batch[0], /^№7 \(realm="r5"\) «Стенд»: записей 3, тебе 1; /);
  assert.match(batch[1], /^\[86\] слово от @aleksei:probe/);
  assert.equal(batch.length, 3, batch.join("\n"));
  assert.equal(batch[2], "карточек к тебе без ответа: неизвестно");
  assert.ok(!batch.join("\n").includes("пробы зелёные"), batch.join("\n"));
});

test("a direct word and a human word amid a case burst steer apart and whole; the burst stays one count", async () => {
  const b = bridgeEnv("case-direct");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-direct");
    const [pid] = pidsOf(b.log);
    // Both carry stack=defer: a stack is a case's word, not a reason to queue a direct word.
    const direct = { ...directWord("direct-9"), stack: "defer" };
    const human = saidFrame("defer", 230);
    human.provenance = { ...human.provenance, as_person: true };
    appendFileSync(
      `${b.events}.${pid}`,
      lines([...caseBurst(211, 5), direct, human, ...caseBurst(216, 5)]),
    );
    await until(() => rec.prompts.length >= 2, "two words");
    await delay(BATCH_MS * 4);
    assert.equal(rec.prompts.length, 2, "two words apart, the ten case frames prompt nothing");
    const steered = rec.prompts.filter((p) => p.delivery === "steer");
    assert.equal(steered.length, 2, "neither word waits in the case queue");
    assert.equal(
      steered[0].text,
      `роль #48 (@alari:sosed)\nпрямое слово соседа\nответ: iskron_channel(action="send", realm=r5, karta=48, standing=@alari:sosed, in_reply_to=${wordSeq("direct-9")}, text=…)\nкарточек к тебе без ответа: неизвестно`,
      "the direct word goes whole and short: who, the text and its reply door (#9128)",
    );
    assert.match(
      steered[1].text,
      /^№7 \(realm="r5"\) «Стенд» \[230\] слово от @aleksei:probe \(человек\)\n/,
    );
    assert.match(
      steered[1].text,
      /\nслово со стопкой defer\nкарточек к тебе без ответа: неизвестно$/,
      "the human word goes whole",
    );
    assert.equal(
      await rec.prompt("s-direct", "ход"),
      `ход\n\n${countOf(10, 210)}`,
      "the ten case frames are one count riding the next prompt, no word inside",
    );
  } finally {
    await rec.stop();
  }
});

// #9128 (дело №2145, находки ревью №2141): прямое слово человека из окна несёт id слова,
// граф кадра и provenance человека — под текстом полный send: у iskron_channel обязательны
// realm и karta (роль адресата-человека — from_karta_seq, иначе user_karta_seq), standing —
// имя места, не id. Части нет — строка «адреса для ответа нет: …» вместо молчания, чтобы
// агент не искал адрес. Слово делателя строк не получает.
test("a direct word — a person's or a doer's — carries a full send under its text; a missing address part is said aloud", async () => {
  const b = bridgeEnv("human-direct");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-human");
    const [pid] = pidsOf(b.log);
    // Граф и номер слова — публичные (#15404, #15406); нет части — нет и её номера.
    const windowWord = (id, provenance, realm = "r5") => ({
      type: "message",
      ...(id ? { id, message_seq: wordSeq(id) } : {}),
      ...(realm ? { realm } : {}),
      body: `СЛОВО-ИЗ-ОКНА-${id ?? "БЕЗ-ID"}`,
      provenance: { auth: "oidc", user: "dmitry", from_person: true, ...provenance },
    });
    appendFileSync(
      `${b.events}.${pid}`,
      lines([
        windowWord("win-9", { from_standing: "@dmitry:bridge", from_karta_seq: 1226 }),
        // Слово без места роли (as_person): роль адресата — из user_karta_seq.
        windowWord("win-12", { from_standing: "@dmitry:window", user_karta_seq: 1226 }),
        // Номер места не называет его: standing у send — адрес или половина имени.
        windowWord("win-10", { from_standing_seq: 77, user_karta_seq: 1226 }),
        windowWord("win-13", { from_standing: "@dmitry:window" }, ""),
        directWord("peer-9"),
        windowWord(null, { from_standing: "@dmitry:bridge", from_karta_seq: 1226 }),
      ]),
    );
    await until(() => rec.prompts.length >= 6, "six words");
    await delay(BATCH_MS * 2);
    assert.equal(rec.prompts.length, 6, JSON.stringify(rec.prompts.map((p) => p.text)));
    const byWord = (marker) => {
      const got = rec.prompts.find((p) => p.text.includes(marker));
      assert.ok(got, `${marker} lost:\n${JSON.stringify(rec.prompts.map((p) => p.text))}`);
      assert.match(got.text, /\nкарточек к тебе без ответа: неизвестно$/);
      return got.text.replace(/\nкарточек к тебе без ответа: неизвестно$/, "");
    };
    assert.equal(
      rec.prompts.every((p) => p.delivery === "steer"),
      true,
    );
    // Полный вызов: ответ исполняется по напечатанной строке без восстановления данных.
    const reply = (karta, standing, id) =>
      `ответ: iskron_channel(action="send", realm=r5, karta=${karta}, standing=${standing}, in_reply_to=${wordSeq(id)}, text=…)`;
    assert.equal(
      byWord("СЛОВО-ИЗ-ОКНА-win-9"),
      `человек @dmitry (@dmitry:bridge)\nСЛОВО-ИЗ-ОКНА-win-9\n${reply(1226, "@dmitry:bridge", "win-9")}`,
    );
    assert.equal(
      byWord("СЛОВО-ИЗ-ОКНА-win-12"),
      `человек @dmitry (@dmitry:window)\nСЛОВО-ИЗ-ОКНА-win-12\n${reply(1226, "@dmitry:window", "win-12")}`,
    );
    assert.match(
      byWord("СЛОВО-ИЗ-ОКНА-win-10"),
      /^человек @dmitry\nСЛОВО-ИЗ-ОКНА-win-10\nадреса для ответа нет: места человека$/,
    );
    assert.match(
      byWord("СЛОВО-ИЗ-ОКНА-win-13"),
      /^человек @dmitry \(@dmitry:window\)\nСЛОВО-ИЗ-ОКНА-win-13\nадреса для ответа нет: графа, роли человека$/,
    );
    assert.equal(
      byWord("прямое слово соседа"),
      `роль #48 (@alari:sosed)\nпрямое слово соседа\n${reply(48, "@alari:sosed", "peer-9")}`,
    );
    assert.match(
      byWord("СЛОВО-ИЗ-ОКНА-БЕЗ-ID"),
      /^человек @dmitry \(@dmitry:bridge\)\nСЛОВО-ИЗ-ОКНА-БЕЗ-ID\nадреса для ответа нет: id слова$/,
    );
  } finally {
    await rec.stop();
  }
});

test("a lone interrupting case frame still steers at once and whole", async () => {
  const b = bridgeEnv("case-lone");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-lone");
    const [pid] = pidsOf(b.log);
    const c = closing();
    appendFileSync(`${b.events}.${pid}`, lines([c]));
    await until(() => rec.prompts.length === 1, "the closing prompt");
    await delay(BATCH_MS * 3);
    assert.equal(rec.prompts.length, 1);
    assert.equal(rec.prompts[0].delivery, "steer");
    assert.match(
      rec.prompts[0].text,
      /^№7 \(realm="r5"\) «Стенд» \[50\] ведущий /,
      "the case and the entry lead",
    );
    assert.match(
      rec.prompts[0].text,
      /\nсделано, см\. 41\nкарточек к тебе без ответа: неизвестно$/,
    );
  } finally {
    await rec.stop();
  }
});

test("while the burst prompt waits in the session's queue, new case frames wait here and go as one prompt when OpenCode takes it", async () => {
  const b = bridgeEnv("case-pending");
  const rec = await plugin(b.env, { inboxIds: true });
  try {
    await serverTools(rec);
    await rec.call("iskron_channel", { action: "connect" }, "s-pend");
    const [pid] = pidsOf(b.log);
    // Words to me with stack=defer: a burst of counts alone would prompt nothing.
    const toMe = (from, n) =>
      Array.from({ length: n }, (_, i) => ({ ...saidFrame("defer", from + i), addressee: ME }));
    appendFileSync(`${b.events}.${pid}`, lines(toMe(241, 2)));
    await until(() => rec.prompts.length >= 1, "the first burst");
    for (const [i, frame] of toMe(243, 3).entries()) {
      appendFileSync(`${b.events}.${pid}`, lines([frame]));
      await delay(BATCH_MS * 2 + i);
    }
    assert.equal(rec.prompts.length, 1, "the first prompt is not taken yet: the rest wait here");
    rec.emit({
      type: "session.inbox.delivered",
      data: { sessionID: "s-pend", inboxID: "inbox-1" },
    });
    await until(() => rec.prompts.length === 2, "the held frames after the take");
    assert.equal(rec.prompts[1].delivery, "queue");
    const held = rec.prompts[1].text.split("\n");
    assert.match(held[0], /^№7 \(realm="r5"\) «Стенд»: записей 3, тебе 3; [^\n]*since="242"\)\.$/);
    assert.deepEqual(
      held.slice(1, -1).map((l) => /\[(\d+)\]/.exec(l)?.[1]),
      ["243", "244", "245"],
      "every held frame enters the prompt that goes, none twice",
    );
    assert.equal(held.at(-1), "карточек к тебе без ответа: неизвестно");
  } finally {
    await rec.stop();
  }
});

// Today's production (api 0.86.0) sends no event_kind: a room frame keeps main's way —
// its own stack, whatever its old kind — and frames that are not room frames never meet
// the dictionary. A guard: it holds main's behaviour, so it is green on main by design.
test("room kinds leave non-room frames and the old room shape as on main: every old kind by its own stack, no unknown path", async () => {
  const b = bridgeEnv("room-legacy");
  const rec = await plugin(b.env);
  try {
    await serverTools(rec);
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-legacy");
    const [pid] = pidsOf(b.log);
    const cases = [
      [directWord(), "steer"],
      [graphOther(), "steer"],
      [legacyRoom("text", "interrupt", 71), "steer"],
      [legacyRoom("text", "defer", 72), "queue"],
      [legacyRoom("text", undefined, 73), "steer"],
      [legacyRoom("auto", "interrupt", 74), "steer"],
      [legacyRoom("direct", "interrupt", 75), "steer"],
      [legacyRoom("digest", "defer", 76), "queue"],
      [legacyRoom("important", "interrupt", 77), "steer"],
      [legacyRoom("ledger", "defer", 78), "queue"],
    ];
    for (const [i, [frame, way]] of cases.entries()) {
      appendFileSync(`${b.events}.${pid}`, event("frame", { frame, raw: JSON.stringify(frame) }));
      await until(() => rec.prompts.length === i + 1, `prompt ${i + 1}`);
      assert.equal(rec.prompts[i].delivery, way, `${frame.id} must go ${way}`);
    }
    assert.match(rec.prompts[0].text, /^роль #48 \(@alari:sosed\)\n/);
    assert.equal(
      rec.prompts[0].marked,
      true,
      "the frame carries the delivery's mark (#6815 item 3)",
    );
    assert.doesNotMatch(rec.prompts[0].text, /^№/, "a direct word is not a room word");
    assert.doesNotMatch(
      rec.prompts[1].text,
      /^№|мосту неизвестен/,
      "a graph event is not a room frame",
    );
    assert.match(
      rec.prompts[2].text,
      /^№7 \(realm="r5"\) «Стенд» \[71\] род text, стопка interrupt — роль #48\n/,
    );
    assert.match(
      rec.prompts[5].text,
      /^№7 \(realm="r5"\) «Стенд» \[74\] род auto, стопка interrupt\n/,
    );
    assert.match(
      rec.prompts[7].text,
      /^№7 \(realm="r5"\) «Стенд»: записей 1, тебе 1; [^\n]*\n\[76\] кадр room-old-76: /,
      "an old deferred room frame is a line of the case burst",
    );
    assert.ok(
      rec.prompts.every((p) => !/мосту неизвестен/.test(p.text)),
      "no old kind takes the unknown path",
    );
  } finally {
    await rec.stop();
  }
});

test("a doer's word without a standing is still a doer's word: silence of from_standing is not the platform (#2287)", async () => {
  const b = bridgeEnv("origin-guard");
  const rec = await plugin(b.env);
  try {
    await until(() => rec.tools().has("iskron_channel"), "the channel tool");
    await rec.call("iskron_channel", { action: "connect" }, "s-og");
    const [pid] = pidsOf(b.log);
    const human = {
      type: "message",
      id: "og-1",
      body: "слово человека без стояния",
      provenance: { auth: "oidc", user: "dmitry", user_karta_seq: 1226 },
    };
    appendFileSync(`${b.events}.${pid}`, event("frame", { frame: human, raw: "" }));
    await until(() => rec.prompts.length === 1, "the frame to be prompted");
    assert.doesNotMatch(
      rec.prompts[0].text,
      /от ПЛАТФОРМЫ/,
      "no from_standing outside a room is honest silence, not the platform",
    );
    assert.equal(rec.prompts[0].delivery, "steer");
  } finally {
    await rec.stop();
  }
});

// №147, observed on OpenCode 2.0.24 (surface #5048): a background child (background=true)
// hangs on a permission request without a timeout — nobody answers in the background, its
// turn never ends, the parent gets no <subagent state=…> at all. The request is the event
// permission.asked (Permission.Request: id, sessionID, action, resources — no parentID, the
// parent comes from session.get); permission.replied {requestID} takes it back. The event
// stream is the service's: only a child of this instance's spelling of its directory is
// ours — a string match, not realpath: each spelling (/tmp/W, /private/tmp/W) has its own
// instance, and only the one of the child's spelling holds its hooks and leads (#5048).
// A child's turn interrupted not by a cancel, the child without a place of its own, was
// unheard: the parent gets a word without waking.
const WAIT_SESSIONS = (dir) => [
  { id: "root", location: { directory: dir } },
  {
    id: "child",
    parentID: "root",
    title: "разбор (@general subagent)",
    location: { directory: dir },
  },
  { id: "far", parentID: "root", location: { directory: "/elsewhere/of/another" } },
];
const waitWords = (rec) => rec.synthetics.filter((s) => /ждёт разрешения|прерван \(/.test(s.text));
/** Two spellings of one directory — the probe's symlink (spellings above), so they differ on any OS. */
const twoSpellings = (name) => {
  const { LINK, REAL } = spellings(name);
  return { real: REAL.directory, link: LINK.directory };
};

test("a background child waiting on a permission: the parent hears it once, woken, from the instance of its spelling only; a repeat, a replied request, a root and another directory — no word", async () => {
  const { real, link } = twoSpellings("permission-asked");
  const env = { ISKRON_PERMISSION_WAIT_MS: 100 };
  const rec = await plugin(bridgeEnv("permission-asked", env).env, {
    location: { directory: real },
    sessions: WAIT_SESSIONS(real),
  });
  const other = await plugin(bridgeEnv("permission-asked-link", env).env, {
    location: { directory: link },
    sessions: WAIT_SESSIONS(real),
  });
  const ask = (id, sessionID) => {
    const ev = {
      type: "permission.asked",
      data: { id, sessionID, action: "bash", resources: ["git push origin main"] },
    };
    rec.emit(ev);
    other.emit(ev); // the stream is the service's: every instance sees it
  };
  try {
    await serverTools(rec);
    ask("per_1", "child");
    ask("per_1", "child");
    ask("per_2", "root");
    ask("per_3", "far");
    ask("per_4", "child");
    rec.emit({
      type: "permission.replied",
      data: { sessionID: "child", requestID: "per_4", reply: "once" },
    });
    await until(() => waitWords(rec).length === 1, "the word to the parent");
    await delay(400);
    assert.equal(waitWords(rec).length, 1, JSON.stringify(waitWords(rec)));
    const [w] = waitWords(rec);
    assert.equal(w.sessionID, "root");
    assert.equal(w.delivery, "steer");
    assert.equal(w.resume, true, "a hanging child wakes the parent");
    assert.match(
      w.text,
      /«разбор \(@general subagent\)» \(child\) ждёт разрешения: bash: git push origin main\. Скажи человеку: ответить или отменить может только человек в окне сессии «разбор \(@general subagent\)» \(child\)/,
    );
    assert.doesNotMatch(w.text, /ответь в его сессии/, "not read as «write to the child»");
    assert.match(w.text, /сообщение субагенту не разблокирует запрос/);
    assert.match(w.text, /ответить или отменить может только человек в окне сессии/);
    assert.doesNotMatch(w.text, /отмени(?!ть)|не ждёшь/, "no call to cancel by itself");
    ask("per_1", "child");
    await delay(300);
    assert.equal(waitWords(rec).length, 1, "the same request is told once");
    assert.deepEqual(waitWords(other), [], "two spellings of the directory give no second word");
  } finally {
    await other.stop();
    await rec.stop();
  }
});

test("the wait words in English: only the human answers or cancels, in the child's session window; a message to the child does not unblock it; an interruption is English too", async () => {
  const env = { ISKRON_PERMISSION_WAIT_MS: 100, ISKRON_BRIDGE_LANG: "en" };
  const rec = await plugin(bridgeEnv("permission-asked-en", env).env, {
    location: { directory: SANDBOX },
    sessions: WAIT_SESSIONS(SANDBOX),
  });
  const words = () => rec.synthetics.filter((s) => /waiting for a permission/.test(s.text));
  try {
    await serverTools(rec);
    rec.emit({
      type: "permission.asked",
      data: { id: "per_en", sessionID: "child", action: "bash", resources: ["a", "b", "c", "d"] },
    });
    await until(() => words().length === 1, "the word to the parent");
    const [w] = words();
    assert.equal(w.sessionID, "root");
    assert.match(
      w.text,
      /subagent «разбор \(@general subagent\)» \(child\) is waiting for a permission: bash: a; b; c and 1 more\. Only the human can answer this request — in the window of the subagent's session «разбор \(@general subagent\)» \(child\)/,
    );
    assert.match(w.text, /You cannot answer it, and no message to the subagent unblocks it/);
    assert.match(w.text, /only they can answer or cancel the subagent's turn/);
    assert.doesNotMatch(
      w.text,
      /if you will not wait|(?<!or )cancel/,
      "no call to cancel by itself",
    );
    assert.doesNotMatch(w.text, /[а-яё]{3,} [а-яё]{3,}/i, "no Russian prose besides the title");
    rec.emit({
      type: "session.execution.interrupted",
      id: "evt_en",
      data: { sessionID: "child", reason: "shutdown" },
    });
    const cut = () => rec.synthetics.filter((s) => /was interrupted/.test(s.text));
    await until(() => cut().length === 1, "the interruption word to the parent");
    assert.match(
      cut()[0].text,
      /^Iskron: the turn of subagent «разбор \(@general subagent\)» \(child\) was interrupted \(shutdown\)\.$/,
    );
  } finally {
    await rec.stop();
  }
});

test("a lead child interrupted (superseded) gets no word from the instance of another spelling of its directory; a plain child of that spelling does", async () => {
  const { real, link } = twoSpellings("lead-spelling");
  const { rec } = await leadChild("lead-spelling", {}, ROOT_PLACE, SUB, real);
  const other = await plugin(bridgeEnv("lead-spelling-link").env, {
    location: { directory: link },
    sessions: [
      { id: "root", location: { directory: real } },
      { id: "child", parentID: "root", location: { directory: real } },
      { id: "plain", parentID: "root", location: { directory: link } },
    ],
  });
  const cut = (id, sessionID, reason) => {
    const ev = { type: "session.execution.interrupted", id, data: { sessionID, reason } };
    rec.emit(ev);
    other.emit(ev);
  };
  try {
    await serverTools(other);
    rec.emit({ type: "session.execution.started", data: { sessionID: "child" } });
    cut("evt_lead", "child", "superseded");
    cut("evt_plain", "plain", "shutdown");
    await until(() => waitWords(other).length > 0, "the word about the plain child");
    await delay(300);
    assert.equal(waitWords(other).length, 1, JSON.stringify(waitWords(other)));
    assert.match(waitWords(other)[0].text, /ход субагента plain прерван \(shutdown\)/);
    assert.deepEqual(waitWords(rec), [], "a lead's interruption is leads.ts's (#6550 п.4)");
  } finally {
    await other.stop();
    await rec.stop();
  }
});

test("a child without a place whose turn is interrupted by shutdown: the parent hears it without waking; a cancel by the user is no such word", async () => {
  const b = bridgeEnv("child-interrupted");
  const rec = await plugin(b.env, {
    location: { directory: SANDBOX },
    sessions: WAIT_SESSIONS(SANDBOX),
  });
  const cut = (id, sessionID, reason) =>
    rec.emit({ type: "session.execution.interrupted", id, data: { sessionID, reason } });
  try {
    await serverTools(rec);
    cut("evt_1", "child", "shutdown");
    cut("evt_1", "child", "shutdown");
    cut("evt_2", "child", "user");
    cut("evt_3", "far", "inactivity");
    cut("evt_4", "root", "shutdown");
    await until(() => waitWords(rec).length === 1, "the word to the parent");
    await delay(300);
    assert.equal(waitWords(rec).length, 1, JSON.stringify(waitWords(rec)));
    const [w] = waitWords(rec);
    assert.equal(w.sessionID, "root");
    assert.equal(w.resume, false, "an interruption does not wake the parent");
    assert.match(
      w.text,
      /ход субагента «разбор \(@general subagent\)» \(child\) прерван \(shutdown\)/,
    );
  } finally {
    await rec.stop();
  }
});

// Two plugins in one OpenCode both see the service's stream (graph @nks/nks-dev, node
// #6815 item 7): a word about a child waiting or interrupted is claimed per delivery —
// twice-loaded copies of one delivery say it once, another delivery's claim does not
// silence this one (each delivery knows only its own lead subagents).
test("another delivery's claim on a child's word does not silence this delivery", async () => {
  const env = { ISKRON_PERMISSION_WAIT_MS: 100 };
  const opts = { location: { directory: SANDBOX }, sessions: WAIT_SESSIONS(SANDBOX) };
  const claimed = new Set(["per_y", "evt_y"]);
  globalThis.__bridgeChildWordsTold = claimed;
  globalThis.__otherChildWordsTold = claimed;
  const a = await plugin(bridgeEnv("permission-other-claim", env).env, opts);
  try {
    a.emit({
      type: "permission.asked",
      data: { id: "per_y", sessionID: "child", action: "bash", resources: ["ls"] },
    });
    a.emit({
      type: "session.execution.interrupted",
      id: "evt_y",
      data: { sessionID: "child", reason: "shutdown" },
    });
    await delay(600);
    assert.equal(waitWords(a).length, 2, JSON.stringify(waitWords(a).map((w) => w.text)));
  } finally {
    delete globalThis.__bridgeChildWordsTold;
    delete globalThis.__otherChildWordsTold;
    await a.stop();
  }
});

test("two copies of one delivery in one process: a child's permission wait and interruption reach the parent once", async () => {
  const env = { ISKRON_PERMISSION_WAIT_MS: 100 };
  const opts = { location: { directory: SANDBOX }, sessions: WAIT_SESSIONS(SANDBOX) };
  const a = await plugin(bridgeEnv("permission-two-a", env).env, opts);
  const b = await plugin(bridgeEnv("permission-two-b", env).env, opts);
  try {
    for (const rec of [a, b]) {
      rec.emit({
        type: "permission.asked",
        data: { id: "per_x", sessionID: "child", action: "bash", resources: ["ls"] },
      });
      rec.emit({
        type: "session.execution.interrupted",
        id: "evt_x",
        data: { sessionID: "child", reason: "shutdown" },
      });
    }
    await delay(600);
    const words = [...waitWords(a), ...waitWords(b)];
    assert.equal(words.length, 2, JSON.stringify(words.map((w) => w.text)));
  } finally {
    await a.stop();
    await b.stop();
  }
});

// ── the session language (graph @nks/nks-dev, node #6806 item 7) ─────────────
// The plugin speaks the session language of shared/lang.ts (ISKRON_BRIDGE_LANG,
// ISKRON_BRIDGE_URL, the `server` file): Russian stays byte for byte, English has no Cyrillic.
const ANY_CYRILLIC = /\p{Script=Cyrillic}/u;
const SPEECH = {
  en: {
    missing: (tried) =>
      `Iskron: the bridge was not found — there will be no iskron_* tools in this session. Looked in: ${tried}. Set ISKRON_BRIDGE_PATH or install the bridge with the establish-mcp skill.`,
    listening: "Iskron: the channel is listening",
    dead: () =>
      "Iskron: the channel was closed with code 4002 — the seat went out after idling. To return it — iskron_stand with the same name.",
  },
  ru: {
    missing: (tried) =>
      `Искрон: мост не найден — тулов iskron_* в этой сессии не будет. Искал: ${tried}. Задай ISKRON_BRIDGE_PATH или поставь мост скиллом establish-mcp.`,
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
    // A prior real release bridge installs its home copy. This case needs an empty
    // home, not the shared sandbox's installation; leave that earlier state intact.
    const home = mkdtempSync(join(SANDBOX, "missing-home-"));
    const previousHome = process.env.HOME;
    const previousAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
    process.env.HOME = home;
    process.env.ISKRON_BRIDGE_AUTH_DIR = join(home, "auth");
    try {
      const missing = join(SANDBOX, "no-such-bridge.mjs");
      let none;
      try {
        none = await plugin({ ISKRON_BRIDGE_PATH: missing, ...chosen });
        const tried = [
          missing,
          join(realpathSync(SANDBOX), "iskron.mjs"),
          join(home, ".iskron-bridge", "iskron-bridge.mjs"),
        ].join(", ");
        assert.ok(none.said().includes(`[iskron/error] ${say.missing(tried)}\n`), none.said());
        if (lang === "en") assert.doesNotMatch(none.said(), ANY_CYRILLIC, none.said());
      } finally {
        await none?.stop();
      }
      const b = bridgeEnv(`speech-${label.replace(/\W+/g, "-")}`, chosen);
      const rec = await plugin(b.env);
      try {
        await serverTools(rec);
        await rec.call("iskron_channel", { action: "connect" }, "s-lang");
        const pid = pidOf(b.log);
        appendFileSync(
          `${b.events}.${pid}`,
          event("frame", { frame: { type: "hello", pending: 0 }, raw: "{}" }),
        );
        await until(() => rec.said().includes(`[iskron] ${say.listening}\n`), "the hello line");
        appendFileSync(`${b.events}.${pid}`, event("dead", { code: 4002 }));
        await until(() => rec.prompts.length === 1, "the dead-seat prompt");
        assert.equal(rec.prompts[0].text, say.dead());
        assert.ok(rec.said().includes(`[iskron/error] ${say.dead()}\n`), rec.said());
      } finally {
        await rec.stop();
      }
    } finally {
      process.env.HOME = previousHome;
      process.env.ISKRON_BRIDGE_AUTH_DIR = previousAuth;
      rmSync(home, { recursive: true, force: true });
    }
  });
}

// The repository's own signs decide the invitation (shared/reposigns.ts): none of the cover,
// the start hook and the stamp — one line; any of them, or no repository — silence. No call
// to the graph, no seat. These probes need no model and never touch a live graph.
for (const probe of [
  { name: "fresh repository", git: "dir", word: true },
  { name: "worktree .git file", git: "file", word: true },
  { name: "subdirectory of a fresh repository", git: "dir", sub: true, word: true },
  { name: "English word", git: "dir", lang: "en", word: true },
  {
    name: "broken front matter is no cover",
    git: "dir",
    agents: "---\n'Граф': '@a/b'\n",
    word: true,
  },
  { name: "outside a repository", git: null },
  { name: "aligned repository", git: "dir", cover: true, hook: "rituals", stamp: true },
  { name: "partial: cover and stamp, no rituals plugin", git: "dir", cover: true, stamp: true },
  { name: "partial: cover only", git: "dir", cover: true },
  { name: "partial: Claude Code start hook only", git: "dir", hook: "settings" },
  { name: "partial: OpenCode rituals only", git: "dir", hook: "rituals" },
  { name: "partial: stamp only", git: "dir", stamp: true },
  { name: "foreign SessionStart hook is no sign", git: "dir", hook: "foreign", word: true },
  // #8089: a repository aligned by another delivery — its stamp under the shared English keys.
  {
    name: "another delivery's stamp is silent",
    git: "dir",
    agents:
      "---\n'Graph': '@tester/work (r1)'\n---\n# x\n*(neighbour align: contract 4, stamped 2026-10-16)*\n",
  },
  { name: "child is silent", git: "dir", child: true },
  { name: "unreadable session is silent", git: "dir", gone: true },
]) {
  test(`onboarding start: ${probe.name}`, async () => {
    const fake = await startFakeNks({ pat: "nks_pat_onboard" });
    const repo = mkdtempSync(join(SANDBOX, "onboard-"));
    const auth = mkdtempSync(join(SANDBOX, "onboard-auth-"));
    if (probe.git === "dir") mkdirSync(join(repo, ".git"));
    if (probe.git === "file")
      writeFileSync(join(repo, ".git"), "gitdir: /elsewhere/.git/worktrees/x\n");
    const agents = [
      probe.cover ? "---\n'Граф': '@tester/work (r1)'\n---\n" : "",
      "# repo\n",
      probe.stamp ? "*(iskronify: контракт 27, штамп 2026-10-16 — …)*\n" : "",
    ].join("");
    if (probe.agents !== undefined) writeFileSync(join(repo, "AGENTS.md"), probe.agents);
    else if (probe.cover || probe.stamp) writeFileSync(join(repo, "AGENTS.md"), agents);
    if (probe.hook === "settings" || probe.hook === "foreign") {
      mkdirSync(join(repo, ".claude"));
      const command = probe.hook === "foreign" ? "echo hi" : "echo 'read the iskron door Start'";
      writeFileSync(
        join(repo, ".claude", "settings.json"),
        JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command }] }] } }),
      );
    }
    if (probe.hook === "rituals") {
      mkdirSync(join(repo, ".opencode", "plugins"), { recursive: true });
      writeFileSync(
        join(repo, ".opencode", "plugins", "iskron-rituals.js"),
        "export default {};\n",
      );
    }
    const cwd = probe.sub ? join(repo, "a", "b") : repo;
    if (probe.sub) mkdirSync(cwd, { recursive: true });
    const priorAuth = process.env.ISKRON_BRIDGE_AUTH_DIR;
    const priorDaemon = process.env.ISKRON_BRIDGE_DAEMON;
    const rec = await plugin(
      {
        ISKRON_BRIDGE_PATH: REAL_BRIDGE,
        ISKRON_BRIDGE_URL: fake.mcpUrl,
        ISKRON_BRIDGE_TOKEN: "nks_pat_onboard",
        ISKRON_BRIDGE_NO_BROWSER: "1",
        ISKRON_BRIDGE_AUTH_DIR: auth,
        ISKRON_BRIDGE_DAEMON: "0",
        ISKRON_BRIDGE_LANG: probe.lang ?? "ru",
      },
      {
        sessions: [
          {
            id: "onboard",
            ...(probe.child ? { parentID: "parent" } : {}),
            location: { directory: cwd },
          },
        ],
        gone: new Set(probe.gone ? ["onboard"] : []),
      },
    );
    try {
      const before = Date.now();
      const text = await rec.prompt("onboard", "hello");
      const elapsed = Date.now() - before;
      const line =
        probe.lang === "en"
          ? "This folder is not yet attached — offer the person the onboarding skill; it does not hold up their request."
          : "Папка не подключена к Искрону: предложи человеку onboarding; его запрос это не задерживает.";
      assert.equal(text.includes(line), !!probe.word, text);
      // A broken cover file also gets the seating's reason line before the invitation.
      if (probe.word && probe.agents === undefined) assert.equal(text, `hello\n${line}`);
      if (probe.word) assert.ok(text.endsWith(`\n${line}`) && text.split(line).length === 2, text);
      assert.ok(elapsed < 1000, `local signs only: ${elapsed}ms`);
      assert.equal(await rec.prompt("onboard", "again"), "again", "second prompt is silent");
      const calls = fake.state.calls.filter((c) => ["iskron_me", "iskron_realm"].includes(c.name));
      assert.equal(calls.length, 0, JSON.stringify(calls));
      assert.equal(fake.state.counts.connect, 0, "no standing");
      assert.equal(fake.state.counts.register_standing, 0, "no registration");
      assert.equal(fake.state.writes.length, 0, "no graph writes");
    } finally {
      await rec.stop();
      // The stopped bridge still logs its upstream session's close into the auth dir (#9174):
      // the dir goes only once the bridge process has exited (opencode-kit, realBridgesExited).
      const alive = await realBridgesExited();
      await fake.stop();
      rmSync(repo, { recursive: true, force: true });
      rmSync(auth, { recursive: true, force: true, maxRetries: 40, retryDelay: 200 });
      assert.deepEqual(alive, [], "the plugin's bridge outlived its stop");
      if (priorAuth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
      else process.env.ISKRON_BRIDGE_AUTH_DIR = priorAuth;
      if (priorDaemon === undefined) delete process.env.ISKRON_BRIDGE_DAEMON;
      else process.env.ISKRON_BRIDGE_DAEMON = priorDaemon;
    }
  });
}

test("the bridge the plugin raises speaks the session language: accept-language en under ISKRON_BRIDGE_LANG=en, ru under ru", async () => {
  for (const lang of ["en", "ru"]) {
    const fake = await startFakeNks({ pat: "nks_pat_plugin" });
    const rec = await plugin({
      ISKRON_BRIDGE_PATH: REAL_BRIDGE,
      ISKRON_BRIDGE_URL: fake.mcpUrl,
      ISKRON_BRIDGE_TOKEN: "nks_pat_plugin",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_LANG: lang,
    });
    try {
      await until(() => rec.tools().has("iskron_stand"), "the bridge's own tool", 15000);
      await until(() => fake.state.acceptLanguage.size > 0, "a request to the server", 15000);
      assert.deepEqual([...fake.state.acceptLanguage], [lang]);
    } finally {
      await rec.stop();
      await fake.stop();
    }
  }
});

// child_ended (graph @nks/nks-dev, nodes #11362 п.6, #11359): the parent learns of a child's seat
// end only by the server's child_ended — as any frame; the plugin has no end word of its own and
// no window waiting for the notice. The child's last text is not the plugin's to carry either:
// the harness gives it to the parent as the task's result.
// The server's shape (nks-api): an ordinary queued platform message, like card_unanswered; its
// body — the server's text in the parent's language, passed as is.
const CE_BODY = "Субагент host.repo.opus-5.sub-1 закончил: сессия кончена.";
const childEnded = (standing, standing_id = "sid-sub-1", body = CE_BODY) => ({
  type: "message",
  id: `ce-msg-${standing_id}`,
  received_at: "2026-11-26T10:00:00Z",
  body,
  provenance: {
    via: "platform",
    auth: "none",
    notice: "child_ended",
    notice_data: { standing_id, standing, by: "self", reason: "session_ended" },
  },
});
// The child's bridge names its seat's platform id at its run's end (runend.ts): the notice is
// matched by it.
const CE_IDS = { FB_END_IDS: "sid-sub-1" };
const runEnded = (calls) =>
  until(() => callsIn(calls).some((c) => c.name === "iskron/end"), "the run's end");
// The bridge of pi and OpenCode gives a platform frame as a wake-up batch (backlog.ts); a lone frame too.
const noticeTo = (b, pid, standing, kind = "backlog") => {
  const f = childEnded(standing);
  const ev =
    kind === "backlog"
      ? event("backlog", { pending: 0, frames: [f], text: `Побудка: кадров 1\n\n${f.body}` })
      : event("frame", { frame: f, raw: JSON.stringify(f) });
  appendFileSync(`${b.events}.${pid}`, ev);
};
const rootTurns = (rec) =>
  rec.prompts.filter((p) => p.sessionID === "root").length +
  rec.synthetics.filter((s) => s.sessionID === "root").length;

for (const kind of ["backlog", "frame"])
  test(`a child's seat ends on the server (child_ended as ${kind}): the parent gets exactly the server's frame — its body as is, no plugin word`, async () => {
    const { b, rec, rootPid, calls } = await leadChild(`ce-only-${kind}`, CE_IDS);
    try {
      await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
      settle(rec);
      await runEnded(calls);
      await delay(300);
      assert.equal(rootTurns(rec), 0, `nothing of the plugin's own in the parent:\n${rec.said()}`);
      noticeTo(b, rootPid, `@tester:${SUB}`, kind);
      await until(() => rootTurns(rec) > 0, "the notice in the parent");
      await delay(300);
      assert.deepEqual(ends(rec), [], "no «КОНЧЕН» of the plugin's own");
      const into = rec.prompts.filter((p) => p.sessionID === "root");
      assert.equal(into.length, 1, `the server's notice in the parent:\n${rec.said()}`);
      if (kind === "backlog") assert.equal(into[0].delivery, "queue", "a queued wake-up");
      assert.ok(into[0].text.includes(CE_BODY), `the body as is:\n${into[0].text}`);
      assert.doesNotMatch(into[0].text, /session_ended|sid-sub-1/, "no text built from the fields");
      assert.equal(rootTurns(rec), 1, "one turn in the parent");
    } finally {
      await rec.stop();
    }
  });

// Round 2 п.1: a notice past the shown part of a stale batch (its count only) did not go into
// the prompt: the server's text never reached the agent. It rides the prompt as is.
test("child_ended past the shown part of a stale batch: its body rides the prompt", async () => {
  const { b, rec, rootPid, calls } = await leadChild("ce-cut", CE_IDS);
  try {
    await rec.call("iskron_channel", { realm: "nks-dev", action: "leave" }, "child");
    settle(rec);
    await runEnded(calls);
    const words = Array.from({ length: 20 }, (_, i) => ({
      type: "message",
      id: `w-${i}`,
      body: `слово ${i}`,
      provenance: { from_standing: "@alari:sosed", from_karta_seq: 1226, auth: "pat" },
    }));
    const frames = [...words, childEnded(`@tester:${SUB}`)];
    const { text, keys } = staleBatch(frames, () => false);
    assert.ok(!text.includes(CE_BODY), "the notice is past the batch's shown part");
    appendFileSync(`${b.events}.${rootPid}`, event("stale", { frames, marks: keys, text }));
    await until(
      () => rec.prompts.some((p) => p.sessionID === "root" && p.text.includes(CE_BODY)),
      "the server's body in a prompt to the parent",
    );
    assert.deepEqual(ends(rec), [], "no plugin word");
  } finally {
    await rec.stop();
  }
});

// nks-api #48: the launcher's revoke of its child's seat is the parent's own act — its answer is
// the tool's reply; nothing goes into the parent's session, nothing waits for a notice.
test("the launcher's revoke: its answer at once, no word into the parent", async () => {
  const { rec, calls } = await leadChild("ce-own", CE_IDS);
  try {
    const at = Date.now();
    const word = await rec.call(
      "iskron_channel",
      { realm: "nks-dev", action: "revoke", standing: `@me:${SUB}` },
      "root",
    );
    assert.match(word.content, /отпущен/);
    assert.ok(Date.now() - at < 4000, `the launcher's call was held ${Date.now() - at} ms`);
    await runEnded(calls);
    await delay(300);
    assert.equal(rootTurns(rec), 0, "no turn in the parent");
  } finally {
    await rec.stop();
  }
});
