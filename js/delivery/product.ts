// Имя продукта и всё, что из него выводится (граф @nks/nks-dev, узлы #6809, #6815):
// две поставки на одной машине не сталкиваются, пока каждое имя здесь выведено из
// своего PRODUCT — дом и грант, переменные окружения, сокеты и pipes, файлы, клиенты.
import { DEFAULT_LANG, type Lang } from "./lang.ts";

/** Имя продукта — строчными, как в имени дома, файлов и клиентов. */
export const PRODUCT = "iskron";
/** Имя продукта в регулярном выражении и в именах переменных. */
const UPPER = PRODUCT.toUpperCase();

/** Префикс переменных окружения поставки; по нему демон берёт окружение сессии. */
export const ENV_PREFIX = `${UPPER}_`;
/** Имя переменной окружения поставки: `envName("BRIDGE_URL")` — `ISKRON_BRIDGE_URL`. */
export const envName = (suffix: string): string => `${ENV_PREFIX}${suffix}`;
/**
 * Плагин OpenCode ставит "1" в окружение каждого своего моста, когда его процесс — общий сервер
 * машины (`opencode serve --service`, граф @nks/nks-dev, узел #14886): тред BB в окружении тогда
 * не этой сессии. По префиксу — ключ сессии; демону, поднятому мостом, не наследуется
 * (shared/seam.ts).
 */
export const SHARED_SERVER_ENV = envName("SHARED_SERVER");

/** Имя моста — клиент MCP, user-agent, каталог дома. */
export const BRIDGE_NAME = `${PRODUCT}-bridge`;
/** Каталог дома под домашним каталогом пользователя: грант, сокеты, домашняя копия моста. */
export const HOME_DIR = `.${BRIDGE_NAME}`;
/** Имя домашней копии моста — контракт с конфигами харнесов. */
export const HOME_BRIDGE_FILE = `${BRIDGE_NAME}.mjs`;
/** Короткий личный каталог сокетов в /tmp и pipes Windows: `<префикс>-…`. */
export const RUNTIME_PREFIX = PRODUCT;
/** Ключ реестров процесса в globalThis (два плагина в одном процессе OpenCode). */
export const GLOBAL_PREFIX = `__${PRODUCT}`;

/** Скилл, несущий мост, и файл моста в его `scripts/`: по ним узнаётся корень набора (#6847). */
export const BRIDGE_SKILL = "establish-mcp";
export const BRIDGE_FILE = `${PRODUCT}.mjs`;
/**
 * Профиль-патч dsh поставки внутри скилла моста плоской установки (`~/.agents/skills/<скилл>/…`):
 * им оркестратор поднимает dsh, когда описание запускателя не называет `patch` (#10777).
 * Поставка без своего профиля ставит `null` — тогда `patch` в описании обязателен.
 */
export const DSH_PROFILE: string | null = "references/dsh-profile.yml";
/**
 * Расширение pi поставки в `extensions/` её корня — git-пакета pi набора и рабочей копии: им
 * оркестратор поднимает pi без окна (`-e`), когда описание не называет `extension` (#12904).
 */
export const PI_EXTENSION_FILE = `${PRODUCT}.js`;
/**
 * Ключ конфига Codex с меткой запуска оркестратора (`-c <ключ>="<метка>"`, #12904): Codex
 * принимает неизвестный ключ молча (наблюдено на 0.153.4), а целый токен в argv доказывает свой
 * процесс после смены демона.
 */
export const RUN_MARK_KEY = `${PRODUCT}_run`;
/** Файл плагина OpenCode в поставке (рядом с мостом) и имя его копии в `plugins/` OpenCode. */
export const PLUGIN_FILE = "opencode-plugin.js";
export const PLUGIN_COPY_FILE = `${PRODUCT}.js`;
/**
 * Маска отпечатка набора от его корня: `*` — каталог скилла, затем путь файла внутри
 * скилла или `**` — все файлы скилла. Здесь меряется SKILL.md каждого скилла.
 */
export const SKILL_STAMP_MASK = "*/SKILL.md";
/** Набор скиллов поставки: репозиторий выпусков, из тега которого мост кладёт плоский набор. */
export const SKILL_SET = "iskron-ai/skills";
/** Список файлов набора с их git-хешами в корне выпуска; пишет сборка выпуска (#14570). */
export const SKILL_MANIFEST_FILE = "skills-manifest.json";
/** Учёт положенных мостом скиллов — файл в доме моста (#14570). */
export const SKILL_LEDGER_FILE = "skills.json";
/** Учёт остального положенного — моста, команды, плагина, ролей, правок PATH (#14570). */
export const INSTALL_LEDGER_FILE = "install.json";

/** Команда в PATH — для человека; агентам, хукам и записям MCP её не дают (#14570). */
export const COMMAND = PRODUCT;
/** Каталог приложения Windows под `%LOCALAPPDATA%\Programs`: `Iskron`. */
export const APP_DIR = `${PRODUCT[0].toUpperCase()}${PRODUCT.slice(1)}`;

/** Плагин Claude Code и Codex: `<имя>@<маркетплейс>`; имя MCP-записи — то же имя продукта. */
export const PLUGIN_NAME = PRODUCT;
/**
 * Плагины BB этой поставки: нынешний и прежнее имя (до 8.39.0). Для BB это разные плагины, и вдвоём
 * они будят тред дважды; поставка без прежнего имени называет один.
 */
export const BB_PLUGINS: readonly string[] = [PRODUCT, `${PRODUCT}-wakeup`];
/** Пакет плагина dsh поставки, каким его называет профиль. */
export const DSH_PLUGIN = `@${PRODUCT}/dsh-plugin`;
/** Запись моста-спутника субагента: `<префикс>-<роль>`. */
export const SUB_ENTRY_PREFIX = `${PRODUCT}-sub`;
/** Запись MCP, ведущая к этой поставке, — по имени или команде (doctor). */
export const CONNECTOR_PATTERN = /iskron|искрон|\bnks\b/i;

/** Имена клиентов MCP, которыми представляются части поставки; dsh — источник сообщений слуха. */
export const CLIENTS = {
  opencode: `opencode-${PRODUCT}`,
  pi: `pi-${PRODUCT}`,
  doctor: `${PRODUCT}-doctor`,
  watchdog: `${PRODUCT}-watchdog`,
  dsh: `dsh-${PRODUCT}`,
} as const;

/** Продовые адреса сервера по языку (#5040); умолчание — адрес языка по умолчанию. */
export const SERVER_URLS: Readonly<Record<Lang, string>> = {
  ru: "https://mcp.iskron.ru/",
  en: "https://mcp.iskron.ai/",
};
export const DEFAULT_SERVER_URL = SERVER_URLS[DEFAULT_LANG];

/**
 * Код `node -e` единой формы записи моста-спутника: путь к дому из homedir, путь в
 * argv[1], импорт моста. Эталон: копии в ролевых файлах и справках сверяет
 * с ним `make validate` (норма — skills/standing/references/delegation.md, #12948).
 */
export const SATELLITE_CODE =
  "const p=require('path').join(require('os').homedir(),'.iskron-bridge','iskron-bridge.mjs');process.argv.splice(1,0,p);import(require('url').pathToFileURL(p).href)";
/** Ключ постоянной сессии OpenClaw по умолчанию (граф @nks/nks-dev, узел #13508). */
export const OPENCLAW_SESSION_KEY = `agent:main:${PRODUCT}`;
/** Имя раздела хуков в скилле бутстрапа поставки — на языке слов. */
export const HOOKS_SECTION: Readonly<Record<Lang, string>> = { ru: "Хуки", en: "Hooks" };
