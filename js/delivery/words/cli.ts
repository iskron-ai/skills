// Слова подкоманд исполняемого файла (граф @nks/nks-dev, узел #6080): справка --help,
// строка выравнивания дома, update и use.
import type { Lang } from "../lang.ts";

export interface CliWords {
  /** rituals — строка справки check-rituals (RITUALS.usage). */
  usage: (build: string, rituals: string) => string;
  homeUpdated: (path: string) => string;
  updateTitle: (build: string) => string;
  updateServer: (url: string, source: string, fresh: string) => string;
  /** reset — лимит назвал время сброса. */
  rateLimited: (error: string | undefined, reset: boolean) => string;
  latestUnknown: (error: string | undefined) => string;
  /** cmp — сравнение релиза с этим файлом: >0 отстал, <0 новее. */
  lag: (cmp: number) => string;
  latest: (version: string, tag: string | null, mine: string, lag: string) => string;
  downloadFailed: (error: string) => string;
  placed: (path: string) => string;
  nothingPlaced: (home: string) => string;
  next: () => string;
  stepSkills: (setup: string, fetched: boolean) => string;
  stepRestart: () => string;
  stepDoctor: () => string;
  useNoAddress: () => string;
  useWritten: (url: string, path: string, fresh: string) => string;
  useEffect: () => string;
}

export const CLI: Readonly<Record<Lang, CliWords>> = {
  ru: {
    usage: (build, rituals) => `iskron ${build}
  node iskron.mjs [bridge] [server-url] [--timeout <ms>] [--auth-dir <dir>] [--no-browser] [--debug] [--satellite] [--tools <a,b,c>]
      (--satellite — мост прогона субагента из файла агента: только место-спутник <место позвавшего>.sub-N)
      (--tools — какие тулы видит харнес, iskron_stand всегда; без флага — все)
  node iskron.mjs watchdog [ключ] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs watchdog-exit [ключ] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs wake-text [--caption] [--lang en|ru]   (для плагина BB: накопленные побудки watchdog-exit со stdin — одним текстом; --caption — строкой JSON с подписью)
  node iskron.mjs watchdog-codex [ключ] [--auth-dir <dir>] [--lang en|ru]   (из оболочки Codex: CODEX_THREAD_ID, CODEX_HOME)
  node iskron.mjs watchdog-openclaw [ключ] --url <url> --token <token> [--session-key <key>] [--agent-id <id>] [--realm <граф> --karta <роль> [--name <имя>]] [--auth-dir <dir>] [--lang en|ru]   (под launchd для OpenClaw /hooks/agent)
      (--lang — язык поверхности; команду сторожа с ним печатает блок моста)
  node iskron.mjs doctor [server-url] [--json] [--auth-dir <dir>]   (--json — только сводка по клиентам машины, данными: без сети и записи)
  node iskron.mjs status [--json] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs journal on @handle:name [роль] | off | status | read  (локальные метаданные вызовов без текстов, до трёх суток)
  node iskron.mjs stop <место|id сессии> [--realm <граф>] [--auth-dir <dir>] [--lang en|ru]   (приказ останова месту; старый api — снятие)
  node iskron.mjs orchestra <on|off|auto on|auto off|status|step|demands> [--realm <граф>]… [--auth-dir <dir>] [--lang en|ru]   (on — согласие машины, с --launcher <имя> --model <id> — и описание запускателя в mind; auto on — поднятые агенты работают без подтверждений, набирает сам человек в терминале; step — такт, step --dry-run — что поднял бы, без действий; demands — JSON очередей без исполнения)
  node iskron.mjs prepare [--dir <папка>] [--graph <@owner/slug|rN>] [--holon N] [--agent-role N] [--mode repo|stealth|registry] [--ensure] [--json] [--lang en|ru]
  node iskron.mjs codex-hook [--install [--codex-home <dir>]]   (делегированный хук жизненного цикла для $CODEX_HOME/hooks.json)
  node iskron.mjs install [--plan] [--json] [--door <хост>@<версия>] [--no-modify-path] [--no-orchestra | --auto] [--lang en|ru]   (этот файл — в дом: мост, команда iskron в PATH, плагин OpenCode, роли, скиллы; только опубликованный выпуск)
  node iskron.mjs uninstall [--purge] [--json] [--lang en|ru]   (снять положенное; --purge — ещё вход и состояние; изменённое человеком остаётся)
  node iskron.mjs update [--auth-dir <dir>]   (мост, плагин OpenCode и плоский набор скиллов)
  node iskron.mjs skills <install|status|remove> [--json] [--lang en|ru]   (плоский набор в ~/.agents/skills: последний выпуск, сверенный по файлам)
  node iskron.mjs use <en|ru|url> [--auth-dir <dir>]   (en — mcp.iskron.ai, ru — mcp.iskron.ru)
  node iskron.mjs login [--json] [--no-browser] [--auth-dir <dir>] [--lang en|ru]   (вход человеком: ссылка в браузере, код для другого устройства; ждёт конца; --json — события строками)
  ${rituals}
  node iskron.mjs daemon --auth-dir <dir>   (демон машины; его поднимает тонкий мост — мост по умолчанию)
  node iskron.mjs version   (или --version)
  env: ISKRON_BRIDGE_TOKEN — личный токен вместо OAuth (или файл <auth-dir>/token);
       ISKRON_BRIDGE_DAEMON=0 — полный мост в своём процессе, без демона машины;
       ISKRON_BRIDGE_URL, ISKRON_BRIDGE_AUTH_DIR, ISKRON_BRIDGE_NO_BROWSER, ISKRON_BRIDGE_DEBUG
`,
    homeUpdated: (path) => `[iskron-bridge] дом обновлён этой сборкой: ${path}\n`,
    updateTitle: (build) => `iskron update — ${build}`,
    updateServer: (url, source, fresh) => `сервер: ${url} (${source}) — ${fresh}`,
    rateLimited: (error, reset) =>
      `свежий релиз не узнан: ${error} — лимит GitHub; повторите ${reset ? "после сброса" : "позже"}`,
    latestUnknown: (error) =>
      `свежий релиз не узнан: ${error ?? "нет ответа"} — сеть или GitHub; повторите позже`,
    lag: (cmp) =>
      cmp > 0 ? " — отстал" : cmp < 0 ? " — новее релиза (сборка из ветки)" : " — не отстал",
    latest: (version, tag, mine, lag) =>
      `свежий релиз: v${version} (${tag}); этот файл: v${mine}${lag}`,
    downloadFailed: (error) => `скачать не вышло: ${error}`,
    placed: (path) => `положено: ${path}`,
    nothingPlaced: (home) => `в дом ничего не клалось: ${home} не старше релиза`,
    next: () => "Дальше:",
    stepSkills: (setup, fetched) =>
      `  1. Скиллы плагинов (Claude Code, Codex, pi) обновляет канал харнеса — порядок в свежем установщике ${setup}${fetched ? "" : " (не скачан — возьмите из релиза)"}: прочтите его и выполните шаги обновления для этого харнеса.`,
    stepRestart: () =>
      "  2. Перезапустите сессии харнеса: мост, поднятый прежней сборкой, живёт до конца своей сессии.",
    stepDoctor: () =>
      "  3. node ~/.iskron-bridge/iskron-bridge.mjs doctor — сверка, что стоит и работает.",
    useNoAddress: () =>
      "use: укажите адрес — en (mcp.iskron.ai), ru (mcp.iskron.ru) или полный URL инстанса",
    useWritten: (url, path, fresh) => `мост смотрит на ${url} — записано в ${path}; ${fresh}`,
    useEffect: () =>
      "Действует с нового процесса моста: перезапустите сессии харнеса. Грант раздельный по адресу — первый вызов на новом адресе ведёт во вход.",
  },
  en: {
    usage: (build, rituals) => `iskron ${build}
  node iskron.mjs [bridge] [server-url] [--timeout <ms>] [--auth-dir <dir>] [--no-browser] [--debug] [--satellite] [--tools <a,b,c>]
      (--satellite — the bridge of a subagent run from an agent file: only the satellite seat <caller's seat>.sub-N)
      (--tools — which tools the harness sees, iskron_stand always; without the flag — all)
  node iskron.mjs watchdog [key] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs watchdog-exit [key] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs wake-text [--caption] [--lang en|ru]   (for the BB plugin: watchdog-exit wakes gathered, from stdin, as one text; --caption — a JSON line with the caption)
  node iskron.mjs watchdog-codex [key] [--auth-dir <dir>] [--lang en|ru]   (from the Codex shell: CODEX_THREAD_ID, CODEX_HOME)
  node iskron.mjs watchdog-openclaw [key] --url <url> --token <token> [--session-key <key>] [--agent-id <id>] [--realm <graph> --karta <role> [--name <name>]] [--auth-dir <dir>] [--lang en|ru]   (under launchd for OpenClaw /hooks/agent)
      (--lang — the surface language; the bridge block prints the watchdog command with it)
  node iskron.mjs doctor [server-url] [--json] [--auth-dir <dir>]   (--json — only the summary of this machine's clients, as data: no network, no writes)
  node iskron.mjs status [--json] [--auth-dir <dir>] [--lang en|ru]
  node iskron.mjs journal on @handle:name [role] | off | status | read  (local call metadata without text, up to three days)
  node iskron.mjs stop <seat|session id> [--realm <graph>] [--auth-dir <dir>] [--lang en|ru]   (a stop order to the seat; an older api — a revoke)
  node iskron.mjs orchestra <on|off|auto on|auto off|status|step|demands> [--realm <graph>]… [--auth-dir <dir>] [--lang en|ru]   (on — machine consent, with --launcher <name> --model <id> also the launcher's description in mind; auto on — raised agents work without confirmations, typed by the person at a terminal; step — one tact, step --dry-run — what it would raise, acting on nothing; demands — queue JSON without execution)
  node iskron.mjs prepare [--dir <folder>] [--graph <@owner/slug|rN>] [--holon N] [--agent-role N] [--mode repo|stealth|registry] [--ensure] [--json] [--lang en|ru]
  node iskron.mjs codex-hook [--install [--codex-home <dir>]]   (daemon-delegated lifecycle hook for $CODEX_HOME/hooks.json)
  node iskron.mjs install [--plan] [--json] [--door <host>@<version>] [--no-modify-path] [--no-orchestra | --auto] [--lang en|ru]   (this file goes home: the bridge, the iskron command in PATH, the OpenCode plugin, the roles, the skills; a published release only)
  node iskron.mjs uninstall [--purge] [--json] [--lang en|ru]   (take away what was installed; --purge — the sign-in and the state too; what the person changed stays)
  node iskron.mjs update [--auth-dir <dir>]   (the bridge, the OpenCode plugin and the flat skill set)
  node iskron.mjs skills <install|status|remove> [--json] [--lang en|ru]   (the flat set in ~/.agents/skills: the latest release, checked file by file)
  node iskron.mjs use <en|ru|url> [--auth-dir <dir>]   (en — mcp.iskron.ai, ru — mcp.iskron.ru)
  node iskron.mjs login [--json] [--no-browser] [--auth-dir <dir>] [--lang en|ru]   (a person's sign-in: a link in the browser, a code for another device; waits for its end; --json — events, one a line)
  ${rituals}
  node iskron.mjs daemon --auth-dir <dir>   (the machine daemon; the thin bridge raises it — the default bridge)
  node iskron.mjs version   (or --version)
  env: ISKRON_BRIDGE_TOKEN — a personal token instead of OAuth (or the file <auth-dir>/token);
       ISKRON_BRIDGE_DAEMON=0 — the full bridge in its own process, without the machine daemon;
       ISKRON_BRIDGE_URL, ISKRON_BRIDGE_AUTH_DIR, ISKRON_BRIDGE_NO_BROWSER, ISKRON_BRIDGE_DEBUG
`,
    homeUpdated: (path) => `[iskron-bridge] home updated by this build: ${path}\n`,
    updateTitle: (build) => `iskron update — ${build}`,
    updateServer: (url, source, fresh) => `server: ${url} (${source}) — ${fresh}`,
    rateLimited: (error, reset) =>
      `latest release unknown: ${error} — GitHub rate limit; retry ${reset ? "after the reset" : "later"}`,
    latestUnknown: (error) =>
      `latest release unknown: ${error ?? "no answer"} — network or GitHub; retry later`,
    lag: (cmp) =>
      cmp > 0
        ? " — behind"
        : cmp < 0
          ? " — newer than the release (a branch build)"
          : " — not behind",
    latest: (version, tag, mine, lag) =>
      `latest release: v${version} (${tag}); this file: v${mine}${lag}`,
    downloadFailed: (error) => `download failed: ${error}`,
    placed: (path) => `placed: ${path}`,
    nothingPlaced: (home) =>
      `nothing was placed in the home: ${home} is not older than the release`,
    next: () => "Next:",
    stepSkills: (setup, fetched) =>
      `  1. Plugin skills (Claude Code, Codex, pi) are updated by the harness channel — the order is in the fresh installer ${setup}${fetched ? "" : " (not downloaded — take it from the release)"}: read it and carry out the update steps for this harness.`,
    stepRestart: () =>
      "  2. Restart the harness sessions: a bridge started by the previous build lives until the end of its session.",
    stepDoctor: () =>
      "  3. node ~/.iskron-bridge/iskron-bridge.mjs doctor — a check of what is installed and working.",
    useNoAddress: () =>
      "use: name an address — en (mcp.iskron.ai), ru (mcp.iskron.ru) or the full URL of an instance",
    useWritten: (url, path, fresh) => `the bridge looks at ${url} — written to ${path}; ${fresh}`,
    useEffect: () =>
      "Takes effect from a new bridge process: restart the harness sessions. The grant is separate per address — the first call at a new address leads to login.",
  },
};
