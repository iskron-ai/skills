// Матрица версий подсказки (архитектор, дело №6254 [115], [119]): подсказка всегда в побудке или в
// теле ответа тула — ровно один раз, никогда нигде. Оси: клиент (плагин pi/OpenCode) × мост
// (демон) × сторож; старое — выходы последнего выпуска, закоммиченные в main (их можно назвать
// ISKRON_OLD_BRIDGE_PATH, ISKRON_OLD_OPENCODE_PLUGIN, ISKRON_OLD_EXTENSION), новое — сборка ветки.
// У Claude Code нет клиентской стороны — ось клиента свёрнута (строки 5–8 = 1–4); у pi и OpenCode
// нет сторожа — свёрнута ось сторожа. Сервер — фейк NKS: побуждение снимает из тела только у
// сессии, приславшей iskron/hints; незнакомые ключи experimental не замечает (контракт #7131).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { BUILT, BUILT_BRIDGE, BUILT_EXTENSION, BUILT_PLUGIN, REPO } from "./built.mjs";
import { pastRelease, startFakeNks } from "./fake-nks.mjs";
import { plugin as opencode } from "./opencode-kit.mjs";

const OLD = {
  bridge:
    process.env.ISKRON_OLD_BRIDGE_PATH || join(REPO, "skills/establish-mcp/scripts/iskron.mjs"),
  plugin:
    process.env.ISKRON_OLD_OPENCODE_PLUGIN ||
    join(REPO, "skills/establish-mcp/scripts/opencode-plugin.js"),
  extension: process.env.ISKRON_OLD_EXTENSION || join(REPO, "extensions/iskron.js"),
};
const NEW = {
  bridge: process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE,
  plugin: BUILT_PLUGIN,
  extension: BUILT_EXTENSION,
};
// A tree whose committed outputs already carry the hints wake (a release PR) has no past
// release beside it: the rows with an old part have nothing to run against.
const NO_PAST = readFileSync(OLD.bridge, "utf8").includes("hints-wake")
  ? "the committed outputs are this release: no past release to mix with"
  : false;

const PAT = "nks_pat_matrix";
const TEXT = "МАТРИЦА-подсказка-не-привязано-ни-к-какому-превращению";
const META = {
  "iskron/hints": [
    { id: "weave:r1#5", kind: "weave", need: ["anga:r1#5"], text: TEXT, nodes: [5] },
  ],
  "iskron/done": [],
};
const WORD = "ПОБУДКА-МАТРИЦЫ";
const FRAME = {
  type: "message",
  id: "matrix-1",
  body: WORD,
  provenance: { from_standing: "@alari:sosed", from_karta_seq: 48, auth: "oidc" },
};
const LOOK = { realm: "r1", node_id: "5" };
const STAND = { realm: "nks-dev", karta: 931, name: "proba" };
const count = (s) => String(s).split(TEXT).length - 1;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (r) => (r?.result?.content ?? r?.content ?? []).map((c) => c.text ?? "").join("\n");

async function waitFor(check, what, ms = 15_000) {
  for (const end = Date.now() + ms; ; await delay(50)) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
  }
}

/** The server and the grant dir of one row; the bridge file — the past release under its marker. */
async function stage(t, bridgeOld) {
  const fake = await startFakeNks({ pat: PAT });
  await fake.control({ richTools: true, listLook: true });
  const dir = mkdtempSync(join(tmpdir(), "iskron-matrix-"));
  const bridge = bridgeOld
    ? pastRelease(fake, OLD.bridge, join(dir, "release", "iskron.mjs"))
    : NEW.bridge;
  t.after(() => fake.stop());
  const env = {
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_AUTH_DIR: dir,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_NO_UPDATE: "1",
  };
  return { fake, dir, bridge, env };
}

/** The row's outcome: where the hint text stands — exactly once, body XOR wake. */
function lands(got, where) {
  const [body, wake] = [count(got.body), count(got.wake)];
  const said = `body:\n${got.body}\n--- wake:\n${got.wake}`;
  assert.equal(body + wake, 1, `the hint is ${body + wake === 0 ? "nowhere" : "twice"}:\n${said}`);
  assert.equal(where === "body" ? body : wake, 1, `the hint is not in the ${where}:\n${said}`);
}

// ── Claude Code: bridge × watchdog ──────────────────────────────────────────────

function rpc(t, file, s) {
  const proc = spawn(process.execPath, [file, s.fake.mcpUrl, "--no-browser", "--auth-dir", s.dir], {
    env: { ...process.env, ...s.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  const waiters = new Map();
  let out = "";
  proc.stdout.on("data", (c) => {
    out += c;
    for (let nl; (nl = out.indexOf("\n")) >= 0;) {
      const line = out.slice(0, nl).trim();
      out = out.slice(nl + 1);
      const msg = line ? JSON.parse(line) : null;
      if (msg?.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  let id = 0;
  return (method, params = {}) =>
    new Promise((res, rej) => {
      const n = ++id;
      waiters.set(n, res);
      setTimeout(() => rej(new Error(`no answer for ${method}`)), 15_000).unref();
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
    });
}

/** A watchdog of `file` on the seat (by key, or the auth dir's one seat); what it prints. */
async function watchdog(t, file, s, key) {
  const args = [file, "watchdog", ...(key ? [key] : []), "--auth-dir", s.dir];
  const wd = spawn(process.execPath, args, {
    env: { ...process.env, ...s.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => wd.kill("SIGKILL"));
  const got = { printed: "" };
  wd.stdout.on("data", (c) => (got.printed += c));
  await waitFor(() => got.printed.includes("слушаю стояние"), "the watchdog to attach");
  await delay(200); // its word that it shows the block, if it has one
  return got;
}

async function claudeCode(t, { bridgeOld, watchdogOld }) {
  const s = await stage(t, bridgeOld);
  const call = rpc(t, s.bridge, s);
  const init = {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "claude-code" },
  };
  assert.ok((await call("initialize", init)).result, "the bridge did not open");
  const connect = { ...STAND, action: "connect" };
  const c = await call("tools/call", { name: "iskron_channel", arguments: connect });
  const key = /watchdog (\S+)/.exec(textOf(c))?.[1];
  assert.ok(key, textOf(c));
  await waitFor(() => s.fake.state.ws.size === 1, "the seat's socket");
  const wd = await watchdog(t, watchdogOld ? OLD.bridge : NEW.bridge, s, key);
  await s.fake.control({ look_meta: [META] });
  const body = textOf(await call("tools/call", { name: "iskron_look", arguments: LOOK }));
  await s.fake.control({ ws_send: JSON.stringify(FRAME) });
  await waitFor(() => wd.printed.includes(WORD), "the wake printed");
  await delay(300);
  return { body, wake: wd.printed.slice(wd.printed.indexOf(WORD)) };
}

// ── pi: client × bridge ─────────────────────────────────────────────────────────

let loads = 0;
async function pi(t, { clientOld, bridgeOld, watchdogNew }) {
  const s = await stage(t, bridgeOld);
  const box = mkdtempSync(join(tmpdir(), "iskron-matrix-pi-"));
  const copy = join(box, "iskron.js");
  copyFileSync(clientOld ? OLD.extension : NEW.extension, copy);
  const pkg = join(box, "node_modules", "@earendil-works", "pi-coding-agent");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ type: "module", main: "index.js" }));
  writeFileSync(join(pkg, "index.js"), `export const VERSION = "0.85.1-probe";\n`);
  Object.assign(process.env, s.env, { ISKRON_BRIDGE_PATH: s.bridge, HOME: box });
  const factory = (await import(`${pathToFileURL(copy).href}?m=${++loads}`)).default;
  const handlers = new Map();
  const tools = new Map();
  const active = new Set();
  const messages = [];
  const ctx = {
    hasUI: false,
    isIdle: () => true,
    abort: () => {},
    ui: { notify() {}, setStatus() {} },
  };
  factory({
    on: (n, fn) => handlers.set(n, [...(handlers.get(n) ?? []), fn]),
    registerTool: (tool) => (active.add(tool.name), tools.set(tool.name, tool)),
    getActiveTools: () => [...active],
    setActiveTools: (names) => (active.clear(), names.forEach((n) => active.add(n))),
    sendMessage: (m, o) =>
      messages.push({ text: String(m?.content ?? ""), turn: !!o?.triggerTurn }),
  });
  const fire = async (n) => {
    for (const fn of handlers.get(n) ?? []) await fn({}, ctx);
  };
  await fire("session_start");
  t.after(() => fire("session_shutdown"));
  const run = (name, args) => tools.get(name).execute("id", args, undefined, () => {}, ctx);
  await waitFor(() => tools.has("iskron_look") && tools.has("iskron_stand"), "pi's tools");
  await run("iskron_stand", STAND);
  await waitFor(() => s.fake.state.ws.size === 1, "the seat's socket");
  // Row 6/8 (case №6254 [119]): a new watchdog reads the same seat beside the pi client.
  const wd = watchdogNew ? await watchdog(t, NEW.bridge, s) : { printed: "" };
  await s.fake.control({ look_meta: [META] });
  const body = textOf(await run("iskron_look", LOOK));
  await s.fake.control({ ws_send: JSON.stringify(FRAME) });
  await waitFor(() => messages.some((m) => m.text.includes(WORD)), "the wake in pi");
  if (watchdogNew) await waitFor(() => wd.printed.includes(WORD), "the watchdog's wake");
  await delay(300);
  const turns = messages.filter((m) => m.turn).map((m) => m.text);
  const printed = wd.printed.slice(Math.max(0, wd.printed.indexOf(WORD)));
  return { body, wake: [...turns, printed].join("\n") };
}

// ── OpenCode: client × bridge ───────────────────────────────────────────────────

async function openCode(t, { clientOld, bridgeOld }) {
  const s = await stage(t, bridgeOld);
  const rec = await opencode(
    { ...s.env, ISKRON_BRIDGE_PATH: s.bridge },
    { pluginFile: clientOld ? OLD.plugin : NEW.plugin, location: { directory: s.dir } },
  );
  t.after(() => rec.stop());
  await waitFor(() => rec.tools().has("iskron_look") && rec.tools().has("iskron_stand"), "tools");
  await rec.call("iskron_stand", STAND, "S");
  await waitFor(() => s.fake.state.ws.size === 1, "the seat's socket");
  await s.fake.control({ look_meta: [META] });
  const body = JSON.stringify(await rec.call("iskron_look", LOOK, "S"));
  await s.fake.control({ ws_send: JSON.stringify(FRAME) });
  await waitFor(() => rec.prompts.some((p) => String(p.text).includes(WORD)), "the wake prompt");
  await delay(300);
  return { body, wake: rec.prompts.map((p) => p.text).join("\n") };
}

// ── dsh: the actual door reader, with the bridge of the same session ───────────

async function dsh(t) {
  const s = await stage(t, false);
  Object.assign(process.env, s.env);
  const plugin = await import(
    pathToFileURL(join(BUILT, "skills/establish-mcp/references/dsh-plugin/index.js")).href
  );
  const handlers = new Map();
  const logs = [];
  const messages = [];
  plugin.apply({
    on: (n, fn) => handlers.set(n, fn),
    logger: { info: (l) => logs.push(String(l)) },
  });
  const session = { id: "matrix-dsh" };
  const agent = {
    session,
    status: "idle",
    ctx: { systemPrompt: { section: () => undefined } },
    followup: (m) => messages.push(m.content[0].text),
  };
  handlers.get("agent/created")({ agent, source: "startup" });
  t.after(() => handlers.get("session/disposed")?.(session));
  const call = rpc(t, s.bridge, s);
  const init = {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "dsh-mcp-client" },
  };
  assert.ok((await call("initialize", init)).result, "the bridge did not open");
  await call("tools/call", { name: "iskron_stand", arguments: STAND });
  await waitFor(() => s.fake.state.ws.size === 1, "the seat's socket");
  await waitFor(() => logs.some((l) => l.includes("слушаю стояние")), "dsh to attach");
  await delay(200);
  await s.fake.control({ look_meta: [META] });
  const body = textOf(await call("tools/call", { name: "iskron_look", arguments: LOOK }));
  await s.fake.control({ ws_send: JSON.stringify(FRAME) });
  await waitFor(() => messages.some((m) => m.includes(WORD)), "the wake in dsh");
  await delay(300);
  const reply = await call("tools/call", { name: "iskron_look", arguments: LOOK });
  assert.equal(reply.error, undefined, `second look failed: ${JSON.stringify(reply.error)}`);
  assert.ok(reply.result && !reply.result.isError, `second look failed: ${JSON.stringify(reply)}`);
  const next = textOf(reply);
  assert.ok(next, "second look returned no content");
  assert.equal(count(next), 0, `the hint returned again:\n${next}`);
  return { body, wake: messages.join("\n") };
}

// ── the matrix ──────────────────────────────────────────────────────────────────

const ROWS = [
  // [row, harness, parts, where]
  ["1 old/old/old", "claude-code", { bridgeOld: true, watchdogOld: true }, "body"],
  ["2 old/old/new", "claude-code", { bridgeOld: true, watchdogOld: false }, "body"],
  ["3 old/new/old", "claude-code", { bridgeOld: false, watchdogOld: true }, "body"],
  // In this PR only OpenCode reads the hints from a wake (case №6254 [147]): the new watchdog and
  // the new pi client take none, so their sessions keep the hint in the body, as before.
  ["4 old/new/new", "claude-code", { bridgeOld: false, watchdogOld: false }, "body"],
  ["1 old/old/-", "pi", { clientOld: true, bridgeOld: true }, "body"],
  ["3 old/new/-", "pi", { clientOld: true, bridgeOld: false }, "body"],
  ["5 new/old/-", "pi", { clientOld: false, bridgeOld: true }, "body"],
  ["7 new/new/-", "pi", { clientOld: false, bridgeOld: false }, "body"],
  // A watchdog beside the pi client on its seat (case №6254 [119]): once.
  ["6 new/old/new", "pi", { clientOld: false, bridgeOld: true, watchdogNew: true }, "body"],
  ["8 new/new/new", "pi", { clientOld: false, bridgeOld: false, watchdogNew: true }, "body"],
  ["1 old/old/-", "opencode", { clientOld: true, bridgeOld: true }, "body"],
  ["3 old/new/-", "opencode", { clientOld: true, bridgeOld: false }, "body"],
  ["5 new/old/-", "opencode", { clientOld: false, bridgeOld: true }, "body"],
  ["7 new/new/-", "opencode", { clientOld: false, bridgeOld: false }, "wake"],
  ["7 new/new/-", "dsh", {}, "body"],
];
const RUN = { "claude-code": claudeCode, pi, opencode: openCode, dsh };

for (const [row, harness, parts, where] of ROWS) {
  const old = !!(parts.bridgeOld || parts.watchdogOld || parts.clientOld);
  test(
    `matrix ${harness} row ${row} (client/bridge/watchdog): the hint once, in the ${where}`,
    {
      skip: old && NO_PAST,
    },
    async (t) => lands(await RUN[harness](t, parts), where),
  );
}
