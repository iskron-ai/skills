// Ячейка делателя: свой дом под /private/tmp, поставка под испытанием, ключ модели, песочница macOS
// и собственный сервер OpenCode. Правила ячейки — граф @nks/nks-dev, узел #7616; утечка скиллов — #7436.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { locationPath } from "../../scripts/stand-recall-evidence.mjs";
import { LAB } from "./graph.mjs";
import { resultOf } from "./trace.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEE = join(HERE, "../graph-probes/tee-bridge.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Больше страница клиента не отдаёт: столько сообщений значит «полнота не установлена». */
export const PAGE = 200;
const READS = ["execute", "read", "glob", "grep", "skill"];

/** Настройки машины без комментариев и хвостовых запятых: из них берётся только провайдер модели. */
function machineConfig() {
  const text = readFileSync(join(homedir(), ".config/opencode/opencode.jsonc"), "utf8");
  return JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? "").replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * Делателю закрыто на чтение и запись всё личное: настоящий дом, соседние прогоны. Запрет держит
 * ядро для сервера и всех его детей, оболочки тоже, — не список разрешений клиента. Из локальных
 * адресов открыты порт своего сервера и дверь к модели.
 */
export function sandboxProfile(root, ports) {
  return `(version 1)
(allow default)
(deny file-read* file-write* (subpath ${JSON.stringify(realpathSync(homedir()))}))
(deny file-read* file-write* (subpath "/private/tmp") (subpath "/private/var/folders"))
(allow file-read* (literal "/private/tmp") (literal "/private/var/folders"))
(allow file-read* file-write* (subpath ${JSON.stringify(root)}))
(deny network-outbound (remote ip "localhost:*"))
${ports.map((p) => `(allow network-outbound (remote ip "localhost:${p}"))`).join("\n")}
`;
}

/** Корень ячейки: заводится отдельно, чтобы уборка знала его раньше, чем в нём ляжет токен. */
export const cellRoot = () => realpathSync(mkdtempSync("/private/tmp/lavka-"));

/** Дверь к модели: настоящий ключ — в памяти соседнего процесса, ячейке — случайная заглушка. */
export async function openDoor(model) {
  const [providerID] = model.split("/");
  const opencode = realpathSync(spawnSync("/bin/sh", ["-c", "command -v opencode"], { encoding: "utf8" }).stdout.trim());
  const all = JSON.parse(spawnSync(opencode, ["auth", "export"], { encoding: "utf8" }).stdout || "[]");
  const entry = all.find((e) => e.integrationID === providerID && e.value?.type === "key");
  // OAuth не берём: ротация в копии убила бы вход машины.
  if (!entry) throw new Error(`у машины нет статического ключа ${providerID}`);
  const provider = structuredClone(machineConfig().providers?.[providerID] ?? {});
  const upstream = provider.settings?.baseURL ?? (providerID === "anthropic" ? "https://api.anthropic.com/v1" : null);
  if (!upstream) throw new Error(`у провайдера ${providerID} в настройках машины нет settings.baseURL`);
  const stub = `lavka-${randomBytes(24).toString("hex")}`;
  const child = spawn(process.execPath, [join(HERE, "key-proxy.mjs")], { stdio: ["pipe", "pipe", "inherit"], env: { PATH: process.env.PATH } });
  child.stdin.write(JSON.stringify({ key: entry.value.key, stub, upstream }) + "\n");
  const port = await new Promise((ok, no) => {
    child.once("exit", (code) => no(new Error(`дверь к модели вышла с кодом ${code}`)));
    child.stdout.once("data", (d) => ok(JSON.parse(d).port));
  });
  const { pathname } = new URL(upstream);
  provider.settings = { ...provider.settings, baseURL: `http://127.0.0.1:${port}${pathname.replace(/\/$/, "")}` };
  return { port, provider, key: entry.value.key, stubEntry: { ...entry, value: { ...entry.value, key: stub } }, close: () => child.stdin.end() };
}

export function makeCell({ root, door, delivery, model, token, scenario, roles }) {
  const at = (...p) => join(root, ...p);
  const [home, cwd, oc, reports] = [at("home"), at("lavka", scenario.folder ?? ""), at("home/.config/opencode"), at("otchety")];
  // Репозиторий целиком; папка задачи — он сам или один его участок.
  const repo = at("lavka");
  for (const d of [cwd, reports, join(oc, "plugins"), join(oc, "skill"), join(oc, "agents"), at("home/.local/share"), at("home/.local/state"), at("home/.cache"), at("home/tmp")]) mkdirSync(d, { recursive: true });
  mkdirSync(at("auth"), { mode: 0o700 });
  writeFileSync(at("auth/token"), token + "\n", { mode: 0o600 });
  cpSync(delivery.plugin, join(oc, "plugins/iskron.js"));
  cpSync(delivery.bridge, at("iskron.mjs"));
  cpSync(TEE, at("tee-bridge.mjs"));
  const skills = readdirSync(delivery.skills).filter((d) => existsSync(join(delivery.skills, d, "SKILL.md")));
  for (const d of skills) cpSync(join(delivery.skills, d), join(oc, "skill", d), { recursive: true });
  // Роль второго делателя лежит там же, где у человека: файлом агента, а не словом в постановке.
  const laid = scenario.helpers ? roles : roles.filter((r) => scenario.turns.some((t) => t.role === r.name));
  for (const r of laid) writeFileSync(join(oc, "agents", `${r.name}.md`), `---\ndescription: ${JSON.stringify(r.description.ru)}\nmode: subagent\n---\n\n${r.body.ru.trim()}\n`);
  const opencode = realpathSync(spawnSync("/bin/sh", ["-c", "command -v opencode"], { encoding: "utf8" }).stdout.trim());
  const [providerID, modelID] = model.split("/");
  const allow = [...READS, "iskron_*", "edit", "write", ...(scenario.shell ? ["shell"] : []), ...(scenario.helpers ? ["subagent"] : [])];
  writeFileSync(
    join(oc, "opencode.jsonc"),
    JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      model,
      permissions: [{ action: "*", resource: "*", effect: "deny" }, ...allow.map((action) => ({ action, resource: "*", effect: "allow" })), ...[repo, join(oc, "skill"), reports, at("home/tmp")].map((d) => ({ action: "external_directory", resource: `${d}/*`, effect: "allow" }))],
      providers: { [providerID]: door.provider },
    }),
  );
  const port = 40000 + Math.floor(Math.random() * 20000);
  writeFileSync(at("cell.sb"), sandboxProfile(root, [port, door.port]));
  const env = {
    PATH: `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: home, TMPDIR: at("home/tmp"), LANG: "ru_RU.UTF-8",
    XDG_CONFIG_HOME: at("home/.config"), XDG_DATA_HOME: at("home/.local/share"), XDG_STATE_HOME: at("home/.local/state"), XDG_CACHE_HOME: at("home/.cache"),
    OPENCODE_CONFIG_DIR: oc,
    ISKRON_BRIDGE_PATH: at("tee-bridge.mjs"), ISKRON_PROBE_BRIDGE: at("iskron.mjs"), ISKRON_PROBE_LOG: at("bridge.jsonl"),
    ISKRON_BRIDGE_AUTH_DIR: at("auth"), ISKRON_BRIDGE_URL: LAB.mcp,
    ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_BRIDGE_NO_BROWSER: "1", ISKRON_BRIDGE_DAEMON: "0", ISKRON_ROOT_SEAT: "1",
  };
  const inside = (cmd, args, opts = {}) => spawnSync("/usr/bin/sandbox-exec", ["-f", at("cell.sb"), cmd, ...args], { env, cwd, encoding: "utf8", ...opts });

  /** В хранилище ячейки ложится заглушка: настоящий ключ подставляет дверь. */
  function lendStub() {
    const file = at("home/tmp/keys.json");
    writeFileSync(file, JSON.stringify([door.stubEntry]), { mode: 0o600 });
    // Ввоз ключа — шаг обвязки, не делателя: клиент поднимает на него свой порт, песочница его закрыла бы.
    const r = spawnSync(opencode, ["auth", "import", "--standalone", file], { env, cwd, encoding: "utf8" });
    rmSync(file, { force: true });
    if (r.status !== 0) throw new Error(`заглушка ключа не принята: ${r.stderr.slice(0, 300)}`);
  }

  let serve = null;
  function api(method, path, body) {
    const file = at("api.out");
    const fd = openSync(file, "w");
    // Ответ — в файл: `opencode api` режет трубу на 64 КБ (дело №2306).
    const r = spawnSync(opencode, ["api", "--server", `http://127.0.0.1:${port}`, method, locationPath(path, cwd), ...(body ? ["-d", JSON.stringify(body)] : [])], { env, cwd, encoding: "utf8", timeout: 60_000, stdio: ["ignore", fd, "pipe"] });
    closeSync(fd);
    const raw = readFileSync(file, "utf8");
    let data = null;
    try { data = JSON.parse(raw); } catch {}
    if (r.status !== 0 || data === null || data?._tag) throw new Error(`${method} ${path}: ${(raw + r.stderr).slice(0, 300)}`);
    return data.data ?? data;
  }
  const active = () => Object.keys(api("GET", "/api/session/active") ?? {});
  async function quietDown(minutes) {
    const until = Date.now() + minutes * 60_000;
    for (let quiet = 0; quiet < 3; await sleep(2000)) {
      if (Date.now() > until) throw new Error(`ход не кончился за ${minutes} мин`);
      quiet = active().length ? 0 : quiet + 1;
    }
  }

  return {
    root, home, cwd, repo, reports, skills, opencode, inside, lendStub, api, at,
    version: spawnSync(opencode, ["--version"], { encoding: "utf8" }).stdout.trim(),
    async start() {
      serve = spawn("/usr/bin/sandbox-exec", ["-f", at("cell.sb"), opencode, "serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "warn"], { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      serve.stdout.on("data", (d) => {
        out += d;
        const pw = out.match(/server password (\S+)/);
        if (pw) env.OPENCODE_PASSWORD = pw[1];
      });
      serve.stderr.on("data", (d) => writeFileSync(at("serve.log"), d, { flag: "a" }));
      for (let i = 0; i < 120; i++) {
        if (serve.exitCode !== null) throw new Error(`сервер OpenCode вышел с кодом ${serve.exitCode}`);
        try { return void active(); } catch { await sleep(500); }
      }
      throw new Error("сервер OpenCode не поднялся за минуту");
    },
    /** С parentID — дочерняя сессия: плагин поднимает ей мост-спутник, итог клиент отдаёт родителю. */
    session(title, child = {}) {
      const s = api("POST", "/api/session", { title, location: { directory: cwd }, model: { providerID, id: modelID }, ...child });
      if (!s?.id) throw new Error("сессия не создана");
      return s.id;
    },
    messages: (id) => [...api("GET", `/api/session/${id}/message?limit=${PAGE}`)].sort((a, b) => (a?.time?.created ?? 0) - (b?.time?.created ?? 0)),
    /** Один ход: слово, работа, тишина; не уложился в срок — прогон оборван, а не засчитан. */
    async turn(id, text, minutes) {
      api("POST", `/api/session/${id}/prompt`, { text, resume: true });
      for (let t = 0; t < 30 && !active().includes(id); t++) await sleep(1000);
      await quietDown(minutes);
    },
    /** Разбудило ли сессию пришедшее в неё слово дела; разбудило — дожидается конца хода. */
    async woke(id, minutes) {
      for (let t = 0; t < 60; t++) {
        if (active().includes(id)) return await quietDown(minutes), true;
        await sleep(1000);
      }
      return false;
    },
    /** Дошёл ли до сессии итог дочерней; дошёл — дожидается, пока она на него ответит. */
    async heard(id, child, minutes) {
      for (let t = 0; t < 30; t++) {
        if (this.messages(id).some((m) => resultOf(m) === child)) return await quietDown(minutes), true;
        await sleep(1000);
      }
      return false;
    },
    async stop() {
      if (serve && serve.exitCode === null) {
        const done = new Promise((r) => serve.once("exit", r));
        serve.kill("SIGTERM");
        await Promise.race([done, sleep(15_000)]);
        if (serve.exitCode === null) serve.kill("SIGKILL");
      }
      // Дети сервера несут корень ячейки в командной строке, а он случаен: чужих здесь не заденет.
      spawnSync("/usr/bin/pkill", ["-f", root]);
      await sleep(1000);
    },
  };
}
