// js/cli/agy-hook.ts
import { homedir } from "node:os";
import { join as join4 } from "node:path";

// js/delivery/lang.ts
var DEFAULT_LANG = "ru";

// js/delivery/patterns/launch.ts
var LAUNCH_WORD = "start";
var word = LAUNCH_WORD.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var LAUNCH_LINE = new RegExp(
  `^[ \\t]*${word}\\s+(\\S+)\\s+(\\S+)\\s+(?:(?:дело|case)\\s+)?[№#]\\s?(\\d+)(?:[ \\t]+(?:от|from)[ \\t]+(\\S+))?(?=\\s|$)`,
  "imu"
);

// js/delivery/product.ts
var PRODUCT = "iskron";
var UPPER = PRODUCT.toUpperCase();
var ENV_PREFIX = `${UPPER}_`;
var envName = (suffix) => `${ENV_PREFIX}${suffix}`;
var BRIDGE_NAME = `${PRODUCT}-bridge`;
var HOME_DIR = `.${BRIDGE_NAME}`;
var HOME_BRIDGE_FILE = `${BRIDGE_NAME}.mjs`;
var RUNTIME_PREFIX = PRODUCT;
var GLOBAL_PREFIX = `__${PRODUCT}`;
var BRIDGE_FILE = `${PRODUCT}.mjs`;
var PLUGIN_COPY_FILE = `${PRODUCT}.js`;
var SUB_ENTRY_PREFIX = `${PRODUCT}-sub`;
var CLIENTS = {
  opencode: `opencode-${PRODUCT}`,
  pi: `pi-${PRODUCT}`,
  doctor: `${PRODUCT}-doctor`,
  watchdog: `${PRODUCT}-watchdog`,
  dsh: `dsh-${PRODUCT}`
};
var SERVER_URLS = {
  ru: "https://mcp.iskron.ru/",
  en: "https://mcp.iskron.ai/"
};
var DEFAULT_SERVER_URL = SERVER_URLS[DEFAULT_LANG];

// js/delivery/protocol.ts
var TOOL_PREFIX = `${PRODUCT}_`;
var LOGGERS = { channel: `${PRODUCT}-channel`, bridge: BRIDGE_NAME };
var FRAME_MARK = `[${PRODUCT}]`;
var ID_PREFIX = `${PRODUCT}-`;
var STRUCTURED_CAPABILITY = `${PRODUCT}/structured`;
var SPAWN_LINE = `${PRODUCT}/spawned_for:`;
var HALTS_CAPABILITY = `${PRODUCT}/halts`;
var STANDING_CAPABILITY = `${PRODUCT}/standing`;
var HINTS_KEY = `${PRODUCT}/hints`;
var DONE_KEY = `${PRODUCT}/done`;
var HINTS_WAKE_KEY = `${PRODUCT}/hints-wake`;

// js/delivery/spawned-for.ts
var SPAWNED_FOR_ENV = envName("SPAWNED_FOR");

// js/delivery/version.ts
var VERSION = "8.24.1";

// js/delivery/words/take.ts
var TAKE = {
  ru: {
    rule: () => "только словом человека; место на доске — не свидетельство, что держатель жив: место умершего закроется примерно через минуту, если он держал его мостом машины с демоном, иначе — сроком платформы"
  },
  en: {
    rule: () => "only on the human's word; a seat on the board is no evidence its holder is alive: a dead agent's seat closes in about a minute when it held the seat through a machine bridge with a daemon, otherwise by the platform's term"
  }
};

// js/delivery/words/status.ts
var TAKE_PATH_RU = `iskron_stand с take=true (${TAKE.ru.rule()}) переносит слух и статусный адрес сюда ОДИН раз: адрес остаётся у ЭТОГО экземпляра моста, и поднятый следом сторож его не уносит — по устройству: сторож есть локальный клиент сокета, своего connect он не делает (замер: два вызова занятости подряд при живом стороже, сборка 6.10.1; путь take наблюдала сторона nks-mcp на своей). Прежний держатель получит закрытие 4000 (вытесненному отбивать место назад тем же ходом не нужно — ему место рядом, имя.N); входной адрес и очередь места connect не трогает, ждавшее придёт в hello (справка iskron_channel action="?", connect); после переноса перевзведи сторожа командой из ответа`;
var TAKE_PATH_EN = `iskron_stand with take=true (${TAKE.en.rule()}) moves the hearing and the status address here ONCE: the address stays with THIS bridge instance, and a watchdog raised after it does not carry it off — by design: the watchdog is a local client of the socket and makes no connect of its own. The former holder gets close 4000 (the evicted one need not take the seat back the same way — it gets a seat beside, name.N); connect does not touch the seat's incoming address and queue, what waited comes in hello (help: iskron_channel action="?", connect); after the move re-arm the watchdog with the command from the answer`;
var TWO_ENTRIES_RU = "Если место — твоё и держит его мост этой же сессии (в ней две записи iskron, плагинная и пользовательская), зови status тем же набором тулов, которым звал iskron_stand: передача не нужна.";
var TWO_ENTRIES_EN = "If the seat is yours and a bridge of this same session holds it (the session has two iskron entries, the plugin's and the user's), call status with the same tool set you called iskron_stand with: no move is needed.";
var TURNED_RU = `${TWO_ENTRIES_RU} Иначе ${TAKE_PATH_RU}.`;
var TURNED_EN = `${TWO_ENTRIES_EN} Otherwise ${TAKE_PATH_EN}.`;

// js/shared/agy-cursor.ts
import { createHash as createHash2 } from "node:crypto";
import {
  closeSync,
  fstatSync,
  mkdirSync as mkdirSync2,
  openSync,
  readFileSync as readFileSync2,
  readSync,
  renameSync as renameSync2,
  writeFileSync as writeFileSync2
} from "node:fs";
import { join as join3 } from "node:path";

// js/shared/agy-transcript.ts
var STAND_TOOL2 = `${TOOL_PREFIX}stand`;
var STAND_LINE_RE = new RegExp(
  `^\\[${STAND_TOOL2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\] `,
  "m"
);
var STANDING_REF_RE = /^standing_id:\s*([^\s]+)\s+holder_gen:\s*([0-9a-f]{16})\s*$/m;
var MAX_STANDING_REFS = 8;
var MAX_PENDING_STEPS = 16;
var zero = () => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });
var num = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
function emptyTranscriptState() {
  return {
    offset: 0,
    totals: zero(),
    by_model: {},
    last_model: "",
    last_context: null,
    standing_refs: [],
    pending_stand: []
  };
}
function standCallOf(call) {
  if (!call || typeof call !== "object") return null;
  const c = call;
  const ok = c.name === STAND_TOOL2 || c.name === "call_mcp_tool" && c.args?.ToolName === STAND_TOOL2;
  if (!ok) return null;
  return typeof c.id === "string" && c.id ? { id: c.id } : {};
}
function addTokens(dst, input, output, cr, cw) {
  dst.input += input;
  dst.output += output;
  dst.cache_read += cr;
  dst.cache_write += cw;
}
function recordStandingRef(state, id, gen) {
  const cleanId = id.trim();
  const cleanGen = gen.trim();
  if (!cleanId || !cleanGen) return;
  const rest = state.standing_refs.filter((r) => !(r.id === cleanId && r.gen === cleanGen));
  state.standing_refs = [{ id: cleanId, gen: cleanGen }, ...rest].slice(0, MAX_STANDING_REFS);
}
function applyTranscriptEntry(state, entry) {
  const type = entry.type;
  const stepIdx = typeof entry.step_index === "number" ? entry.step_index : -1;
  if (type === "PLANNER_RESPONSE" || type === "CHECKPOINT") {
    const hasIn = typeof entry.input_tokens === "number" && Number.isFinite(entry.input_tokens);
    const hasCr = typeof entry.cache_read_tokens === "number" && Number.isFinite(entry.cache_read_tokens);
    const input = num(entry.input_tokens);
    const output = num(entry.output_tokens);
    const cacheRead = num(entry.cache_read_tokens);
    const cacheWrite = num(entry.cache_write_tokens ?? entry.cache_creation_tokens);
    const model = typeof entry.model === "string" ? entry.model.trim() : "";
    if (input || output || cacheRead || cacheWrite) {
      addTokens(state.totals, input, output, cacheRead, cacheWrite);
      if (model)
        addTokens(state.by_model[model] ??= zero(), input, output, cacheRead, cacheWrite);
    }
    if (type === "PLANNER_RESPONSE") {
      if (model) state.last_model = model;
      if (hasIn || hasCr) state.last_context = input + cacheRead;
      const calls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
      if (stepIdx >= 0 && calls.length) {
        for (let k = 0; k < calls.length; k++) {
          const hit = standCallOf(calls[k]);
          if (hit) state.pending_stand.push({ step: stepIdx + 1 + k, ...hit });
        }
        if (state.pending_stand.length > MAX_PENDING_STEPS) {
          state.pending_stand = state.pending_stand.slice(-MAX_PENDING_STEPS);
        }
      }
    }
    return;
  }
  if (stepIdx < 0 || !state.pending_stand.length) return;
  const matched = state.pending_stand.find((p) => p.step === stepIdx);
  state.pending_stand = state.pending_stand.filter((p) => p.step > stepIdx);
  if (!matched || type !== "GENERIC" || entry.status !== "DONE" || entry.error) return;
  const resultId = typeof entry.tool_call_id === "string" ? entry.tool_call_id : void 0;
  if (matched.id && resultId && matched.id !== resultId) return;
  if (typeof entry.content !== "string" || !STAND_LINE_RE.test(entry.content)) return;
  const m = STANDING_REF_RE.exec(entry.content);
  if (m?.[1] && m[2]) recordStandingRef(state, m[1], m[2]);
}
function usageParamsOf(state, fallbackModel) {
  const s = state.totals;
  const spent = s.input + s.output + s.cache_write;
  const hasAnyTokens = spent > 0 || s.cache_read > 0;
  const fb = fallbackModel?.trim() ?? "";
  const model = state.last_model || (fb && fb !== "auto" ? fb : "");
  if (!hasAnyTokens && state.last_context === null && !model) return null;
  const out = {};
  if (hasAnyTokens) {
    out.tokens = spent;
    out.input = s.input;
    out.output = s.output;
    out.cache_read = s.cache_read;
    out.cache_write = s.cache_write;
  }
  if (model) out.model = model;
  if (state.last_context !== null) out.context = state.last_context;
  if (Object.keys(state.by_model).length) out.by_model = state.by_model;
  return out;
}

// js/shared/seam-entrance.ts
import { createHash, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join as join2, resolve as resolve2 } from "node:path";

// js/shared/standings.ts
import { join, resolve } from "node:path";

// js/shared/scope.ts
import { AsyncLocalStorage } from "node:async_hooks";
var als = new AsyncLocalStorage();
var PROCESS = {
  id: "process",
  origin: null,
  sessionKey: () => false,
  slots: /* @__PURE__ */ new Map(),
  log: null
};
var currentScope = () => als.getStore() ?? PROCESS;
function scoped(init) {
  const key = {};
  const own = () => {
    const slots = currentScope().slots;
    let v = slots.get(key);
    if (v === void 0) {
      v = init();
      slots.set(key, v);
    }
    return v;
  };
  return new Proxy({}, {
    get: (_, k) => {
      const t = own();
      const v = Reflect.get(t, k, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
    set: (_, k, v) => Reflect.set(own(), k, v),
    has: (_, k) => Reflect.has(own(), k),
    deleteProperty: (_, k) => Reflect.deleteProperty(own(), k),
    ownKeys: () => Reflect.ownKeys(own()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(own(), k);
      if (d) d.configurable = true;
      return d;
    }
  });
}

// js/shared/lang.ts
var S = scoped(() => ({ current: null }));

// js/shared/standings.ts
var shortSocketDir = () => join(
  "/tmp",
  `${RUNTIME_PREFIX}-${typeof process.getuid === "function" ? process.getuid() : "u"}`
);
var HOLD_RECORD_MAX_AGE_MS = 6 * 60 * 60 * 1e3;

// js/shared/seam-entrance.ts
var seamKey = (authDir) => createHash("sha256").update(resolve2(authDir)).digest("hex").slice(0, 16);
var seamRunDir = (authDir) => join2(resolve2(authDir), "run");
var SUN_PATH_MAX = 103;
function pipeNonce(authDir, create = true) {
  const run = seamRunDir(authDir);
  const file = join2(run, "pipe");
  if (!create) return readFileSync(file, "utf8").trim();
  mkdirSync(run, { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}-${randomBytes(6).toString("hex")}`;
  try {
    writeFileSync(tmp, randomBytes(16).toString("hex"), { mode: 384 });
    linkSync(tmp, file);
  } catch {
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
    }
  }
  for (let i = 0; i < 50; i++) {
    const word2 = readFileSync(file, "utf8").trim();
    if (word2) return word2;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  throw new Error(`${file} stays empty — the pipe name is unknown`);
}
function seamSocketPath(authDir, create = true) {
  const key = seamKey(authDir);
  if (process.platform === "win32")
    return `\\\\.\\pipe\\${RUNTIME_PREFIX}-daemon-${key}-${pipeNonce(authDir, create)}`;
  const inRun = join2(seamRunDir(authDir), "daemon.sock");
  if (Buffer.byteLength(inRun) <= SUN_PATH_MAX) return inRun;
  return join2(shortSocketDir(), `daemon-${key}.sock`);
}

// js/shared/agy-cursor.ts
function agyCursorDir(authDir) {
  return join3(seamRunDir(authDir), "agy-cursors");
}
function agyCursorPath(authDir, conversationId) {
  const hash = createHash2("sha256").update(conversationId).digest("hex").slice(0, 16);
  return join3(agyCursorDir(authDir), `${hash}.json`);
}
function readAgyCursor(file) {
  try {
    return JSON.parse(readFileSync2(file, "utf8"));
  } catch {
    return null;
  }
}
function writeAgyCursor(file, dir, state) {
  try {
    mkdirSync2(dir, { recursive: true, mode: 448 });
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync2(tmp, JSON.stringify(state), { mode: 384 });
    renameSync2(tmp, file);
  } catch {
  }
}
function advanceTranscript(path, prev) {
  let state = prev ? structuredClone(prev) : emptyTranscriptState();
  let fd;
  try {
    fd = openSync(path, "r");
  } catch {
    return state;
  }
  try {
    const size = fstatSync(fd).size;
    if (size < state.offset) state = emptyTranscriptState();
    if (size <= state.offset) return state;
    const len = size - state.offset;
    const buf = Buffer.allocUnsafe(len);
    let got = 0;
    while (got < len) {
      const n = readSync(fd, buf, got, len - got, state.offset + got);
      if (n <= 0) break;
      got += n;
    }
    const slice = buf.subarray(0, got);
    const lastNl = slice.lastIndexOf(10);
    if (lastNl < 0) return state;
    const text = slice.subarray(0, lastNl).toString("utf8");
    state.offset += lastNl + 1;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === "object") applyTranscriptEntry(state, parsed);
      } catch {
      }
    }
    return state;
  } finally {
    try {
      closeSync(fd);
    } catch {
    }
  }
}

// js/shared/seam.ts
var SEAM_PROTOCOL = 1;
var REPLAY_ID_PREFIX = `${ID_PREFIX}thin-replay-`;
var DAEMON_ENV = envName("BRIDGE_DAEMON");
var NO_DAEMON_ENV = envName("BRIDGE_NO_DAEMON");
var TOKEN_ENV = envName("BRIDGE_TOKEN");
var HARNESS_SESSION_ENV = envName("HARNESS_SESSION");

// js/shared/seam-hook-client.ts
import { connect } from "node:net";
function sendHook(socketPath, cwd, build, req, timeoutMs) {
  return new Promise((resolve3) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      so.destroy();
      resolve3(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    const so = connect(socketPath);
    let buf = "";
    so.setEncoding("utf8");
    so.on("error", () => finish(null));
    so.on("close", () => finish(null));
    so.on("connect", () => {
      const hello = {
        t: "hello",
        seam: SEAM_PROTOCOL,
        product: PRODUCT,
        build,
        path: process.argv[1] ?? "",
        argv: [],
        env: {},
        cwd,
        pid: process.pid,
        probe: true,
        hook: req
      };
      so.write(JSON.stringify(hello) + "\n");
    });
    so.on("data", (chunk) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      try {
        const f = JSON.parse(buf.slice(0, nl).trim());
        finish(f?.t === "welcome" && f.hook ? f.hook : null);
      } catch {
        finish(null);
      }
    });
  });
}

// js/cli/agy-hook.ts
var SOCKET_TIMEOUT_MS = Number(process.env[envName("AGY_HOOK_TIMEOUT_MS")]) || 300;
var HOOK_BUILD = `v${VERSION}+agy-hook`;
var passThrough = (event) => event === "Stop" ? { decision: "stop" } : { injectSteps: [], terminationBehavior: "" };
var resolveEvent = (arg, input) => {
  const raw = arg || input.hookEventName || "";
  return raw === "PreInvocation" || raw === "PostInvocation" || raw === "Stop" ? raw : "PostInvocation";
};
var sendToDaemon = (socketPath, cwd, req) => sendHook(socketPath, cwd, HOOK_BUILD, req, SOCKET_TIMEOUT_MS);
async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
async function main() {
  const input = await readStdin();
  const event = resolveEvent(process.argv[2], input);
  const fallback = passThrough(event);
  try {
    const conv = typeof input.conversationId === "string" ? input.conversationId.trim() : "";
    if (!conv) return void process.stdout.write(JSON.stringify(fallback));
    const authDir = process.env[envName("BRIDGE_AUTH_DIR")] || join4(homedir(), HOME_DIR);
    const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
    const file = agyCursorPath(authDir, conv);
    const prev = readAgyCursor(file);
    let standingRefs = prev?.standing_refs?.length ? prev.standing_refs : void 0;
    let usage;
    if ((event === "PostInvocation" || event === "Stop") && typeof input.transcriptPath === "string" && input.transcriptPath) {
      const next = advanceTranscript(input.transcriptPath, prev);
      if (!prev || next.offset !== prev.offset) writeAgyCursor(file, agyCursorDir(authDir), next);
      standingRefs = next.standing_refs.length ? next.standing_refs : void 0;
      usage = usageParamsOf(next, input.modelName) ?? void 0;
    }
    const reason = typeof input.terminationReason === "string" ? input.terminationReason : "";
    const reply = await sendToDaemon(seamSocketPath(authDir), cwd, {
      harness: "antigravity",
      event,
      conversation_id: conv,
      ...standingRefs ? { standing_refs: standingRefs } : {},
      ...usage ? { usage } : {},
      ...event === "Stop" && reason ? { termination_reason: reason } : {}
    });
    const out = event === "PreInvocation" && reply?.stop?.text ? {
      injectSteps: [{ errorMessage: { userMessage: reply.stop.text } }],
      terminationBehavior: "terminate"
    } : fallback;
    process.stdout.write(JSON.stringify(out));
  } catch {
    process.stdout.write(JSON.stringify(fallback));
  }
}
void main();
