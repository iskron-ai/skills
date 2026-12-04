// The OpenCode plugin under probe (opencode.test.mjs, opencode-siblings.test.mjs): the plugin
// loaded from a COPY in a temp dir, HOME pointed there, a stand-in OpenCode 2 context
// (fakeCtx) and its cleanup. Each test file is its own process, so each gets its own sandbox.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { FRAME_MARK } from "../delivery/protocol.ts";
import { BUILT_BRIDGE, BUILT_PLUGIN } from "./built.mjs";

const SOURCE = process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN;
/** The real bridge of this checkout — for the one probe that measures the plugin's stop against it. */
export const REAL_BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;

/**
 * Real bridges the plugin under probe raised, until each exits: the plugin's stop only signals
 * them (shared/bridge-client.ts stop — SIGTERM, SIGKILL after its grace) and the bridge still
 * writes its upstream close into the auth dir (#9174) — a probe removing that dir waits first.
 */
const cp = createRequire(import.meta.url)("node:child_process");
const realBridges = new Set();
if (!cp.spawn.__ocProbe) {
  const spawn = cp.spawn;
  cp.spawn = function (...a) {
    const child = spawn.apply(this, a);
    const bridge = (p) => p === REAL_BRIDGE || (typeof p === "string" && p.endsWith("/iskron.mjs"));
    if (Array.isArray(a[1]) && a[1].some(bridge)) {
      realBridges.add(child);
      child.once("exit", () => realBridges.delete(child));
    }
    return child;
  };
  cp.spawn.__ocProbe = true;
  syncBuiltinESMExports();
}
/** Waits up to `ms` for the real bridges raised so far to exit; the live ones, by pid and args. */
export async function realBridgesExited(ms = 15_000) {
  for (const end = Date.now() + ms; realBridges.size && Date.now() < end;) await delay(50);
  return [...realBridges].map((c) => `${c.pid} ${c.spawnargs.slice(1).join(" ")}`);
}

export const SANDBOX = mkdtempSync(join(tmpdir(), "iskron-opencode-"));
const COPY = join(SANDBOX, "iskron.js");
copyFileSync(SOURCE, COPY);
process.env.HOME = SANDBOX;
process.env.ISKRON_BRIDGE_AUTH_DIR = join(SANDBOX, "auth");
/** The window a case burst gathers in before its one prompt — short under the probes. */
export const BATCH_MS = 150;
process.env.ISKRON_OPENCODE_BATCH_MS = String(BATCH_MS);

export const delay = (ms) => new Promise((r) => setTimeout(r, ms));
/** The markers keep.ts leaves next to the grant when a plugin stops with a holding bridge — one file per instance. */
export const lostMarkers = () => {
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  try {
    return readdirSync(dir)
      .filter((f) => f.startsWith("opencode-lost") && f.endsWith(".json"))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
};
/** The owner's stops (halts.ts) and leads' ends (leadends.ts) the plugin lays next to the grant — read by every instance. */
export const stopMarks = () => {
  const dir = process.env.ISKRON_BRIDGE_AUTH_DIR;
  try {
    return readdirSync(dir)
      .filter((f) => f.startsWith("opencode-stopped") || f.startsWith("opencode-ended"))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
};
// ── the context the plugin is handed ─────────────────────────────────────────

/** A replayable registry: every transform callback re-runs on reload, as in OpenCode. */
function registry(initial = []) {
  const transforms = [];
  let current = new Map();
  const replay = () => {
    const m = new Map(initial.map((d) => [d.name, d]));
    const editor = {
      add: (d) => m.set(d.name, d),
      remove: (id) => m.delete(id),
      get: (id) => m.get(id),
      list: () => [...m.values()],
      update: (id, fn) => {
        const t = m.get(id);
        if (!t) return;
        const copy = { ...t };
        fn(copy);
        m.set(id, copy);
      },
      namespace() {},
    };
    for (const t of transforms) t(editor);
    current = m;
  };
  return {
    transform: async (cb) => {
      transforms.push(cb);
      replay();
      return { dispose: async () => {} };
    },
    reload: async () => replay(),
    get: () => current,
  };
}

/** The agents of OpenCode 2.4.3 by mode, their rules as observed (a scratch serve): an `all` one beside. */
export const AGENTS = [
  { id: "build", mode: "primary" },
  { id: "plan", mode: "primary" },
  { id: "general", mode: "subagent" },
  { id: "explore", mode: "subagent" },
  { id: "ally", mode: "all" },
].map((a) => ({
  ...a,
  name: a.id,
  permissions: [
    { action: "*", resource: "*", effect: "allow" },
    { action: "skill", resource: "*@sha256:*", effect: "ask" },
  ],
}));

/**
 * Agents by id under replayed transforms, as the plugin API's AgentEditor. `userRules` — rules the
 * user's configuration gives an agent by id; `persist` — a replay starts from the last result, not
 * from the configuration: a transform that is not idempotent piles its rules up.
 */
function agentRegistry({ userRules = {}, persist = false } = {}) {
  const transforms = [];
  let current = new Map();
  const fresh = () =>
    new Map(
      AGENTS.map((a) => {
        const c = structuredClone(a);
        c.permissions.push(...structuredClone(userRules[a.id] ?? []));
        return [a.id, c];
      }),
    );
  const replay = () => {
    const m = persist && current.size ? current : fresh();
    const editor = {
      list: () => [...m.values()],
      get: (id) => m.get(id),
      default() {},
      update: (id, fn) => {
        const a = m.get(id);
        if (a) fn(a);
      },
      remove: (id) => m.delete(id),
    };
    for (const t of transforms) t(editor);
    current = m;
  };
  replay(); // the agents stand before any plugin touches them
  return {
    transform: async (cb) => {
      transforms.push(cb);
      replay();
      return { dispose: async () => {} };
    },
    reload: async () => replay(),
    get: () => current,
  };
}

function fakeCtx({
  sessions = [],
  skills = [],
  gone = new Set(),
  inboxIds = false,
  app = { name: "opencode", version: "2.0.18-probe", channel: "latest" },
  location = undefined, // ctx.location — the location this instance is loaded for
  faults = {}, // the session API's failures a probe asks for (keepalive)
  initialTools = [],
  initialMcp = {},
  agentOpts = {}, // agentRegistry: { userRules, persist }
} = {}) {
  const prompts = [];
  const synthetics = [];
  const interrupts = [];
  const updates = [];
  const moves = [];
  const archives = [];
  const hooks = {};
  const tools = registry(initialTools);
  const commands = registry();
  const agents = agentRegistry(agentOpts);
  const mcpTransforms = [];
  let mcpEntries = new Map(Object.entries(initialMcp));
  let [mcpConnected, mcpReloads] = [false, 0];
  const replayMcp = () => {
    mcpEntries = new Map(Object.entries(initialMcp));
    const editor = {
      list: () => [...mcpEntries.entries()],
      get: (name) => mcpEntries.get(name),
      set: (name, value) => mcpEntries.set(name, value),
      remove: (name) => mcpEntries.delete(name),
      update: (name, fn) => {
        const value = mcpEntries.get(name);
        if (value) fn(value);
      },
    };
    for (const transform of mcpTransforms) transform(editor);
  };
  const queue = [];
  let wake = null;
  const stderr = [];
  let calls = 0;
  let messageSeq = 0;
  const admitted = new Map();
  const ctx = {
    app,
    ...(location ? { location } : {}),
    tool: {
      transform: tools.transform,
      reload: tools.reload,
      hook: async (name, cb) => {
        (hooks[`tool.${name}`] ??= []).push(cb);
        return { dispose: async () => {} };
      },
    },
    // Permission hooks: "evaluate" gets a mutable evaluation, as in OpenCode 2.0.24.
    permission: {
      hook: async (name, cb) => {
        (hooks[`permission.${name}`] ??= []).push(cb);
        return { dispose: async () => {} };
      },
    },
    command: { transform: commands.transform, reload: commands.reload },
    agent: { transform: agents.transform, reload: agents.reload },
    // As OpenCode: a transform registered during setup shapes the entries it connects; once
    // they are connected (connectMcp, after setup), a later transform takes hold only on reload.
    mcp: {
      transform: async (cb) => {
        mcpTransforms.push(cb);
        if (!mcpConnected) replayMcp();
        return { dispose: async () => {} };
      },
      reload: async () => {
        mcpReloads++;
        replayMcp();
      },
    },
    session: {
      // A deleted session is a thrown NotFound in OpenCode; an unlisted one is
      // simply a root the probe never described.
      get: async ({ sessionID }) => {
        if (gone.has(sessionID)) throw new Error(`Session not found: ${sessionID}`);
        // getFails — the lookup fails another way (a storage hiccup): no word of an end.
        // getFailsFor — so for the named sessions only.
        if (faults.getFails > 0 || faults.getFailsFor?.has(sessionID)) {
          if (faults.getFails > 0) faults.getFails--;
          throw new Error("storage unavailable");
        }
        return sessions.find((x) => x.id === sessionID) ?? { id: sessionID };
      },
      // OpenCode answers a prompt with its inbox item; the id comes back in
      // session.inbox.delivered when a turn takes it. Off by default: most probes need no id.
      // The channel's text carries the delivery's mark (#6815 item 3): kept as `marked`,
      // the probes read the text after it.
      // faults.promptWait(id) — the answer waits for the promise it returns.
      prompt: async (o) => {
        const marked = typeof o.text === "string" && o.text.startsWith(`${FRAME_MARK} `);
        prompts.push(marked ? { ...o, text: o.text.slice(FRAME_MARK.length + 1), marked } : o);
        const id = `inbox-${prompts.length}`;
        await faults.promptWait?.(id);
        return inboxIds ? { id, type: "user", delivery: o.delivery } : {};
      },
      // Create and remove — the plugin's keepalive child (keepalive.ts); both are logged in updates.
      // createNoId — the answer carries no id; removeFails — so many next removes throw.
      create: async (o) => {
        updates.push({ create: o });
        return faults.createNoId ? {} : { id: `ka-${updates.length}`, parentID: o?.parentID };
      },
      // noRemove — the context has no remove at all (a future OpenCode).
      ...(faults.noRemove
        ? {}
        : {
            remove: async (o) => {
              updates.push({ remove: o });
              if (faults.removeFails > 0 && faults.removeFails--) throw new Error("remove refused");
            },
          }),
      // An update — the stopped session's archive (#9256, OpenCode 2.2); updateFails — it throws.
      // archiveNoop — a successful call that does not persist archive (the observed host ceiling).
      update: async (o) => {
        archives.push(o);
        await faults.updateGate;
        if (faults.updateFails) throw new Error("update refused");
        if (faults.archiveNoop && o.archived) return;
        const session = sessions.find((s) => s.id === o.sessionID);
        if (session)
          session.time = { ...session.time, archived: o.archived ? Date.now() : undefined };
        // publishUpdates — the host publishes the change as OpenCode does: session.updated.
        if (session && faults.publishUpdates) {
          queue.push({
            type: "session.updated",
            data: { sessionID: o.sessionID, info: structuredClone(session) },
          });
          wake?.();
        }
      },
      // A move — the twin's wake of an unloaded spelling (twins.ts); moveFails — it throws.
      move: async (o) => {
        moves.push(o);
        if (faults.moveFails) throw new Error("move refused");
      },
      // An interrupt of the session's running turn (session.interrupt, @opencode/plugin 2.0.4);
      // interruptFails — so many next interrupts throw.
      // interruptGate — a promise every interrupt waits for before it answers.
      interrupt: async (o) => {
        interrupts.push(o);
        await faults.interruptGate;
        if (faults.interruptFails > 0 && faults.interruptFails--)
          throw new Error("interrupt refused");
        return { interrupted: true };
      },
      // A synthetic message — how OpenCode's own subagent tool reports to the parent.
      synthetic: async (o) => {
        const marked = typeof o.text === "string" && o.text.startsWith(`${FRAME_MARK} `);
        synthetics.push(marked ? { ...o, text: o.text.slice(FRAME_MARK.length + 1), marked } : o);
        return { id: `synthetic-${synthetics.length}`, type: "synthetic" };
      },
      // Session hooks: the probe runs "prompt" the way OpenCode does — awaited,
      // on a mutable SessionPrompt, before the prompt reaches the model.
      hook: async (name, cb) => {
        (hooks[name] ??= []).push(cb);
        return { dispose: async () => {} };
      },
    },
    skill: { list: async () => ({ location: { directory: SANDBOX }, data: skills }) },
    model: { list: async () => [{ id: "m1", providerID: "p", limit: { context: 200000 } }] },
    event: {
      subscribe: async function* ({ signal } = {}) {
        while (!signal?.aborted) {
          if (queue.length) {
            yield queue.shift();
            continue;
          }
          await new Promise((r) => {
            wake = r;
            signal?.addEventListener("abort", r, { once: true });
          });
        }
      },
    },
  };
  return {
    ctx,
    prompts,
    synthetics,
    interrupts,
    updates,
    moves,
    archives,
    tools: () => tools.get(),
    agents: () => agents.get(),
    commands: () => commands.get(),
    mcp: () => mcpEntries,
    /** The entries are connected: a later transform waits for a reload. */
    connectMcp: () => (mcpConnected = true),
    mcpReloads: () => mcpReloads,
    hooks,
    /**
     * A tool call that meets a permission check, the order OpenCode 2.0.24 runs them in:
     * tool "execute.before", then permission "evaluate" with the call's id; returns the effect.
     */
    ask: async (tool, input, action, resources, effect = "ask") => {
      const id = `call-${++calls}`;
      for (const cb of hooks["tool.execute.before"] ?? [])
        await cb({ tool, sessionID: "s", agent: "build", messageID: "m", id, input });
      const e = {
        sessionID: "s",
        action,
        resources,
        effect,
        source: { type: "tool", messageID: "m", id },
      };
      for (const cb of hooks["permission.evaluate"] ?? []) await cb(e);
      return e.effect;
    },
    /** Persisted human input, before the model's separate system context. */
    messages: (sessionID) => [...(admitted.get(sessionID) ?? [])],
    promptRaw: async (sessionID, text, { metadata, messageID = `msg-${++messageSeq}` } = {}) => {
      const p = { sessionID, messageID, prompt: { text }, metadata, delivery: "queue" };
      for (const cb of hooks.prompt ?? []) await cb(p);
      admitted.set(sessionID, [
        ...(admitted.get(sessionID) ?? []),
        {
          id: messageID,
          role: "user",
          content: [{ type: "text", text: p.prompt.text }],
          metadata: p.metadata ?? {},
        },
      ]);
      return p.prompt.text;
    },
    async context(sessionID, hook = "context", messages = this.messages(sessionID)) {
      const req = { sessionID, system: [], messages };
      for (const cb of hooks[hook] ?? []) await cb(req);
      return req.system.map((p) => p.text).join("\n");
    },
    /** A model's view of this input and separate system; always verify the stored input. */
    async prompt(sessionID, text) {
      const stored = await this.promptRaw(sessionID, text);
      if (stored !== text) throw new Error("prompt hook changed the human's input");
      const system = await this.context(sessionID);
      // Preserve the readable separation used by the count assertions; this is not stored text.
      const gap = system.startsWith(`${FRAME_MARK} `) ? "\n\n" : "\n";
      return system ? `${stored}${gap}${system.replace(`${FRAME_MARK} `, "")}` : stored;
    },
    emit: (ev) => {
      queue.push(ev);
      wake?.();
    },
    stderr,
  };
}

const ENV_KEYS = [
  "ISKRON_BRIDGE_PATH",
  "ISKRON_OPENCODE_CLIENT_PID",
  "ISKRON_MCP_HANDSHAKE_MS",
  "ISKRON_MCP_AUTH_POLL_MS",
  "ISKRON_BRIDGE_IDLE_MS",
  "ISKRON_BRIDGE_REAP_MS",
  "FB_LOG",
  "FB_MODE",
  "FB_AUTHED",
  "FB_DEVICE",
  "FB_DEVICE_FILE",
  "FB_DEVICE_LEFT_S",
  "FB_DEVICE_UNSET",
  "FB_TOOLS",
  "FB_PAGINATE",
  "FB_TOOLS_FILE",
  "FB_CHANGED",
  "FB_REPLY",
  "FB_EVENTS",
  "FB_CALLS",
  "FB_RESUME",
  "FB_STAND_HELD",
  "FB_INITS",
  "FB_INIT_CAPS",
  "FB_NET_UP",
  "FB_DIE_ONCE",
  "FB_ENV",
  "FB_END_FAILED",
  "FB_END_REVOKED",
  "FB_END_DELAY_MS",
  "FB_END_PROBABLY",
  "FB_CALL_DELAY_MS",
  "FB_RESUME_DELAY_MS",
  "FB_PULSE_REFUSE",
  "FB_PULSE_HOLD",
  "ISKRON_HARNESS_VERSION",
  "ISKRON_SKILLS_ROOT",
  "ISKRON_BRIDGE_WATCH_MS",
  "ISKRON_BRIDGE_URL",
  "ISKRON_BRIDGE_TOKEN",
  "ISKRON_BRIDGE_NO_BROWSER",
  "ISKRON_BRIDGE_LANG",
  "ISKRON_LEAD_IDLE_MS",
  "ISKRON_CHILD_BACK_PAUSE_MS",
  "ISKRON_CHILD_BACK_MS",
  "ISKRON_RESUME_PATIENCE_MS",
  "ISKRON_MOVE_ADOPT_MS",
  "ISKRON_KEEPALIVE_MS",
  "ISKRON_PERMISSION_WAIT_MS",
  "ISKRON_WAKE_MS",
  "ISKRON_OPENCODE_PENDING_MS",
  "ISKRON_OPENCODE_WAKE_HOLD_MS",
  "ISKRON_OPENCODE_HALT_CAP_MS",
  "ISKRON_OPENCODE_HOLD_MS",
];

let seq = 0;
async function loadPlugin(env = {}, file = COPY) {
  for (const k of ENV_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env)) process.env[k] = String(v);
  return (await import(`${pathToFileURL(file).href}?n=${++seq}`)).default;
}

// The plugin speaks to the human through the service's stderr: the probe
// listens there instead of a TUI toast.
function captureStderr(into) {
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...rest) => {
    into.push(String(chunk));
    return write(chunk, ...rest);
  };
  return () => (process.stderr.write = write);
}

/** Reset per-session state between probes; live twins must be stopped before requesting their reset. */
export function forgetSessions(twins = false) {
  for (const k of [
    "Ended",
    "EndLiftedAt",
    "Halts",
    "LiftedAt",
    "StopIds",
    "StopWords",
    "StopAlone",
    "StopFull",
    "ArchivedStops",
    "ReplyNotes",
    "Handing",
    "Seating",
    ...(twins ? ["Twins"] : []),
  ])
    globalThis[`__iskron${k}`]?.clear?.();
  globalThis.__iskronArchiveQueue?.turns.clear();
  globalThis.__iskronArchiveQueue?.updating.clear();
}

/** A loaded plugin: registries in hand, cleanup at hand. */
export async function plugin(env = {}, ctxOpts = {}) {
  // A plugin stopped with a holding bridge leaves a marker for the next instance
  // (keep.ts); the probes share one auth dir, so each starts clean unless it is
  // the marker itself that is under test.
  if (!ctxOpts.keepMarker) {
    for (const f of [...lostMarkers(), ...stopMarks()]) rmSync(f, { force: true });
    // The probes reuse session ids: the process's ended leads go too, and the stop registry
    // with them (№1236, #8240) — it is shared by the process's instances by design, and a
    // stale ban makes the next probe's sweep cut a same-id session before any event of its own.
    forgetSessions();
  }
  const def = await loadPlugin(env, ctxOpts.pluginFile);
  assert.equal(def.id, "iskron", "the default export must be a definition with an id");
  const rec = fakeCtx(ctxOpts);
  const restore = captureStderr(rec.stderr);
  // channelDown — the channel half fails to come up: setupChannel throws (plugin.ts keeps the rest).
  const RealSet = globalThis.Set;
  if (ctxOpts.channelDown)
    globalThis.Set = class extends RealSet {
      constructor(...args) {
        if (/setupChannel/.test(new Error().stack)) throw new Error("channel half down");
        super(...args);
      }
    };
  ctxOpts.beforeSetup?.(rec); // a probe's hand on the context before the plugin sees it
  try {
    rec.cleanup = await def.setup(rec.ctx);
  } finally {
    globalThis.Set = RealSet;
  }
  rec.connectMcp(); // OpenCode connects the MCP entries once the plugins are loaded
  rec.said = () => rec.stderr.join("");
  // Captures nest: an instance stopped while a later one still listens keeps its capture
  // (cleanup), and gives it back after the later one's stop (restore).
  rec.restore = restore;
  rec.stop = async () => {
    await rec.cleanup?.();
    restore();
  };
  // The plugin's own words ride a session's next tool reply, never a turn (replynotes.ts):
  // told(sessions) makes one tool reply in each and gathers what rode it, as {sessionID, text}.
  rec.notes = [];
  let replies = 0;
  rec.told = (sessions) => {
    for (const sessionID of sessions) {
      const t = { tool: "read", sessionID, agent: "build", messageID: "m", input: {} };
      Object.assign(t, { id: `reply-${++replies}`, status: "completed", result: { content: "" } });
      for (const cb of rec.hooks["tool.execute.after"] ?? []) void cb(t);
      const text = String(t.result.content ?? "");
      if (text) rec.notes.push({ sessionID, text });
    }
    return rec.notes;
  };
  rec.call = (name, input, sessionID) => {
    const t = rec.tools().get(name);
    assert.ok(t, `tool ${name} must be registered`);
    return t.execute(input, { sessionID, agent: "build", messageID: "m", id: "c" });
  };
  return rec;
}
export async function until(check, what, ms = 5000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return;
    await delay(25);
  }
  assert.fail(`timed out waiting for ${what}`);
}
