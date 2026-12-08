// Корень OpenCode под пробой автопосадки (rootseat.test.mjs): НАСТОЯЩИЙ плагин dev-сборки
// против подставного контекста OpenCode 2, его НАСТОЯЩИЕ мосты против подставного сервера
// ownseat-kit — и сценарный провайдер: место, где OpenCode отпускает модельный запрос.
//
// Ход сессии (turn) идёт порядком хуков @opencode/plugin 2.0.x (dist/effect/session.d.ts,
// SessionHooks): prompt → context → model.request, каждый дожидается своих колбэков; только
// за ними — провайдер. Провайдер снимает доску подставного сервера В МИГ запроса: какие места
// этой роли слушают открытым сокетом. Сценарий провайдера может попросить вызов тула — кит
// исполняет его зарегистрированным execute, как OpenCode исполняет tool-call модели.
//
// Холодная загрузка — сессия есть на диске (session.get её читает), но session.created ушло
// до setup экземпляра: кит его просто не шлёт (create(..., {emit: false})).
//
// Предел: порядок хуков взят из типов SDK, не наблюдён на живом OpenCode; провайдер — не сеть.
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { BUILT_BRIDGE, BUILT_PLUGIN } from "./built.mjs";
import { PAT } from "./ownseat-kit.mjs";

/** The bridge under probe, fixed at load: a probe that names another (none) does not leak into the next. */
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
/** Variables a probe may set for one instance; every instance starts without them. */
const PER_PROBE = [
  "ISKRON_ROOT_SEAT_MS",
  "ISKRON_ROOT_SEAT",
  "ISKRON_BRIDGE_LANG",
  "ISKRON_BRIDGE_IDLE_MS",
  "ISKRON_BRIDGE_REAP_MS",
  "OPENCODE_CLIENT",
  "BB_THREAD_ID",
];
const SANDBOX = mkdtempSync(join(tmpdir(), "iskron-rootseat-"));
const COPY = join(SANDBOX, "iskron.js");
copyFileSync(process.env.ISKRON_OPENCODE_PLUGIN || BUILT_PLUGIN, COPY);
process.on("exit", () => rmSync(SANDBOX, { recursive: true, force: true }));
let seq = 0;

/**
 * Мосты, поднятые плагином под пробой: spawn обёрнут до загрузки плагина, процесс уходит из
 * реестра по exit. Уборка пробы (ownseat-kit) ждёт их выхода и называет живых (#8034).
 */
const cp = createRequire(import.meta.url)("node:child_process");
const live = (globalThis.__iskronProbeBridges ??= new Set());
if (!cp.spawn.__probe) {
  const real = cp.spawn;
  cp.spawn = function (...a) {
    const child = real.apply(this, a);
    if (a[1]?.[0] === BRIDGE) {
      globalThis.__iskronProbeSpawned = (globalThis.__iskronProbeSpawned ?? 0) + 1;
      live.add(child);
      child.once("exit", () => live.delete(child));
    }
    return child;
  };
  cp.spawn.__probe = true;
  syncBuiltinESMExports();
}

/** Обложка AGENTS.md: плоский YAML-фронтматтер (skills/iskronify/references/agents-template.md). */
export const frontmatter = (pairs) =>
  `---\n${Object.entries(pairs)
    .map(([k, v]) => `'${k}': '${String(v).replace(/'/g, "''")}'`)
    .join("\n")}\n---\n# проба\n`;
/** Ключи графа и роли — как в живом AGENTS.md iskron/skills и в шаблоне iskronify. */
export const GRAPH_KEY = "Граф";
export const ROLE_KEY = "Роль агента";
/** Значения дословно из живого AGENTS.md: в роли кроме #931 названы контур #1506 и соседнее репо #844. */
export const COVER = {
  Nature: "library",
  [GRAPH_KEY]: "@nks/nks-dev (r5)",
  [`${GRAPH_KEY} — источник`]: "согласовано: владелец",
  [ROLE_KEY]:
    '`#931 «👨‍💻 Разработчик скилл-репозиториев агента»` — adhikarin, стюард #1506 (и соседнего скилл-репо #844); инбокс `iskron_orient(realm="@nks/nks-dev", focus="931")`',
  [`${ROLE_KEY} — источник`]: "согласовано: владелец",
};
export const writeAgents = (dir, pairs = COVER) =>
  writeFileSync(join(dir, "AGENTS.md"), frontmatter(pairs));

const SAME_GRAPH = new Set(["@nks/nks-dev", "nks-dev", "r5"]);
/** Места роли karta в графе nks-dev, которые слушают открытым сокетом сейчас; karta=null — любые. */
export function heardSeats(fake, karta = "931") {
  const open = new Set([...fake.state.ws].map((s) => fake.state.wsNames.get(s)));
  return [...fake.state.places.values()]
    .filter((p) => open.has(p.name))
    .filter((p) => karta === null || String(p.karta) === karta)
    .filter(
      (p) => karta === null || p.realm === undefined || SAME_GRAPH.has(String(p.realm).trim()),
    )
    .map((p) => p.name)
    .sort();
}

/** Имена мест из записей держания каталога гранта dir, которые стояла сессия session. */
export function heldBy(dir, session) {
  let files;
  try {
    files = readdirSync(join(dir, "standings")).filter((f) => f.endsWith(".hold"));
  } catch {
    return [];
  }
  return files
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(dir, "standings", f), "utf8"));
      } catch {
        return null;
      }
    })
    .filter((r) => r && r.session === session && !r.left)
    .map((r) => r.name)
    .sort();
}

/**
 * Экземпляр плагина в project для учётки подставного сервера ownseat-kit (fake, dir — каталог
 * гранта); мосты плагина — настоящие, из этой рабочей копии. env — переменные этого экземпляра
 * (другой мост, срок посадки); known — сессии {id, parentID?, archived?}, что уже лежат на диске к загрузке;
 * file — другая сборка плагина (прошлый выпуск), иначе копия под пробой.
 */
export async function rootPlugin({ fake, dir }, project, env = {}, known = [], file = COPY) {
  for (const k of PER_PROBE) delete process.env[k];
  Object.assign(process.env, {
    ISKRON_BRIDGE_PATH: BRIDGE,
    ISKRON_BRIDGE_URL: fake.mcpUrl,
    ISKRON_BRIDGE_TOKEN: PAT,
    ISKRON_BRIDGE_NO_BROWSER: "1",
    ISKRON_BRIDGE_NO_UPDATE: "1",
    ISKRON_BRIDGE_DAEMON: "0",
    ISKRON_BRIDGE_AUTH_DIR: dir,
    HOME: SANDBOX,
    ...env,
  });
  const def = (await import(`${pathToFileURL(file).href}?n=${++seq}`)).default;
  const sessions = new Map(); // id → { id, parentID?, location }
  const contexts = new Map(known.map((k) => [k.id, k.context ?? []]));
  const contextCalls = [];
  const held = new Map(); // id → a gate session.get answers after (holdGet)
  // Sessions already on disk at load: a previous instance's marker children are read at setup.
  for (const k of known)
    sessions.set(k.id, {
      id: k.id,
      location: { directory: project },
      ...(k.parentID ? { parentID: k.parentID } : {}),
      ...(k.archived ? { time: { archived: k.archived } } : {}),
    });
  const hooks = {};
  const prompts = []; // ctx.session.prompt и synthetic — слова плагина в сессию
  const notes = []; // слова плагина с ответом тула (noted)
  const interrupts = [];
  const tools = { list: new Map(), transforms: [] };
  const replay = () => {
    const m = new Map();
    const editor = {
      add: (d) => m.set(d.name, d),
      remove: (id) => m.delete(id),
      get: (id) => m.get(id),
      list: () => [...m.values()],
      update() {},
      namespace() {},
    };
    for (const t of tools.transforms) t(editor);
    tools.list = m;
  };
  const queue = [];
  let wake = null;
  const hook = (prefix) => async (name, cb) => {
    (hooks[`${prefix}${name}`] ??= []).push(cb);
    return { dispose: async () => {} };
  };
  const said = (o) => void prompts.push({ sessionID: o?.sessionID, text: String(o?.text ?? "") });
  const ctx = {
    app: { name: "opencode", version: "2.0.24-rootseat", channel: "latest" },
    location: { directory: project },
    tool: {
      transform: async (cb) => {
        tools.transforms.push(cb);
        replay();
        return { dispose: async () => {} };
      },
      reload: async () => replay(),
      hook: hook("tool."),
    },
    permission: { hook: hook("permission.") },
    command: { transform: async () => ({ dispose: async () => {} }), reload: async () => {} },
    session: {
      // OpenCode 2.2.5, observed inside prompt admission: new history [], next [user, assistant, idle].
      // Graph @nks/nks-dev #9867; independent carrier and verdict in case №4001 (not a REST-before-prompt check).
      context: async ({ sessionID }) => {
        contextCalls.push(sessionID);
        const value = contexts.get(sessionID) ?? [];
        if (value instanceof Error) throw value;
        return typeof value === "function" ? await value() : structuredClone(value);
      },
      get: async ({ sessionID }) => {
        const s = sessions.get(sessionID);
        if (!s) throw new Error(`Session not found: ${sessionID}`);
        const gate = held.get(sessionID);
        if (!gate) return s;
        const then = structuredClone(s); // the answer as of the request
        await gate;
        return then;
      },
      prompt: async (o) => (said(o), {}),
      synthetic: async (o) => (said(o), { id: `syn-${prompts.length}`, type: "synthetic" }),
      create: async (o) => ({ id: `ka-${++seq}`, parentID: o?.parentID }),
      remove: async () => {},
      move: async () => {},
      interrupt: async (input) => (interrupts.push(input), { interrupted: true }),
      hook: hook(""),
    },
    skill: { list: async () => ({ location: { directory: SANDBOX }, data: [] }) },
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
  const stderr = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...rest) => (stderr.push(String(chunk)), write(chunk, ...rest));
  let cleanup = null;
  try {
    cleanup = await def.setup(ctx);
  } catch (e) {
    process.stderr.write = write;
    throw e;
  }
  const emit = (ev) => {
    queue.push(ev);
    wake?.();
  };

  return {
    contextCalls,
    priorContext: (session, value) => contexts.set(session, value),
    withoutContext: () => delete ctx.session.context,
    interrupts,
    async compact(sessionID) {
      const req = { sessionID, system: [], messages: [] };
      for (const cb of hooks.compaction ?? []) await cb(req);
    },
    async promptOnly(sessionID, text) {
      const p = { sessionID, messageID: `msg-${++seq}`, prompt: { text }, delivery: "queue" };
      for (const cb of hooks.prompt ?? []) await cb(p);
      assert.equal(p.prompt.text, text, "persisted prompt is unchanged");
      const prior = contexts.get(sessionID);
      if (prior === undefined || Array.isArray(prior))
        contexts.set(sessionID, [...(prior ?? []), { id: p.messageID, type: "user", text }]);
      const req = {
        sessionID,
        system: [],
        messages: [{ id: p.messageID, role: "user", content: text }],
      };
      for (const cb of hooks.context ?? []) await cb(req);
      const system = req.system.map((p) => p.text).join("\n");
      return system ? `${text}\n${system}` : text;
    },
    /** Только prompt-хуки: запрос модели не ушёл (хук упал позже, ход прерван). */
    async promptLost(sessionID, text) {
      const p = { sessionID, messageID: `msg-${++seq}`, prompt: { text }, delivery: "queue" };
      for (const cb of hooks.prompt ?? []) await cb(p);
      const prior = contexts.get(sessionID);
      if (prior === undefined || Array.isArray(prior))
        contexts.set(sessionID, [...(prior ?? []), { id: p.messageID, type: "user", text }]);
      return { id: p.messageID, role: "user", content: text };
    },
    tools: () => tools.list,
    /** Тул сессии отработал (модель записала файл write или shell): хуки tool.execute.after. */
    async toolAfter(sessionID, tool, input = {}) {
      const ev = {
        tool,
        sessionID,
        agent: "build",
        messageID: `msg-${++seq}`,
        id: `call-${++seq}`,
        input,
        status: "completed",
        result: { content: "" },
      };
      for (const cb of hooks["tool.execute.after"] ?? []) await cb(ev);
    },
    /** A host event to the instance as OpenCode's bus delivers it (session.step.*, …). */
    emit,
    /** The session's skill tool loaded the skill: hooks tool.execute.before and .after of one call. */
    async skill(sessionID, id, status = "completed") {
      const ev = { tool: "skill", sessionID, agent: "build", messageID: `msg-${++seq}` };
      Object.assign(ev, { id: `call-${++seq}`, input: { id } });
      for (const cb of hooks["tool.execute.before"] ?? []) await cb(ev);
      Object.assign(ev, { status, result: { content: `skill ${id}` } });
      for (const cb of hooks["tool.execute.after"] ?? []) await cb(ev);
    },
    remove(id) {
      sessions.delete(id);
      emit({ type: "session.deleted", location: { directory: project }, data: { sessionID: id } });
    },
    /** session.get этой сессии отвечает тем, что было в миг запроса, — после release(). */
    holdGet(id) {
      let release;
      held.set(id, new Promise((r) => (release = r)));
      return () => {
        held.delete(id);
        release();
      };
    },
    /**
     * Сессия ушла в архив (on) или вышла из него: session.get читает это, событие session.updated;
     * v2 — как OpenCode 2.4.3: session.archived / session.unarchived с одним sessionID.
     */
    archive(id, on = true, v2 = false) {
      const s = sessions.get(id);
      if (!s) return;
      if (on) s.time = { ...s.time, archived: Date.now() };
      else if (s.time) delete s.time.archived;
      if (v2)
        emit({ type: on ? "session.archived" : "session.unarchived", data: { sessionID: id } });
      else emit({ type: "session.updated", data: { sessionID: id, info: structuredClone(s) } });
    },
    /** OpenCode перенёс сессию в другой каталог: её session.get читает уже новый. */
    move(id, directory) {
      const s = sessions.get(id);
      if (s) s.location = { directory };
      emit({ type: "session.moved", data: { sessionID: id, location: { directory } } });
    },
    said: () => stderr.join(""),
    /** Слова плагина в сессию мимо промпта (prompt/synthetic). */
    wordsTo: (id) => prompts.filter((p) => p.sessionID === id).map((p) => p.text),
    /** Свои слова плагина, приехавшие с ответом следующего тула сессии (replynotes.ts), все доныне. */
    noted(id) {
      const ev = { tool: "read", sessionID: id, agent: "build", messageID: `msg-${++seq}` };
      Object.assign(ev, { id: `call-${++seq}`, input: {}, status: "completed" });
      ev.result = { content: "" };
      for (const cb of hooks["tool.execute.after"] ?? []) void cb(ev);
      const text = String(ev.result.content ?? "");
      if (text) notes.push({ id, text });
      return notes.filter((n) => n.id === id).map((n) => n.text);
    },
    /** Сессия есть в project; emit=false — её session.created ушло до загрузки экземпляра. */
    create(id, { parentID, emit: send = true, directory = project, archived = false } = {}) {
      const s = { id, location: { directory }, ...(parentID ? { parentID } : {}) };
      if (archived) s.time = { archived: Date.now() };
      sessions.set(id, s);
      const data = { sessionID: id, projectID: "prj", location: s.location, title: "проба" };
      if (parentID) data.parentID = parentID;
      if (send) emit({ type: "session.created", location: s.location, data });
    },
    /**
     * Ход сессии: prompt-хуки, context-хуки, model.request-хуки — и провайдер. scenario(req)
     * отвечает [{tool, input}] (или обещание их) — вызовы тулов модели, по порядку; иначе текстом.
     * Возвращает доску в миг запроса и то, что модель прочла. earlier — сообщения, которые
     * запрос несёт перед этим (возврат promptLost): два промпта одного запроса.
     */
    async turn(sessionID, text, scenario = () => [], earlier = []) {
      const t0 = Date.now();
      const p = { sessionID, messageID: `msg-${++seq}`, prompt: { text }, delivery: "queue" };
      for (const cb of hooks.prompt ?? []) await cb(p);
      assert.equal(p.prompt.text, text, "persisted prompt is unchanged");
      const prior = contexts.get(sessionID);
      if (prior === undefined || Array.isArray(prior))
        contexts.set(sessionID, [...(prior ?? []), { id: p.messageID, type: "user", text }]);
      const model = { id: "m1", providerID: "p" };
      const req = {
        sessionID,
        agent: "build",
        model,
        system: [],
        messages: [...earlier, { id: p.messageID, role: "user", content: p.prompt.text }],
        options: {},
        tools: {},
      };
      for (const cb of hooks.context ?? []) await cb(req);
      const mr = { sessionID, agent: "build", model, kind: "primary", headers: {} };
      for (const cb of hooks["model.request"] ?? []) await cb(mr);
      // ── провайдер: запрос ушёл ──
      const atRequest = {
        ms: Date.now() - t0, // сколько хуки держали запрос
        seats: heardSeats(fake),
        connects: fake.state.placeArgs.filter((a) => a.action === "connect").map((a) => a.name),
        words: prompts.filter((w) => w.sessionID === sessionID).map((w) => w.text),
      };
      const calls = [];
      for (const c of (await scenario(req)) ?? []) {
        // Список тулов сервера приходит в фоне: модель зовёт тул, когда OpenCode его уже показал.
        for (const end = Date.now() + 15_000; !tools.list.has(c.tool) && Date.now() < end;)
          await new Promise((r) => setTimeout(r, 50));
        const t = tools.list.get(c.tool);
        if (!t) {
          calls.push({ ...c, error: `tool ${c.tool} is not registered` });
          continue;
        }
        try {
          const out = await t.execute(c.input, {
            sessionID,
            agent: "build",
            messageID: p.messageID,
            id: `call-${++seq}`,
          });
          calls.push({ ...c, content: out?.content });
        } catch (e) {
          calls.push({ ...c, error: e.message });
        }
      }
      const system = req.system.map((s) => s.text ?? "").join("\n");
      const added = p.prompt.text === text ? "" : p.prompt.text.replace(text, "");
      return {
        atRequest,
        calls,
        prompt: p.prompt.text,
        system,
        told: [added, system, ...atRequest.words].join("\n").trim(),
      };
    },
    async stop() {
      const once = cleanup;
      cleanup = null; // a second stop is a no-op
      try {
        await once?.();
      } finally {
        process.stderr.write = write;
      }
    },
  };
}
