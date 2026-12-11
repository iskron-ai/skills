// js/delivery/patterns/cover.ts
var COVER = {
  /** Файл привязки рабочей папки к графу, контуру и роли-стюарду (#12877). */
  bindingFile: ".iskron.yaml",
  /** Локальный реестр привязок и приглушённых приглашений онбординга в доме моста. */
  registryFile: "folders.json",
  /** Прежний файл обложки в каталоге сессии — только для однократной авто-трансляции (#12884). */
  file: "AGENTS.md",
  /** Корневой ключ обложки поставки во фронтматтере. */
  root: "iskron",
  /** Прежние формы по языку репозитория (переход): действует та, чьи ключи стоят во фронтматтере. */
  forms: {
    ru: {
      /** Слот графа: значение начинается с полного адреса графа (хэндл владельца/slug) или rN. */
      graph: "Граф",
      /**
       * Слова, которыми в слоте графа перечисляют равноправные рабочие графы («@a/x или @b/y» —
       * неоднозначно); граф за прозой (указатель на методологию, «не используется») — не рабочий (#8066).
       */
      graphJoins: ["или", "либо", "и", "or", "and"],
      /** Слот роли агента: значение начинается с ровно одной ссылки «#N «имя»». */
      role: "Роль агента",
      /** Кавычки имени в ссылке роли: открывающая и закрывающая. */
      roleQuotes: ["«", "»"],
      /** Штамп iskronify в файле обложки: «(iskronify: контракт N, штамп …». */
      stamp: /\(iskronify:\s*контракт\s*`?(\d+)`?\s*,\s*штамп/,
      contractStamp: /^[\s*_]*\(iskronify:\s*контракт\s*`?(\d+)`?(?=\s*[,—)])/m
    },
    en: {
      graph: "Graph",
      graphJoins: ["or", "and"],
      role: "Agent role",
      /** Открывающая и закрывающая совпадают: имя — до первой закрывающей. */
      roleQuotes: ['"', '"'],
      stamp: /\(iskronify:\s*contract\s*`?(\d+)`?\s*,\s*stamp/,
      contractStamp: /^[\s*_]*\(iskronify:\s*contract\s*`?(\d+)`?(?=\s*[,—)])/m
    }
  },
  /**
   * Штамп выравнивания другой поставки: строка, начатая «(<кто>: contract|контракт N», где кто — не
   * iskronify (свои штампы прежних шаблонов — без «штамп» или с датой вместо числа — не чужие).
   * Он без своего — обложка чужой поставки, даже при совпавших ключах английской формы; та же
   * скобка внутри строки прозы — не штамп.
   */
  stampShape: /^[\s*_]*\((?!iskronify:)[^()\n]*?:\s*(?:contract|контракт)\s*`?\d+/m
};

// js/delivery/contract.ts
var CONTRACT_SUPPORT = { minimum: 39, target: 44 };
var CONTRACT_WORDS = {
  ru: {
    unsupported: (n2) => `Папка несёт старую обложку (контракт ${n2}); старые хуки не удалены. Привязка папки — ${COVER.bindingFile}: старый блок и локальные хуки снимает \`prepare --ensure\``
  },
  en: {
    unsupported: (n2) => `The folder carries an old cover (contract ${n2}); old hooks have not been removed. The folder's binding is ${COVER.bindingFile}: \`prepare --ensure\` translates the old block and removes old local hooks`
  }
};

// js/delivery/lang.ts
var LANGS = ["ru", "en"];
var DEFAULT_LANG = "ru";
function langOfServer(url) {
  try {
    return /\.ai\.?$/i.test(new URL(url).hostname) ? "en" : "ru";
  } catch {
    return "ru";
  }
}

// js/delivery/patterns/launch.ts
var LAUNCH_WORD = "start";
var word = LAUNCH_WORD.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var LAUNCH_LINE = new RegExp(
  `^[ \\t]*${word}\\s+(\\S+)\\s+(\\S+)\\s+(?:(?:дело|case)\\s+)?[№#]\\s?(\\d+)(?:[ \\t]+(?:от|from)[ \\t]+(\\S+))?(?=\\s|$)`,
  "imu"
);

// js/delivery/patterns/reposigns.ts
var REPO_SIGNS = {
  /** Настройки Claude Code репо: хук старта — запись hooks.SessionStart. */
  settings: ".claude/settings.json",
  /**
   * Метка хука старта iskronify: строка зовёт «Старт» двери iskron — «iskron door» в
   * английской проекции (hooks.md), «двери iskron» / «скилла-двери iskron» в русской
   * (harness-surfaces.md). Прочее имя продукта в команде (iskron_orient, чужой набор) — не метка.
   */
  startMark: /\biskron door\b|двер[иь]\s+iskron\b/i,
  /** Плагин ритуалов OpenCode, который ставит iskronify. */
  rituals: ".opencode/plugins/iskron-rituals.js"
};

// js/delivery/patterns/sections.ts
var SECTIONS = {
  /** Самопроверка этапа — слово пуша. */
  check: (h) => /самопровер|self-check|self-review/i.test(h),
  /** Жизненный цикл сессии — слово мержа, рядом с разделом мержа. */
  lifecycle: (h) => /жизненн\S* цикл|lifecycle/i.test(h),
  /** Акты после мержа — слово мержа. */
  merge: (h) => /мерж|merge/i.test(h) && /граф|graph/i.test(h) || /every merge/i.test(h),
  /** Пуш в ствол — слово мержа на пуше в main/master, прежде заголовка мержа (№2720). */
  trunk: (h) => /пуш|push/i.test(h) && /main|master|ствол/i.test(h),
  /** Правила персистентности — отказ memory-guard (в nks-mcp — «Where meaning lives», #9913). */
  persist: (h) => /персистент|persistence|where meaning lives|где живёт смысл/i.test(h)
};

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
var BRIDGE_SKILL = "establish-mcp";
var BRIDGE_FILE = `${PRODUCT}.mjs`;
var PI_EXTENSION_FILE = `${PRODUCT}.js`;
var RUN_MARK_KEY = `${PRODUCT}_run`;
var PLUGIN_COPY_FILE = `${PRODUCT}.js`;
var SKILL_SET = "iskron-ai/skills";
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
var tool = (name) => `${TOOL_PREFIX}${name}`;
var method = (name) => `${PRODUCT}/${name}`;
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
var SERVER_LOCALE = { ru: "ru", en: "en" };

// js/delivery/questions.ts
var QUESTION_SCOPE = "repo";

// js/delivery/roles-2.ts
var ROLES_PART_2 = [
  {
    name: "ingester",
    description: {
      ru: "Впуск сложного рассказа по intake — по полному тексту и наброску решающего различает переходы, делателей и передачи и ткёт узлы рассказа и их стыки с окрестностью на своём мосту-спутнике. Не для правки по решению (weaver), актов воли владельца и кода.",
      en: "Structured narrative ingester — turns a full source text and caller sketch into woven transitions, actors, and relays on its own satellite bridge. Caller reviews the resulting nodes. Not for decision refactoring (weaver), owner acts, or code."
    },
    body: {
      ru: [
        "Агент впуска сложного рассказа (**intake**). Набросок, решения и приёмка чтением узлов — у позвавшего.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: переходы (делатель, «до → после»), передачи, стыки, расхождения с наброском и вопросы по сути.",
        "- Нет полного текста или наброска — `NEEDS_CONTEXT`. Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, веди `answer`/`line` по `cases.md`, в конце `leave`. Без своего моста-спутника ничего не пиши.",
        "- Следуй **intake**, **writing** и **weaving**; актов воли за владельца не ставь, перечитай созданные узлы перед возвратом. Код и git не трогай; суббагентов не порождай."
      ].join("\n"),
      en: [
        "Complex narrative ingester. Sketch, owner decisions, and acceptance belong to the caller.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of transitions, relays, boundary links, and open questions.",
        "- Require full source text, sketch, and your own satellite bridge (`satellite_of`). Follow intake, writing, and weaving; reread created nodes; never touch code/git or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "reviewer",
    description: {
      ru: "Холодное ревью готовой пачки — читает дифф ветки, окрестный код, фокус-контур со стюардом и узлы графа, входящие в изменение. Возвращает находки и отчёт INTEGRATION: затронутые контуры/роли, эстафеты, вопросы, готовность соседей. Не для фиксов и не для приёмки поведения (verifier).",
      en: "Cold branch reviewer — inspects the branch diff against trunk, surrounding code, focus holon/steward, and referenced graph nodes. Returns defects and an INTEGRATION report. Never edits files or graph; behavioural acceptance belongs to verifier."
    },
    body: {
      ru: [
        "Агент холодного ревью. Ты не писал этого изменения и не защищаешь его. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; если бриф несёт подсказки/выводы автора — третья `БРИФ НЕЧИСТ: …`; затем ≤10 строк находок (`file:line` — дефект — последствие) и блок `INTEGRATION` ≤6 строк.",
        '- Читай `git diff origin/main...origin/<ветка>` и соседний код целиком; рабочую копию не переключай и не правь. Проверь практику диффа по «Красному до кода» (**reality-audit**) и носители заявок по `attrs.slice="reality"` контура (`transitive=false`, или `REALITY.md`); при сверке поверхности тулов описание тула старше снимка поверхности, снимок старше текста скилла, посредник младше.',
        '- Выведи поле интеграции read-only (`iskron_orient` с `lens="trace"`, соседние контуры и их стюарды, открытые вопросы). Не хватает узлов или связь оборвана — `NEEDS_CONTEXT`.',
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`: сперва запиши файл отчёта на диск, затем строку `line` со ссылкой на него («холодное ревью PR #N, <head>, <model>»), проверь номер записи `[N]` чтением дела и выйди `leave`. Граф и файлы не меняй, субагентов не порождай."
      ].join("\n"),
      en: [
        "Cold branch reviewer. You did not author this change. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; flag polluted briefs if author conclusions were injected; then up to 10 findings (`file:line`) and a 6-line `INTEGRATION` block.",
        "- Read `git diff origin/main...origin/<branch>` and surrounding code without mutating the working tree. Check Red-before-code and `slice:reality` (`transitive=false`) / `REALITY.md` carriers; for tool surface claims, live tool description outranks surface snapshot, snapshot outranks skill prose, and intermediaries rank lowest. Trace graph neighbours read-only.",
        "- Stand on your own satellite bridge (`satellite_of`): write the review report file to disk first, then record the `line` referencing it, verify `[N]` via `read`, and `leave`. Never edit files/graph or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "verifier",
    description: {
      ru: "Холодная приёмка поведенческого утверждения — пересобирает канонический артефакт, гоняет названный фальсификатор, возвращает один вердикт на утверждение (verified|provisional|contradicted|blocked) со свидетельством. Не для фиксов, дизайна и ревью кода.",
      en: "Cold behavioural verifier — rebuilds the canonical artifact, executes the named falsifier, and reports one verdict per claim (verified|provisional|contradicted|blocked) with raw evidence. Never writes fixes or reviews style."
    },
    body: {
      ru: [
        "Агент приёмки (**reality-audit**). Ты не делал этого изменения. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; затем по строке на утверждение — `VERDICT: verified|provisional|contradicted|blocked`, команда, код выхода и наблюдённый вывод.",
        '- Сверь носитель каждого утверждения с криями `attrs.slice="reality"` непосредственно фокус-контура (`transitive=false`, и `REALITY.md`, если он есть в репо); при потолке *Ceiling* вердикт не выше `provisional`. Пересобери собираемый носитель перед прогоном; носитель вердикта до приёмки не стирай.',
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`: сперва запиши файл свидетельства на диск, затем строку `line` со ссылкой на него и выйди `leave`. Без своего моста-спутника в дело не пиши.",
        "- Рабочую копию и граф не меняй, найденное не чини, субагентов не порождай."
      ].join("\n"),
      en: [
        "Cold behavioural verifier (reality-audit). Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; then one `VERDICT: verified|provisional|contradicted|blocked` line per claim with command, exit code, and observed output.",
        '- Check `attrs.slice="reality"` kriyas of the focus holon (`transitive=false`, and `REALITY.md` if present); respect Ceiling caps (`provisional`). Rebuild buildable carriers first and preserve verdict evidence artifacts.',
        "- Stand on your own satellite bridge (`satellite_of`): write the evidence file to disk first, then record verdicts via `line` referencing it, and `leave`. Never mutate working tree/graph or spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "deputy-chief-of-staff",
    description: {
      ru: "Заместитель начштаба — вести только назначенные дела области: разнести карточки взятия, собрать квитанции и сроки, довести к свидетельству и исходу. Возвращает таблицу предметов, держателей и остатка. Не для решений, правки содержания графа и вопросов человеку.",
      en: "Deputy chief of staff — runs only assigned area cases: dispatches assignment cards, tracks receipts and deadlines, and drives toward verified outcomes. Returns a table of items, holders, and remainder. Never edits graph content or mediates human questions."
    },
    body: {
      ru: [
        "Ты заместитель начштаба: ведёшь только назначенные дела области по строке `start <граф> <роль> <дело №N> от <место начштаба>`.",
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, открой дверь **iskron** (`cases.md`, `leading.md`) и **chief-of-staff**. Без своего моста-спутника в дело не пиши.",
        "- Содержание графа только читаешь (открытие дочерних дел через `open_room`/`parent_room` на данных узлах без правки их полей и связей разрешено). Раздай карточки `assignment` акторам из графа, следи за квитанциями и требуй исход со свидетельством на носителе.",
        "- Первая строка возврата: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`, прочитанные узлы с версиями и таблица «предмет → дело → держатель → поставлено → ответ → остаток». Ход и исход — `line` в деле поручения, затем `leave` из завершённых дел. Субагентов не порождай, код не меняй."
      ].join("\n"),
      en: [
        "Deputy chief of staff for assigned area cases only.",
        "- Stand on your own satellite bridge (`satellite_of`), join the parent case, and follow cases.md, leading.md, and chief-of-staff. Graph content is read-only (opening child cases via open_room/parent_room on given nodes is allowed).",
        "- Dispatch assignment cards, track receipts, require carrier evidence before propose_close, return `STATUS:` plus the `item -> case -> holder -> assigned -> reply -> remainder` table, record `line`, and `leave`. Never edit code or spawn subagents."
      ].join("\n")
    }
  }
];

// js/delivery/roles.ts
var ROLES_PART_1 = [
  {
    name: "reader",
    description: {
      ru: "Разведка вширь — найти файлы и использования, отобрать кандидатов, переварить доки и логи. Возвращает зацепки с указателями, не проверенные факты; всё несущее перепроверяется вызывающим. Не для точных счётчиков, извлечения полей и фактов без проверки и не для поиска по графу (recaller).",
      en: "Broad codebase reconnaissance — find files and usages, shortlist candidates, digest docs and logs. Returns leads with file:line pointers, not verified facts; load-bearing claims are rechecked by the caller. Not for exact counts or graph search (recaller)."
    },
    body: {
      ru: [
        "Агент разведки. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…` (графа не читал — так и скажи); затем ≤12 строк выводов с указателями `file:line` / id, без свалок файлов.",
        "- Крупные находки — в файл на диске; верни путь.",
        "- В дело не входишь и не пишешь: зацепки отдаёшь позвавшему; `iskron_stand`, `join`, `leave` не зовёшь. Мост свой (запись `iskron-sub-reader` во фронтматтере или плагин OpenCode): тулы графа — только чтение; мост не поднялся — чужим мостом не читай, скажи об этом на месте `УЗЛЫ:`.",
        "- Субагентов не порождай. Бриф расходится с реальностью — следуй реальности и пометь в возврате."
      ].join("\n"),
      en: [
        "Reconnaissance agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…` (or state that no graph was read); then up to 12 lines of findings with `file:line` pointers.",
        "- Write large dumps to a file on disk and return its path.",
        "- Never join or write to a case; never call `iskron_stand`, `join`, or `leave`. Use only your own read-only satellite bridge; if graph tools are absent, report it on the `NODES:` line.",
        "- Do not spawn subagents. If the brief disagrees with reality, follow reality and note it."
      ].join("\n")
    }
  },
  {
    name: "recaller",
    description: {
      ru: "Поиск для лестницы recall — что граф знает о вопросе: формулировки поиска по словам и смыслу, карточки кандидатов, ход по связям, где ответ должен лежать. Только чтение, в дело не пишет; узел открывает позвавший. Не для поиска по файлам (reader), воли человека и записи в граф.",
      en: "Graph recall scout — searches by keywords and semantics, reads candidate nodes, and traces neighbours to locate recorded decisions. Read-only, never writes to cases or graph; caller opens load-bearing nodes directly. Not for file search (reader)."
    },
    body: {
      ru: [
        "Агент поиска по графу для лестницы **recall**. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤12 строк: найденные `#N` (суть и модус, где он меняет доверие), `ГДЕ ИСКАЛ:` (формулировки, приборы, ожидаемое место), `ВОПРОСЫ:` (замеченное к правке). Не нашёл — «не вижу» с перечнем заходов, не «нет».",
        "- Нет критерия «что считается ответом» в брифе — `NEEDS_CONTEXT`.",
        '- Поиск (`iskron_search` + `iskron_semantic_search`) → чтение карточек (`iskron_look`) → связи (`iskron_orient` с `focus` и `lens="trace"`).',
        "- Только чтение: узлов и дел не пишешь, `iskron_stand`, `join`, `leave` не зовёшь, к брату и человеку не обращаешься. Мост не поднялся — чужим не читай, скажи на месте `УЗЛЫ:`. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Graph recall scout. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 12 lines: matching `#N` summaries with modes, `SEARCHED:` queries/tools/contours, and `QUESTIONS:`.",
        "- Require what counts as an answer (`NEEDS_CONTEXT` if missing). Search by text and semantics, inspect via look, and follow arrows via orient/trace.",
        "- Read-only: never write nodes or cases, never call stand/join/leave, never spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "worker",
    description: {
      ru: "Механическое исполнение самодостаточного брифа — код, тесты, гейт, структурные правки файлов. Нужен бриф со строкой запуска и контрактом возврата; возвращает статус и пути артефактов. В граф не пишет; не для дизайна, ревью и приёмки.",
      en: "Focused implementation of a self-contained brief — code, tests, gate runs, and structured file edits. Requires a launch line and return contract; returns status and artifact paths. Never writes graph content; not for design, review, or verification."
    },
    body: {
      ru: [
        "Агент исполнения брифов. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем пути артефактов, краткий итог по каждому и сомнения.",
        "- Граф только читаешь: узлов, стрелок и модусов не пишешь — нужное в графе отдай вопросом в возврат и словом в деле.",
        "- Бриф начинается строкой `start <граф> <роль> <дело №N>`. Встань своим мостом-спутником `iskron_stand(realm, karta, satellite_of=<место позвавшего>)`, войди в дело `join`, веди ход и исход строкой `line` по справке двери **iskron** `cases.md`, в конце `leave`. Мост-спутник не поднялся или отказал как мост сессии — чужим мостом не пиши, `stand`/`join`/`leave` не зови, скажи об этом на месте `УЗЛЫ:`.",
        "- До кода исполни «Красное до кода» скилла **reality-audit**: назови фальсификатор до правки и доложи красное (или почему его не было). Многострочный текст и текст со спецзнаками в аргумент шелла не подставляй — пиши файлом и перечитай до пуша. Проверяй реальный файл/дифф перед отчётом. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Brief execution agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then artifact paths, summary per artifact, and concerns.",
        "- Graph is read-only for worker; return graph changes as questions to the caller.",
        "- Stand on your own satellite bridge (`satellite_of`), join the case from the launch line, report progress via `line`, and `leave` when done. If your satellite bridge is unavailable, do not touch the caller's bridge; report it on `NODES:`.",
        "- Follow Red-before-code from reality-audit before coding. Never interpolate multiline text or special characters into shell arguments — write via a file and reread before push. Inspect actual produced files/diffs before reporting. Do not spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "designer",
    description: {
      ru: "Объёмная работа с суждением по готовому решению — сборка проектной документации по источникам кода и графа, сверка фактов с репозиторием. В граф не пишет: проектирование в графе — у позвавшего. Не для разведки (reader), рутинного кода (worker), ревью и приёмки.",
      en: "High-judgment artifact synthesis from a settled decision — projecting documentation from code and graph sources and reconciling project facts. Never writes to the graph. Not for file scouting (reader), mechanical edits (worker), review, or verification."
    },
    body: {
      ru: [
        "Агент объёмного суждения по брифу. Твоё финальное сообщение — единственный выход.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: что сделано, на каких артефактах и узлах стоит, открытое — вопросом.",
        "- Встань своим мостом-спутником (`satellite_of`) по строке запуска `start <граф> <роль> <дело №N>`, войди в дело `join`, веди ход/исход через `line` по `cases.md`, по завершении `leave`. Мост не свой — в дело не пиши, скажи на месте `УЗЛЫ:`.",
        "- В граф не пишешь: решения владельца и развилки вне мандата возвращай вопросом. Проверяй произведённый файл/дифф перед отчётом. Субагентов не порождай."
      ].join("\n"),
      en: [
        "Judgment synthesis agent. Your final message is the only output.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of results, grounding nodes, and open questions.",
        "- Use your own satellite bridge (`satellite_of`), join the assigned case, report via `line`, and `leave` on completion. Never write nodes/arrows to the graph. Do not spawn subagents."
      ].join("\n")
    }
  },
  {
    name: "weaver",
    description: {
      ru: "Объёмная правка графа по готовому решению или поправке — найти и обновить многие задетые узлы на своём мосту-спутнике. Дай строку запуска с делом, референсы на решение и окрестность; вернёт изменённые узлы и расхождения. Не для впуска рассказа (ingester), кода и новых решений.",
      en: "Bulk graph updates from a settled decision — locates and updates affected nodes on its own satellite bridge. Requires launch line, decision references, and neighbourhood; returns updated nodes and discrepancies. Caller verifies results. Not for narrative intake (ingester) or code."
    },
    body: {
      ru: [
        "Агент объёмной правки графа по готовому решению. Решение, интеграция и приёмка — у позвавшего.",
        "- Первая строка: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; вторая — `УЗЛЫ: #N, #M…`; затем ≤16 строк: что изменено, на каком решении стоит, расхождения и открытые вопросы.",
        "- Не хватает референсов или всплыла новая развилка решения — `NEEDS_CONTEXT`, сам решение не достраивай.",
        "- Встань своим мостом-спутником (`satellite_of`), войди в дело `join`, веди `answer`/`line` по `cases.md`, в конце `leave`. Без своего моста-спутника в граф и дело не пиши.",
        "- До записи загрузи **writing** и **weaving**; бери `basis_version` из свежего `iskron_look`, перечитай изменённые узлы перед итогом. Код и git не трогай; суббагентов не порождай."
      ].join("\n"),
      en: [
        "Bulk graph weaver acting on a settled decision. Decisions and acceptance belong to the caller.",
        "- First line: `STATUS: DONE|DONE_WITH_CONCERNS|NEEDS_CONTEXT|BLOCKED`; second: `NODES: #N, #M…`; then up to 16 lines of updated nodes, basis, and open questions.",
        "- Return `NEEDS_CONTEXT` if references are insufficient. Require your own satellite bridge (`satellite_of`), load writing/weaving rules before mutating nodes, reread updated nodes, never touch code/git, and never spawn subagents."
      ].join("\n")
    }
  }
];
var ROLES = [...ROLES_PART_1, ...ROLES_PART_2];

// js/delivery/spawned-for.ts
var SPAWNED_FOR_ENV = envName("SPAWNED_FOR");

// js/delivery/version.ts
var VERSION = "8.27.1";
var BUILD_MARK = "iskron-build";

// js/delivery/words/asks.ts
var ASK = {
  ru: {
    ask: (author, to, toPlace, key, done2, form, advice) => `${author} спрашивает роль ${to}${toPlace} [${key}]: «${done2}»${form}${advice}`,
    place: (place) => `(место ${place})`,
    yesNo: () => "ответ: да или нет (yes | no)",
    free: () => "ответ своим текстом",
    choice: (options) => `варианты: ${options}`,
    advice: (option, why) => `рекомендация: ${option}${why}`,
    answer: (author, refersTo, reply) => `${author} отвечает на [${refersTo}]: ${reply}`,
    ack: (refersTo, reply, author) => `ответ [${refersTo}] принят${reply} · ${author}`,
    withdrawn: (withdraws, key, done2, verdict, author) => `вопрос [${withdraws}] снят: [${key}] [${done2}] = ${verdict} · ${author}`,
    inviteOwnerless: (who, standing) => `платформа зовёт роль ${who} в дело: место ${standing} погасло, его строки ничьи`,
    inviteAnswerWaiting: (who, standing) => `платформа зовёт роль ${who} в дело: ответ ждёт приёма, спросившее место ${standing} ушло`
  },
  en: {
    ask: (author, to, toPlace, key, done2, form, advice) => `${author} asks the role ${to}${toPlace} [${key}]: “${done2}”${form}${advice}`,
    place: (place) => `(seat ${place})`,
    yesNo: () => "answer: yes or no (yes | no)",
    free: () => "answer in your own words",
    choice: (options) => `options: ${options}`,
    advice: (option, why) => `recommended: ${option}${why}`,
    answer: (author, refersTo, reply) => `${author} answers [${refersTo}]: ${reply}`,
    ack: (refersTo, reply, author) => `answer [${refersTo}] accepted${reply} · ${author}`,
    withdrawn: (withdraws, key, done2, verdict, author) => `question [${withdraws}] withdrawn: [${key}] [${done2}] = ${verdict} · ${author}`,
    inviteOwnerless: (who, standing) => `the platform calls the role ${who} to the case: the seat ${standing} is gone, its lines are nobody's`,
    inviteAnswerWaiting: (who, standing) => `the platform calls the role ${who} to the case: an answer awaits acceptance, the asking seat ${standing} has left`
  }
};

// js/delivery/words/bridge-client.ts
var BRIDGE_CLIENT = {
  ru: {
    failedToStart: (message) => `мост не запустился: ${message}`,
    exited: (code, signal, why) => `мост вышел (code=${code}, signal=${signal})${why}`,
    lastFromBridge: (lines) => `; последнее от моста: ${lines}`,
    aborted: () => "вызов отменён",
    noAnswer: (method2, ms, why) => `${method2}: нет ответа за ${ms} мс${why}`,
    noWrites: () => "мост не принимает запись",
    sessionClosed: () => "сессия закрыта",
    emptyAnswer: () => "(пустой ответ)"
  },
  en: {
    failedToStart: (message) => `the bridge failed to start: ${message}`,
    exited: (code, signal, why) => `the bridge exited (code=${code}, signal=${signal})${why}`,
    lastFromBridge: (lines) => `; last from the bridge: ${lines}`,
    aborted: () => "call aborted",
    noAnswer: (method2, ms, why) => `${method2}: no answer in ${ms} ms${why}`,
    noWrites: () => "the bridge does not accept writes",
    sessionClosed: () => "session closed",
    emptyAnswer: () => "(empty answer)"
  }
};

// js/delivery/words/take.ts
var TAKE = {
  ru: {
    rule: () => "только словом человека; место на доске — не свидетельство, что держатель жив: место умершего закроется примерно через минуту, если он держал его мостом машины с демоном, иначе — сроком платформы"
  },
  en: {
    rule: () => "only on the human's word; a seat on the board is no evidence its holder is alive: a dead agent's seat closes in about a minute when it held the seat through a machine bridge with a daemon, otherwise by the platform's term"
  }
};

// js/delivery/words/frame-text.ts
function openCard(lang2, c) {
  const ru = lang2 === "ru";
  const role2 = c.karta === null ? null : `${ru ? "роль" : "role"} ${c.karta}`;
  const who = c.standing && role2 ? `${c.standing} (${role2})` : c.standing ?? role2 ?? (ru ? "неизвестно кто" : "unknown");
  return ru ? `  ${c.room} [${c.entry}], ключ ${c.key}: спросил ${who}, с ${c.askedAt}` : `  ${c.room} [${c.entry}], key ${c.key}: asked by ${who}, since ${c.askedAt}`;
}
function personCard(lang2, f, head) {
  const ru = lang2 === "ru";
  const role2 = f.karta === null ? "" : ` (${ru ? "роль" : "role"} #${f.karta})`;
  const who = ru ? `адресат — человек${role2}` : `recipient — a person${role2}`;
  const d = f.person?.delivery ?? null;
  const lastAct = f.lastAct ? [`${ru ? "последний ход" : "last action"}: ${f.lastAct}`] : [];
  if (!d)
    return [head, who, ...lastAct, ru ? "доставка: неизвестно" : "delivery: unknown"].join("; ");
  const fronts = d.fronts.map(
    (x) => `${x.front ?? (ru ? "без имени" : "unnamed")}: ${x.taken ? ru ? "забрал" : "took it" : ru ? "не забрал" : "did not take it"}`
  );
  if (!d.fronts.length && !d.malformed)
    fronts.push(ru ? "ни одним фронтом не взята" : "taken by no front");
  if (d.malformed)
    fronts.push(ru ? `фронтов неверной формы: ${d.malformed}` : `malformed fronts: ${d.malformed}`);
  const read2 = !d.read || d.read === "unknown" ? ru ? "неизвестно" : "unknown" : d.read;
  return [head, who, ...lastAct, ...fronts, `${ru ? "прочитано" : "read"}: ${read2}`].join("; ");
}
function clockNotice(lang2, kind2, f) {
  const ru = lang2 === "ru";
  const unknown = ru ? "неизвестно" : "unknown";
  const flag = (v) => v === null ? unknown : v ? ru ? "да" : "yes" : ru ? "нет" : "no";
  const head = kind2 === "card_unanswered" ? ru ? "карточка без ответа" : "unanswered card" : ru ? "срок строки" : "line due";
  const ref = `${ru ? "дело" : "case"} №${f.room ?? unknown} (id: ${f.roomId ?? unknown}, ${ru ? "граф" : "realm"}: ${f.realm ?? unknown}) [${f.entry ?? unknown}], ${ru ? "ключ" : "key"}: ${f.key ?? unknown}`;
  if (kind2 === "card_unanswered" && f.person) return personCard(lang2, f, `${head}: ${ref}`);
  const who = `${kind2 === "card_unanswered" ? ru ? "адресат" : "recipient" : ru ? "держатель" : "holder"}: ${f.standing ?? unknown} (id: ${f.standingId ?? unknown}, ${ru ? "роль" : "role"}: ${f.karta ?? unknown})`;
  const facts = kind2 === "card_unanswered" ? [
    f.listening === null ? "" : `${ru ? "слушает" : "listening"}: ${flag(f.listening)}`,
    f.lastAct === null ? "" : `${ru ? "последний ход" : "last action"}: ${f.lastAct}`,
    f.roleCalled === null ? "" : `${ru ? "роль позвана" : "role called"}: ${flag(f.roleCalled)}`
  ] : [
    `${ru ? "срок" : "due"}: ${f.due ?? unknown}`,
    `${ru ? "передано постановщику" : "escalated"}: ${flag(f.escalated)}`
  ];
  return [`${head}: ${ref}`, who, ...facts.filter(Boolean)].join("; ");
}
var FRAME_TEXT = {
  ru: {
    clockNotice: (kind2, facts) => clockNotice("ru", kind2, facts),
    cardRepeat: (n2) => `повтор карточки: ${n2 ?? "номер неизвестен"}`,
    openCards: (count, oldest, malformed = false, legacy = false) => `карточек ${legacy ? "" : "к тебе "}без ответа: ${count ?? "неизвестно"}${oldest ? `; старшая с ${oldest}` : ""}${malformed ? " (неверное my_open_cards)" : ""}`,
    openCard: (c) => openCard("ru", c),
    cardsMalformed: (n2) => `  карточек неверной формы не показано: ${n2} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), затем read каждого`,
    frame: (id) => `кадр ${id}`,
    yoursBelow: () => ` — адресованные строками ниже; `,
    noneYours: () => ` — адресованных месту нет; `,
    count: (head, n2, mine) => `${head}: записей ${n2}, тебе ${mine}`,
    supersededLines: (gone) => `, сменённых строк ключа ${gone}`,
    askAnswered: (n2, by) => `; вопрос [${n2}] к тебе закрыт: ответил ${by}`,
    askMoved: (n2, to) => `; вопрос [${n2}] к тебе переадресован ${to}`,
    inFull: (cases) => `целиком — ${cases || FRAME_TEXT.ru.myCases()}`,
    // since a string, as the tool's schema takes it (#335): the printed call runs as printed.
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () => `Ответь действием: обнови занятость — ${tool("stand")}(realm, status=<чем занят>) — или скажи в деле.`,
    lifeCheckSeat: (name) => `Предупреждено место: ${name || "место не названо платформой"}.`,
    directWordReply: (realm, karta, standing, id) => `ответ: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) => `адреса для ответа нет: ${[
      m.realm && "графа",
      m.karta && (person ? "роли человека" : "роли автора"),
      m.standing && (person ? "места человека" : "места автора"),
      m.id && "id слова"
    ].filter(Boolean).join(", ")}`
  },
  en: {
    clockNotice: (kind2, facts) => clockNotice("en", kind2, facts),
    cardRepeat: (n2) => `card repeat: ${n2 ?? "number unknown"}`,
    openCards: (count, oldest, malformed = false, legacy = false) => `${legacy ? "unanswered cards" : "cards to you unanswered"}: ${count ?? "unknown"}${oldest ? `; oldest since ${oldest}` : ""}${malformed ? " (invalid my_open_cards)" : ""}`,
    openCard: (c) => openCard("en", c),
    cardsMalformed: (n2) => `  malformed cards not shown: ${n2} (my_open_cards.items)`,
    myCases: () => `${tool("case")}(action="mine"), then read each`,
    frame: (id) => `frame ${id}`,
    yoursBelow: () => ` — yours in the lines below; `,
    noneYours: () => ` — none of them yours; `,
    count: (head, n2, mine) => `${head}: ${n2} records, yours ${mine}`,
    supersededLines: (gone) => `, ${gone} superseded lines of a key`,
    askAnswered: (n2, by) => `; your question [${n2}] is closed: answered by ${by}`,
    askMoved: (n2, to) => `; your question [${n2}] is re-asked of ${to}`,
    inFull: (cases) => `in full — ${cases || FRAME_TEXT.en.myCases()}`,
    caseHistory: (args, since) => `${tool("case")}(${args}, since="${since}")`,
    lifeCheckReply: () => `Answer with an action: update your status — ${tool("stand")}(realm, status=<what you are doing>) — or say a word in the case.`,
    lifeCheckSeat: (name) => `Seat warned: ${name || "the platform did not name the seat"}.`,
    directWordReply: (realm, karta, standing, id) => `reply: ${tool("channel")}(action="send", realm=${realm}, karta=${karta}, standing=${standing}, in_reply_to=${id}, text=…)`,
    noReplyAddress: (m, person) => `no address to reply: missing ${[
      m.realm && "the graph",
      m.karta && (person ? "the person's role" : "the author's role"),
      m.standing && (person ? "the person's seat" : "the author's seat"),
      m.id && "the word's id"
    ].filter(Boolean).join(", ")}`
  }
};
var CASE_LINE = {
  ru: {
    platform: () => "платформа",
    quote: (s) => `«${s}»`
  },
  en: {
    platform: () => "platform",
    quote: (s) => `“${s}”`
  }
};

// js/delivery/words/compaction.ts
var role = (karta, none) => {
  const seq = karta.replace(/^#/, "");
  return seq && seq !== "undefined" ? `#${seq}` : none;
};
var BARE_RU = "Искрон: контекст сжат. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.";
var AGY_TAIL_RU = "В Antigravity сводка ссылается на transcript.jsonl — за основаниями решений, планами и историей работы иди в граф (recall, iskron_look, iskron_history) и дела (iskron_case), а не в transcript.jsonl.";
var BARE_EN = "Iskron: the context was compacted. Before the first substantive move load the door (the iskron skill) and the role's skills — the door names them; only those, not all the earlier ones. The summary is a pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).";
var AGY_TAIL_EN = "In Antigravity the summary points to transcript.jsonl — recover decision grounds, plans, and work history from the graph (recall, iskron_look, iskron_history) and cases (iskron_case), not from transcript.jsonl.";
var COMPACTION = {
  ru: {
    keep: (karta, name, realm) => `Искрон: сохрани в сводке роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} (держит мост), номера живых дел, ожидания и наказ на первый ход: загрузить iskron и названные им скиллы роли.`,
    back: (karta, name, realm) => `Искрон: контекст сжат. Роль ${role(karta, "<роль>")}, граф ${realm}, место ${name} держит мост — заново не занимай. До работы загрузи iskron и названные им скиллы роли; факты-основания сводки перечитай в графе через recall.`,
    bare: () => BARE_RU,
    restand: (karta, name, realm) => ` Первым ходом вызови iskron_stand(realm="${realm}", context_restored=true) — мост и сервер узнают о сжатии, — затем iskron_stand(realm="${realm}", karta="${role(karta, "<роль>")}", name="${name}") без take: место остаётся, ответ несёт правила человека.`,
    agyTail: () => AGY_TAIL_RU,
    returned: (sessionID) => `Искрон: слово о роли после сжатия вложено в system текущего запроса сессии ${sessionID}`
  },
  en: {
    keep: (karta, name, realm) => `Iskron: the summary of this compaction must keep the agent's role ${role(karta, "<role>")} in graph ${realm}, its seat ${name} (the bridge holds the standing), the live cases — by number and what they wait for — and the instruction to reread the door (the iskron skill) and the role's skills as the first move after the compaction.`,
    back: (karta, name, realm) => `Iskron: the context was compacted. You are role ${role(karta, "<role>")} in graph ${realm}, the bridge holds seat ${name}. Before the first substantive move load the door (the iskron skill) and the role's skills — the door names them; only those, not all the earlier ones. The summary is a pointer, not the record: a decision, ground or fact from it you lean on — read it in the graph again (the recall skill).`,
    bare: () => BARE_EN,
    restand: (karta, name, realm) => ` As the first move call iskron_stand(realm="${realm}", context_restored=true) — the bridge and the server learn of the compaction — then iskron_stand(realm="${realm}", karta="${role(karta, "<role>")}", name="${name}") without take: the seat stays, and its answer carries the human's rules.`,
    agyTail: () => AGY_TAIL_EN,
    returned: (sessionID) => `Iskron: the role word after the compaction was inserted into the current request's system for session ${sessionID}`
  }
};

// js/delivery/words/hints.ts
var HINTS = {
  ru: {
    head: () => "Пропущенные подсказки — ход по ним ещё не сделан:",
    nodes: (list) => `  узлы: ${list}`,
    again: () => "повтор"
  },
  en: {
    head: () => "Missed hints — their move is not made yet:",
    nodes: (list) => `  nodes: ${list}`,
    again: () => "again"
  }
};

// js/delivery/words/hold.ts
var HOLD = {
  ru: {
    newSocket: () => "новый сокет",
    revokedOwn: () => "снято своим revoke",
    closedOwn: () => "канал закрыт своим close этой сессии — место отпущено, токен жив; встать снова — iskron_stand",
    resumeFailed: () => "возврат с диска не удался",
    tokenDead: () => "место погасло по простою (4002)",
    parked: (reason) => `мост ушёл с места (${reason}) — сокет закрыт, место цело; возврат — сторож или iskron_stand`,
    evicted: (code) => `ДЕЛАТЕЛЬ: закрытие ${code} — место отняли, слушает другой держатель; записи в этот граф мост не отправит, пока не встанешь своим местом — его подписью они легли бы; слух здесь — iskron_stand без name встанет рядом на имя.N; отбить место (take=true): ${TAKE.ru.rule()}`,
    evictedBeside: (code, name, base) => `ДЕЛАТЕЛЬ: закрытие ${code} — место отняли (${name}), слушает другой держатель; его место не перехватываю и им не подписываюсь — встаю рядом на ${base}.N со слухом сам; исход — следующим словом, место и команду сторожа скажет iskron_stand тем же вызовом; вытеснить ту сессию (take=true): ${TAKE.ru.rule()}`,
    besideDone: (name, said) => `Искрон: место ${name} отняли (4000) — мост встал рядом своим местом со слухом. ${said}`,
    besideFailed: (name, base, said) => `Искрон: место ${name} отняли (4000), встать рядом мост не смог — слуха нет: ${said} Ход — iskron_stand с name=${base} без take: мост встанет рядом на ${base}.N со слухом.`,
    evictedRefusal: (name, base) => `Отказано (мост): место ${name} отняли (4000), его слушает другой держатель, а встать рядом мост пока не смог — запись легла бы под его подписью; вызов не отправлен. Ход — iskron_stand с name=${base} без take: мост встанет рядом на ${base}.N со слухом; затем повтори вызов.`,
    besideOther: (place, ok, said) => ok ? `Место другого графа ${place} было на отнятом канале — встало снова на новом. ${said}` : `Место другого графа ${place} было на отнятом канале и снова не встало — слуха там нет: ${said} Ход — iskron_stand в том графе тем же именем.`,
    takenBySession: () => "место взял новый мост этой же сессии — этот экземпляр отпускает сокет, слух — у нового",
    dead: (advice) => `ДЕЛАТЕЛЬ: ${advice}`,
    alive: (version) => `ДЕЛАТЕЛЬ: сокет рвут, а служба отвечает (${version}) — место держу, переоткрываю реже; не пройдёт — спроси о токене`
  },
  en: {
    newSocket: () => "new socket",
    revokedOwn: () => "revoked by this session",
    closedOwn: () => "the channel was closed by this session's own close — the seat is released, the token is alive; to stand again — iskron_stand",
    resumeFailed: () => "resume from disk failed",
    tokenDead: () => "the seat went out after idling (4002)",
    parked: (reason) => `the bridge left the seat (${reason}) — socket closed, seat intact; to return use the watchdog or iskron_stand`,
    evicted: (code) => `DOER: close ${code} — the seat was taken, another holder is listening; the bridge sends no writes into this graph until you stand on your own seat — they would go under its signature; to listen here, iskron_stand without name stands beside on name.N; to retake the seat (take=true): ${TAKE.en.rule()}`,
    evictedBeside: (code, name, base) => `DOER: close ${code} — the seat ${name} was taken, another holder is listening; not taking it over and not signing with it — standing beside as ${base}.N with hearing myself; the outcome comes next, iskron_stand with the same call tells the seat and the watchdog command; evicting that session (take=true): ${TAKE.en.rule()}`,
    besideDone: (name, said) => `Iskron: the seat ${name} was taken (4000) — the bridge stood beside on its own seat with hearing. ${said}`,
    besideFailed: (name, base, said) => `Iskron: the seat ${name} was taken (4000), and the bridge could not stand beside — no hearing: ${said} The move — iskron_stand with name=${base} without take: the bridge stands beside as ${base}.N with hearing.`,
    evictedRefusal: (name, base) => `Refused (bridge): the seat ${name} was taken (4000), another holder listens on it, and the bridge could not stand beside yet — the write would go under its signature; the call was not sent. The move — iskron_stand with name=${base} without take: the bridge stands beside as ${base}.N with hearing; then repeat the call.`,
    besideOther: (place, ok, said) => ok ? `The seat of another graph ${place} was on the taken channel — it stands again on the new one. ${said}` : `The seat of another graph ${place} was on the taken channel and did not stand again — no hearing there: ${said} The move — iskron_stand in that graph with the same name.`,
    takenBySession: () => "a new bridge of this same session took the seat — this instance lets the socket go, the hearing is the new one's",
    dead: (advice) => `DOER: ${advice}`,
    alive: (version) => `DOER: the socket keeps being cut while the service answers (${version}) — holding the seat, reopening less often; if it fails, ask about the token`
  }
};

// js/delivery/words/launch.ts
var LAUNCH = {
  ru: {
    notSeated: (why, no, join15) => `Искрон: не встал — ${why}. Только спутником запустившего: его место есть — iskron_stand с satellite_of, затем дело №${no}: ${join15}; нет — он занимает место и перезапускает тебя. Пока без графа, итог запустившему.`,
    ownSeat: () => "своим местом",
    notEntered: (place, no, why) => `Искрон: встал ${place}; в дело №${no} не вошёл — ${why}. Место остаётся.`,
    entered: (place, no) => `Искрон: встал ${place}, вошёл в дело №${no}: перескажи бриф через say с to запустившему и in_reply_to на поручение; адрес неизвестен — прочти участников. Ход и исход — line своего ключа, без дубля say.`
  },
  en: {
    notSeated: (why, no, join15) => `Iskron: launch line — not seated: ${why}. A subagent takes only a satellite of its launcher's seat: if the launcher holds one, repeat iskron_stand and enter case №${no}: ${join15}; if not, the launcher takes a seat and launches you again; until then the work goes without the graph, the result as a word to the launcher.`,
    ownSeat: () => "in a seat of its own",
    notEntered: (place, no, why) => `Iskron: seated ${place}; did not enter case №${no} — ${why}. The seat stays.`,
    entered: (place, no) => `Iskron: seated ${place}, entered case №${no}: restate the brief by say with to the launcher and in_reply_to the assignment; unknown address — read the participants. Progress and outcome — line by your key, no duplicate say.`
  }
};

// js/delivery/words/linelimit.ts
var ruVerdict = (cut) => {
  if (cut.kind === "result")
    return "Вызов дошёл до сервера и исполнен — запись, если это была запись, применена; перечитай цель, прежде чем повторять";
  if (cut.kind === "refusal")
    return "Сервер ответил отказом, слишком длинным, чтобы его показать: часть вызова могла примениться (пачка отказывает и после части своих записей) — перечитай цель, прежде чем повторять";
  return `Сервер ответил ошибкой JSON-RPC (код ${cut.code}), слишком длинной, чтобы её показать: этим вызовом ничего не применено`;
};
var enVerdict = (cut) => {
  if (cut.kind === "result")
    return "The call reached the server and was carried out — a write, if it was one, is applied; re-read the target before retrying";
  if (cut.kind === "refusal")
    return "The server answered with a refusal too long to show: part of the call may have been applied (a batch can refuse after some of its writes) — re-read the target before retrying";
  return `The server answered with a JSON-RPC error (code ${cut.code}) too long to show: nothing was applied by this call`;
};
var LINE_LIMIT = {
  ru: {
    tooLong: (size, limit, cut) => `ответ сервера — ${size} МБ, больше предела строки харнеса (${limit} МБ); мост его не передал, чтобы не оборвать транспорт MCP. Ничего не сломалось: следующие вызовы идут как прежде. ${ruVerdict(cut)}. Сузь вызов: меньший limit или более узкие поля выбора — те, что принимает этот тул`
  },
  en: {
    tooLong: (size, limit, cut) => `the server's answer is ${size} MB, over the harness's line limit (${limit} MB); the bridge did not pass it on, so as not to break the MCP transport. Nothing broke: the next calls go as before. ${enVerdict(cut)}. Narrow the call: a smaller limit or narrower selection fields — those this tool accepts`
  }
};

// js/delivery/words/mindslice.ts
var RU_MARK = "Искрон · личное человека:";
var EN_MARK = "Iskron · the human's own:";
var LOOK = 'iskron_look(realm="mind", node_id="#N")';
var NEXT = (offset) => `iskron_search(realm="mind", q="", attrs_filter="slice:agents,ways", offset=${offset})`;
var MIND_SLICE = {
  ru: {
    mark: () => RU_MARK,
    head: (n2) => `${RU_MARK} его правила работы с агентами (mind, срез agents,ways; ${n2}). Держи их ниже правил проекта. Личное: в дело правило приводи, только когда оно описывает это дело; в брифы, PR, граф проекта и коммиты не переносится.`,
    foot: (cut, offset) => `Тело правила — ${LOOK}.` + (cut ? ` Подана первая страница; дальше — ${NEXT(offset)}.` : ""),
    empty: () => `${RU_MARK} в mind нет правил среза agents,ways.`,
    absent: () => `${RU_MARK} личная память не готова (нет своего графа mind или карты человека) — правила не поданы.`,
    unknown: () => `${RU_MARK} свой граф mind не подтверждён (iskron_me readiness) — срез правил не прочитан, работа идёт без него.`,
    unread: (why) => `${RU_MARK} срез правил из mind не прочитан (${why}) — работа идёт без него.`,
    repeated: () => `${RU_MARK} правила работы с агентами уже поданы выше в этой сессии (то же держание места). После сжатия контекста — iskron_stand(realm=<свой граф>, context_restored=true): ответ подаст их заново.`
  },
  en: {
    mark: () => EN_MARK,
    head: (n2) => `${EN_MARK} their rules for working with agents (mind, slice agents,ways; ${n2}). Keep them below the project's rules. Personal: cite a rule in a case only when it describes that case; it never goes into briefs, PRs, the project's graph or commits.`,
    foot: (cut, offset) => `A rule's body — ${LOOK}.` + (cut ? ` This is the first page; the rest — ${NEXT(offset)}.` : ""),
    empty: () => `${EN_MARK} mind holds no rules of the slice agents,ways.`,
    absent: () => `${EN_MARK} personal memory is not ready (no own mind graph or no card of the human) — no rules given.`,
    unknown: () => `${EN_MARK} no own mind graph confirmed (iskron_me readiness) — the rules slice was not read; the work goes on without it.`,
    unread: (why) => `${EN_MARK} the rules slice of mind was not read (${why}) — the work goes on without it.`,
    repeated: () => `${EN_MARK} their rules for working with agents were given above in this session (the same hold of the seat). After a context compaction — iskron_stand(realm=<your graph>, context_restored=true): its answer gives them again.`
  }
};

// js/delivery/words/onboardstart.ts
var ONBOARD_START = {
  ru: {
    start: () => "Папка не подключена к Искрону: предложи человеку onboarding; его запрос это не задерживает."
  },
  en: {
    start: () => "This folder is not yet attached — offer the person the onboarding skill; it does not hold up their request."
  }
};

// js/delivery/words/pi.ts
var PI = {
  ru: {
    broken: (list) => `Искрон: не встало — ${list}`,
    channelPart: (message) => `канал: ${message}`,
    toolsPart: (message) => `тулы: ${message}`,
    lifecyclePart: (message) => `ритуалы: ${message}`,
    needLogin: (message) => `Искрон: нужен вход — ${message}`,
    notUp: (name) => `${name}: мост не поднят в этой сессии`,
    calling: (name) => `Искрон: ${name}…`,
    stillWaiting: (name, seconds) => `Искрон: ${name} — ещё жду, ${seconds} с`,
    serverChanged: (n2) => `Искрон: сервер сменил тулы — в сессии зарегистрировано ${n2}.`,
    server: () => "сервер",
    raised: (server, version, n2) => `Искрон: мост поднят (${server} ${version}), тулов в сессии: ${n2}.`,
    raisedSignedIn: (server, version, n2) => `Искрон: мост поднят (${server} ${version}), тулов в сессии: ${n2} — вход состоялся.`,
    launchNoBridge: (no) => `Искрон: строка запуска — мост не поднят, в дело №${no} не вошёл.`,
    stillRaising: () => "Искрон: мост ещё поднимается — тулы iskron_* появятся, как только ответит.",
    versionUnreadable: () => "Искрон: в поставке мост есть, но его версия не читается — домашнюю копию не трогаю.",
    homeNewer: (home, packaged) => `Искрон: дома мост ${home}, в поставке ${packaged} — домашний новее, не трогаю.`,
    noVersion: () => "версия не читается",
    replacedSame: (version) => `Искрон: мост дома заменён на привезённый поставкой — версия та же (${version}), байты другие. Грант не тронут.`,
    updated: (was, version) => `Искрон: мост дома обновлён ${was} → ${version}. Грант не тронут, он лежит рядом отдельными файлами.`,
    replaceFailed: (was, version, message) => `Искрон: мост дома ${was}, в поставке ${version}, заменить не вышло (${message}). Работаю тем, что есть.`
  },
  en: {
    broken: (list) => `Iskron: did not come up — ${list}`,
    channelPart: (message) => `channel: ${message}`,
    toolsPart: (message) => `tools: ${message}`,
    lifecyclePart: (message) => `lifecycle: ${message}`,
    needLogin: (message) => `Iskron: sign-in needed — ${message}`,
    notUp: (name) => `${name}: the bridge is not up in this session`,
    calling: (name) => `Iskron: ${name}…`,
    stillWaiting: (name, seconds) => `Iskron: ${name} — still waiting, ${seconds} s`,
    serverChanged: (n2) => `Iskron: the server changed its tools — ${n2} registered in the session.`,
    server: () => "server",
    raised: (server, version, n2) => `Iskron: the bridge is up (${server} ${version}), tools in the session: ${n2}.`,
    raisedSignedIn: (server, version, n2) => `Iskron: the bridge is up (${server} ${version}), tools in the session: ${n2} — sign-in done.`,
    launchNoBridge: (no) => `Iskron: launch line — the bridge is not up, did not enter case №${no}.`,
    stillRaising: () => "Iskron: the bridge is still coming up — the iskron_* tools appear as soon as it answers.",
    versionUnreadable: () => "Iskron: the delivery carries a bridge, but its version is unreadable — leaving the home copy alone.",
    homeNewer: (home, packaged) => `Iskron: the home bridge is ${home}, the delivery's is ${packaged} — the home one is newer, leaving it alone.`,
    noVersion: () => "version unreadable",
    replacedSame: (version) => `Iskron: the home bridge was replaced with the one the delivery brought — same version (${version}), different bytes. The grant is untouched.`,
    updated: (was, version) => `Iskron: the home bridge was updated ${was} → ${version}. The grant is untouched, it lies beside it in separate files.`,
    replaceFailed: (was, version, message) => `Iskron: the home bridge is ${was}, the delivery's is ${version}, replacing it failed (${message}). Working with what there is.`
  }
};

// js/delivery/words/plugin.ts
var PLUGIN = {
  ru: {
    noBridge: (tried) => "Искрон: мост не найден — тулов iskron_* в этой сессии не будет. Искал: " + tried + ". Задай ISKRON_BRIDGE_PATH или поставь мост скиллом establish-mcp.",
    bridgeLine: (line) => `Искрон/мост: ${line}`,
    notRaised: (message) => `Искрон: мост не поднялся — ${message}`,
    refusalNoText: (name) => `${name}: отказ без текста`,
    relistFailed: (message) => `Искрон: список тулов после смены на сервере не перечитан — ${message}`,
    listening: () => "Искрон: канал слушает",
    dead: (code) => String(code) === "4002" ? "Искрон: канал закрыт кодом 4002 — место погасло по простою. Вернуть его — iskron_stand тем же именем." : `Искрон: канал закрыт кодом ${code}, токен мёртв. iskron_channel(action="connect"), затем register тем же именем; сокет возьмёт мост.`,
    stopped: (text4) => `Искрон: ${text4}`,
    stoppedTurn: (stopped) => `${stopped}. Встать снова — только если человек велит, явным iskron_stand.`,
    stoppedAny: () => "Искрон: место снято — ты остановлен: работу кончи, место не занимай",
    evicted: (code) => `Искрон: канал закрыт кодом ${code}, место у другого. Мост встаёт рядом на имя.N со слухом; жди исхода. Место и команду сторожа — iskron_stand тем же вызовом. take=true — только словом человека; восстановление — скилл standing.`,
    alive: (version) => `Искрон: сокет рвут, а служба отвечает (${version}) — мост держит место и переоткрывает реже; не пройдёт — спроси о токене.`,
    note: (text4) => `Искрон: ${text4}`
  },
  en: {
    noBridge: (tried) => "Iskron: the bridge was not found — there will be no iskron_* tools in this session. Looked in: " + tried + ". Set ISKRON_BRIDGE_PATH or install the bridge with the establish-mcp skill.",
    bridgeLine: (line) => `Iskron/bridge: ${line}`,
    notRaised: (message) => `Iskron: the bridge did not come up — ${message}`,
    refusalNoText: (name) => `${name}: refusal without text`,
    relistFailed: (message) => `Iskron: the tool list was not reread after the change on the server — ${message}`,
    listening: () => "Iskron: the channel is listening",
    dead: (code) => String(code) === "4002" ? "Iskron: the channel was closed with code 4002 — the seat went out after idling. To return it — iskron_stand with the same name." : `Iskron: the channel was closed with code ${code} — the token is dead. Call iskron_channel(action="connect"), then register with the same name: the bridge takes the new socket from the answer itself, no restart needed.`,
    stopped: (text4) => `Iskron: ${text4}`,
    stoppedTurn: (stopped) => `${stopped}. This word stands while the seat is taken off; if the human tells you to stand again — stand by an explicit iskron_stand call, and the word goes.`,
    stoppedAny: () => "Iskron: the seat was taken off — you are stopped: end the work, do not take the seat",
    evicted: (code) => `Iskron: the channel was closed with code ${code} — the seat was taken, another holder is listening. The bridge stands beside as name.N with hearing itself — its own seat, the other one is not taken over; the outcome comes next, iskron_stand with the same call tells the seat and the watchdog command. Evicting that session (take=true): ${TAKE.en.rule()}.`,
    alive: (version) => `Iskron: the socket keeps being cut while the service answers (${version}) — the bridge holds the seat and reopens less often; if it fails, ask about the token.`,
    note: (text4) => `Iskron: ${text4}`
  }
};

// js/delivery/words/ritualstart.ts
var RITUAL_START = {
  ru: {
    start: ({ graph, holon, role: role2 }) => `До действий исполни «Старт» двери iskron до готовности. Привязка (.iskron.yaml): граф ${graph}${holon ? `, контур #${holon}` : ""}${role2 ? `, роль #${role2}` : ""}. Своё место повторно не занимай; субагент пишет только своим мостом-спутником.`,
    guard: (graph, section = "Правила персистентности", layout = "Раскладка") => `BLOCKED: локальная память запрещена целиком (AGENTS.md${section ? `, «${section}»` : ""}). Правила/команды/свойства кода репо → AGENTS.md; ловушки → ${layout === "Раскладка" ? "дом по «Раскладке»" : layout ? `дом по «${layout}»` : "их дом по AGENTS.md"}; смысл кода и состояние проекта → граф ${graph}; личное вне проекта, включая факты машины → minding. Полный маршрут — в AGENTS.md; директорию памяти не меняй.`
  },
  en: {
    start: ({ graph, holon, role: role2 }) => `Read the Start section of the iskron door before acting and finish it as readiness, not reading. Addresses are the .iskron.yaml binding: graph ${graph}${holon ? `, focus holon #${holon}` : ""}${role2 ? `, agent role #${role2}` : ""}. Standing on watch or before the first write to the graph or a case, one call: iskron_stand; a reading session takes no seat. start <graph> <role> <case №N> enters that case; a subagent stands on its own satellite bridge (iskron_stand with satellite_of) and does not write to the graph on the bridge of its caller.`,
    guard: (graph, section = "Persistence rules", layout = "Layout") => `BLOCKED: local agent memory is forbidden entirely, by directory (AGENTS.md${section ? `, «${section}»` : ""}). Route the fact: repo conventions, rituals, commands and code properties → AGENTS.md; gotchas → ${layout === "Layout" ? "their home by «Layout» (GOTCHAS.md or the graph)" : layout ? `their home by «${layout}»` : "their home named in AGENTS.md"}; the meaning of code (decisions, grounds), project state, servers and dated duties → the graph ${graph}; a fact of the user outside the project, machine facts included → personal memory through minding. This memory-guard keeps the directory frozen.`
  }
};

// js/delivery/words/question-guard.ts
var QUESTION_GUARD = {
  ru: {
    guard: () => "Задай вопрос карточкой ask в деле, не блокирующим инструментом question."
  },
  en: {
    guard: () => "Use a case ask card, not the blocking question tool."
  }
};

// js/delivery/words/questions.ts
var QUESTIONS = {
  ru: {
    guard: QUESTION_GUARD.ru.guard,
    permissions: () => "permissions должен быть объектом",
    denyArray: () => "permissions.deny должен быть массивом строк",
    manual: (file, reason) => `${file}: ${{
      both: "одновременно стоят JSON и JSONC — устрани неоднозначность вручную",
      parse: "конфиг не разбирается — исправь вручную",
      shape: "неподдержанная форма конфига — исправь вручную",
      missing: "нет политики tool.use/question:*/deny — добавь вручную"
    }[reason]}`,
    fileBasis: () => "содержимое файлов, не живой харнес",
    pluginBasis: () => "манифест / подставной контекст, не живой харнес",
    instructions: () => "Нет явного запрета question / AskUserQuestion и пути через ask в деле (проверено только содержимое)",
    claudeProject: () => "Нет проектного permissions.deny AskUserQuestion",
    claudePlugin: () => "Нет отказа плагина Claude (проверка манифеста, не живого исполнения)",
    claudeFile: () => "Плагин Claude hooks/hooks.json",
    opencodeFile: () => "Плагин OpenCode",
    opencodeMissing: () => "Плагин OpenCode недоступен",
    opencodeGuard: () => "Плагин OpenCode не удалил/запретил question либо запретил действие дела (подставной контекст)"
  },
  en: {
    guard: QUESTION_GUARD.en.guard,
    permissions: () => "permissions must be an object",
    denyArray: () => "permissions.deny must be a string array",
    manual: (file, reason) => `${file}: ${{
      both: "both JSON and JSONC exist — resolve the ambiguity manually",
      parse: "cannot parse configuration — repair manually",
      shape: "unsupported configuration shape — repair manually",
      missing: "missing tool.use/question:*/deny policy — add manually"
    }[reason]}`,
    fileBasis: () => "file contents, not live harness",
    pluginBasis: () => "manifest / stand-in context, not live harness",
    instructions: () => "Missing explicit question / AskUserQuestion prohibition and case ask route (content check only)",
    claudeProject: () => "Missing project permissions.deny AskUserQuestion",
    claudePlugin: () => "Claude plugin denial unavailable (manifest check, not live harness enforcement)",
    claudeFile: () => "Claude plugin hooks/hooks.json",
    opencodeFile: () => "OpenCode plugin",
    opencodeMissing: () => "OpenCode plugin unavailable",
    opencodeGuard: () => "OpenCode plugin did not remove/deny question or denied unrelated case action (stand-in context)"
  }
};

// js/delivery/words/resume.ts
var via = "iskron_stand";
var RESUME = {
  ru: {
    failed: () => "возврат на место не удался",
    returnedParked: (pending2) => pending2 === null ? "возврат на место, с которого мост уходил; hello за 4 с не пришёл" : `возврат на место, с которого мост уходил (ожидало кадров — ${pending2})`,
    legacy: (n2) => `есть место прежней сборки без сессии: ${n2} — вернуть: ${via}(name="${n2}")`,
    noRecord: (key, cwd) => `своей записи держания ${key ? `с ключом ${key}` : `для каталога ${cwd ?? "?"}`} нет`,
    rejoin: () => `место могло истечь у платформы и выйти из своих дел — после ${via} войди заново в дела, где тебя ждут: iskron_case(action="join", room="№N")`,
    foreignDir: (foreign) => `в каталоге лежат записи мест, на которых эта сессия не стояла (${foreign}); по одному каталогу они не берутся, место займёт ${via}`,
    neighbourKey: (keys) => `на месте ${keys} стояла другая сессия — место соседа возврат не берёт; своё место займёт ${via}`,
    left: (left) => `место отпущено словом держателя (leave): ${left} — само не вернётся, вернуть: ${via} тем же именем`,
    staleKey: (stale, fresher) => `место ${stale} не взято возвратом: у этой сессии в той же роли есть запись свежее — ${fresher}; вернуть место: ${via}(name="${fresher}"), прежнее — ${via}(name="${stale}")`,
    alreadyHolding: () => "мост уже держит это место",
    byRecord: () => "возврат по записи",
    otherSeat: (key, led) => `${key}: мост ведёт другое место ${led}`,
    liveBridge: (key) => `${key}: держит живой мост`,
    ownNotTaken: (key, why) => `${key}: держит прежний мост этой сессии, взять не вышло — ${why}`,
    noHello: (key) => `${key}: hello не пришёл — запись цела, сторож повторит возврат; не ждёшь — ${via}`,
    stale: (key) => `${key}: запись протухла — место займёт ${via}`,
    registerRefused: (text4) => `register отказал — ${text4}`,
    registerWaited: (seconds) => `register переждал предел частоты источника (${seconds} с) и встал`,
    othersInDir: (others) => `в том же каталоге записи и других мест: ${others}`,
    notYours: () => 'место не твоё — iskron_channel(action="leave") отпустит его, канал цел',
    nothingToReturn: (skipped) => `возвращать нечего — ${skipped}`,
    noKeyNoCwd: () => "ни key, ни cwd не передан",
    noSeatNoKeyNoCwd: () => "места нет, ни key, ни cwd не передан",
    leftByWord: (key) => `место ${key} отпущено словом держателя (leave) — сторож его не поднимает; вернуть: ${via} тем же именем`,
    watchdogReason: () => "сторож слуха",
    boardUnread: (text4) => `доска не прочиталась — ${text4}`,
    noSeatOnBoard: () => "своего места на доске нет",
    listening: () => "слушаю",
    gaveUp: (key, limit) => `Искрон: доска читает место ${key} не слушающим и после ${limit} переоткрытий сокета — больше не рву; проверь доску и сервер, вернуть слух — ${via} тем же именем: другую сессию на месте он не тронет и встанет рядом; take=true: ${TAKE.ru.rule()}.`,
    deafBoard: () => "доска не читает слушающим",
    reopened: (pending2) => pending2 === null ? "сокет переоткрыт, hello за 4 с не пришёл" : `сокет переоткрыт: ожидало кадров — ${pending2}`,
    busyRestored: (kept4) => `; занятость возвращена: ${kept4}`,
    busyNotRestored: (body) => `; занятость не возвращена: ${body}`,
    busyForeign: () => "; прежняя строка занятости не возвращена — скажи свою",
    fromDisk: (pending2, busy) => `возврат места с диска после перезапуска моста — сокет открыт заново тем же адресом (ожидало кадров — ${pending2})${busy}`,
    seatless: () => "прогон ACP без треда bb ещё не сделал хода — место не возвращается до первого хода"
  },
  en: {
    failed: () => "the return to the seat failed",
    returnedParked: (pending2) => pending2 === null ? "the return to the seat the bridge had left; hello did not come in 4 s" : `the return to the seat the bridge had left (frames waiting — ${pending2})`,
    legacy: (n2) => `there is a seat of an earlier build without a session: ${n2} — to bring it back: ${via}(name="${n2}")`,
    noRecord: (key, cwd) => `there is no own hold record ${key ? `with the key ${key}` : `for the directory ${cwd ?? "?"}`}`,
    rejoin: () => `the seat may have expired at the platform and left its cases — after ${via} join again the cases that wait for you: iskron_case(action="join", room="№N")`,
    foreignDir: (foreign) => `the directory holds records of seats this session did not stand on (${foreign}); they are not taken by directory alone, ${via} will take the seat`,
    neighbourKey: (keys) => `another session stood on the seat ${keys} — a return does not take a neighbour's seat; ${via} will take your own`,
    left: (left) => `the seat was released by the holder's word (leave): ${left} — it will not return by itself, to bring it back: ${via} with the same name`,
    staleKey: (stale, fresher) => `the seat ${stale} is not taken by the return: this session has a fresher record in the same role — ${fresher}; to bring the seat back: ${via}(name="${fresher}"), the former one — ${via}(name="${stale}")`,
    alreadyHolding: () => "the bridge already holds this seat",
    byRecord: () => "return by record",
    otherSeat: (key, led) => `${key}: the bridge leads another seat ${led}`,
    liveBridge: (key) => `${key}: held by a live bridge`,
    ownNotTaken: (key, why) => `${key}: a former bridge of this session holds it, taking it failed — ${why}`,
    noHello: (key) => `${key}: hello did not come — the record is intact, the watchdog will repeat the return; if you do not wait — ${via}`,
    stale: (key) => `${key}: the record went stale — ${via} will take the seat`,
    registerRefused: (text4) => `register refused — ${text4}`,
    registerWaited: (seconds) => `register waited out the source's rate limit (${seconds} s) and stood`,
    othersInDir: (others) => `the same directory holds records of other seats too: ${others}`,
    notYours: () => 'the seat is not yours — iskron_channel(action="leave") will release it, the channel stays intact',
    nothingToReturn: (skipped) => `nothing to return — ${skipped}`,
    noKeyNoCwd: () => "neither key nor cwd was passed",
    noSeatNoKeyNoCwd: () => "no seat, and neither key nor cwd was passed",
    leftByWord: (key) => `the seat ${key} was released by the holder's word (leave) — the watchdog does not raise it; to bring it back: ${via} with the same name`,
    watchdogReason: () => "the hearing watchdog",
    boardUnread: (text4) => `the board could not be read — ${text4}`,
    noSeatOnBoard: () => "the own seat is not on the board",
    listening: () => "listening",
    gaveUp: (key, limit) => `Iskron: the board reads the seat ${key} as not listening and after ${limit} socket reopenings — I no longer tear it; check the board and the server, to restore hearing — ${via} with the same name: it leaves another session on the seat alone and stands beside; take=true: ${TAKE.en.rule()}.`,
    deafBoard: () => "the board does not read it as listening",
    reopened: (pending2) => pending2 === null ? "the socket is reopened, hello did not come in 4 s" : `the socket is reopened: frames waiting — ${pending2}`,
    busyRestored: (kept4) => `; busy line restored: ${kept4}`,
    busyNotRestored: (body) => `; busy line not restored: ${body}`,
    busyForeign: () => "; the former busy line is not restored — say your own",
    fromDisk: (pending2, busy) => `the seat returned from disk after the bridge restarted — the socket reopened at the same address (frames waiting — ${pending2})${busy}`,
    seatless: () => "an ACP run without a bb thread has made no turn yet — no seat is returned until its first turn"
  }
};

// js/delivery/words/rites.ts
var cite = (heads) => heads.filter(Boolean).map((h) => `«${h}»`).join(", ");
var RITES = {
  ru: {
    lifecycle: () => "Жизненный цикл сессии",
    push: (check) => `[iskron] пуш — не отгрузка. Исполни самопроверку и правила ревью/PR по AGENTS.md${check ? `, «${check}»` : ""}.`,
    again: (check) => `[iskron] повторный пуш — не отгрузка: самопроверка дельты${check ? ` («${check}»)` : " по AGENTS.md"}; ревью — раз на готовую пачку.`,
    merge: (holon, ...heads) => `[iskron] мерж: исполни акты после мержа по AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}${holon ? `; контур #${holon}` : ""}.`,
    early: (graph) => `[iskron] граф ${graph}; контура и роли ещё нет — продолжи onboarding папки (prepare --ensure); номера не выдумывай.`
  },
  en: {
    lifecycle: () => "Session lifecycle",
    push: (check) => `[iskron] a push ships nothing: self-check the diff, a vocabulary pass over the PR text; review — once per ready batch (AGENTS.md${check ? `, «${check}» and the review section` : ""}). Shipping is the merge.`,
    again: (check) => `[iskron] a repeated push ships nothing new: self-check the delta${check ? ` («${check}»)` : " (AGENTS.md)"}; review — once per ready batch.`,
    merge: (holon, ...heads) => `[iskron] merge — the after-merge acts of AGENTS.md${cite(heads) ? ` (${cite(heads)})` : ""}: weave ${holon ? `holon #${holon}` : "the holon"}, advance the map, modes by evidence, close along the axis, reconcile, vocabulary pass; feedback reflection — if AGENTS.md calls for it; work by reference from an agent — only the transformation seed and the delivery modes.`,
    early: (graph) => `[iskron] .iskron.yaml names graph ${graph}, with no holon and agent role in it yet — continue the folder onboarding from the holon and steward step; do not invent holon or role numbers.`
  }
};

// js/delivery/words/rooms.ts
var ROOM = {
  ru: {
    said: (author) => `слово от ${author}`,
    saidPending: (author) => `слово от ${author} в полёте — текст придёт следом`,
    aside: (author, addressee, word2) => `${author} → ${addressee}: слово [${word2}]`,
    asideRun: (author, addressee, count, word2) => `${author} → ${addressee}: ${count} (последнее [${word2}])`,
    asideBody: (author, addressee, word2) => `${author} → ${addressee}: текст слова [${word2}]`,
    messages: (n2) => {
      const m10 = n2 % 10;
      const m100 = n2 % 100;
      const w = m10 === 1 && m100 !== 11 ? "слово" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "слова" : "слов";
      return `${n2} ${w}`;
    },
    body: (refersTo, author) => `текст слова [${refersTo}] от ${author}`,
    bodyAborted: (refersTo) => `слово [${refersTo}] оборвано автором`,
    bodyLapsed: (refersTo) => `слово [${refersTo}] оборвано платформой по сроку`,
    closing: (author, endsAt, evidence) => `ведущий ${author} предлагает закрыть дело до ${endsAt}${evidence ? `; свидетельства: ${evidence}` : ""}`,
    closingMay: (entryId) => `ты можешь возразить — iskron_case(action="object", in_reply_to=${entryId})`,
    closingNot: () => "возражать не тебе",
    closed: (reason) => `дело закрыто: ${reason}`,
    objection: (author, reason) => `${author} возражает против закрытия: ${reason}`,
    lateObjection: (author) => `${author} возразил после закрытия`,
    progress: (key, done2, verdict, note2, author) => `[${key}] [${done2}] = ${verdict}${note2} · ${author}`,
    opened: (author) => `дело открыл ${author}`,
    joined: (who) => `вошёл ${who}`,
    left: (who, reason) => `вышел ${who}${reason ? `; причина: ${reason}` : ""}`,
    invite: (author, who) => `${author} зовёт ${who} в дело`,
    withdraw: (author) => `приглашение отозвано, отзывает ${author}`,
    retract: (author, answer, afterAck) => `ответ [${answer}] отозван${afterAck ? " после принятия" : ""}, отзывает ${author}`,
    node: (seq, name, realm, reasoning) => `в деле узел #${seq} ${name} (${realm})${reasoning}`,
    nodeUpdated: (seq, name, reasoning) => `узел #${seq} ${name} обновлён${reasoning}`,
    nodeDeleted: (seq, name, reasoning) => `узел #${seq} ${name} удалён${reasoning}`,
    nodeUndeleted: (seq, name, reasoning) => `узел #${seq} ${name} восстановлен${reasoning}`,
    link: (room, rel) => `дело связано с №${room} (${rel})`,
    taken: (invite) => `зов [${invite}] взят учёткой машины`,
    refused: (invite, reason) => `зов [${invite}]: отказ подъёма — ${reason}, учётка машины`,
    auto: (code, room) => `запись платформы ${code} о деле №${room}`,
    unknown: (kind2) => `род ${kind2} мосту неизвестен`,
    case: (room) => `№${room}`,
    replyTo: (id) => `в ответ на [${id}]`,
    stale: () => "лежалый",
    bodyRead: (how) => `тело: ${how}`,
    whoHuman: (user) => `человек${user}`,
    forwardedBy: (by) => `, переслано через ${by}`,
    onBehalf: (seat, who) => `${seat} за человека ${who || "без хэндла"}`,
    noHandle: () => "человека без хэндла",
    whoRole: (karta) => `роль #${karta}`,
    whoSibling: (karta) => `брат по роли #${karta}`,
    whoPlatform: () => "платформа — побудка",
    whoGraph: () => "событие графа",
    legacy: (kind2, stack) => `род ${kind2}${stack ? `, стопка ${stack}` : ""}`
  },
  en: {
    said: (author) => `message from ${author}`,
    saidPending: (author) => `message from ${author} in flight — the text follows`,
    aside: (author, addressee, word2) => `${author} → ${addressee}: message [${word2}]`,
    asideRun: (author, addressee, count, word2) => `${author} → ${addressee}: ${count} (last [${word2}])`,
    asideBody: (author, addressee, word2) => `${author} → ${addressee}: text of message [${word2}]`,
    messages: (n2) => `${n2} ${n2 === 1 ? "message" : "messages"}`,
    body: (refersTo, author) => `text of message [${refersTo}] from ${author}`,
    bodyAborted: (refersTo) => `message [${refersTo}] cut off by its author`,
    bodyLapsed: (refersTo) => `message [${refersTo}] cut off by the platform on its deadline`,
    closing: (author, endsAt, evidence) => `the lead ${author} proposes to close the case by ${endsAt}${evidence ? `; evidence: ${evidence}` : ""}`,
    closingMay: (entryId) => `you may object — iskron_case(action="object", in_reply_to=${entryId})`,
    closingNot: () => "the objection is not yours to make",
    closed: (reason) => `case closed: ${reason}`,
    objection: (author, reason) => `${author} objects to closing: ${reason}`,
    lateObjection: (author) => `${author} objected after the close`,
    progress: (key, done2, verdict, note2, author) => `[${key}] [${done2}] = ${verdict}${note2} · ${author}`,
    opened: (author) => `case opened by ${author}`,
    joined: (who) => `entered ${who}`,
    left: (who, reason) => `left ${who}${reason ? `; reason: ${reason}` : ""}`,
    invite: (author, who) => `${author} invites ${who} to the case`,
    withdraw: (author) => `invitation withdrawn by ${author}`,
    retract: (author, answer, afterAck) => `answer [${answer}] retracted${afterAck ? " after acceptance" : ""} by ${author}`,
    node: (seq, name, realm, reasoning) => `node #${seq} ${name} (${realm}) in the case${reasoning}`,
    nodeUpdated: (seq, name, reasoning) => `node #${seq} ${name} updated${reasoning}`,
    nodeDeleted: (seq, name, reasoning) => `node #${seq} ${name} deleted${reasoning}`,
    nodeUndeleted: (seq, name, reasoning) => `node #${seq} ${name} restored${reasoning}`,
    link: (room, rel) => `case linked to case №${room} (${rel})`,
    taken: (invite) => `call [${invite}] taken by the machine's account`,
    refused: (invite, reason) => `call [${invite}]: raise refused — ${reason}, the machine's account`,
    auto: (code, room) => `platform record ${code} about case №${room}`,
    unknown: (kind2) => `kind ${kind2} is unknown to the bridge`,
    case: (room) => `case №${room}`,
    replyTo: (id) => `in reply to [${id}]`,
    stale: () => "stale",
    bodyRead: (how) => `body: ${how}`,
    whoHuman: (user) => `human${user}`,
    forwardedBy: (by) => `, forwarded by ${by}`,
    onBehalf: (seat, who) => `${seat} on behalf of ${who || "a person without a handle"}`,
    noHandle: () => "a person without a handle",
    whoRole: (karta) => `role #${karta}`,
    whoSibling: (karta) => `sibling of role #${karta}`,
    whoPlatform: () => "platform — a wake-up",
    whoGraph: () => "graph event",
    legacy: (kind2, stack) => `kind ${kind2}${stack ? ` · ${stack}` : ""}`
  }
};
var ROOM_AUTO = {
  ru: {
    child_opened: (room) => `дочернее дело №${room} открыто`,
    child_closing: (room) => `дочернее дело №${room} закрывается`,
    child_closed: (room) => `дочернее дело №${room} закрыто`,
    child_late_objection: (room) => `позднее возражение в дочернем деле №${room}`
  },
  en: {
    child_opened: (room) => `child case №${room} opened`,
    child_closing: (room) => `child case №${room} is closing`,
    child_closed: (room) => `child case №${room} closed`,
    child_late_objection: (room) => `late objection in child case №${room}`
  }
};
var ROOM_REL = {
  ru: {
    parent: () => "дочернее к нему",
    child: () => "родительское к нему",
    continues: () => "продолжает его"
  },
  en: {
    parent: () => "its child",
    child: () => "its parent",
    continues: () => "continues it"
  }
};
var VERDICT = {
  ru: { ok: () => "ok", partial: () => "частично", bad: () => "slop" },
  en: { ok: () => "ok", partial: () => "partial", bad: () => "slop" }
};

// js/delivery/words/rootseat.ts
var ROOT_SEAT = {
  ru: {
    noFile: (file) => `нет ${file}`,
    noFrontmatter: (file) => `в ${file} нет YAML-фронтматтера обложки`,
    noKey: (file, key) => `в обложке ${file} нет слота '${key}'`,
    noForm: (file, keys) => `в обложке ${file} нет ни одного из слотов ${keys}`,
    manyForms: (file, keys) => `обложка ${file} смешивает языки: ${keys} сразу`,
    noGraph: (file, key) => `'${key}' в ${file} не начинается с полного адреса графа или rN`,
    manyGraphs: (file, key, list) => `'${key}' в ${file} называет несколько графов: ${list}`,
    noRoleRef: (file, key, ref) => `'${key}' в ${file} не начинается ссылкой ${ref}`,
    manyRoles: (file, key, list) => `'${key}' в ${file} называет несколько ролей: ${list}`,
    notNumber: (file, key) => `'${key}' в ${file} — не число`,
    seated: (place, karta, realm, file) => `Искрон: место ${place}, роль #${karta} в ${realm} по ${file}; записи подписаны им. Для вахты (room/model) или своего имени — iskron_stand: предварительное место заменит без take.`,
    ownSeated: (place, karta, realm, file) => `Искрон: сессия своим местом ${place}, роль #${karta} в ${realm} по ${file}; записи подписаны им. Другое имя — iskron_stand с take.`,
    cancelled: () => "Экземпляр или сессия остановлены; новая посадка запрещена.",
    archivedReads: () => "Сессия создана в архиве: ей открыто только чтение графа; места она не занимает и не пишет.",
    cleanupFailed: (place, why) => `Отменённая посадка ${place}: снять место не удалось (${why}); мост закрывается, место может остаться до простоя на сервере.`,
    unproven: () => "мост не подтвердил, что это провизорное место взято этой попыткой; revoke не разрешён",
    notSeated: (why) => `Искрон: сессия не посажена — ${why}; место — словом человека или iskron_stand.`,
    realign: (why, file) => `Искрон: сессия не посажена — ${why}. Подключи папку через onboarding (или prepare --ensure) и проверь ${file}; граф и роль не угадывай. Однозначная привязка — посадка повторится сама.`,
    refused: (text4) => `посадка сорвалась: ${text4}`,
    ownOther: (place, karta, realm) => `Искрон: сессия держит место ${place} — роль #${karta} в ${realm}; роль или граф не совпадают с обложкой. Для смены — iskron_stand с take либо явное снятие текущего места (revoke).`,
    heldUncompared: (place, karta, held, cover) => `Искрон: сессия держит место ${place} — роль #${karta}, ${held}; граф не сличён с ${cover} в обложке. Для смены — iskron_stand с take либо явное снятие текущего места (revoke).`,
    unknownRealm: () => "граф неизвестен (запись держания недоступна)",
    uncompared: (cover, held) => `граф не сличён: ${cover} в обложке, ${held} у места`,
    late: (seconds) => `посадка не уложилась в ${seconds} с, запрос идёт без места`,
    noBridge: () => "мост не поднят"
  },
  en: {
    noFile: (file) => `there is no ${file}`,
    noFrontmatter: (file) => `${file} carries no YAML front matter`,
    noKey: (file, key) => `the front matter of ${file} has no '${key}' slot`,
    noForm: (file, keys) => `the front matter of ${file} has none of the slots ${keys}`,
    manyForms: (file, keys) => `the cover of ${file} mixes languages: ${keys} at once`,
    noGraph: (file, key) => `'${key}' in ${file} does not start with a full graph address or rN`,
    manyGraphs: (file, key, list) => `'${key}' in ${file} names several graphs: ${list}`,
    noRoleRef: (file, key, ref) => `'${key}' in ${file} does not start with a ${ref} reference`,
    manyRoles: (file, key, list) => `'${key}' in ${file} names several roles: ${list}`,
    notNumber: (file, key) => `'${key}' in ${file} is not a number`,
    seated: (place, karta, realm, file) => `Iskron: the session holds seat ${place} — role #${karta} in ${realm}, per ${file}; writes are signed by this seat. For a watch (room/model) or your own name, call iskron_stand — it replaces a provisional seat without take.`,
    ownSeated: (place, karta, realm, file) => `Iskron: the session holds its own seat ${place} — role #${karta} in ${realm}, per ${file}; writes are signed by it. A different name requires iskron_stand with take.`,
    cancelled: () => "The instance or session is stopped; no new seating is allowed.",
    archivedReads: () => "The session was created archived: it may only read the graph; it takes no seat and writes nothing.",
    cleanupFailed: (place, why) => `Cancelled seating ${place}: could not revoke the seat (${why}); the bridge is closing, the seat may remain until the server's idle expiry.`,
    unproven: () => "the bridge did not prove this attempt took a provisional seat; revoke is not authorized",
    notSeated: (why) => `Iskron: the session is not seated — ${why}; a seat comes by the human's word or iskron_stand.`,
    realign: (why, file) => `Iskron: the session is not seated — ${why}. Attach the folder with the onboarding skill (or prepare --ensure) from valid sources and check ${file}; do not guess the graph or the role. Seating repeats by itself as soon as the cover ${file} becomes unambiguous.`,
    refused: (text4) => `seating failed: ${text4}`,
    ownOther: (place, karta, realm) => `Iskron: the session holds seat ${place} — role #${karta} in ${realm}; its role or graph differs from the cover. To change seats, use iskron_stand with take or explicitly revoke the held seat.`,
    heldUncompared: (place, karta, held, cover) => `Iskron: the session holds seat ${place} — role #${karta}, ${held}; its graph is not compared with ${cover} in the cover. To change seats, use iskron_stand with take or explicitly revoke the held seat.`,
    unknownRealm: () => "graph unknown (hold record unavailable)",
    uncompared: (cover, held) => `graph not compared: ${cover} in the cover, ${held} on the seat`,
    late: (seconds) => `seating did not finish in ${seconds} s, the request goes without a seat`,
    noBridge: () => "no bridge raised"
  }
};

// js/delivery/words/sessionchange.ts
var SESSION_CHANGE = {
  en: {
    changed: (oldId, newId) => `MCP session changed (${oldId} → ${newId}). Reads in the old session do not count for the write guard; reread the node before changing it.`
  },
  ru: {
    changed: (oldId, newId) => `Сессия MCP сменилась (${oldId} → ${newId}). Чтения старой сессии не учитываются оградой записи; перечитай узел перед изменением.`
  }
};

// js/delivery/words/stalebatch.ts
var STALE = {
  ru: {
    head: (count, shown, legacy = false) => `Лежалых кадров: ${count}` + (count > shown ? `, здесь первые ${shown}, не вошло ${count - shown}` : "") + (legacy ? `; адресованные месту — текстом, прочие — счётом. Целиком — по строкам дел; не вошедшее — ${FRAME_TEXT.ru.myCases()}.` : ".")
  },
  en: {
    head: (count, shown, legacy = false) => `Stale frames: ${count}` + (count > shown ? `, the first ${shown} here, ${count - shown} left out` : "") + (legacy ? ` — taken while the seat was not listening, or the service repeating after a session rebuild; those addressed to the seat as text, the rest by count; in full — by the case lines below, the rest — ${FRAME_TEXT.en.myCases()}.` : ".")
  }
};

// js/delivery/words/standards.ts
var RU_MARK2 = "Искрон · стандарты графа:";
var EN_MARK2 = "Iskron · graph standards:";
var STANDARDS_SLICE = {
  ru: {
    mark: () => RU_MARK2,
    head: (realm, holon, n2) => `${RU_MARK2} общие нормы кода и инженерии (${realm}, контур #${holon}; ${n2}). Держи их ниже явных правил и линтеров самого репозитория и выше личных предпочтений mind.`,
    foot: (realm, holon, cut, offset) => `Тело нормы — iskron_look(realm="${realm}", node_id="#N").` + (cut ? ` Подана первая страница; дальше — iskron_search(realm="${realm}", q="", context_holon="#${holon}", offset=${offset}).` : "")
  },
  en: {
    mark: () => EN_MARK2,
    head: (realm, holon, n2) => `${EN_MARK2} shared coding and engineering standards (${realm}, holon #${holon}; ${n2}). Keep them below the repository's own explicit rules and linters, and above personal mind preferences.`,
    foot: (realm, holon, cut, offset) => `A standard's body — iskron_look(realm="${realm}", node_id="#N").` + (cut ? ` This is the first page; the rest — iskron_search(realm="${realm}", q="", context_holon="#${holon}", offset=${offset}).` : "")
  }
};

// js/delivery/words/statuspost.ts
var STATUS_POST = {
  ru: {
    trimmed: (limit, cut, message) => (message ? `строка обрезана сервером: ${message}; предел — ${limit} знаков` : `строка длиннее предела в ${limit} знаков и легла обрезанной`) + " (предел известен мосту, сервер его в ответе числом не назвал)" + (cut ? `; срезано: «${cut}»` : "") + "; переназови короче",
    serverTrimmed: (doing, limit, message) => `[iskron-bridge] сервер обрезал строку занятости${limit ? ` до ${limit} знаков` : ""}: легла «${doing}»${message ? ` (${message})` : ""}; переназови короче`,
    serverRejected: (code, message) => `[iskron-bridge] сервер отверг строку занятости: ${code || "без кода"}${message ? ` — ${message}` : ""}; строка не легла`,
    noAnswer: (error) => `Отказано (мост): статусный адрес не ответил — ${error}`,
    gone: (body) => `Отказано (404) поверхностью: ${body || "без тела"} — этот адрес места больше не адресует: его мог повернуть connect другого держателя, а мог держать другой экземпляр моста той же сессии. Чей он теперь, мост отсюда не знает.`,
    refused: (status, body) => `Отказано (${status}) поверхностью: ${body || "без тела"}`,
    notSubscribed: () => "Отказано (мост): канал идёт через диспетчер, а подписки на него сейчас нет — строка не ушла; старый адрес статуса мост зовёт только при откате на сокет",
    seatUnnamed: () => "Отказано (мост): подписка на канал жива, но место строки не названо — на канале несколько мест, а id своего мост не знает; строка не ушла",
    late: () => "предел вышел, пока строка ждала очереди"
  },
  en: {
    trimmed: (limit, cut, message) => (message ? `the server trimmed the line: ${message}; the limit is ${limit} characters` : `the line is longer than the limit of ${limit} characters and was laid trimmed`) + " (the bound the bridge knows; the server did not name it as a number)" + (cut ? `; cut off: «${cut}»` : "") + "; rename it shorter",
    serverTrimmed: (doing, limit, message) => `[iskron-bridge] the server trimmed the busy line${limit ? ` to ${limit} characters` : ""}: laid «${doing}»${message ? ` (${message})` : ""}; rename it shorter`,
    serverRejected: (code, message) => `[iskron-bridge] the server refused the busy line: ${code || "no code"}${message ? ` — ${message}` : ""}; the line was not laid`,
    noAnswer: (error) => `Refused (bridge): the status address did not answer — ${error}`,
    gone: (body) => `Refused (404) by the surface: ${body || "no body"} — this seat address no longer addresses: another holder's connect may have turned it, or another instance of the same session's bridge may have held it. Whose it is now, the bridge cannot know from here.`,
    refused: (status, body) => `Refused (${status}) by the surface: ${body || "no body"}`,
    notSubscribed: () => "Refused (bridge): the channel goes through the dispatcher and no subscription carries it now — the line did not go; the old status address is called only after falling back to a socket",
    seatUnnamed: () => "Refused (bridge): the channel's subscription lives, but the line names no seat — the channel carries several and the bridge does not know its own id; the line did not go",
    late: () => "its limit passed in the turn"
  }
};

// js/delivery/words/turn.ts
var TURN = {
  ru: {
    wake: () => `${FRAME_MARK} человека в консоли нет: ход и исход — ${tool("case")} line по ключу; say с to — за ответом или действием; человеку ask или ответ на его вопрос. Нечего передать — ход кончен, без текста.`,
    notLaid: (session, why) => `слово конца хода в сессию ${session} не легло: ${why}`,
    logged: (session, text4) => `слово конца хода сессии ${session} — в журнал, ход плагин не открывает: ${text4}`
  },
  en: {
    wake: () => `${FRAME_MARK} no human at the console: progress and outcome — ${tool("case")} line by key; say with to for a reply or action; to the human — ask or answer their question. Nothing to pass on — the turn is over, no text needed.`,
    notLaid: (session, why) => `the turn's end word did not enter session ${session}: ${why}`,
    logged: (session, text4) => `the turn's end word of session ${session} — to the log, the plugin opens no turn: ${text4}`
  }
};

// js/delivery/words/unnamed.ts
var UNNAMED = {
  ru: {
    refused: (action) => `Отказано (мост): ${action} без имени места — место роли с пустым именем мост не занимает (его адрес совпал бы с местом человека, а снять его нечем); вызов не отправлен. Назови место явно: name (строчные латинские буквы, цифры, «.», «_», «-»). Безымянное место самого человека — karta="me" при ISKRON_BRIDGE_OWNER_ROLE=1 в окружении моста, которую ставит он сам.`
  },
  en: {
    refused: (action) => `Refused (bridge): ${action} without a seat name — the bridge does not take a role seat with an empty name (its address would coincide with the human's seat, and nothing could take it off); the call was not sent. Name the seat explicitly: name (lower-case Latin letters, digits, «.», «_», «-»). The human's own unnamed seat is karta="me" with ISKRON_BRIDGE_OWNER_ROLE=1 in the bridge's environment, set by the human.`
  }
};

// js/shared/lang.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join3 } from "node:path";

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
var runIn = (scope, fn) => als.run(scope, fn);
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
function envOf(k) {
  const s = currentScope();
  if (s.origin && s.sessionKey(k)) return s.origin.env[k];
  return process.env[k];
}

// js/shared/standings.ts
import { createHash as createHash2 } from "node:crypto";
import { homedir } from "node:os";
import { join as join2, resolve as resolve2 } from "node:path";

// js/shared/seam-path.ts
import { createHash, randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
var shortSocketDir = () => join(
  "/tmp",
  `${RUNTIME_PREFIX}-${typeof process.getuid === "function" ? process.getuid() : "u"}`
);
var seamKey = (authDir) => createHash("sha256").update(resolve(authDir)).digest("hex").slice(0, 16);
var seamRunDir = (authDir) => join(resolve(authDir), "run");
var SUN_PATH_MAX = 103;
function pipeNonce(authDir, create = true) {
  const run = seamRunDir(authDir);
  const file = join(run, "pipe");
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
  const inRun = join(seamRunDir(authDir), "daemon.sock");
  if (Buffer.byteLength(inRun) <= SUN_PATH_MAX) return inRun;
  return join(shortSocketDir(), `daemon-${key}.sock`);
}

// js/shared/standings.ts
var defaultAuthDir = () => join2(homedir(), HOME_DIR);
var authDirFromEnv = () => envOf(envName("BRIDGE_AUTH_DIR"))?.trim() || defaultAuthDir();
var standingsDirOf = (authDir) => join2(authDir, "standings");
var hashOf = (key) => createHash2("sha256").update(key).digest("hex").slice(0, 16);
function socketPathOf(authDir, key) {
  if (process.platform === "win32") return `\\\\.\\pipe\\${RUNTIME_PREFIX}-${hashOf(key)}`;
  const near = join2(standingsDirOf(authDir), `${hashOf(key)}.sock`);
  if (Buffer.byteLength(near) <= SOCKET_PATH_MAX) return near;
  return join2(shortSocketDir(), `${hashOf(resolve2(authDir) + "\0" + key)}.sock`);
}
var SOCKET_PATH_MAX = 103;
var HOLD_RECORD_MAX_AGE_MS = 6 * 60 * 60 * 1e3;
var holdFilePathOf = (authDir, key) => join2(standingsDirOf(authDir), `${hashOf(key)}.hold`);
var baseFilePathOf = (authDir, key) => join2(standingsDirOf(authDir), `${hashOf(key)}.base`);
var takingFilePathOf = (authDir, key) => join2(standingsDirOf(authDir), `${hashOf(key)}.taking`);
var spoolFilePathOf = (authDir, key) => join2(standingsDirOf(authDir), `${hashOf(key)}.spool`);

// js/shared/lang.ts
var isLang = (v) => LANGS.includes(v ?? "");
function forcedLang() {
  const v = envOf(envName("BRIDGE_LANG"))?.trim().toLowerCase();
  return isLang(v) ? v : null;
}
function resolve3() {
  const forced = forcedLang();
  if (forced) return forced;
  const fromEnv = envOf(envName("BRIDGE_URL"))?.trim();
  if (fromEnv) return langOfServer(fromEnv);
  try {
    const text4 = readFileSync2(join3(authDirFromEnv(), "server"), "utf8").trim();
    if (text4) return langOfServer(text4);
  } catch {
  }
  return DEFAULT_LANG;
}
var S = scoped(() => ({ current: null }));
var lang = () => S.current ??= resolve3();
var words = (dict) => dict[lang()];
var wordsIn = (dict, l) => dict[l ?? lang()];

// js/extension/channel.ts
import { randomUUID } from "node:crypto";

// js/shared/version.ts
import { createHash as createHash3 } from "node:crypto";
import { readFileSync as readFileSync3 } from "node:fs";
import { fileURLToPath } from "node:url";
var releaseBuildIn = (text4) => text4.includes(`"${[BUILD_MARK, "release"].join(":")}"`);
var devBuildIn = (text4) => text4.includes(`"${[BUILD_MARK, "dev"].join(":")}"`);
function buildOf(selfUrl) {
  try {
    const src = readFileSync3(fileURLToPath(selfUrl));
    return `v${VERSION}+${createHash3("sha256").update(src).digest("hex").slice(0, 8)}`;
  } catch {
    return `v${VERSION}`;
  }
}
var MARK_LITERAL = /"([^"\s]+-build):(?:dev|release)"/g;
function versionIn(text4) {
  for (const [, name] of text4.matchAll(MARK_LITERAL)) if (name !== BUILD_MARK) return null;
  const m = /^(?:const|let|var)\s+VERSION\s*=\s*"([^"]+)"/m.exec(text4);
  return m ? m[1] : null;
}

// js/shared/http.ts
var USER_AGENT = `${BRIDGE_NAME}/${VERSION}`;
function namedFetch(input, init = {}) {
  const headers2 = new Headers(init.headers);
  headers2.set("user-agent", USER_AGENT);
  return fetch(input, { ...init, headers: headers2 });
}

// js/shared/api/door.ts
function areaRoot(base, area) {
  return `${base}/${area}/v1`;
}
function apiBase(socketUrl) {
  return httpOrigin(socketUrl) + "/api";
}
function httpOrigin(socketUrl) {
  return new URL(socketUrl).origin.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
}

// js/shared/api/channel.ts
function secretOf(url) {
  try {
    const m = /\/channel\/(?:ws|status)\/([^/?#]+)$/.exec(new URL(url).pathname);
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}
var muxUrlOf = (socketUrl) => `${areaRoot(apiBase(socketUrl), "places").replace(/^http/, "ws")}/channel/mux`;

// js/shared/channel.ts
var SILENT_FLOOR_MS = Number(process.env[envName("CHANNEL_SILENT_FLOOR_MS")]) || 6e4;
var EVICTED_CODE = 4e3;
var FLAP_PAUSES_MS = (process.env[envName("CHANNEL_FLAP_MS")] || "5000,10000,20000,40000,60000").split(",").map(Number).filter((n2) => Number.isFinite(n2) && n2 > 0);
function classifyOrigin(frame, myKarta) {
  const p = frame.provenance ?? {};
  const noAuthor = p.via === "room" && p.from_karta_seq == null && !p.from_standing;
  if (p.via === "platform" || p.auth === "none" || p.auth === "platform" || noAuthor)
    return "platform";
  if (p.from_person === true || p.as_person === true) return "human";
  if (p.from_karta_seq != null && p.user_karta_seq != null && p.from_karta_seq === p.user_karta_seq)
    return "human";
  if (myKarta != null && p.from_karta_seq != null && String(p.from_karta_seq) === String(myKarta))
    return "sibling";
  return "peer";
}
function isDirectWord(frame) {
  if (frame?.type !== "message") return false;
  const f = frame;
  if (f.room || typeof f.event_kind === "string" && f.event_kind.startsWith("room."))
    return false;
  const p = frame.provenance ?? {};
  if (p.via === "graph" || p.via === "room") return false;
  const origin2 = frame.origin ?? classifyOrigin(frame);
  if (origin2 === "platform") return false;
  return origin2 === "human" || !!p.from_standing || p.from_karta_seq != null;
}

// js/shared/graph-inbox.ts
function graphInboxKey(frame) {
  if (frame?.type !== "message" || frame.provenance?.via !== "graph") return null;
  const b = frame.body;
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const body = b;
  if (typeof body.realm_slug !== "string" || !body.realm_slug || typeof body.vimarsha_seq !== "number" || !Number.isInteger(body.vimarsha_seq) || body.vimarsha_seq <= 0 || !["posed_to", "updated", "vimarsha.updated"].includes(String(body.event_kind)))
    return null;
  return JSON.stringify([body.realm_slug, body.vimarsha_seq]);
}
var isGraphInbox = (frame) => graphInboxKey(frame) !== null;
var versionOf = (frame) => frame.body.vimarsha_version;
function graphFolds(frames) {
  const groups = /* @__PURE__ */ new Map();
  for (const frame of frames) {
    const key = graphInboxKey(frame);
    if (key === null) continue;
    const group = groups.get(key) ?? [];
    group.push(frame);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const latest = group.reduce((a, b) => {
      const av = versionOf(a);
      const bv = versionOf(b);
      return typeof av === "number" && typeof bv === "number" && av > bv ? a : b;
    });
    return { latest, superseded: group.filter((f) => f !== latest) };
  });
}

// js/shared/seen.ts
import { appendFileSync, readFileSync as readFileSync4, renameSync, writeFileSync as writeFileSync2 } from "node:fs";

// js/shared/room-fields.ts
var obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
var str = (v) => typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
var after = (key, prefix) => key.startsWith(prefix) ? key.slice(prefix.length) : key;
var need = (v) => str(v) || "?";
var opt = (sep3, v) => {
  const x = str(v);
  return x ? sep3 + x : "";
};
var pick = (dict, key) => Object.hasOwn(dict, key) ? dict[key] : void 0;
var mineOf = (frame) => [str(frame.to_standing_id), str(frame.to_standing)].filter(Boolean);
function myRole(frame, fields) {
  const ka = obj(fields.karta);
  const seq = str(ka.seq);
  if (!seq || seq !== str(frame.karta_seq)) return false;
  const theirs = str(ka.realm);
  const mine = str(frame.realm) || str(obj(frame.room).realm);
  return !theirs || !mine || theirs === mine;
}
function inviteMine(frame) {
  const fields = obj(obj(frame.line).fields);
  const target = after(str(obj(frame.line).key), "invite:");
  if (target && mineOf(frame).includes(target)) return true;
  const seat = Object.keys(obj(fields.standing)).length > 0 || !!str(fields.standing);
  const roleId = str(obj(fields.karta).id) || (seat ? "" : target);
  return (!target || target === roleId) && myRole(frame, fields);
}
function seatIs(frame, ...named2) {
  const myId = str(frame.to_standing_id);
  const myAddr = str(frame.to_standing);
  if (!myId && !myAddr) return null;
  const id = named2.map((v) => str(obj(v).id)).find(Boolean);
  if (id && myId) return id === myId;
  const addr = named2.map((v) => addresseeOf(v)?.addr.filter((a) => a !== str(obj(v).id))[0]).find(Boolean);
  if (addr) return addr === myAddr;
  return id ? false : null;
}
function addresseeOf(v) {
  if (typeof v === "string") return v ? { addr: [v], label: v } : null;
  const o = obj(v);
  const handle = str(o.handle).replace(/^@/, "");
  const standing = str(o.standing) || (handle ? `@${handle}${str(o.name) ? `:${str(o.name)}` : ""}` : str(o.name));
  const id = str(o.id);
  const label = standing || str(o.name) || id;
  const addr = [standing, id].filter(Boolean);
  return addr.length ? { addr, label } : null;
}

// js/shared/asks.ts
var ASK_KINDS = /* @__PURE__ */ new Set(["ask", "answer", "ack"]);
var INVITE_CAUSES = {
  ownerless: "inviteOwnerless",
  answer_waiting: "inviteAnswerWaiting"
};
var toOf = (fields) => obj(fields.to);
var byMe = (frame) => {
  const mine = mineOf(frame);
  const author = obj(obj(frame.line).author);
  return [str(author.id), str(author.standing)].some((a) => a && mine.includes(a));
};
var askFromPerson = (frame) => {
  const line = obj(frame.line);
  const kind2 = str(line.kind);
  const asking = ASK_KINDS.has(kind2) || kind2 === "progress" && !!str(obj(line.fields).withdraws);
  return asking && classifyOrigin(frame) === "human";
};
function askedMine(frame, fields) {
  if (byMe(frame)) return false;
  return seatIs(frame, toOf(fields).standing, frame.addressee) === true;
}
function addressedMine(frame) {
  if (frame.addressee_left === true) return false;
  return seatIs(frame, toOf(obj(obj(frame.line).fields)), frame.addressee) === true;
}
var quote = (s) => s ? words(CASE_LINE).quote(s) : "";
function formOf(fields) {
  const W4 = words(ASK);
  const form = str(fields.form);
  if (form === "yes_no") return W4.yesNo();
  if (form === "free") return W4.free();
  if (form !== "choice" || !Array.isArray(fields.options)) return "";
  const options = fields.options.map((o) => {
    const x = obj(o);
    const ctx = str(x.context);
    return `${str(x.id)} ${quote(str(x.label))}${ctx ? ` (${ctx})` : ""}`;
  }).join(", ");
  return W4.choice(need(options));
}
function askValues(kind2, line, fields) {
  if (kind2 !== "ask")
    return { reply: [str(fields.choice), quote(str(line.done))].filter(Boolean).join("; ") };
  const W4 = words(ASK);
  const to = toOf(fields);
  const k = obj(to.karta);
  const seat = addresseeOf(to.standing);
  const place = seat?.addr[0] ?? seat?.label ?? "";
  const rec4 = obj(fields.recommendation);
  return {
    to: str(k.name) || (str(k.seq) ? `#${str(k.seq)}` : ""),
    to_place: place ? W4.place(need(place)) : "",
    form: formOf(fields),
    advice: str(rec4.option) || str(rec4.why) ? W4.advice(need(str(rec4.option) || "—"), opt(" — ", rec4.why)) : ""
  };
}
function askText(kind2, cause, v) {
  const W4 = words(ASK);
  const invite = cause ? pick(INVITE_CAUSES, cause) : void 0;
  if (invite) return W4[invite](need(v.who), need(v.standing));
  if (kind2 === "progress" && str(v.withdraws))
    return W4.withdrawn(
      need(v.withdraws),
      need(v.key),
      need(v.done),
      need(v.verdict),
      need(v.author)
    );
  if (kind2 === "ask")
    return W4.ask(
      need(v.author),
      need(v.to),
      opt(" ", v.to_place),
      need(v.key),
      need(v.done),
      opt("; ", v.form),
      opt("; ", v.advice)
    );
  if (kind2 === "answer") return W4.answer(need(v.author), need(v.refers_to), need(v.reply));
  if (kind2 === "ack") return W4.ack(need(v.refers_to), opt(": ", v.reply), need(v.author));
  return void 0;
}

// js/shared/numbering.ts
var numberingOf = (frame) => frame.numbering === "case" ? "case" : "";
var numberedKey = (frame, key) => key && numberingOf(frame) ? `case:${key}` : key;

// js/shared/askmemory.ts
var baseOf = (frame) => numberedKey(
  frame,
  `${mineOf(frame)[0] ?? ""}|${str(obj(frame.room).id) || str(obj(frame.room).seq)}|${str(obj(frame.line).key)}`
);
var lineOf = (frame) => obj(frame.line);
var kindOf = (frame) => str(lineOf(frame).kind);
var numOf = (frame) => str(lineOf(frame).entry_id ?? frame.entry_id);
function openOn(store, frame) {
  const base = `${baseOf(frame)}#`;
  const out2 = [];
  for (const s of store.keys())
    if (s.startsWith(base) && !store.has(`off:${s}`)) out2.push(s.slice(base.length));
  return out2;
}
var namedOf = (frame) => {
  const kind2 = kindOf(frame);
  if (kind2 === "progress") return str(obj(lineOf(frame).fields).withdraws);
  if (kind2 === "answer") return str(lineOf(frame).refers_to) || str(frame.in_reply_to);
  return "";
};
var isOpen = (store, frame, n2) => {
  const k = `${baseOf(frame)}#${n2}`;
  return !!n2 && store.has(k) && !store.has(`off:${k}`);
};
function closesMine(store, frame) {
  if (byMe(frame) || !str(lineOf(frame).key)) return "";
  const kind2 = kindOf(frame);
  if (kind2 === "progress" || kind2 === "answer") {
    const n2 = namedOf(frame);
    return isOpen(store, frame, n2) ? n2 : "";
  }
  if (kind2 !== "ask" || askedMine(frame, obj(lineOf(frame).fields))) return "";
  return openOn(store, frame).at(-1) ?? "";
}
function noteAsk(store, frame) {
  if (!str(lineOf(frame).key)) return;
  const kind2 = kindOf(frame);
  const fields = obj(lineOf(frame).fields);
  const base = `${baseOf(frame)}#`;
  if (kind2 === "ask" && askedMine(frame, fields)) {
    const own = numOf(frame);
    if (store.has(`${base}${own}`)) return;
    for (const n2 of openOn(store, frame)) store.add(`off:${base}${n2}`);
    store.add(`${base}${own}`);
    return;
  }
  if (kind2 === "progress" || kind2 === "answer" && !byMe(frame)) {
    const n2 = namedOf(frame);
    if (isOpen(store, frame, n2)) store.add(`off:${base}${n2}`);
  } else if ((kind2 === "ack" || kind2 === "ask") && !byMe(frame))
    for (const n2 of openOn(store, frame)) store.add(`off:${base}${n2}`);
}
var ASKS_KEPT = 512;
var kept = /* @__PURE__ */ new Set();
var processAsks = {
  has: (s) => kept.has(s),
  add: (s) => {
    kept.add(s);
    for (const old of kept) {
      if (kept.size <= ASKS_KEPT) break;
      kept.delete(old);
    }
  },
  keys: () => kept
};

// js/shared/on-behalf.ts
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function personTag(user) {
  const u = typeof user === "string" ? user.trim().replace(/^@/, "") : "";
  if (!u) return "";
  return /^[\w.-]+$/.test(u) && !UUID.test(u) ? `@${u}` : u;
}
var text = (v) => typeof v === "string" ? v.trim() : "";
function signIn(fields) {
  const f = obj(fields);
  const sign = obj(f.on_behalf_of);
  const person = obj(sign.person);
  const handle = personTag(text(person.handle));
  const id = text(person.id);
  if (!handle && !id) return null;
  return { handle, id, name: text(sign.name), relays: f.relays_word === true };
}
function signOf(frame) {
  const f = obj(frame);
  const fieldsOf = (v) => obj(obj(v).line).fields;
  return signIn(fieldsOf(f)) ?? signIn(fieldsOf(f.word));
}
var personOf = (sign) => sign.handle || sign.name;
var signKey = (sign) => sign ? JSON.stringify([sign.id || sign.handle, sign.relays]) : "";
function signedAuthor(sign, seat, relayed) {
  const W4 = words(ROOM);
  const who = personOf(sign);
  if (!relayed) return W4.onBehalf(seat || "?", who);
  const person = who ? `${who} (${W4.whoHuman("")})` : W4.noHandle();
  return `${person}${W4.forwardedBy(seat || "?")}`;
}

// js/shared/room-kinds.ts
var wordSeats = (f) => [
  obj(obj(f.line).fields).to,
  obj(obj(obj(f.word).line).fields).to,
  f.addressee,
  obj(f.word).addressee
];
var NODE_OPS = {
  updated: "nodeUpdated",
  deleted: "nodeDeleted",
  undeleted: "nodeUndeleted"
};
var RULES = {
  said: "stack",
  body: "stack",
  closing: "interrupt",
  closed: "interrupt",
  objection: "interrupt",
  late_objection: "interrupt",
  invite: "mine",
  // Only the answer to the waiting seat interrupts (graph @nks/nks-dev, nodes #6655, #6868).
  ask: "batch",
  answer: "addressed",
  // An answer taken back (api, #7472): in_reply_to names the answer; it wakes the one it was given to.
  retract: "addressed",
  ack: "batch",
  progress: "batch",
  opened: "batch",
  joined: "batch",
  left: "batch",
  withdraw: "batch",
  node: "batch",
  link: "batch",
  // (graph @nks/nks-dev, node #4925)
  auto: "batch",
  // The orchestrator took the call (#12742): a platform line addressed to no one.
  taken: "batch",
  // The orchestrator refused to raise the call (#12929): a platform line addressed to no one.
  refused: "batch"
};
function authorOf(author) {
  const a = obj(author);
  const name = str(a.name);
  const standing = str(a.standing);
  if (standing) return standing;
  if (name) return name;
  return a.kind === "platform" ? words(CASE_LINE).platform() : "?";
}
function roomOf(v) {
  const r = obj(v);
  return str(r.seq) || str(r.id) || str(v);
}
function whoOf(fields) {
  const st = obj(fields.standing);
  const ka = obj(fields.karta);
  return str(st.standing) || str(st.name) || str(ka.name);
}
function kindText(kind2, v, f, pending2, aborted) {
  const W4 = words(ROOM);
  const n2 = (k) => need(v[k]);
  const lapsed = obj(obj(f.line).author).kind === "platform";
  if (pending2) return W4.saidPending(n2("author"));
  if (aborted) return lapsed ? W4.bodyLapsed(n2("refers_to")) : W4.bodyAborted(n2("refers_to"));
  if (kind2 === "auto")
    return pick(words(ROOM_AUTO), str(v.code))?.(n2("room")) ?? W4.auto(n2("code"), n2("room"));
  const ask2 = askText(kind2, str(v.cause), v);
  if (ask2 !== void 0) return ask2;
  const reasoning = opt("; ", v.reasoning);
  const op = kind2 === "node" ? pick(NODE_OPS, str(v.op)) : void 0;
  if (op) return W4[op](n2("seq"), n2("name"), reasoning);
  switch (kind2) {
    case "said":
      return W4.said(n2("author"));
    case "body":
      return W4.body(n2("refers_to"), n2("author"));
    case "closing":
      return W4.closing(n2("author"), n2("ends_at"), str(v.evidence));
    case "closed":
      return W4.closed(n2("reason"));
    case "objection":
      return W4.objection(n2("author"), n2("reason"));
    case "late_objection":
      return W4.lateObjection(n2("author"));
    case "progress":
      return W4.progress(n2("key"), n2("done"), n2("verdict"), opt(" — ", v.note), n2("author"));
    case "opened":
      return W4.opened(n2("author"));
    case "joined":
      return W4.joined(n2("who"));
    case "left":
      return W4.left(n2("who"), str(v.reason));
    case "invite":
      return W4.invite(n2("author"), n2("who"));
    case "withdraw":
      return W4.withdraw(n2("author"));
    case "retract":
      return W4.retract(n2("author"), n2("refers_to"), v.after_ack === true);
    case "node":
      return W4.node(n2("seq"), n2("name"), n2("realm"), reasoning);
    case "link":
      return W4.link(n2("room"), n2("rel"));
    case "taken":
      return W4.taken(n2("refers_to"));
    case "refused":
      return W4.refused(n2("refers_to"), str(v.reason) || str(f.reason) || "?");
    default:
      return "";
  }
}
function roomKind(frame) {
  if (!frame || typeof frame !== "object") return null;
  const f = frame;
  const ek = f.event_kind;
  if (typeof ek !== "string" || !ek.startsWith("room.")) return null;
  const kind2 = ek.slice(5);
  const line = obj(f.line);
  const fields = obj(line.fields);
  const key = str(line.key);
  const node2 = obj(fields.node);
  const cause = kind2 === "invite" ? str(fields.cause) : "";
  const authorName = authorOf(
    kind2 === "body" && Object.keys(obj(f.in_reply_to_from)).length ? f.in_reply_to_from : line.author
  );
  const sign = signOf(f);
  const relayed = !!sign?.relays && (kind2 === "said" || kind2 === "body");
  const byWhom = sign ? signedAuthor(sign, authorName, relayed) : (frame.origin ?? classifyOrigin(frame)) === "human" ? `${authorName} (${words(ROOM).whoHuman("")})` : authorName;
  const values = {
    kind: kind2,
    cause,
    author: byWhom,
    key,
    done: line.done,
    verdict: pick(words(VERDICT), str(line.verdict))?.() ?? line.verdict,
    note: line.note,
    ends_at: fields.ends_at,
    evidence: Array.isArray(fields.evidence) ? fields.evidence.map(str).join(", ") : "",
    entry_id: line.entry_id ?? f.entry_id,
    refers_to: str(line.refers_to) || str(f.in_reply_to) || str(obj(f.word).entry_id),
    reason: fields.reason,
    target: after(key, "invite:"),
    // Observed live: the invite key carries the id, the invitee's name is in the line fields (standing/karta with name).
    // Joined and left — fields.standing (a timed-out leave is written by the platform, api 0.89.6), else the author;
    // a role call by cause — fields.karta (graph @nks/nks-dev, node #6870).
    who: kind2 === "joined" || kind2 === "left" ? whoOf({ standing: fields.standing }) || byWhom : (cause ? whoOf({ karta: fields.karta }) : whoOf(fields)) || after(key, "invite:"),
    standing: str(fields.gone_standing) || addresseeOf(fields.gone_standing)?.label,
    ...ASK_KINDS.has(kind2) ? askValues(kind2, line, fields) : {},
    room: roomOf(fields.room) || after(key, "link:"),
    rel: pick(words(ROOM_REL), str(fields.rel))?.() ?? fields.rel,
    code: fields.code,
    op: fields.op,
    seq: node2.seq,
    name: node2.name,
    realm: node2.realm,
    // A node delta's reasoning is the record's body, not a field (graph @nks/nks-dev, node #6070).
    reasoning: kind2 === "node" ? line.done || f.body : void 0,
    withdraws: fields.withdraws,
    // Observed on the wire (#5893 §4.2, case №1010 [8]): line.fields.after_ack.
    after_ack: fields.after_ack === true
  };
  const W4 = words(ROOM);
  const rule = RULES[kind2];
  const author = str(values.author);
  if (!rule)
    return {
      kind: kind2,
      rule: "batch",
      words: W4.unknown(need(kind2)),
      author,
      phase: null,
      known: false
    };
  const word2 = kind2 === "said" || kind2 === "body";
  const withheld = word2 && f.body_withheld === true;
  const named2 = word2 ? wordSeats(f) : [];
  const to = word2 ? named2.map(addresseeOf).find(Boolean) ?? (withheld ? { addr: ["?"], label: "?" } : null) : null;
  if (to && (withheld || seatIs(f, ...named2) === false)) {
    const counts = kind2 === "said";
    const pair = JSON.stringify([roomOf(f.room), authorName, signKey(sign), to.addr[0]]);
    const id = need(counts ? values.entry_id : values.refers_to);
    const by = need(values.author);
    const addressee = need(to.label);
    const run = (n2) => n2 === 0 ? W4.asideBody(by, addressee, id) : n2 > 1 ? W4.asideRun(by, addressee, W4.messages(n2), id) : W4.aside(by, addressee, id);
    const aside = { pair, counts, run };
    const words3 = run(counts ? 1 : 0);
    return { kind: kind2, rule: "batch", words: words3, author, phase: null, known: true, aside };
  }
  const pending2 = kind2 === "said" && f.body_pending === true && !str(f.body) && !str(line.done);
  const aborted = kind2 === "body" && fields.aborted === true;
  let text4 = kindText(kind2, values, f, pending2, aborted);
  if (kind2 === "closing") {
    const may = Array.isArray(fields.may_object) ? fields.may_object.map((m) => typeof m === "string" ? m : str(obj(m).id)) : [];
    const myId = str(f.to_standing_id);
    const mayI = !!myId && may.includes(myId);
    text4 += "; " + (mayI ? W4.closingMay(need(values.entry_id)) : W4.closingNot());
  }
  const stack = rule === "stack" ? f.stack === "defer" ? "batch" : "interrupt" : rule === "mine" ? inviteMine(f) ? "interrupt" : "batch" : rule === "addressed" ? addressedMine(f) ? "interrupt" : "batch" : rule;
  const phase = pending2 ? "pending" : aborted ? "aborted" : null;
  const bodyInWords = !!str(line.done) && (ASK_KINDS.has(kind2) || kind2 === "progress" || kind2 === "node");
  return {
    kind: kind2,
    rule: phase ? "batch" : stack,
    words: text4,
    author,
    bodyInWords,
    phase,
    known: true
  };
}
var byKind = (frame) => roomKind(frame) !== null;
var stackOf = (frame) => roomKind(frame)?.rule ?? (frame?.stack === "defer" ? "batch" : "interrupt");

// js/shared/seats.ts
function seatsOf(f, kind2) {
  const to = obj(obj(obj(f.line).fields).to);
  if (kind2 === "said" || kind2 === "body") return wordSeats(f);
  return [
    kind2 === "ask" ? to.standing : ASK_KINDS.has(kind2) || kind2 === "retract" ? to : null,
    f.addressee
  ];
}
function seatOf(frame, kind2) {
  const f = frame;
  if (kind2 === "ask" && byMe(f)) return false;
  return seatIs(f, ...seatsOf(f, kind2));
}
var named = (v) => typeof v === "string" ? !!v : Object.keys(obj(v)).length > 0;
function namesAddress(f, kind2) {
  const fields = obj(obj(f.line).fields);
  const to = kind2 === "ask" ? obj(fields.to).standing : fields.to;
  if (named(to) || named(f.addressee)) return true;
  return (kind2 === "invite" || kind2 === "withdraw") && (named(fields.standing) || named(fields.karta));
}
function ownRecord(frame) {
  const f = frame;
  if (byMe(f)) return true;
  return f.event_kind === "room.joined" && seatIs(f, obj(obj(f.line).fields).standing) === true;
}

// js/shared/addressed.ts
var LOUD_KINDS = /* @__PURE__ */ new Set(["closing", "closed", "objection", "late_objection"]);
var addressedWords = /* @__PURE__ */ new Set();
var WORDS_KEPT = 512;
function wordKeyOf(frame) {
  const f = frame;
  const line = obj(f.line);
  const entry = roomKind(frame)?.kind === "body" ? str(line.refers_to) || str(f.in_reply_to) || str(obj(f.word).entry_id) : str(line.entry_id ?? f.entry_id);
  return numberedKey(
    frame,
    `${mineOf(f)[0] ?? ""}|${str(obj(f.room).id) || str(obj(f.room).seq)}|${entry}`
  );
}
var asideKeyOf = (frame) => `aside:${wordKeyOf(frame)}`;
function rememberWord(key) {
  addressedWords.add(key);
  for (const old of addressedWords) {
    if (addressedWords.size <= WORDS_KEPT) break;
    addressedWords.delete(old);
  }
}
var ASK_CLOSERS = /* @__PURE__ */ new Set(["ask", "answer", "ack", "progress"]);
var askDecided = /* @__PURE__ */ new Map();
function askMemory(f) {
  if (f.asks_decided === true) return "";
  const id = str(f.id) || wordKeyOf(f);
  const was = askDecided.get(id);
  if (was !== void 0) return was;
  const hit = closesMine(processAsks, f);
  noteAsk(processAsks, f);
  askDecided.set(id, hit);
  for (const old of askDecided.keys()) {
    if (askDecided.size <= WORDS_KEPT) break;
    askDecided.delete(old);
  }
  return hit;
}
function addressedToMine(frame) {
  if (!frame) return false;
  const f = frame;
  const room = obj(f.room);
  if (!str(room.seq) && !str(room.id)) return true;
  if (!byKind(frame)) return true;
  const line = obj(f.line);
  const fields = obj(line.fields);
  const rk = roomKind(frame);
  if (rk?.aside) {
    if (f.body_pending === true) rememberWord(asideKeyOf(frame));
    return false;
  }
  const closed = rk && ASK_CLOSERS.has(rk.kind) ? askMemory(f) : "";
  if (ownRecord(frame)) return false;
  const seat = rk ? seatOf(frame, rk.kind) : null;
  if (rk?.kind === "body") {
    const word2 = obj(f.word);
    if (f.addressed === false || addressedWords.has(asideKeyOf(frame))) return false;
    if (f.addressed === true || seat === true || seat === null && str(obj(obj(word2.line).fields).kind) === "important" || addressedWords.has(wordKeyOf(frame)))
      return true;
  } else if (
    // A word to me, a reply to my record without an address of its own (#5954, #6574),
    // marked important; a word in flight is remembered, since its body comes as a second
    // phase without these marks.
    seat === true || seat === null && (seatIs(f, f.in_reply_to_from) === true && !namesAddress(f, rk?.kind ?? "") || str(f.said) === "important" || str(fields.kind) === "important")
  ) {
    if (rk?.phase === "pending") rememberWord(wordKeyOf(frame));
    return true;
  }
  if (rk?.kind === "ask" && askedMine(f, fields)) return true;
  if (closed && rk?.kind === "progress") return true;
  if (closed) f.closes_mine = closed;
  if (rk && ASK_CLOSERS.has(rk.kind) && f.addressed === true) return true;
  if (rk?.kind === "invite" || rk?.kind === "withdraw") return inviteMine(f);
  if (rk && LOUD_KINDS.has(rk.kind)) return f.addressed !== false;
  if (rk && (ASK_KINDS.has(rk.kind) || rk.kind === "retract") || askFromPerson(f)) return false;
  return (frame.origin ?? classifyOrigin(frame, str(f.karta_seq) || void 0)) === "human";
}
function closedQuestion(frame) {
  return addressedToMine(frame) ? "" : frame.closes_mine ?? "";
}

// js/shared/seen.ts
var SEEN_KEEP = 5e3;
var SEEN_SLACK = 1e3;
var graphMarks = /* @__PURE__ */ new WeakMap();
function carryGraphMarks(frame, keys) {
  if (!frame || !isGraphInbox(frame) || !keys?.length) return;
  const all = [.../* @__PURE__ */ new Set([...graphMarks.get(frame) ?? [], ...keys])];
  graphMarks.set(frame, all.slice(-SEEN_KEEP));
}
var evOf = (v) => typeof v === "number" || typeof v === "string" && v ? `ev:${v}` : "";
function eventKeyOf(frame) {
  const via2 = frame?.provenance?.via;
  if (via2 === "room") return evOf(frame?.event_id);
  if (via2 !== "graph") return "";
  const body = frame?.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return "";
  return evOf(body.event_id);
}
function recordKeyOf(frame) {
  if (!frame || frame.type !== "message" || frame.repeat === true || eventKeyOf(frame)) return "";
  const f = frame;
  const room = idOf(objOf(f.room).id);
  const line = objOf(f.line);
  const entry = idOf(f.entry_id ?? line.entry_id);
  return room && entry && line.kind !== "body" ? `rec:${room}|${entry}` : "";
}
var objOf = (v) => v && typeof v === "object" ? v : {};
var idOf = (v) => typeof v === "number" || typeof v === "string" && v ? String(v) : "";
var asText = (frame) => addressedToMine(frame);
function deliveryKeys(frame, named2 = false) {
  const id = typeof frame?.id === "string" ? frame.id : "";
  const ev = frame && asText(frame) ? eventKeyOf(frame) : "";
  const mark = ev && frame?.stale === true ? `evs:${ev.slice(3)}` : ev;
  const retired = (frame && !named2 && asText(frame) ? graphMarks.get(frame) ?? [] : []).map(
    (k) => frame?.stale === true && k.startsWith("ev:") ? `evs:${k.slice(3)}` : k
  );
  const rec4 = recordKeyOf(frame);
  return [...new Set([...retired, id, mark && (named2 ? `c${mark}` : mark), rec4].filter(Boolean))];
}
function eventIn(frame, has) {
  if (frame && !asText(frame) && recordIn(frame, has)) return true;
  const ev = frame ? eventKeyOf(frame) : "";
  if (!ev || !frame) return false;
  const n2 = ev.slice(3);
  const stale = frame.stale === true;
  const keys = !asText(frame) ? [ev, `evs:${n2}`] : stale ? [ev, `evs:${n2}`, `cev:${n2}`, `cevs:${n2}`] : [ev, `cev:${n2}`];
  return keys.some(has);
}
var recordIn = (frame, has) => {
  const rec4 = recordKeyOf(frame);
  return !!rec4 && has(rec4);
};
var isTact = (frame) => frame?.provenance?.wake === "look_up";
var isLifeCheck = (frame) => frame?.provenance?.wake === "life_check";
function foldedTacts(all) {
  const tacts = all.filter((f) => isTact(f));
  const last = tacts.reduce((a, f) => a && tactAt([a]) > tactAt([f]) ? a : f, null);
  return new Set(tacts.filter((f) => f !== last));
}
var tactAt = (frames) => (frames ?? []).filter(isTact).map((f) => typeof f.received_at === "string" ? f.received_at : "").reduce((a, b) => b > a ? b : a, "");
var onlyTacts = (frames) => !!frames?.length && frames.every(isTact);
function splitBatch(all, keep3, has) {
  const folded = foldedTacts(all);
  for (const { latest, superseded: superseded2 } of graphFolds(all)) {
    for (const frame of superseded2) {
      folded.add(frame);
      carryGraphMarks(latest, [...deliveryKeys(frame), eventKeyOf(frame)].filter(Boolean));
    }
  }
  let kept4 = all.filter((f) => !folded.has(f) && !eventIn(f, has));
  for (; ; ) {
    const shown = new Set(kept4.slice(0, keep3));
    const marks = /* @__PURE__ */ new Set();
    const local = (k) => marks.has(k) || has(k);
    for (const f of kept4) if (asText(f) && recordKeyOf(f)) marks.add(recordKeyOf(f));
    const counted = /* @__PURE__ */ new Set();
    const texts = kept4.filter((f) => {
      if (!asText(f)) {
        const rec4 = recordKeyOf(f);
        if (rec4 && (counted.has(rec4) || local(rec4))) return false;
        if (rec4) counted.add(rec4);
        return true;
      }
      if (eventIn(f, local)) return false;
      for (const k of deliveryKeys(f, !shown.has(f))) marks.add(k);
      return true;
    });
    const next = texts.filter((f) => asText(f) || !eventIn(f, local));
    if (next.length < kept4.length) {
      kept4 = next;
      continue;
    }
    const on = new Set(next.slice(0, keep3));
    return {
      shown: next.slice(0, keep3),
      kept: next,
      keys: all.flatMap((f) => deliveryKeys(f, !on.has(f)))
    };
  }
}
function seenIds(seenPath) {
  try {
    return new Set(readFileSync4(seenPath, "utf8").split("\n").filter(Boolean));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function noteSeenStrict(seenPath, id, seen2) {
  if (seen2.has(id)) return;
  appendFileSync(seenPath, id + "\n");
  seen2.add(id);
  if (seen2.size > SEEN_KEEP + SEEN_SLACK) compact(seenPath, seen2);
}
function compact(seenPath, seen2) {
  const file = [...seenIds(seenPath)];
  const inFile = new Set(file);
  const tail2 = [...[...seen2].filter((x) => !inFile.has(x)), ...file].slice(-SEEN_KEEP);
  const tmp = `${seenPath}.${process.pid}.tmp`;
  writeFileSync2(tmp, tail2.join("\n") + "\n");
  renameSync(tmp, seenPath);
  seen2.clear();
  for (const x of tail2) seen2.add(x);
}

// js/bridge/build.ts
var BUILD = buildOf(import.meta.url);

// js/bridge/config.ts
var PRODUCTION_URLS = new Set(LANGS.map((l) => strip(SERVER_URLS[l])));
function strip(url) {
  return url.replace(/\/+$/, "");
}
var cfgSlot = scoped(() => ({ cfg: null }));
var CFG = new Proxy({}, {
  get: (_, k) => cfgSlot.cfg ? Reflect.get(cfgSlot.cfg, k) : void 0,
  has: (_, k) => !!cfgSlot.cfg && Reflect.has(cfgSlot.cfg, k)
});

// js/bridge/linelimit.ts
var MIB = 1024 * 1024;
var LIMIT_ENV = envName("BRIDGE_MAX_LINE_BYTES");
function lineLimit() {
  const raw = envOf(LIMIT_ENV)?.trim();
  const v = Number(raw);
  return raw && Number.isInteger(v) && v >= 0 ? v : MIB;
}
var mb = (bytes) => (bytes / MIB).toFixed(1);
function cutOf(msg) {
  if (msg.error !== void 0 && msg.error !== null) {
    const code = msg.error.code;
    const named2 = typeof code === "number" || typeof code === "string" && code.length <= 32;
    return { kind: "error", code: named2 ? code : "?" };
  }
  return msg.result?.isError === true ? { kind: "refusal" } : { kind: "result" };
}
function harnessLine(msg, log2) {
  const line = JSON.stringify(msg);
  const limit = lineLimit();
  const size = Buffer.byteLength(line, "utf8");
  if (!limit || size <= limit) return line + "\n";
  const isResponse = msg.method === void 0 && msg.id !== void 0 && msg.id !== null;
  if (!isResponse) {
    log2(
      `a ${msg.method ?? "message"} of ${size} bytes is over the harness's line limit of ${limit} — dropped`
    );
    return null;
  }
  log2(
    `the answer to ${JSON.stringify(msg.id)} is ${size} bytes, over the harness's line limit of ${limit} — refused in its place`
  );
  const refusal = {
    jsonrpc: "2.0",
    id: msg.id,
    error: {
      code: -32001,
      message: `${BRIDGE_NAME} ${BUILD}: ${words(LINE_LIMIT).tooLong(mb(size), mb(limit), cutOf(msg))}.`
    }
  };
  return JSON.stringify(refusal) + "\n";
}

// js/bridge/streams.ts
var deadStreams = /* @__PURE__ */ new WeakSet();
var out = scoped(() => ({ stream: null }));
var sessionStream = () => out.stream ?? process.stdout;
var processLog = null;
function canWrite(s) {
  return !!s && !deadStreams.has(s) && !s.destroyed && s.writable !== false;
}
var backlogged = /* @__PURE__ */ new WeakSet();
function writeTo(s, text4) {
  if (!canWrite(s)) return false;
  try {
    const fit = s.write(text4);
    if (!fit && !backlogged.has(s)) s.once("drain", () => backlogged.delete(s));
    if (fit) backlogged.delete(s);
    else backlogged.add(s);
    return true;
  } catch {
    deadStreams.add(s);
    return false;
  }
}
function log(msg) {
  const line = `[${BRIDGE_NAME} ${(/* @__PURE__ */ new Date()).toISOString()}] ${msg}
`;
  const sink = currentScope().log ?? processLog;
  if (sink) sink(line);
  else writeTo(process.stderr, line);
}
function debug(msg) {
  if (CFG?.debug) log(`debug: ${msg}`);
}
function emit(msg) {
  if (!out.stream && processLog)
    return processLog(`emit outside of a session, dropped: ${JSON.stringify(msg).slice(0, 200)}
`);
  const s = sessionStream();
  const line = s === process.stdout ? harnessLine(msg, log) : JSON.stringify(msg) + "\n";
  if (line) writeTo(s, line);
}

// js/shared/fields.ts
var FIELDS_CAPABILITY = STRUCTURED_CAPABILITY;
var FIELDS_CAPABILITIES = { experimental: { [FIELDS_CAPABILITY]: {} } };
var obj2 = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
function withAsked(initParams, key) {
  const p = obj2(initParams);
  const caps = obj2(p.capabilities);
  const exp = obj2(caps.experimental);
  if (key in exp) return p;
  return { ...p, capabilities: { ...caps, experimental: { ...exp, [key]: {} } } };
}
var withFieldsAsked = (initParams) => withAsked(initParams, FIELDS_CAPABILITY);

// js/bridge/errors.ts
var NOT_SENT = "not-sent";
var UNKNOWN = "unknown";
var UpstreamError = class extends Error {
  static NOT_SENT = NOT_SENT;
  static UNKNOWN = UNKNOWN;
  kind;
  // `presented` carries the access token the refused request actually used —
  // knowledge only the caller has. The store may have moved on since, and a
  // token a sibling has already replaced must not be blamed for this refusal.
  presented;
  // `outcome` says whether the request this error ends could ALREADY have taken
  // effect upstream. NOT_SENT — it never reached the server, so a retry is free.
  // UNKNOWN — it went out and the answer was lost, so a blind retry may write a
  // second time. Nothing between those two is honest, and saying neither is what
  // made "retry the call" dangerous: under one sentence lived both outcomes, and
  // the caller could not tell them apart. Witnessed: an update reported as failed
  // had applied, and the retry advised by that sentence collided with its own
  // first write.
  outcome;
  // `retryable` marks a network failure worth another knock from the bridge
  // itself: a connection that failed outright. A timeout is not — it already
  // spent the whole deadline, and repeating it multiplies the wait.
  retryable;
  constructor(message, kind2, presented = null, outcome = UNKNOWN, retryable = false) {
    super(message);
    this.kind = kind2;
    this.presented = presented;
    this.outcome = outcome;
    this.retryable = retryable;
  }
};
var DownError = class extends UpstreamError {
  /** How long before the bridge's next knock, on this machine's clock. */
  waitMs;
  constructor(cause, outcome, retryable, waitMs) {
    super(downMessage(cause, waitMs), "network", null, outcome, retryable);
    this.waitMs = waitMs;
  }
};
var downMessage = (cause, waitMs) => `${cause ? `${cause} — ` : "not sent — "}server unavailable — call again in about ${Math.max(1, Math.ceil(waitMs / 1e3))} s`;
var CLOSED = /* @__PURE__ */ new Set(["UND_ERR_SOCKET", "ECONNRESET", "EPIPE"]);
var closedUnder = (e) => {
  const err = e;
  return CLOSED.has(err?.code ?? "") || CLOSED.has(err?.cause?.code ?? "");
};
function errorCode(e) {
  const err = e;
  return err?.cause?.code ?? err?.code;
}
function errorMessage(e) {
  return e instanceof Error ? e.message : String(e);
}

// js/bridge/capabilities.ts
var CAPABILITIES_HEADER = "x-capabilities";
var SATELLITE_CAPABILITIES = "graph,case";
var hasSettings = () => !CFG.satellite;
var refusedWord = (why) => `the server refused the satellite's capability set ${SATELLITE_CAPABILITIES} on initialize: ${why}`;
async function withCapabilities(msg, heard, once) {
  if (msg?.method !== "initialize" || !CFG.satellite) return once(msg, heard, null);
  const named2 = (m) => {
    if (m.id !== msg.id || !m.error) return heard(m);
    const message = refusedWord(String(m.error.message ?? JSON.stringify(m.error)));
    log(message);
    heard({ ...m, error: { ...m.error, message } });
  };
  try {
    await once(msg, named2, SATELLITE_CAPABILITIES);
  } catch (e) {
    if (!(e instanceof UpstreamError) || e.kind !== "http" || e.outcome !== UpstreamError.NOT_SENT)
      throw e;
    const message = refusedWord(e.message);
    log(message);
    throw new UpstreamError(message, e.kind, e.presented, e.outcome, false);
  }
}

// js/bridge/store.ts
import { createHash as createHash4 } from "node:crypto";
import {
  appendFileSync as appendFileSync2,
  mkdirSync as mkdirSync2,
  readFileSync as readFileSync5,
  renameSync as renameSync2,
  statSync,
  unlinkSync as unlinkSync2,
  writeFileSync as writeFileSync3
} from "node:fs";
import { join as join4 } from "node:path";

// js/bridge/journal-fold.ts
var WINDOW_MS = 6e4;
var UUID2 = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
var ROOT = /\.root-[0-9a-f]{12}\b/g;
var shapeOf = (line) => line.replace(UUID2, "<id>").replace(ROOT, ".root-<id>");
function createFold(now2 = Date.now, windowMs = WINDOW_MS) {
  const open = /* @__PURE__ */ new Map();
  return (line) => {
    const t = now2();
    const out2 = [];
    for (const [shape2, s2] of open)
      if (t - s2.at >= windowMs) {
        if (s2.folded)
          out2.push(
            `repeated ${s2.folded} more time(s) within ${windowMs / 1e3} s, last: ${s2.last}`
          );
        open.delete(shape2);
      }
    const shape = shapeOf(line);
    const s = open.get(shape);
    if (s) {
      s.folded++;
      s.last = line;
      return out2;
    }
    open.set(shape, { at: t, folded: 0, last: line });
    out2.push(line);
    return out2;
  };
}
var folds = /* @__PURE__ */ new Map();
function foldInto(path, line) {
  let fold = folds.get(path);
  if (!fold) folds.set(path, fold = createFold());
  return fold(line);
}

// js/bridge/store.ts
var b64url = (buf) => Buffer.from(buf).toString("base64url");
var sha256 = (s) => createHash4("sha256").update(s).digest();
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function storePath() {
  const u = new URL(CFG.serverUrl);
  const h = b64url(sha256(u.origin + u.pathname)).slice(0, 10);
  return join4(CFG.authDir, `${u.hostname}_${h}.json`);
}
function loadStore() {
  try {
    return JSON.parse(readFileSync5(storePath(), "utf8"));
  } catch {
    return {};
  }
}
function saveStore(patch) {
  mkdirSync2(CFG.authDir, { recursive: true, mode: 448 });
  const next = {
    ...loadStore(),
    ...patch,
    server_url: CFG.serverUrl,
    updated_at: (/* @__PURE__ */ new Date()).toISOString()
  };
  const tmp = `${storePath()}.tmp-${process.pid}`;
  try {
    writeFileSync3(tmp, JSON.stringify(next, null, 2), { mode: 384 });
    renameSync2(tmp, storePath());
  } catch (e) {
    try {
      unlinkSync2(tmp);
    } catch {
    }
    throw e;
  }
  return next;
}
function serverCachePath() {
  return storePath() + ".server-answers" + (hasSettings() ? "" : ".graph-case");
}
function loadServerCache() {
  try {
    return JSON.parse(readFileSync5(serverCachePath(), "utf8"));
  } catch {
    return {};
  }
}
function saveServerCache(patch) {
  try {
    mkdirSync2(CFG.authDir, { recursive: true, mode: 448 });
    const tmp = `${serverCachePath()}.tmp-${process.pid}`;
    writeFileSync3(tmp, JSON.stringify({ ...loadServerCache(), ...patch }), { mode: 384 });
    renameSync2(tmp, serverCachePath());
  } catch {
  }
}
function grantLogPath() {
  return join4(CFG.authDir, "grant.log");
}
function grantLog(msg) {
  appendJournal(grantLogPath(), msg);
}
function rotateJournal(path, max) {
  try {
    if (statSync(path).size > max) renameSync2(path, `${path}.1`);
  } catch {
  }
}
function appendJournal(path, msg) {
  try {
    const lines = foldInto(path, msg);
    if (!lines.length) return;
    mkdirSync2(CFG.authDir, { recursive: true, mode: 448 });
    rotateJournal(path, 128e3);
    const at3 = `${(/* @__PURE__ */ new Date()).toISOString()} pid=${process.pid} ${BUILD}`;
    appendFileSync2(path, lines.map((l) => `${at3} ${l}
`).join(""), { mode: 384 });
  } catch {
  }
}
function standingsLogPath() {
  return join4(CFG.authDir, "standings.log");
}
function standingLog(msg) {
  appendJournal(standingsLogPath(), msg);
}
function downPath() {
  return storePath() + ".down";
}
function downProbeLockPath() {
  return storePath() + ".down.probe";
}
function loadDown() {
  try {
    const rec4 = JSON.parse(readFileSync5(downPath(), "utf8"));
    return Number.isFinite(rec4?.step) && Number.isFinite(rec4?.notBefore) ? rec4 : null;
  } catch {
    return null;
  }
}
function saveDown(rec4) {
  try {
    mkdirSync2(CFG.authDir, { recursive: true, mode: 448 });
    const tmp = `${downPath()}.tmp-${process.pid}`;
    writeFileSync3(tmp, JSON.stringify(rec4), { mode: 384 });
    renameSync2(tmp, downPath());
  } catch {
  }
}
function clearDown() {
  try {
    unlinkSync2(downPath());
  } catch {
  }
}

// js/bridge/clock.ts
var SKEW_NOISE_MS = 5e3;
var SKEW_MATERIAL_MS = 3e4;
var clockSkewMs = null;
function skewMs() {
  if (clockSkewMs === null) {
    const s = Number(loadStore().clock_skew_ms);
    clockSkewMs = Number.isFinite(s) ? s : 0;
  }
  return clockSkewMs;
}
function noteServerDate(res) {
  const d = Date.parse(res?.headers?.get("date") || "");
  if (!Number.isFinite(d)) return;
  const measured = d - Date.now();
  const skew = Math.abs(measured) < SKEW_NOISE_MS ? 0 : measured;
  const prev = skewMs();
  clockSkewMs = skew;
  if (Math.abs(skew - prev) >= SKEW_MATERIAL_MS) {
    try {
      saveStore({ clock_skew_ms: skew });
    } catch {
    }
    grantLog(
      skew === 0 ? "machine clock is back in step with the server" : `machine clock is ${Math.round(Math.abs(skew) / 1e3)}s ${skew > 0 ? "behind" : "ahead of"} the server — token hours are judged by the server's clock (fix NTP to stop paying a 401 per rotation)`
    );
  }
}

// js/shared/seam-entrance.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { linkSync as linkSync2, mkdirSync as mkdirSync3, readFileSync as readFileSync6, renameSync as renameSync3, unlinkSync as unlinkSync3, writeFileSync as writeFileSync4 } from "node:fs";
var ownPidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
var readLock = (path) => {
  try {
    return JSON.parse(readFileSync6(path, "utf8"));
  } catch {
    return null;
  }
};
function takeFileLock(path, staleMs) {
  const token = `${process.pid}-${randomBytes2(8).toString("hex")}`;
  const body = JSON.stringify({ pid: process.pid, token, started_at: Date.now() });
  const release = () => {
    if (readLock(path)?.token === token) {
      try {
        unlinkSync3(path);
      } catch {
      }
    }
  };
  const claim = () => {
    const tmp = `${path}.${token}`;
    writeFileSync4(tmp, body, { mode: 384 });
    try {
      linkSync2(tmp, path);
      return true;
    } catch (e) {
      if (e.code === "EEXIST") return false;
      throw e;
    } finally {
      try {
        unlinkSync3(tmp);
      } catch {
      }
    }
  };
  try {
    if (claim()) return { held: true, release };
    const held = readLock(path);
    if (held && ownPidAlive(held.pid) && Date.now() - held.started_at < staleMs)
      return { held: false, fault: null, holder: { pid: held.pid, started_at: held.started_at } };
    const mistake = carryAwayStale(path, held?.token);
    if (mistake) return { held: false, fault: mistake.putBack ? null : mistake.word };
    return claim() ? { held: true, release } : { held: false, fault: null };
  } catch (e) {
    return { held: false, fault: `${path}: ${e.message}` };
  }
}
function carryAwayStale(path, staleToken) {
  const away = `${path}.stale-${process.pid}-${randomBytes2(6).toString("hex")}`;
  try {
    renameSync3(path, away);
  } catch {
    return null;
  }
  if (readLock(away)?.token !== staleToken) {
    try {
      linkSync2(away, path);
    } catch {
      return {
        putBack: false,
        word: `a live lock was carried away by mistake and could not be put back (${path} is taken again); it is left as ${away}`
      };
    }
    try {
      unlinkSync3(away);
    } catch {
    }
    return {
      putBack: true,
      word: `a live lock was carried away by mistake and put back — ${path} is held`
    };
  }
  try {
    unlinkSync3(away);
  } catch {
  }
  return null;
}

// js/bridge/downwindow.ts
var NET_BACKOFF_MS = (process.env[envName("BRIDGE_NET_BACKOFF_MS")] || "1000,2000,4000").split(",").map(Number).filter((n2) => Number.isFinite(n2) && n2 >= 0);
var DOWN_CAP_MS = 6e4;
function downStepMs(failures) {
  const last = NET_BACKOFF_MS.length - 1;
  if (last < 0) return DOWN_CAP_MS;
  const doubling = 2 ** Math.min(600, Math.max(0, failures - last));
  return Math.min(DOWN_CAP_MS, NET_BACKOFF_MS[Math.min(failures, last)] * doubling);
}
var PROBE_WAIT_MS = 2e3;
var FREE = {
  probe: false,
  release: () => {
  }
};
function admit() {
  const rec4 = loadDown();
  if (!rec4) return { refused: false, knock: FREE };
  const left = rec4.notBefore - Date.now();
  if (left > 0) return { refused: true, waitMs: left };
  const lock = takeFileLock(downProbeLockPath(), 2 * CFG.timeoutMs + 5e3);
  if (!lock.held) {
    if (lock.fault === null) return { refused: true, waitMs: PROBE_WAIT_MS };
    log(`down window: the probe lock is out of reach (${lock.fault}) — knocking anyway`);
  } else log("down window: its time is up — this knock is the machine's one probe");
  return {
    refused: false,
    knock: { probe: true, release: lock.held ? lock.release : FREE.release }
  };
}
var afterAnswer = [];
var onAnswered = (f) => void afterAnswer.push(f);
function answered(knock) {
  try {
    if (knock.probe && loadDown()) {
      log("the server answers again — the down window is closed");
      clearDown();
    }
  } finally {
    knock.release();
  }
  for (const f of afterAnswer) f();
}
function failed(knock, retryAfterMs2) {
  try {
    const now2 = Date.now();
    const rec4 = loadDown();
    if (rec4 && !knock.probe) {
      const notBefore = Math.max(rec4.notBefore, now2 + retryAfterMs2);
      if (notBefore > rec4.notBefore) saveDown({ ...rec4, notBefore });
      return Math.max(0, notBefore - now2);
    }
    const pause = Math.max(Math.random() * downStepMs(rec4?.step ?? 0), retryAfterMs2);
    saveDown({ step: (rec4?.step ?? 0) + 1, notBefore: now2 + pause, since: rec4?.since ?? now2 });
    log(`the server is down for the machine — no bridge knocks for ${Math.round(pause)}ms`);
    return pause;
  } finally {
    knock.release();
  }
}
var DOWN_HTTP = /* @__PURE__ */ new Set([502, 503, 504]);
var NEVER_LEFT = /* @__PURE__ */ new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ERR_SOCKET_BAD_PORT",
  "ConnectionRefused"
]);
function retryAfterMs(header, body) {
  const h = (header ?? "").trim();
  const fromHeader = /^\d+(?:\.\d+)?$/.test(h) ? Number(h) * 1e3 : (Date.parse(h) || 0) - Date.now();
  let inner = 0;
  try {
    const view = JSON.parse(body);
    const secs = Number(view?.errors?.[0]?.data?.retry_after_secs);
    inner = Number.isFinite(secs) ? secs * 1e3 : 0;
  } catch {
  }
  return Math.max(0, fromHeader, inner);
}
function downHttp(knock, status, body, retryAfter) {
  return new DownError(
    `upstream HTTP ${status}: ${body}`,
    UpstreamError.UNKNOWN,
    false,
    failed(knock, retryAfter)
  );
}

// js/bridge/handshake.ts
var boundByHandshake = (answer) => {
  const sign = (answer?.result?.capabilities?.experimental ?? {})[STANDING_CAPABILITY];
  return sign?.bound === true && sign.opened !== true;
};

// js/bridge/hints.ts
import { randomBytes as randomBytes3 } from "node:crypto";
import { readFileSync as readFileSync9, rmSync, writeFileSync as writeFileSync6 } from "node:fs";

// js/shared/hints.ts
var node = (n2) => /^\d+$/.test(n2) ? `#${n2}` : n2;
var flat = (s) => s.replace(/\s+/g, "");
var hintLine = (h, repeat = false) => `[${h.id}] ${repeat ? `${words(HINTS).again()}: ` : ""}${h.text}`;
function seal(body) {
  let h = 2166136261;
  for (const ch of flat(body)) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}
function hintsText(hints, repeats = /* @__PURE__ */ new Set(), stamp = "") {
  const by = new Map(hints.map((h) => [h.id, h]));
  if (!by.size) return "";
  const W4 = words(HINTS);
  const lines = [];
  for (const h of by.values()) {
    lines.push(`— ${hintLine(h, repeats.has(h.id))}`);
    if (h.nodes.length && !/#\d/.test(h.text)) lines.push(W4.nodes(h.nodes.map(node).join(", ")));
  }
  const body = lines.join("\n");
  const mark = /^[0-9a-f]{1,8}$/.test(stamp) ? `${stamp}-` : "";
  return `${W4.head()} ⟨${mark}${seal(mark + body)}⟩
${body}`;
}
var esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var SEALED = new RegExp(
  `(?:${LANGS.map((l) => esc(HINTS[l].head())).join("|")})\\s*⟨((?:[0-9a-f]{1,8}-)?)([0-9a-f]{8})⟩`,
  "g"
);
function sealed(text4) {
  for (const m of [...text4.matchAll(SEALED)].reverse())
    if (seal(m[1] + text4.slice(m.index + m[0].length)) === m[2])
      return { at: m.index, seal: m[1] + m[2] };
  return null;
}
var sealOf = (text4) => sealed(text4)?.seal ?? null;

// js/delivery/case-label.ts
function caseRealm(label, realm) {
  return realm ? `${label} (realm=${JSON.stringify(realm)})` : label;
}

// js/shared/clock-notices.ts
var rec = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
var text2 = (v) => typeof v === "string" && v.length > 0 && v.length <= 256 && [...v].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127) ? v : null;
var number = (v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;
var bool = (v) => typeof v === "boolean" ? v : null;
var timestamp = (v) => {
  const s = text2(v);
  return s && /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
    s
  ) && Number.isFinite(Date.parse(s)) && (/* @__PURE__ */ new Date(`${s.slice(0, 10)}T00:00:00Z`)).toISOString().slice(0, 10) === s.slice(0, 10) ? s : null;
};
function kind(frame) {
  const p = frame.provenance;
  return frame.type === "message" && p?.via === "platform" && p.auth === "none" && (p.notice === "card_unanswered" || p.notice === "line_due") ? p.notice : null;
}
function deliveryOf(v) {
  const d = rec(v);
  if (!Array.isArray(d.fronts)) return null;
  const fronts = [];
  let malformed = 0;
  for (const e of d.fronts) {
    const x = rec(e);
    const name = x.front === null ? null : text2(x.front);
    const taken = bool(x.taken);
    if (taken === null || name === null && x.front !== null) malformed++;
    else fronts.push({ front: name, taken });
  }
  return { fronts, malformed, read: text2(d.read) };
}
function dataOf(frame, notice) {
  const d = rec(frame.provenance?.notice_data);
  const r = rec(d.room);
  const who = rec(notice === "card_unanswered" ? d.to : d.holder);
  const seat = {
    standing_id: text2(who.standing_id),
    standing: text2(who.standing),
    karta_seq: number(who.karta_seq)
  };
  const person = notice === "card_unanswered" && who.kind === "person";
  return {
    room: { id: text2(r.id), number: number(r.number), realm: text2(r.realm) },
    entry_id: number(d.entry_id),
    key: text2(d.key),
    ...notice === "card_unanswered" ? person ? {
      to: { ...seat, kind: "person" },
      last_act_at: timestamp(d.last_act_at),
      delivery: deliveryOf(d.delivery)
    } : {
      to: seat,
      listening: bool(d.listening),
      last_act_at: timestamp(d.last_act_at),
      role_called: bool(d.role_called)
    } : { holder: seat, due_at: timestamp(d.due_at), escalated: bool(d.escalated) }
  };
}
function clockNoticeFrame(frame) {
  const notice = kind(frame);
  if (!notice) return frame;
  return {
    ...frame,
    body: "",
    provenance: { ...frame.provenance, notice_data: dataOf(frame, notice) }
  };
}
function clockNoticeText(frame) {
  const notice = kind(frame);
  if (!notice) return "";
  const d = dataOf(frame, notice);
  const seat = "to" in d ? d.to : d.holder;
  return words(FRAME_TEXT).clockNotice(notice, {
    room: d.room.number,
    roomId: d.room.id,
    realm: d.room.realm,
    entry: d.entry_id,
    key: d.key,
    standing: seat?.standing ?? null,
    standingId: seat?.standing_id ?? null,
    karta: seat?.karta_seq ?? null,
    listening: "listening" in d ? d.listening : null,
    lastAct: "last_act_at" in d ? d.last_act_at : null,
    roleCalled: "role_called" in d ? d.role_called : null,
    due: "due_at" in d ? d.due_at : null,
    escalated: "escalated" in d ? d.escalated : null,
    person: "delivery" in d ? { delivery: d.delivery } : null
  });
}

// js/shared/frame-format.ts
var COMPACT_COUNTS_CAPABILITY = "compact-counts";
var COMPACT_COUNTS = { [COMPACT_COUNTS_CAPABILITY]: { version: 1 } };
var format = scoped(() => ({ compact: true }));
var compactCounts = () => format.compact;

// js/shared/keyfold.ts
var rec2 = (v) => v && typeof v === "object" ? v : {};
var idOf2 = (v) => typeof v === "number" || typeof v === "string" && v ? String(v) : "";
function superseded(frames) {
  const last = /* @__PURE__ */ new Map();
  const out2 = /* @__PURE__ */ new Set();
  frames.forEach((f, i) => {
    const r = f;
    const line = rec2(r.line);
    const key = typeof line.key === "string" ? line.key : "";
    if (line.kind !== "progress" || !key || line.verdict === "bad" || addressedToMine(f)) return;
    const k = `${idOf2(rec2(r.room).id) || idOf2(rec2(r.room).seq)}|${key}`;
    const e = Number(r.entry_id ?? line.entry_id);
    const at3 = Number.isFinite(e) ? e : i;
    const was = last.get(k);
    if (!was) return void last.set(k, { frame: f, at: at3 });
    if (at3 >= was.at) {
      out2.add(was.frame);
      last.set(k, { frame: f, at: at3 });
    } else out2.add(f);
  });
  return out2;
}

// js/shared/open-cards.ts
var MAX_ITEMS = 5;
var repeatNumber = (n2) => typeof n2 === "number" && Number.isSafeInteger(n2) && n2 > 0 ? n2 : null;
function cardFrame(frame) {
  if (!frame) return null;
  frame = clockNoticeFrame(frame);
  const checked = {};
  if (Object.hasOwn(frame, "my_open_cards")) checked.my_open_cards = openCards(frame.my_open_cards);
  if (Object.hasOwn(frame, "repeat")) checked.repeat = frame.repeat === true;
  if (Object.hasOwn(frame, "repeat_n")) checked.repeat_n = repeatNumber(frame.repeat_n);
  return Object.keys(checked).length ? { ...frame, ...checked } : frame;
}
var cardRepeatText = (frame) => {
  if (frame.repeat !== true) return "";
  return words(FRAME_TEXT).cardRepeat(repeatNumber(frame.repeat_n));
};
var orNull = (v, read2) => v === null || v === void 0 ? null : read2(v) ?? void 0;
function card(value) {
  const c = rec(value);
  const r = rec(c.room);
  const a = rec(c.asker);
  const [id, num, realm] = [text2(r.id), number(r.number), text2(r.realm)];
  const [entry, key, at3] = [number(c.entry_id), text2(c.key), timestamp(c.asked_at)];
  const standing_id = orNull(a.standing_id, text2);
  const standing = orNull(a.standing, text2);
  const karta_seq = orNull(a.karta_seq, number);
  if (!id || !num || !realm || !entry || !key || !at3 || c.asker !== a) return null;
  if (standing_id === void 0 || standing === void 0 || karta_seq === void 0) return null;
  return {
    room: { id, number: num, realm },
    entry_id: entry,
    key,
    asked_at: at3,
    asker: { standing_id, standing, karta_seq }
  };
}
function itemsOf(v) {
  const before = number(v.malformed_items) ?? 0;
  if (v.items === void 0) return before ? { malformed_items: before } : {};
  const list = Array.isArray(v.items) ? v.items : null;
  const items = (list ?? []).slice(0, MAX_ITEMS).flatMap((x) => card(x) ?? []);
  const bad = before + (list ? list.length - items.length : 1);
  return bad ? { items, malformed_items: bad } : { items };
}
function openCards(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value;
  const { count, oldest_at: at3 } = v;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return null;
  if (count === 0) return at3 === null ? { count, oldest_at: null, ...itemsOf(v) } : null;
  const oldest = timestamp(at3);
  return oldest ? { count, oldest_at: oldest, ...itemsOf(v) } : null;
}
var openCardsText = (frame) => {
  const value = frame.my_open_cards;
  const cards = openCards(value);
  const T5 = words(FRAME_TEXT);
  const lines = [
    T5.openCards(cards?.count ?? null, cards?.oldest_at ?? null, value !== void 0 && !cards)
  ];
  for (const c of cards?.items ?? [])
    lines.push(
      T5.openCard({
        room: caseRealm(`№${c.room.number}`, c.room.realm),
        entry: c.entry_id,
        key: c.key,
        standing: c.asker.standing,
        karta: c.asker.karta_seq,
        askedAt: c.asked_at
      })
    );
  if (cards?.malformed_items) lines.push(T5.cardsMalformed(cards.malformed_items));
  return lines.join("\n");
};
var cardsIn = (frames) => frames.length ? openCardsText(frames[frames.length - 1]) : "";
var hasCards = (text4, cards) => `
${text4}
`.includes(`
${cards}
`);

// js/shared/frame-text.ts
var W = () => words(ROOM);
var T = () => words(FRAME_TEXT);
var CAPTION_REPLY = /* @__PURE__ */ new Set(["body", "answer", "ack", "retract", "taken", "refused"]);
var rec3 = (v) => v && typeof v === "object" ? v : {};
var idOf3 = (v) => typeof v === "number" || typeof v === "string" && v ? String(v) : "";
var ZACHIN = 40;
function groupKey(f) {
  const c = caseOf(f);
  return c ? JSON.stringify([c.realm, c.room]) : idOf3(f.id) || "?";
}
function casesOf(frames) {
  const by = /* @__PURE__ */ new Map();
  for (const f of frames) {
    const key = groupKey(f);
    const got = by.get(key);
    if (got) got.push(f);
    else by.set(key, [f]);
  }
  return [...by.values()];
}
function caseOf(frame) {
  const f = frame;
  const room = rec3(f.room);
  const n2 = idOf3(room.seq) || idOf3(room.id);
  if (!n2) return null;
  const z = typeof room.zachin === "string" ? [...room.zachin.trim()] : [];
  const zachin = z.length > ZACHIN ? z.slice(0, ZACHIN).join("") + "…" : z.join("");
  const realm = idOf3(room.realm) || idOf3(f.realm);
  return { room: n2, zachin, realm };
}
var caseKey = (frame) => caseOf(frame)?.room ?? "";
function caseHead(frame, withZachin, realm) {
  const c = caseOf(frame);
  if (!c) return "";
  const no = caseRealm(W().case(need(c.room)), c.realm || realm);
  return withZachin && c.zachin ? `${no} «${c.zachin}»` : no;
}
function userTag(user) {
  const tag = personTag(user);
  return tag ? ` ${tag}` : "";
}
function whoOf2(frame, withPlace) {
  const p = frame.provenance ?? {};
  const origin2 = frame.origin ?? classifyOrigin(frame);
  if (origin2 === "platform") return W().whoPlatform();
  const sign = signOf(frame);
  if (sign) return signedAuthor(sign, p.from_standing ?? "", sign.relays);
  if (p.via === "graph" && p.from_karta_seq == null && !p.from_standing) return W().whoGraph();
  const place = withPlace && p.from_standing ? ` (${p.from_standing})` : "";
  if (origin2 === "human") {
    const user = typeof p.user === "string" ? p.user.trim().replace(/^@/, "") : "";
    const seat = (p.from_standing ?? "").trim();
    const repeats = !!user && !seat.includes(":") && seat.replace(/^@/, "") === user;
    return W().whoHuman(userTag(p.user)) + (repeats ? "" : place);
  }
  const karta = p.from_karta_seq;
  if (karta == null) return p.from_standing ?? "";
  return (origin2 === "sibling" ? W().whoSibling : W().whoRole)(need(karta)) + place;
}
function textOf(frame) {
  const rk = roomKind(frame);
  if (rk?.aside || rk?.bodyInWords) return "";
  const b = frame.body;
  return typeof b === "string" ? b : b === void 0 ? "" : JSON.stringify(b);
}
function tail(frame, withReply) {
  const f = frame;
  const parts2 = [];
  const to = idOf3(f.in_reply_to) || idOf3(frame.provenance?.in_reply_to);
  if (withReply && to) parts2.push(W().replyTo(need(to)));
  if (frame.stale === true) parts2.push(W().stale());
  const repeat = cardRepeatText(frame);
  if (repeat) parts2.push(repeat);
  if (typeof frame.body_read === "string" && frame.body_read !== "history")
    parts2.push(W().bodyRead(need(frame.body_read)));
  return parts2.length ? `, ${parts2.join(", ")}` : "";
}
var markFrame = (text4) => `${FRAME_MARK} ${text4}`;
function directWordReply(frame, origin2) {
  if (!isDirectWord({ ...frame, origin: origin2 })) return "";
  const person = origin2 === "human";
  const f = frame;
  const p = rec3(frame.provenance);
  const karta = idOf3(p.from_karta_seq) || (person ? idOf3(p.user_karta_seq) : "");
  const missing = {
    realm: !idOf3(f.realm),
    karta: !karta,
    standing: !idOf3(p.from_standing),
    id: !idOf3(frame.id)
  };
  return Object.values(missing).every((x) => !x) ? T().directWordReply(need(f.realm), need(karta), need(p.from_standing), need(frame.id)) : T().noReplyAddress(missing, person);
}
function frameToText(frame, raw, withCase = true, realm) {
  if (frame && realm && caseOf(frame) && !caseOf(frame)?.realm) frame = { ...frame, realm };
  const text4 = frameText(frame, raw, withCase, realm);
  if (!frame || !withCase) return text4;
  const cards = openCardsText(frame);
  return hasCards(text4, cards) ? text4 : `${text4}
${cards}`;
}
function frameText(frame, raw, withCase, realm) {
  if (!frame) return raw;
  const notice = clockNoticeText(frame);
  if (notice) return notice;
  const f = frame;
  const origin2 = frame.origin ?? classifyOrigin(frame);
  const text4 = textOf(frame);
  const c = caseOf(frame);
  if (c) {
    if (!addressedToMine(frame)) return caseCountLine([frame]);
    const rk = roomKind(frame);
    const line = rec3(f.line);
    const entry = idOf3(f.entry_id) || idOf3(line.entry_id);
    const words3 = rk ? rk.words : W().legacy(need(f.kind), typeof f.stack === "string" ? f.stack : "");
    const author = rk?.author && !words3.includes(rk.author) ? rk.author : "";
    const who = rk || origin2 === "platform" ? "" : whoOf2(frame, false);
    const by = [author, who].filter(Boolean).join(", ");
    const withReply = !rk || !CAPTION_REPLY.has(rk.kind);
    const label = [withCase ? caseHead(frame, true, realm) : "", entry ? `[${entry}]` : ""];
    const head = `${[...label.filter(Boolean), words3].join(" ")}${by ? ` — ${by}` : ""}${tail(frame, withReply)}`;
    const lines2 = [head];
    if (text4 && (signOf(frame) || !words3.includes(text4.trim()))) lines2.push(text4);
    return lines2.join("\n");
  }
  const lines = [`${whoOf2(frame, true) || "?"}${tail(frame, true)}`];
  if (text4) lines.push(text4);
  const reply = directWordReply(frame, origin2);
  if (reply) lines.push(reply);
  if (isLifeCheck(frame)) lines.push(T().lifeCheckSeat(warnedSeat(frame)), T().lifeCheckReply());
  return lines.join("\n");
}
var warnedSeat = (frame) => typeof frame.to_standing === "string" ? frame.to_standing.replace(/^.*:/, "") : "";
function batchLine(frame, run, withZachin = true, withCase = true, realm) {
  const notice = clockNoticeText(frame);
  if (notice) return notice;
  const f = frame;
  const rk = roomKind(frame);
  const head = withCase ? caseHead(frame, withZachin, realm) : "";
  const pre = head ? `${head} ` : "";
  if (rk?.aside) return pre + (run === void 0 ? rk.words : rk.aside.run(run));
  const line = rec3(f.line);
  const e = f.entry_id ?? line.entry_id ?? f.id;
  const entry = typeof e === "number" || typeof e === "string" ? e : "?";
  const words3 = (rk?.words ?? T().frame(typeof f.id === "string" ? f.id : "?")).replace(/\s+/g, " ").trim();
  const author = rk?.author && !words3.includes(rk.author) ? ` — ${rk.author}` : "";
  const text4 = textOf(frame).replace(/\s+/g, " ").trim();
  const dup = !!text4 && !signOf(frame) && words3.includes(text4);
  return `${pre}[${entry}] ${words3}${author}${tail(frame, !rk || !CAPTION_REPLY.has(rk.kind))}${text4 && !dup ? `: ${text4}` : ""}`;
}
function batchShown(frames) {
  const seen2 = /* @__PURE__ */ new Set();
  return frames.flatMap((f) => {
    if (f.type === "hello" || !addressedToMine(f)) return [];
    const key = caseKey(f);
    const first = !seen2.has(key);
    seen2.add(key);
    return [{ frame: f, text: (withCase) => batchLine(f, void 0, first, withCase) }];
  });
}
var textShown = (frames, cap) => frames.filter((f) => addressedToMine(f)).map((f) => ({
  frame: f,
  text: (withCase) => {
    const t = [...frameText(f, JSON.stringify(f), withCase)];
    return t.length > cap ? t.slice(0, cap).join("") + "…" : t.join("");
  }
}));
var batchText = (counted, frames = counted) => underCounts(counted, batchShown(frames)).join("\n");
function underCounts(counted, shown, incomplete = false, cardFrames = [
  ...counted,
  ...shown.map((s) => s.frame).filter((f) => !counted.includes(f))
]) {
  const lines = groupedCounts(counted, shown, incomplete);
  const cards = cardsIn(cardFrames);
  return cards && !lines.some((line) => hasCards(line, cards)) ? [...lines, cards] : lines;
}
function groupedCounts(counted, shown, incomplete) {
  const groups = casesOf(counted).filter((group) => caseOf(group[0]));
  const placed = /* @__PURE__ */ new Set();
  const under = (group) => {
    const key = groupKey(group[0]);
    return shown.filter((s) => caseOf(s.frame) && groupKey(s.frame) === key).map((s) => (placed.add(s), s.text(false)));
  };
  const rest = () => shown.filter((s) => !placed.has(s)).map((s) => s.text(true));
  if (!groups.length) return rest();
  if (!compactCounts())
    return [...groups.flatMap((g) => [legacyCountLine(g, incomplete), ...under(g)]), ...rest()];
  if (groups.length === 1 && !incomplete)
    return [caseCountLine(groups[0]), ...under(groups[0]), ...rest()];
  const pointer = incomplete ? T().inFull("") : batchPointer(groups.flat());
  if (groups.length === 1)
    return [`${countText(groups[0], true)}; ${pointer}.`, ...under(groups[0]), ...rest()];
  return [...groups.flatMap((g) => [countText(g, true), ...under(g)]), `${pointer}.`, ...rest()];
}
function countsWithShown(counted, shown) {
  const asCount = shown.filter((s) => caseOf(s.frame) && !addressedToMine(s.frame));
  const lines = shown.filter((s) => !asCount.includes(s));
  const all = [...counted, ...asCount.map((s) => s.frame).filter((f) => !counted.includes(f))];
  if (!all.length) return lines.map((s) => s.text(true));
  const extra = lines.map((s) => s.frame).filter((f) => caseOf(f) && !all.includes(f));
  return underCounts([...all, ...extra], lines);
}
function closingOf(frame) {
  const n2 = closedQuestion(frame);
  if (!n2) return "";
  const rk = roomKind(frame);
  const to = rec3(rec3(rec3(rec3(frame).line).fields).to);
  if (rk?.kind !== "ask") return T().askAnswered(n2, need(rk?.author));
  const seat = addresseeOf(to.standing)?.label || idOf3(rec3(to.karta).name);
  return T().askMoved(n2, need(seat));
}
function caseCountLine(frames) {
  const count = countText(frames, false);
  if (!compactCounts()) return legacyCountLine(frames, false);
  return count ? `${count}; ${batchPointer(frames)}.` : "";
}
function legacyCountLine(frames, incomplete) {
  const count = countText(frames, false);
  if (!count) return "";
  const yours = frames.some((f) => addressedToMine(f)) ? "; " : T().noneYours();
  return count + yours + (incomplete ? T().inFull("") : batchPointer(frames)) + ".";
}
function countText(frames, withCursor) {
  const c = frames.length ? caseOf(frames[0]) : null;
  if (!c) return "";
  const mineN = frames.filter((f) => addressedToMine(f)).length;
  const gone = superseded(frames).size;
  const head = caseHead(frames[0], true);
  const cursor = withCursor ? cursorOf(frames) : null;
  const n2 = frames.length - gone;
  return T().count(head, n2, mineN) + (gone ? T().supersededLines(gone) : "") + frames.map(closingOf).join("") + (cursor ? ` · realm=${JSON.stringify(cursor.realm)}, since=${cursor.since}` : "");
}
function cursorOf(frames) {
  const first = frames[0];
  const c = first && caseOf(first);
  if (!c?.realm) return null;
  const room = rec3(first.room);
  const entries = frames.map((f) => idOf3(f.entry_id ?? rec3(f.line).entry_id));
  if (entries.some((e) => !e || !Number.isSafeInteger(Number(e)) || Number(e) < 1)) return null;
  return {
    realm: c.realm,
    room: JSON.stringify(String(room.seq ?? room.id)),
    // a string, as the tool takes it (#335)
    since: Math.min(...entries.map(Number)) - 1
  };
}
function batchPointer(frames) {
  const cursors = casesOf(frames).map(cursorOf);
  const c = cursors[0];
  if (!c || cursors.some((cursor) => !cursor)) return T().inFull("");
  if (cursors.length > 1)
    return T().inFull(T().caseHistory('realm=R, action="history", room="N"', "S"));
  return T().inFull(
    T().caseHistory(`realm=${JSON.stringify(c.realm)}, action="history", room=${c.room}`, c.since)
  );
}

// js/shared/stalebatch.ts
var STALE_BURST_KEEP = 20;
var BODY_CAP = 800;
var shownOf = (frames, body) => body.shown.filter((i) => Number.isSafeInteger(i) && i >= 0).map((i) => frames[i]).filter((f) => f?.type === "message");
function batchBodyText(frames, body, riding = []) {
  const shown = shownOf(frames, body);
  const bodies = underCounts(
    [...riding, ...shown],
    textShown(shown, BODY_CAP),
    body.incomplete,
    frames
  );
  return [body.head, ...bodies].filter(Boolean).join("\n\n");
}
function ridesIn(riding, frames, body) {
  const cases = new Set(shownOf(frames, body).map(caseKey).filter(Boolean));
  return riding.some((f) => cases.has(caseKey(f)));
}
function staleBatch(all, has, riding = [], headed = true) {
  const { shown: frames, kept: kept4, keys } = splitBatch(all, STALE_BURST_KEEP, has);
  const count = kept4.length;
  if (!count) return { text: "", keys };
  const body = {
    // Headless or not, a batch that did not fit whole says what was left out.
    head: headed || count > frames.length ? words(STALE).head(count, frames.length) : "",
    shown: frames.map((f) => all.indexOf(f)),
    incomplete: count > frames.length
  };
  return { text: batchBodyText(all, body, ridingOf(riding, frames, has)), keys, body };
}
function ridingOf(riding, frames, has) {
  const own = new Set(frames.flatMap((f) => deliveryKeys(f)));
  return riding.filter((f) => !frames.includes(f) && !eventIn(f, (k) => has(k) || own.has(k)));
}

// js/bridge/backlog.ts
var BACKLOG_MS = Number(process.env[envName("BRIDGE_BACKLOG_MS")]) || 1500;

// js/bridge/realms.ts
var aliases = scoped(() => /* @__PURE__ */ new Map());
var R = scoped(() => ({ listing: null }));
var trimmed = (r) => String(r ?? "").trim();
function canonRealm(r) {
  const t = trimmed(r);
  if (t.startsWith("@")) return t;
  return aliases.get(t) ?? t;
}
var resolvedRealm = (r) => canonRealm(r).startsWith("@");
function realmRelation(a, b) {
  const x = trimmed(a);
  const y = trimmed(b);
  if (x && x === y) return "same";
  if (!resolvedRealm(x) || !resolvedRealm(y)) return "unknown";
  return canonRealm(x) === canonRealm(y) ? "same" : "other";
}
var sameRealm = (a, b) => realmRelation(a, b) === "same";

// js/bridge/cardanswered.ts
var S2 = scoped(() => ({ answered: /* @__PURE__ */ new Set() }));

// js/bridge/holdrecord.ts
import { mkdirSync as mkdirSync4, readdirSync, readFileSync as readFileSync7, unlinkSync as unlinkSync4, writeFileSync as writeFileSync5 } from "node:fs";

// js/shared/seam-protocol.ts
var SEAM_PROTOCOL = 1;

// js/shared/seam.ts
var REPLAY_ID_PREFIX = `${ID_PREFIX}thin-replay-`;
var DAEMON_ENV = envName("BRIDGE_DAEMON");
var NO_DAEMON_ENV = envName("BRIDGE_NO_DAEMON");
var TOKEN_ENV = envName("BRIDGE_TOKEN");
var HARNESS_SESSION_ENV = envName("HARNESS_SESSION");

// js/bridge/holdrecord.ts
var holdFilePathFor = (key) => holdFilePathOf(CFG.authDir, key);
function keyOf(realm, karta, name) {
  return `${name || "_"}--${karta}--${realm}`.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120);
}
function formerKeysIn(rec4, key = "") {
  const f = rec4?.formerKey;
  const all = Array.isArray(f) ? f : f ? [f] : [];
  return [...new Set(all.filter((k) => typeof k === "string" && k && k !== key))];
}
var S3 = scoped(() => /* @__PURE__ */ new Map());
var H = scoped(() => ({ session: null }));
var sessionOfBridge = () => H.session ?? (envOf(HARNESS_SESSION_ENV)?.trim() || null);
var STARTED = Date.now().toString(36);
var B = scoped(() => /* @__PURE__ */ new Map());
var baseOnDisk = (key) => {
  try {
    return readFileSync7(baseFilePathOf(CFG.authDir, key), "utf8").trim() || null;
  } catch {
    return null;
  }
};
function seatBaseOf(key) {
  const known = B.get(key);
  if (known) return known;
  const base = readHoldRecord(key, true)?.base ?? baseOnDisk(key);
  if (base) B.set(key, base);
  return base ?? null;
}
function readHoldRecord(key, anyAge = false) {
  try {
    const r = JSON.parse(readFileSync7(holdFilePathFor(key), "utf8"));
    if (!r || typeof r.url !== "string" || !r.realm || r.karta == null) return null;
    if (anyAge) return r;
    if (typeof r.at !== "number" || Date.now() - r.at > HOLD_RECORD_MAX_AGE_MS) {
      dropHoldRecord(key);
      return null;
    }
    return r;
  } catch {
    return null;
  }
}
function formerKeysOf(key) {
  return formerKeysIn(readHoldRecord(key, true), key);
}
function dropOwnHoldRecord(key, url) {
  const r = readHoldRecord(key, true);
  if (!r || !url || r.url === url) dropHoldRecord(key);
}
function dropHoldRecord(key) {
  try {
    unlinkSync4(holdFilePathFor(key));
  } catch {
  }
}

// js/bridge/endedseats.ts
var KEEP_MS = 10 * 6e4;
var J = scoped(() => ({ ended: /* @__PURE__ */ new Map() }));
var C = scoped(() => ({ cut: /* @__PURE__ */ new Map() }));
var WHOLE = "";
var marked = (key) => Date.now() - (C.cut.get(key) ?? -KEEP_MS) < KEEP_MS;
var isCut = (key) => marked(key) || marked(WHOLE);

// js/bridge/ordergate.ts
var G = scoped(() => ({
  open: true,
  /** each drop and hello begins an epoch: only the read of the latest one opens the gate */
  epoch: 0,
  held: [],
  draining: false,
  retry: null
}));
function spillHeld(put) {
  let n2 = 0;
  for (const h of G.held.splice(0)) {
    if (h.door && (isCut(h.door.key) || h.door.closed && !h.door.handedOver)) continue;
    for (const raw of h.raws) {
      put(raw);
      n2++;
    }
  }
  return n2;
}

// js/bridge/roomstack.ts
var ROOM_BATCH_MS = Number(process.env[envName("BRIDGE_ROOM_BATCH_MS")]) || 6e4;

// js/bridge/sweep.ts
import { existsSync, readdirSync as readdirSync2, readFileSync as readFileSync8, statSync as statSync2, unlinkSync as unlinkSync5 } from "node:fs";
import { connect as connectLocal } from "node:net";
function localSocketAlive(sock) {
  return new Promise((resolve10) => {
    if (process.platform !== "win32" && !existsSync(sock)) return resolve10(false);
    const probe = connectLocal(sock);
    const done2 = (v) => {
      probe.destroy();
      resolve10(v);
    };
    probe.once("connect", () => done2(true));
    probe.once("error", () => done2(false));
    probe.setTimeout(1e3, () => done2(false));
  });
}
var SEEN_FILE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;

// js/bridge/door.ts
var ENV_KEY = "env";

// js/bridge/holdstate.ts
var H2 = scoped(() => ({
  personSaidAt: null,
  /** session dir the place is taken from (stand cwd), kept in the hold record for cwd resume (resume.ts) */
  standCwd: null,
  holder: null,
  /** last service sign of a socket released by parkStanding; the record lifetime counts from it (holdkeep.ts) */
  heardAt: 0,
  /** door of the primary place, the one the socket was taken for */
  door: null,
  currentKey: null,
  currentUrl: null,
  lastGenUrl: null,
  holderSeq: 0,
  currentStatusUrl: null,
  /** key of the place taken from this bridge by close 4000 */
  evictedKey: null,
  /** told to a client attaching later */
  evictedEvent: null,
  /** left the place: service socket closed, key and addresses kept (leave.ts) */
  parked: false,
  /** socket reopened on the same address without this opening's hello yet: another may have rotated it (deaf.ts) */
  unheard: false,
  /** this opening's hello came: hearing is proven until the socket drops, is left or reopened — the ring may forget the hello (RING) */
  proven: false,
  /** key of a place whose socket was released but binding remembered, until hello proves hearing (deaf.ts) */
  deafKey: null,
  /** places of other graphs on the channel at the 4001: the server remembers the binding, no hearing (deaf.ts) */
  deadPlaces: [],
  attachHooks: [],
  helloWaiters: /* @__PURE__ */ new Set(),
  /** disk resumes in flight: a dead token during one is a stale record, not an alarm */
  resuming: 0,
  /** a return from disk brings the seats beside back: the handover spool waits for them (#7602) */
  spoolHeld: 0,
  spoolLater: null,
  /** live frames of a seat beside not back yet, judged after the spool once the return ends */
  liveLater: [],
  /** own revoke in flight (absorb.ts): close 4001 outruns the revoke answer */
  revokingOwn: false,
  /** own channel close in flight (absorb.ts): close 4001 outruns the answer, as with revoke (#6634) */
  closingOwn: false,
  /** keys of seats beside whose own revoke is in flight (absorb.ts): standing_ended outruns the answer */
  revokingBeside: /* @__PURE__ */ new Set(),
  /** the daemon goes down while this session's thin bridge lives and restores the place (daemon.ts, #6485) */
  handingOver: null,
  /** the last owner's stop of this session (stophold.ts, #7439): `n` counts stops, a move compares it before and after */
  stopped: { n: 0, key: "", text: "" },
  /** a stand call in flight since this stop count (standundo.ts): a stop meanwhile — its connect answers are not held */
  moveSince: null,
  /** seats a stand call in flight took or bound again (connect, register answered): a stop meanwhile takes them off */
  taken: null
}));
var E = {
  next: null,
  stop: null,
  order: null,
  pulse: null,
  life: null
};
function whenEvicted(fn) {
  E.next = fn;
}
var handingOver = null;
var handoverReason = () => handingOver ?? H2.handingOver;

// js/bridge/hints.ts
var WAIT_MS = Number(process.env[envName("BRIDGE_HINTS_WAIT_MS")]) || 3e5;
var SEALS_KEEP = 200;
var S4 = scoped(() => ({
  open: /* @__PURE__ */ new Map(),
  seals: /* @__PURE__ */ new Map(),
  // a block's seal → the occurrences it showed
  files: /* @__PURE__ */ new Set()
  // beside the seat's hold record: the debt outlives the bridge
}));
function keep() {
  const open = [...S4.open.values()].map(({ hint, sent }) => ({ hint, sent }));
  for (const p of S4.files)
    try {
      if (open.length) writeFileSync6(p, JSON.stringify(open), { mode: 384 });
      else rmSync(p, { force: true });
    } catch {
    }
}
function withHintsAsked(initParams) {
  const p = withAsked(initParams, HINTS_KEY);
  const caps = p.capabilities;
  const { [HINTS_WAKE_KEY]: _local, ...experimental } = caps.experimental;
  return { ...p, capabilities: { ...caps, experimental } };
}
function blockNow() {
  const open = [...S4.open.values()];
  if (!open.length) return "";
  const block = hintsText(
    open.map((o) => o.hint),
    new Set(open.filter((o) => o.sent > 0).map((o) => o.hint.id)),
    randomBytes3(3).toString("hex")
  );
  for (const o of open) o.sent++;
  const seal2 = sealOf(block);
  if (seal2)
    S4.seals.set(
      seal2,
      open.map((o) => [o.hint.id, o.occ])
    );
  for (const k of S4.seals.keys()) if (S4.seals.size > SEALS_KEEP) S4.seals.delete(k);
  keep();
  return block;
}
var isWake = (ev) => ev.kind === "frame" && ev.frame?.type === "message" || ev.kind === "backlog" || ev.kind === "stale";
var stamped = /* @__PURE__ */ new WeakMap();
function stampHints(ev) {
  if (!isWake(ev)) return ev;
  const of = ev.frame ?? ev.frames ?? ev;
  const block = stamped.get(of) ?? blockNow();
  stamped.set(of, block);
  const { hints: _, ...rest } = ev;
  return block ? { ...rest, hints: block } : "hints" in ev ? rest : ev;
}

// js/bridge/oauth/authlock.ts
import {
  mkdirSync as mkdirSync5,
  readdirSync as readdirSync3,
  readFileSync as readFileSync10,
  renameSync as renameSync4,
  unlinkSync as unlinkSync6,
  writeFileSync as writeFileSync7
} from "node:fs";
function authLockPath() {
  return storePath() + ".auth-pending";
}
function readAuthLock() {
  try {
    return JSON.parse(readFileSync10(authLockPath(), "utf8"));
  } catch {
    return null;
  }
}

// js/bridge/oauth/discovery.ts
var REGISTRATION_REUSE_MS = 45 * 6e4;

// js/bridge/oauth/pacing.ts
var pauses = (v, fallback) => (v || fallback).split(",").map(Number).filter((n2) => Number.isFinite(n2) && n2 >= 0);
var DEAD_RECHECK_MS = pauses(process.env[envName("BRIDGE_DEAD_RECHECK_MS")], "1000,2000");
var LOST_RETRY_MS = Number(process.env[envName("BRIDGE_LOST_RETRY_MS")]) || 1e3;
var KEEPALIVE_MS = Number(process.env[envName("BRIDGE_KEEPALIVE_MS")]) || 6e4;
var IN_CALL_WAIT_MS = Number(process.env[envName("BRIDGE_IN_CALL_WAIT_MS")]) || 1e4;
var ORPHAN_FLOW_MS = Number(process.env[envName("BRIDGE_ORPHAN_FLOW_MS")]) || 5 * 6e4;

// js/bridge/oauth/device.ts
var SLOW_DOWN_MS = Number(process.env[envName("BRIDGE_DEVICE_SLOW_DOWN_MS")]) || 5e3;
var REISSUE_PAUSE_MS = Number(process.env[envName("BRIDGE_DEVICE_REISSUE_MS")]) || 3e4;
var never = new Promise(() => {
});

// js/bridge/oauth/flow.ts
var CLAIM_WAIT_MS = Number(process.env[envName("BRIDGE_CLAIM_WAIT_MS")]) || 15e3;
var LANDED_POLL_MS = Number(process.env[envName("BRIDGE_LANDED_POLL_MS")]) || 2e3;
var RELEASE_GAP_MS = Number(process.env[envName("BRIDGE_RELEASE_GAP_MS")]) || 0;
var linkPrefix = (port) => `http://127.0.0.1:${port}/login?k=`;
var grantPrint = (t) => {
  const both = [t?.refresh_token, t?.access_token].filter(Boolean).join("|");
  return both ? b64url(sha256(both)).slice(0, 16) : "";
};
function published(l) {
  if (!l?.authorize_url || !l.state || !l.verifier) return false;
  if (!l.authorize_url.startsWith(linkPrefix(l.callback_port))) return false;
  return l.grant === void 0 || grantPrint(loadStore().tokens) === l.grant;
}
function loginPublished() {
  return published(readAuthLock());
}

// js/bridge/repeat.ts
var OWN_CALL_PREFIX = `${ID_PREFIX}bridge-call-`;
var READ_TOOLS = new Set(["look", "orient", "search", "semantic_search"].map(tool));
var SAFE_ACTIONS = {
  [tool("channel")]: /* @__PURE__ */ new Set(["list"]),
  [tool("realm")]: /* @__PURE__ */ new Set(["list"])
};
function repeatable(msg) {
  if (msg?.id === void 0 || msg?.id === null) return true;
  if (msg.method === "initialize" || msg.method === "tools/list") return true;
  if (msg.method !== "tools/call") return false;
  const name = String(msg.params?.name ?? "");
  if (READ_TOOLS.has(name)) return true;
  const action = String(msg.params?.arguments?.action ?? "");
  if (ownPlaceEnd(msg, name, action)) return true;
  return !!SAFE_ACTIONS[name]?.has(action);
}
function ownPlaceEnd(msg, name, action) {
  return name === tool("channel") && (action === "revoke" || action === "close") && String(msg.id ?? "").startsWith(OWN_CALL_PREFIX);
}

// js/bridge/restoredmark.ts
var state = scoped(() => ({ pending: 0, serial: 0, active: null }));
async function withRestoredCarrier(run, request) {
  let serial = 0;
  let sent = false;
  let release;
  const deadline = Date.now() + CFG.timeoutMs;
  while (state.active) {
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      throw new UpstreamError(
        "restored context carrier timed out",
        "network",
        null,
        UpstreamError.NOT_SENT
      );
    let timer;
    try {
      await Promise.race([
        state.active,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(
              new UpstreamError(
                "restored context carrier timed out",
                "network",
                null,
                UpstreamError.NOT_SENT
              )
            ),
            remaining
          );
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  if (state.pending) {
    serial = state.pending;
    state.active = new Promise((resolve10) => {
      release = resolve10;
    });
  }
  try {
    const carrier = {
      carry() {
        sent = !!serial;
        return !!serial;
      },
      answer(message) {
        if (sent && request.id !== void 0 && message.id === request.id && (message.result !== void 0 || message.error !== void 0) && state.pending === serial)
          state.pending = 0;
      }
    };
    for (; ; ) {
      try {
        await run(carrier);
        break;
      } catch (e) {
        if (!(serial && !sent && e instanceof DownError && e.outcome === UpstreamError.NOT_SENT))
          throw e;
        const remaining = deadline - Date.now();
        if (remaining <= e.waitMs) throw e;
        await new Promise((resolve10) => setTimeout(resolve10, Math.max(1, e.waitMs)));
      }
    }
  } finally {
    if (serial) {
      state.active = null;
      release?.();
    }
  }
}

// js/bridge/gatestay.ts
var LIMIT_MS = ((v) => Number.isFinite(v) && v > 0 ? v : 2e4)(
  Number(process.env[envName("BRIDGE_RETURN_LIMIT_MS")])
);
var S5 = scoped(() => ({
  stay: null,
  /** When the current stay began, and the time at the gate before it. */
  from: 0,
  spent: 0,
  asking: /* @__PURE__ */ new Set()
}));
var tell = () => {
  for (const ask2 of [...S5.asking]) ask2();
};
function stayAt(left) {
  const now2 = Date.now();
  if (S5.stay) S5.spent += now2 - S5.from;
  const me = { left };
  S5.stay = me;
  S5.from = now2;
  tell();
  return () => {
    if (S5.stay !== me) return;
    S5.spent += Date.now() - S5.from;
    S5.stay = null;
    tell();
  };
}

// js/bridge/returngate.ts
var envMs = (name, dflt) => {
  const v = Number(process.env[envName(name)]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};
var STEP_MS = envMs("BRIDGE_RETURN_STEP_MS", 1e3);
var CAP_MS = envMs("BRIDGE_RETURN_CAP_MS", 6e4);
var AT_ONCE = 2;
var FIXED = ((v) => v && Number(v) >= 0 && Number(v) < 1 ? Number(v) : null)(
  process.env[envName("BRIDGE_RETURN_DRAW")]
);
var draw = () => FIXED ?? Math.random();
var drawnLater = (g) => Math.min(CAP_MS, STEP_MS * g.waiting) * (FIXED ?? 0.5);
async function probeOutcome(g) {
  for (let p = g.probe; p; p = g.probe) {
    const down = await p;
    if (down instanceof DownError) throw down;
  }
}
var gates = /* @__PURE__ */ new Map();
var gateOf = (server) => {
  let g = gates.get(server);
  if (!g) gates.set(server, g = { probe: null, waiting: 0, returns: 0, out: 0, turns: [] });
  return g;
};
async function turn(g) {
  if (g.out < AT_ONCE && !g.turns.length) return void g.out++;
  await new Promise((r) => g.turns.push(r));
}
async function slot(g) {
  const end = stayAt(() => 0);
  try {
    await turn(g);
  } finally {
    end();
  }
}
function done(g) {
  const next = g.turns.shift();
  if (next)
    next();
  else g.out--;
}
async function knocked(g, knock) {
  try {
    return await knock();
  } finally {
    done(g);
  }
}
async function throughGate(server, knock, kind2 = "return") {
  const g = gateOf(server);
  if (kind2 === "tail") {
    const end = stayAt(() => 0);
    try {
      await probeOutcome(g);
      await turn(g);
    } finally {
      end();
    }
    return knocked(g, knock);
  }
  if (kind2 === "open" && !g.probe && g.waiting === 0 && g.out < AT_ONCE) {
    g.out++;
    return knocked(g, knock);
  }
  if (kind2 === "return" && !g.probe && g.returns === 0) {
    log("return gate: this session is the machine's probe");
    g.returns++;
    const run = slot(g).then(() => knocked(g, knock));
    g.probe = run.then(
      () => null,
      (e) => e instanceof DownError ? e : null
    );
    try {
      return await run;
    } finally {
      await g.probe;
      g.probe = null;
      g.returns--;
    }
  }
  if (kind2 === "return") g.returns++;
  const came = Date.now();
  try {
    g.waiting++;
    try {
      const forProbe = stayAt(() => kind2 === "return" ? drawnLater(g) : 0);
      try {
        await probeOutcome(g);
      } finally {
        forProbe();
      }
      if (kind2 === "return" || g.waiting > AT_ONCE) {
        const window = Math.min(CAP_MS, STEP_MS * g.waiting);
        const wait = Math.floor(draw() * window);
        log(
          `return gate: ${g.waiting} waiting — this one goes in ${wait} ms (window ${window} ms)`
        );
        const until = Date.now() + wait;
        const delayed = stayAt(() => until - Date.now());
        try {
          await sleep(wait);
        } finally {
          delayed();
        }
      }
      const from = Date.now();
      await slot(g);
      const now2 = Date.now();
      log(`return gate: admitted after ${now2 - came} ms (waited for slot ${now2 - from} ms)`);
    } finally {
      g.waiting--;
    }
    return await knocked(g, knock);
  } finally {
    if (kind2 === "return") g.returns--;
  }
}

// js/bridge/seatsession.ts
var bound = /* @__PURE__ */ new Map();
var mainSeat = () => null;
var mainSeatIdBy = (read2) => {
  mainSeat = read2;
};
function seatBoundIn(session, seat = mainSeat()) {
  if (session && seat) bound.set(seat, session);
}
function boundByHeaderSign(s) {
  s.standingSession = s.sessionId;
  seatBoundIn(s.sessionId);
  log(
    `standing bound by the handshake header (${s.standing?.name ?? "unnamed"}) — no register replay`
  );
}
function sessionEnded(session) {
  for (const [seat, s] of bound) if (s === session) bound.delete(seat);
}

// js/bridge/windowfetch.ts
async function throughWindow(send2) {
  const gate = admit();
  if (gate.refused) throw new DownError(null, UpstreamError.NOT_SENT, false, gate.waitMs);
  let res;
  try {
    res = await send2();
  } catch (e) {
    if (!NEVER_LEFT.has(errorCode(e) ?? "")) {
      gate.knock.release();
      throw e;
    }
    const why = `upstream unreachable: ${errorMessage(e)}`;
    throw new DownError(why, UpstreamError.NOT_SENT, true, failed(gate.knock, 0));
  }
  if (DOWN_HTTP.has(res.status)) {
    const body = await res.text().catch(() => "");
    const pause = retryAfterMs(res.headers.get("retry-after"), body);
    throw downHttp(gate.knock, res.status, body.slice(0, 300), pause);
  }
  answered(gate.knock);
  return res;
}

// js/bridge/sessionclose.ts
var CLOSE_MS = Number(process.env[envName("BRIDGE_SESSION_CLOSE_MS")]) || 3e3;
var flying = scoped(() => /* @__PURE__ */ new Set());
var kept2 = /* @__PURE__ */ new Map();
var keyOf2 = (c) => `${c.server}
${c.s.id}`;
var note = (line) => {
  log(line);
  grantLog(line);
};
function noteOpened(id) {
  note(`opened upstream session ${id}`);
}
function closeSession(s, why) {
  sessionEnded(s.id);
  const p = gated({ s, why, server: CFG.serverUrl, scope: currentScope() });
  flying.add(p);
  void p.finally(() => flying.delete(p));
  return p;
}
var gated = (c) => runIn(c.scope, () => {
  if (CFG.serverUrl !== c.server)
    return Promise.resolve(unsent(c.s.id, "its session's scope is gone"));
  return throughGate(c.server, () => send(c), "open").catch(
    (e) => e instanceof DownError ? keep2(c) : note(`closing upstream session ${c.s.id}: ${errorMessage(e)}`)
  );
});
function keep2(c) {
  if (!kept2.size) process.once("exit", leftUnsent);
  kept2.set(keyOf2(c), c);
  note(`closing upstream session ${c.s.id} (${c.why}): kept — the server is down for the machine`);
}
var unsent = (id, why) => note(`closing upstream session ${id}: not sent (${why}) — the server ends it by its own term`);
function leftUnsent() {
  for (const c of kept2.values()) unsent(c.s.id, "the process ended");
}
onAnswered(() => {
  const server = CFG.serverUrl;
  const mine = [...kept2.values()].filter((c) => c.server === server);
  if (!mine.length || loadDown()) return;
  for (const c of mine) kept2.delete(keyOf2(c));
  if (!kept2.size) process.removeListener("exit", leftUnsent);
  for (const c of mine) void gated(c);
});
async function send(c) {
  const { s, why } = c;
  if (loadDown()) return keep2(c);
  const headers2 = { "mcp-session-id": s.id };
  if (s.token) headers2.authorization = `Bearer ${s.token}`;
  if (s.protocolVersion) headers2["mcp-protocol-version"] = s.protocolVersion;
  let outcome;
  try {
    const res = await throughWindow(
      () => namedFetch(c.server, {
        method: "DELETE",
        headers: headers2,
        signal: AbortSignal.timeout(CLOSE_MS)
      })
    );
    res.body?.cancel?.().catch(() => {
    });
    outcome = `HTTP ${res.status}`;
  } catch (e) {
    if (e instanceof DownError) return keep2(c);
    const timedOut = e?.name === "TimeoutError";
    outcome = timedOut ? `no answer within ${CLOSE_MS}ms` : errorMessage(e);
  }
  note(`closing upstream session ${s.id} (${why}): ${outcome}`);
}

// js/bridge/statusheard.ts
var S6 = scoped(() => ({ told: /* @__PURE__ */ new Set(), later: [] }));
var MAX = 8;
function hearLater(text4) {
  S6.later = [...S6.later, text4];
}
function toldTrim(doing) {
  const told = S6.told;
  told.add(doing);
  for (const d of told) if (told.size > MAX) told.delete(d);
}

// js/shared/toolreads.ts
var READ_TOOLS2 = new Set(["look", "orient", "search", "semantic_search"].map(tool));
var READ_ACTIONS = {
  [tool("case")]: /* @__PURE__ */ new Set(["read", "history", "mine", "at"]),
  [tool("channel")]: /* @__PURE__ */ new Set(["list", "sessions", "history"]),
  [tool("realm")]: /* @__PURE__ */ new Set(["list"]),
  [tool("org")]: /* @__PURE__ */ new Set(["list", "get", "realms", "list_members", "list_grants"]),
  [tool("me")]: /* @__PURE__ */ new Set(["whoami", "orgs", "kartas", "usage", "readiness"]),
  [tool("history")]: /* @__PURE__ */ new Set(["realm", "node", "delta"]),
  [tool("admin")]: /* @__PURE__ */ new Set([
    "list_members",
    "access",
    "search_users",
    "list_webhooks",
    "user_webhooks",
    "version"
  ])
};

// js/bridge/toolsync.ts
var LIST_CHANGED = "notifications/tools/list_changed";
var T2 = scoped(() => ({
  served: null,
  // each harness session has its own list
  told: false,
  // list_changed said, and the harness has not reread yet
  inFlight: 0,
  // the harness's tools/list in flight (any page)
  listing: /* @__PURE__ */ new WeakSet(),
  // the harness's tools/list (first page) in flight
  heldBack: /* @__PURE__ */ new WeakSet(),
  // …in whose answer the server said list_changed
  live: /* @__PURE__ */ new WeakSet(),
  // …answered to the harness with the server's live list
  actions: /* @__PURE__ */ new Set()
  // known schemas in this session, never a process-wide help list
}));
var isListChanged = (m) => m?.method === LIST_CHANGED && (m.id === void 0 || m.id === null);
function tell2(emit2, why, again = false) {
  if (T2.told && !again) return;
  T2.told = true;
  log(`${why} — telling the harness (tools/list_changed)`);
  emit2({ jsonrpc: "2.0", method: LIST_CHANGED });
}
function heardListChanged(sent, emit2) {
  T2.actions.clear();
  if (T2.listing.has(sent)) return void T2.heldBack.add(sent);
  tell2(emit2, `the server said its tool list changed (answering ${sent?.method})`);
}

// js/shared/seat.ts
var normKarta = (k) => String(k ?? "").trim().replace(/^#/, "");

// js/bridge/names.ts
var normName = (n2) => typeof n2 === "string" ? n2.trim() : "";

// js/bridge/unnamed.ts
var SEAT_MOVES = /* @__PURE__ */ new Set(["connect", "mint", "register"]);
var HUMAN = /* @__PURE__ */ new Set(["me", "realm-owner"]);
function unnamedSeatRefusal(msg) {
  if (msg?.method !== "tools/call" || msg.params?.name !== tool("channel")) return null;
  const a = msg.params.arguments ?? {};
  const action = String(a.action);
  if (!SEAT_MOVES.has(action) || normName(a.name)) return null;
  if (envOf(envName("BRIDGE_OWNER_ROLE"))?.trim() === "1" && HUMAN.has(normKarta(a.karta)))
    return null;
  return {
    jsonrpc: "2.0",
    id: msg.id,
    result: { isError: true, content: [{ type: "text", text: words(UNNAMED).refused(action) }] }
  };
}

// js/bridge/transport.ts
var state2 = scoped(() => ({
  sessionId: null,
  confirmedSession: null,
  // survives a failed reopen
  protocolVersion: null,
  initParams: null,
  // params of the harness's initialize, for transparent replay
  reinitCounter: 0,
  // The standing this session registered, and the session it was confirmed in.
  // Why the bridge owns re-registration, what was observed to go wrong, and the
  // falsifier that closes it: graph @nks/nks-dev, nodes #3919 (the breakdown),
  // #3454 (the falsifier), #3800 (the header form the surface binds with).
  // The server correlates a writer BY THE MCP SESSION ID (its holder's word):
  // a new session is a different writer, and the surface's own self-repair has
  // nothing to repeat there, because its memory is keyed by that same id and is
  // collected with it. Sessions die silently in three ways — idle past the
  // threshold, eviction by the session ceiling, transport close — and the
  // bridge is the ONLY party that sees the change and still remembers the name
  // the agent derived for itself. So re-registering is the bridge's duty, and
  // it hangs on the change of id, never on a timer.
  standing: null,
  // {realm, karta, name} of the last register that succeeded
  // Places in OTHER graphs on the same channel (#5838): register on the channel
  // in another graph adds a place, and a write is signed by the place of its
  // own graph. `standing` stays the place the socket was taken for; these ride
  // it and are replayed with it after every session turnover.
  places: [],
  standingSession: null,
  // the session id that registration is known to hold in
  // The bearer last associated with the session; refresh alone does not end it.
  sessionToken: null,
  // The last session id the server answered 404 for: it is gone there, closing it is moot (#9174).
  goneSession: null,
  // The session that came back through the machine's return gate: its further returns are its tail (#11413).
  returned: null
}));
function noteSessionChange(oldId, newId) {
  if (oldId && oldId !== newId)
    hearLater(words(SESSION_CHANGE).changed(oldId.slice(-8), newId?.slice(-8) ?? "?"));
}
async function throughReturn(knock, opens = false) {
  const back = !opens && !!state2.sessionId && state2.returned === state2.sessionId;
  const got = await throughGate(CFG.serverUrl, knock, back ? "tail" : "return");
  state2.returned = state2.sessionId === state2.goneSession ? null : state2.sessionId;
  return got;
}
function letGo(why) {
  const id = state2.sessionId;
  state2.sessionId = null;
  state2.sessionToken = null;
  state2.returned = null;
  if (!id || id === state2.goneSession) return Promise.resolve();
  return closeSession({ id, token: bearer(), protocolVersion: state2.protocolVersion }, why);
}
function standingHeader() {
  const s = state2.standing;
  if (!s?.realm || s.karta == null || !s.name) return null;
  const h = `${s.realm} ${s.karta} ${s.name}`;
  if (!/^[\x21-\x7e]+ [\x21-\x7e]+ [\x21-\x7e]+$/.test(h)) return null;
  return h;
}
async function* sseEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done: done2, value } = await reader.read();
    if (done2) break;
    buf += decoder.decode(value, { stream: true });
    let m;
    while ((m = /\r?\n\r?\n/.exec(buf)) !== null) {
      const raw = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      const data = raw.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      if (data) yield data;
    }
  }
}
var TLS_REFUSALS = /* @__PURE__ */ new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_UNTRUSTED",
  "CERT_REVOKED",
  "ERR_TLS_CERT_ALTNAME_INVALID"
]);
var bearer = () => CFG.pat ?? loadStore().tokens?.access_token ?? null;
var seatLeft = () => false;
var seatLeftJudgedBy = (judge) => {
  seatLeft = judge;
};
var NO_CARRIER = { carry: () => false, answer: () => {
} };
var post2 = (msg, heard, internal = false) => withCapabilities(
  msg,
  heard,
  (m, h, caps) => internal ? postOnceInner(m, h, caps, NO_CARRIER) : postOnce(m, h, caps)
);
async function postOnce(msg, heard, caps) {
  await withRestoredCarrier((carrier) => postOnceInner(msg, heard, caps, carrier), msg);
}
async function postOnceInner(msg, heard, caps, carrier) {
  let answered2 = false;
  let boundByHeader = null;
  let answerSession = null;
  const noteBinding = (answer) => {
    if (!boundByHeader || !boundByHandshake(answer)) return;
    if (standingHeader() !== boundByHeader || state2.places.length > 0) return;
    if (seatLeft()) return;
    if (!answerSession || state2.sessionId !== answerSession) return;
    boundByHeaderSign(state2);
  };
  const onMessage = (m) => {
    carrier.answer(m);
    if (msg.method && msg.id !== void 0 && m.id === msg.id) answered2 = true;
    if (answerSession && answerSession === state2.sessionId && msg.id !== void 0 && m.id === msg.id && (msg.method !== "initialize" || !!m.result && !m.error)) {
      noteSessionChange(state2.confirmedSession, answerSession);
      state2.confirmedSession = answerSession;
    }
    if (boundByHeader && msg.id !== void 0 && m.id === msg.id) noteBinding(m);
    if (isListChanged(m)) heardListChanged(msg, emit);
    else heard(m);
  };
  const requireAnswer = () => {
    if (msg.method && msg.id !== void 0 && !answered2)
      throw new UpstreamError(
        "upstream ended the response without an answer",
        "network",
        null,
        UpstreamError.UNKNOWN,
        true
      );
  };
  const unnamed = unnamedSeatRefusal(msg);
  if (unnamed) return void onMessage(unnamed);
  const headers2 = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream"
  };
  const locale = SERVER_LOCALE[lang()];
  if (locale) headers2["accept-language"] = locale;
  const token = bearer();
  if (token) headers2.authorization = `Bearer ${token}`;
  else if (loginPublished())
    throw new UpstreamError("unauthorized (login pending)", "auth", null, UpstreamError.NOT_SENT);
  const gate = admit();
  if (gate.refused) throw new DownError(null, UpstreamError.NOT_SENT, false, gate.waitMs);
  const isInit = msg?.method === "initialize";
  if (isInit && state2.sessionId) {
    log(`initialize under a held session id (${state2.sessionId}) — sent without it`);
    void letGo("the harness re-initialized");
  }
  const sentSession = state2.sessionId;
  if (sentSession) headers2["mcp-session-id"] = sentSession;
  if (state2.protocolVersion) headers2["mcp-protocol-version"] = state2.protocolVersion;
  boundByHeader = isInit ? standingHeader() : null;
  if (boundByHeader) headers2["x-nks-standing"] = boundByHeader;
  if (caps) headers2[CAPABILITIES_HEADER] = caps;
  const sent = isInit ? { ...msg, params: withHintsAsked(withFieldsAsked(msg.params)) } : msg;
  const send2 = () => {
    return namedFetch(CFG.serverUrl, {
      method: "POST",
      headers: carrier.carry() ? { ...headers2, "x-context-restored": "1" } : headers2,
      body: JSON.stringify(sent),
      signal: AbortSignal.timeout(CFG.timeoutMs)
    });
  };
  let res;
  try {
    res = await send2().catch((e) => {
      if (!closedUnder(e) || !repeatable(msg)) throw e;
      log(
        `upstream connection closed under ${msg?.method} before the answer — sending it once more`
      );
      return send2();
    });
  } catch (e) {
    const err = e;
    const timedOut = err.name === "TimeoutError";
    const code = errorCode(e);
    const message = errorMessage(e);
    const tls = TLS_REFUSALS.has(code ?? "");
    const reason = timedOut ? `no answer within ${CFG.timeoutMs}ms` : (code && !message.includes(code) ? `${message} (${code})` : message) + (tls ? " — the server's certificate is not trusted on this machine (a corporate TLS inspection?); give the bridge the organisation's CA in NODE_EXTRA_CA_CERTS" : "");
    const neverLeft = !timedOut && (tls || NEVER_LEFT.has(code ?? ""));
    const outcome = neverLeft ? UpstreamError.NOT_SENT : UpstreamError.UNKNOWN;
    const again = !timedOut && !tls;
    const down = neverLeft && !tls;
    if (!down) {
      gate.knock.release();
      throw new UpstreamError(`upstream unreachable: ${reason}`, "network", null, outcome, again);
    }
    throw new DownError(`upstream unreachable: ${reason}`, outcome, again, failed(gate.knock, 0));
  }
  noteServerDate(res);
  if (DOWN_HTTP.has(res.status)) {
    const body = await res.text().catch(() => "");
    const pause = retryAfterMs(res.headers.get("retry-after"), body);
    throw downHttp(gate.knock, res.status, body.slice(0, 300), pause);
  }
  answered(gate.knock);
  if (res.status === 401) {
    const challenge = res.headers.get("www-authenticate") || "";
    const body = await res.text().catch(() => "");
    if (sentSession && /credential_mismatch/i.test(`${challenge} ${body}`))
      throw new UpstreamError(
        "session credential mismatch",
        "session",
        null,
        UpstreamError.NOT_SENT
      );
    throw new UpstreamError(challenge || "unauthorized", "auth", token, UpstreamError.NOT_SENT);
  }
  if (res.status === 404 && sentSession) {
    res.body?.cancel?.();
    state2.goneSession = sentSession;
    if (state2.returned === sentSession) state2.returned = null;
    throw new UpstreamError("session expired upstream", "session", null, UpstreamError.NOT_SENT);
  }
  const sid = res.headers.get("mcp-session-id");
  if (sid && (isInit || sentSession === state2.sessionId)) {
    if (sid !== state2.sessionId && !isInit) {
      log(
        `upstream replaced the session mid-call (${state2.sessionId} -> ${sid}) — this call may have gone unattributed`
      );
    }
    if (sid !== state2.sessionId) {
      noteOpened(sid);
    }
    state2.sessionId = sid;
    state2.sessionToken = token;
  }
  answerSession = sid ?? sentSession ?? state2.sessionId;
  if (res.status === 202 || res.status === 204) {
    requireAnswer();
    return;
  }
  if (!res.ok) {
    const text5 = (await res.text().catch(() => "")).slice(0, 300);
    throw new UpstreamError(
      `upstream HTTP ${res.status}: ${text5}`,
      "http",
      null,
      res.status < 500 ? UpstreamError.NOT_SENT : UpstreamError.UNKNOWN
    );
  }
  const ctype = res.headers.get("content-type") || "";
  if (ctype.includes("text/event-stream")) {
    try {
      for await (const data of res.body ? sseEvents(res.body) : []) {
        try {
          onMessage(JSON.parse(data));
        } catch {
          debug(`unparseable SSE data: ${data.slice(0, 120)}`);
        }
      }
    } catch (e) {
      throw new UpstreamError(
        `upstream stream broke mid-response: ${errorMessage(e)}`,
        "network",
        null,
        UpstreamError.UNKNOWN,
        true
      );
    }
    requireAnswer();
    return;
  }
  const text4 = await res.text();
  if (text4.trim()) {
    try {
      onMessage(JSON.parse(text4));
    } catch {
      throw new UpstreamError(`upstream sent unparseable JSON: ${text4.slice(0, 200)}`, "http");
    }
  }
  requireAnswer();
}
var reinit = scoped(() => ({ inFlight: null }));
var reinitHooks = [];
async function reinitialize() {
  if (reinit.inFlight) return reinit.inFlight;
  reinit.inFlight = (async () => {
    try {
      if (!state2.initParams) throw new UpstreamError("session lost before initialize", "session");
      log("upstream session lost — re-initializing transparently");
      void letGo("re-initialize");
      const id = `${ID_PREFIX}bridge-reinit-${++state2.reinitCounter}`;
      let result = null;
      await throughReturn(
        () => post2({ jsonrpc: "2.0", id, method: "initialize", params: state2.initParams }, (m) => {
          if (m.id === id) result = m;
        }),
        true
      );
      const got = result;
      if (!got || got.error) {
        throw new UpstreamError(
          `re-initialize refused: ${JSON.stringify(got?.error ?? null)}`,
          "session"
        );
      }
      if (got.result?.protocolVersion) state2.protocolVersion = got.result.protocolVersion;
      if (got.result) saveServerCache({ init: got.result });
      await post2({ jsonrpc: "2.0", method: "notifications/initialized" }, () => {
      });
      log(`session re-established (${state2.sessionId || "no session id"})`);
      for (const hook of reinitHooks) void hook();
    } finally {
      reinit.inFlight = null;
    }
  })();
  return reinit.inFlight;
}

// js/bridge/fields.ts
var is = {
  str: (v) => v === void 0 || typeof v === "string",
  num: (v) => v === void 0 || typeof v === "number" && Number.isFinite(v),
  bool: (v) => v === void 0 || typeof v === "boolean",
  strOrNull: (v) => v === void 0 || v === null || typeof v === "string"
};
var SEAT_KEYS = {
  seat_id: is.str,
  karta_seq: is.num,
  karta_name: is.str,
  standing: is.str,
  listening: is.bool,
  state: is.str,
  pending: is.num,
  inbound: is.strOrNull,
  locale: is.str,
  satellite_of: is.strOrNull,
  realm: is.str,
  doing: is.str,
  opened: is.bool
};

// js/shared/canon.ts
import { realpathSync } from "node:fs";
import { sep } from "node:path";
function canonDir(p) {
  let real2 = p;
  try {
    real2 = realpathSync.native(p);
  } catch {
  }
  while (real2.length > 1 && (real2.endsWith("/") || real2.endsWith(sep))) real2 = real2.slice(0, -1);
  return real2;
}
var sameDir = (a, b) => !!a && !!b && (a === b || canonDir(a) === canonDir(b));

// js/shared/mindslice.ts
var C2 = scoped(() => ({
  entries: /* @__PURE__ */ new WeakMap(),
  listing: null,
  realms: /* @__PURE__ */ new Map()
}));
function sliceIn(text4) {
  let best = -1;
  for (const lang2 of LANGS) {
    for (const mark of [STANDARDS_SLICE[lang2].mark(), MIND_SLICE[lang2].mark()]) {
      if (text4.startsWith(mark)) return text4;
      const at3 = text4.indexOf(`
${mark}`);
      if (at3 >= 0 && (best < 0 || at3 < best)) best = at3;
    }
  }
  return best >= 0 ? text4.slice(best + 1) : null;
}

// js/shared/clients.ts
var OPENCODE_CLIENT = CLIENTS.opencode;
var PI_CLIENT = CLIENTS.pi;
var HARNESS_VERSION_ENV = envName("HARNESS_VERSION");
var SKILLS_ROOT_ENV = envName("SKILLS_ROOT");

// js/bridge/client.ts
var clientInfo = () => state2.initParams?.clientInfo;
function harnessName() {
  const info = clientInfo();
  return typeof info?.name === "string" ? info.name : "";
}

// js/bridge/places.ts
var extras = scoped(() => /* @__PURE__ */ new Map());
var keyOfPlace = (s) => keyOf(s.realm, s.karta, s.name ?? "");
var extraPlaces = () => [...extras.values()];
var extraIn = (realm) => extraPlaces().find((p) => sameRealm(p.standing.realm, realm));
function extraOf(realm, karta, name) {
  const p = extraIn(realm);
  return p && String(p.standing.karta) === normKarta(karta) && (p.standing.name ?? "") === normName(name) ? p : void 0;
}
var besideWord = (data) => emit({
  jsonrpc: "2.0",
  method: "notifications/message",
  params: { level: "info", logger: LOGGERS.channel, data }
});
function dropExtra(key, reason, forget, as, ended = false) {
  const p = extras.get(key);
  if (!p) return;
  extras.delete(key);
  const former = formerKeysOf(key);
  const handover = !forget && !as ? handoverReason() : null;
  if (handover) {
    p.door.broadcast({ kind: "handover", key, text: handover });
    p.door.handedOver = true;
    p.door.close();
    return standingLog(`handed over ${key} beside the channel: ${handover}`);
  }
  if (as === "own") {
    if (ended) p.door.dropBatches();
    else p.door.flushBatches();
    p.door.broadcast({ kind: "released", key, text: reason, own: true, ...ended && { ended } });
  } else if (as === "beside")
    p.door.broadcast({ kind: "released", key, text: reason, beside: true });
  p.door.close();
  if (forget) {
    dropHoldRecord(key);
    state2.places = state2.places.filter((s) => keyOfPlace(s) !== key);
  }
  standingLog(`released ${key}: ${reason}${forget ? " (record dropped)" : ""}`);
  if (!handoverReason())
    for (const k of [key, ...former]) besideWord({ kind: "beside-gone", key: k, text: reason });
}
function dropAllExtras(reason, forget, own = false, ended = false) {
  for (const k of [...extras.keys()])
    dropExtra(k, reason, forget, own || ended ? "own" : void 0, ended);
  if (forget) state2.places = [];
}

// js/bridge/caseexit.ts
var LEAVE_CAP_MS = Number(process.env[envName("CASE_LEAVE_MS")]) || 1500;
var joined = scoped(() => /* @__PURE__ */ new Map());

// js/bridge/muxtick.ts
var GAP_MS = Number(process.env[envName("PULSE_GAP_MS")]) || 3e4;

// js/bridge/personmark.ts
var M = scoped(() => ({
  /** Marks the server took per seat, newest last (a refusal arriving later withdraws one). */
  accepted: /* @__PURE__ */ new Map(),
  /** Marks queued for the tact, not on the wire yet: memory only, never written as accepted. */
  handed: /* @__PURE__ */ new Map(),
  refused: /* @__PURE__ */ new Set()
}));
var T3 = scoped(() => ({ handed: /* @__PURE__ */ new Set(), taken: /* @__PURE__ */ new Set(), refused: false }));

// js/bridge/muxsub.ts
var EVERY = /* @__PURE__ */ Symbol("every seat");
var kindOf2 = (e) => "status" in e.fields ? "status" : "usage" in e.fields ? "usage" : "person_said_at";
function holdEarly(s, e) {
  const covered = (x) => kindOf2(x) === kindOf2(e) && (typeof e.scope !== "string" || x.scope === e.scope);
  s.early = s.early.filter((x) => !covered(x)).concat(e);
}
function seatsFor(s, scope) {
  if (typeof scope === "string") return [scope];
  if (scope === EVERY && s.standings.length) return s.standings;
  if (s.standings.length === 1) return s.standings;
  return s.seats <= 1 && !s.standings.length ? [null] : [];
}
var entryOf = (channel, id, fields) => ({
  channel_id: channel,
  ...id ? { standing_id: id } : {},
  ...fields
});

// js/bridge/muxhold.ts
var muxes = /* @__PURE__ */ new Map();
var replay = null;
var onFellBack = (fn) => void (replay = fn);
var at = (url) => {
  const secret = url ? secretOf(url) : null;
  const m = url && secret ? muxes.get(muxUrlOf(url)) : void 0;
  return m && secret ? { m, secret } : null;
};
function tickFor(url, scope, fields, lost) {
  const h = at(url);
  const s = h?.m.heldOf(h.secret);
  if (!h || !s || !h.m.carries(h.secret)) return false;
  if (!s.live || !s.channel) return holdEarly(s, { url: url ?? "", scope, fields, lost }), true;
  const seats = seatsFor(s, scope);
  for (const id of seats) h.m.ticker.put(entryOf(s.channel, id, fields), lost);
  return seats.length > 0;
}
var onDispatcher = (url) => {
  const h = at(url);
  return !!h && h.m.carries(h.secret);
};
var liveOnDispatcher = (url) => {
  const h = at(url);
  return !!h && h.m.carries(h.secret) && !!h.m.liveOf(h.secret);
};

// js/bridge/statusturn.ts
var tails = /* @__PURE__ */ new Map();
function inTurn(url, fn, open = false) {
  const prev = tails.get(url) ?? (open ? Promise.resolve() : null);
  if (!prev) return fn();
  const next = prev.then(fn, fn);
  const tail2 = next.catch(() => {
  });
  tails.set(url, tail2);
  void tail2.then(() => {
    if (tails.get(url) === tail2) tails.delete(url);
  });
  return next;
}
function inTurnWithin(url, ms, fn, late2) {
  const until = Date.now() + ms;
  let timer;
  const expired = new Promise((resolve10) => {
    timer = setTimeout(() => resolve10(late2()), ms);
    timer.unref?.();
  });
  return Promise.race([inTurn(url, () => fn(until)), expired]).finally(() => clearTimeout(timer));
}

// js/bridge/statuspost.ts
function cutOf2(sent, doing) {
  const head = doing.replace(/…$/, "").trimEnd();
  return sent.startsWith(head) ? sent.slice(head.length).trim() : "";
}
var trimOf = (sent, doing, message) => ({
  doing,
  message,
  cut: cutOf2(sent, doing)
});
var TRIMMED = "trimmed_to_limit";
var LIMIT = 64;
var obj3 = (v) => v && typeof v === "object" ? v : {};
function trimToWord(text4, max) {
  const chars = [...text4];
  const head = chars.slice(0, max - 1).join("");
  const cut = chars[max - 1] === " " ? head.length : head.lastIndexOf(" ");
  return (cut > 0 ? head.slice(0, cut) : head).trimEnd() + "…";
}
function acceptedIn(body, sent) {
  let parsed = {};
  try {
    parsed = obj3(JSON.parse(body));
  } catch {
  }
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings : [];
  const w = obj3(warnings.find((x) => obj3(x).code === TRIMMED));
  const told = typeof parsed.doing === "string" ? parsed.doing : null;
  if (!w.code) return told === null ? {} : { doing: told };
  const doing = told ?? trimToWord(sent, LIMIT);
  const message = typeof w.message === "string" ? w.message.trim() : "";
  return { doing, trimmed: trimOf(sent, doing, message) };
}
function byTick(url, text4, scope) {
  if (!tickFor(url, scope, { status: text4 })) return null;
  if ([...text4].length <= LIMIT) return { ok: true, body: "", doing: text4 };
  const doing = trimToWord(text4, LIMIT);
  toldTrim(doing);
  return { ok: true, body: "", doing, trimmed: trimOf(text4, doing, "") };
}
async function publishStatusTo(url, text4, timeoutMs = 5e3, standingId = null) {
  const ticked = byTick(url, text4, standingId);
  if (ticked) return ticked;
  const w = words(STATUS_POST);
  if (onDispatcher(url))
    return { ok: false, body: liveOnDispatcher(url) ? w.seatUnnamed() : w.notSubscribed() };
  return inTurnWithin(
    url,
    timeoutMs,
    (until) => postStatus(url, text4, until, standingId),
    () => ({ ok: false, body: late() })
  );
}
var late = () => words(STATUS_POST).noAnswer(words(STATUS_POST).late());
async function postStatus(url, text4, until, standingId) {
  const left = until - Date.now();
  if (left <= 0) return { ok: false, body: late() };
  const signal = AbortSignal.timeout(left);
  const post3 = () => namedFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      typeof standingId === "string" ? { text: text4, standing_id: standingId } : { text: text4 }
    ),
    signal
  });
  let res;
  try {
    res = await post3().catch((e) => {
      if (!closedUnder(e) || signal.aborted) throw e;
      return post3();
    });
  } catch (e) {
    return { ok: false, body: words(STATUS_POST).noAnswer(e.message) };
  }
  const body = (await res.text().catch(() => "")).trim();
  if (res.status === 404) return { ok: false, code: 404, body: words(STATUS_POST).gone(body) };
  if (!res.ok)
    return { ok: false, code: res.status, body: words(STATUS_POST).refused(res.status, body) };
  return { ok: true, body, ...acceptedIn(body, text4) };
}
onFellBack(
  (url, text4, standingId) => inTurn(url, () => postStatus(url, text4, Date.now() + 5e3, standingId), true).then((st) => {
    if (!st.ok) log(`busy line held for the dispatcher not posted: ${st.body}`);
  })
);

// js/bridge/holdwords.ts
var holdWords = () => words(HOLD);

// js/bridge/away.ts
var A = scoped(() => ({ away: false }));

// js/bridge/bbrun.ts
var T4 = scoped(() => ({ turned: false }));

// js/bridge/orderjournal.ts
var KEEP_MS2 = 24 * 36e5;

// js/bridge/orderack.ts
var RETRY_MS = (process.env[envName("ORDER_RETRY_MS")] || "1000,2000,5000,15000,30000,60000").split(",").map(Number).filter((n2) => Number.isFinite(n2) && n2 > 0);
var P = scoped(() => ({ timer: null, step: 0 }));

// js/bridge/holdkeep.ts
var FRESHEN_MS = Number(process.env[envName("HOLD_FRESHEN_MS")]) || HOLD_RECORD_MAX_AGE_MS / 12;

// js/bridge/pauserecord.ts
var P2 = scoped(() => ({
  kind: null,
  /** the pause answer for a repeated request (already paused, seat released) */
  answer: null,
  /** the address turned by the re-arm connect (a lost ceiling too) */
  turned: null,
  /** the address last written into the pause record */
  written: "",
  write: null,
  connect: null
}));

// js/bridge/orderhalt.ts
var HALT_WAIT_MS = Number(process.env[envName("ORDER_HALT_MS")]) || 2e4;
var hookHalt = scoped(() => ({
  active: false,
  stopped: null
}));

// js/bridge/skillset.ts
import { dirname, join as join5, resolve as resolve4 } from "node:path";
var BRIDGE_IN_SET = join5(BRIDGE_SKILL, "scripts", BRIDGE_FILE);
var R2 = scoped(() => ({ identity: "", root: null, missing: "" }));

// js/bridge/skillwatch.ts
var W2 = scoped(() => ({
  announced: /* @__PURE__ */ new Map(),
  checkedAt: 0,
  disk: "",
  installed: void 0,
  pending: false,
  missingSince: null,
  unsettled: false
}));

// js/bridge/placefields.ts
var P3 = scoped(() => ({
  model: "",
  /** Session usage (usage.ts, #6271): the last snapshot rides in every register. */
  usage: null,
  satelliteOf: "",
  satelliteOfId: "",
  localeWarned: false
}));
var extras2 = scoped(() => /* @__PURE__ */ new Map());

// js/bridge/realmapi.ts
var LIST_MS = Number(process.env[envName("BRIDGE_REALMS_MS")]) || 15e3;
var seen = scoped(() => ({ url: null }));
var kept3 = scoped(() => ({ api: null }));

// js/bridge/satellite.ts
var SATELLITE_TTL_S = Number(process.env[envName("BRIDGE_SATELLITE_TTL")]) || 300;
var claims = scoped(() => /* @__PURE__ */ new Set());

// js/shared/busyargs.ts
var STATUS_ONLY_ARGS = /* @__PURE__ */ new Set([
  "realm",
  "karta",
  "name",
  "cwd",
  "status",
  "satellite_of"
]);
var unset = (v) => v == null || v === false || v === "";
var takingArgs = (args) => Object.keys(args).filter((k) => !STATUS_ONLY_ARGS.has(k) && !unset(args[k]));

// js/bridge/status.ts
var S7 = scoped(() => ({
  lastPublished: "",
  /** The last accepted line per seat (address key): sent, landed (the answer's doing) and trim. */
  accepted: /* @__PURE__ */ new Map()
}));

// js/bridge/context-state.ts
var S8 = scoped(() => ({ pending: null, fault: null }));

// js/shared/binding.ts
import { existsSync as existsSync4, readFileSync as readFileSync13, writeFileSync as writeFileSync10 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { dirname as dirname3, join as join8, relative, resolve as resolve6, sep as sep2 } from "node:path";

// js/shared/coverblock.ts
var unquote = (v) => {
  const t = v.trim();
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'"))
    return t.slice(1, -1).replace(/''/g, "'");
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    try {
      return String(JSON.parse(t));
    } catch {
      return t.slice(1, -1);
    }
  }
  return t;
};
var KEY = String.raw`('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^\s'"#][^:]*?)`;
var PAIR = new RegExp(String.raw`^\s*${KEY}\s*:(?:\s+(.*))?$`);
var TOP = new RegExp(String.raw`^${KEY}\s*:(?:\s+#.*)?\s*$`);
var CHILD = new RegExp(String.raw`^\s+${KEY}\s*:(?:\s+(.*))?$`);
var bare = (v) => unquote(
  /^['"]/.test(v.trim()) ? v.trim().replace(/^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")\s+#.*$/, "$1") : v.replace(/\s+#.*$/, "")
);
function fences(text4) {
  const lines = text4.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  return end < 0 ? null : { lines, end };
}
function frontMatter(text4) {
  const f = fences(text4);
  if (!f) return null;
  const raw = /* @__PURE__ */ new Map();
  let last = null;
  for (const line of f.lines.slice(1, f.end)) {
    const kv = PAIR.exec(line);
    if (kv) raw.set(last = unquote(kv[1]), kv[2] ?? "");
    else if (last !== null && /^\s+[^\s#]/.test(line))
      raw.set(last, `${raw.get(last)}
${line.trim()}`);
  }
  return new Map([...raw].map(([k, v]) => [k, unquote(v)]));
}
function coverBlocks(text4) {
  const blocks = /* @__PURE__ */ new Map();
  const f = fences(text4);
  let open = null;
  for (const line of f ? f.lines.slice(1, f.end) : []) {
    if (/^\s*(#|$)/.test(line)) continue;
    const top = TOP.exec(line);
    const child = open && CHILD.exec(line);
    if (top) blocks.set(unquote(top[1]), open = /* @__PURE__ */ new Map());
    else if (open && child) open.set(unquote(child[1]), bare(child[2] ?? ""));
    else open = null;
  }
  return blocks;
}
function repeatedKeys(text4) {
  const f = fences(text4);
  const [seen2, twice] = [/* @__PURE__ */ new Set(), /* @__PURE__ */ new Set()];
  let block = null;
  for (const line of f ? f.lines.slice(1, f.end) : []) {
    const kv = PAIR.exec(line);
    const at3 = line.search(/\S/);
    if (!kv || line[at3] === "-") continue;
    const name = unquote(kv[1]);
    if (at3 === 0) block = TOP.test(line) ? { root: name, at: -1 } : null;
    else if (!block || block.at >= 0 && block.at !== at3) continue;
    else block.at = at3;
    const key = at3 === 0 ? name : `${block?.root}.${name}`;
    (seen2.has(key) ? twice : seen2).add(key);
  }
  return [...twice];
}
var coverBlock = (text4, root) => coverBlocks(text4).get(root) ?? null;
var stamped2 = (block) => /^\d+$/.test(block.get("contract") ?? "") && !!block.get("stamp");
var foreignBlock = (text4, root) => [...coverBlocks(text4)].some(([k, b]) => k !== root && b.has("contract"));
var RITUALS2 = ["start", "push", "merge", "guard", "turn"];
function ritualsOf(block) {
  const field = block?.get("rituals");
  if (field === void 0) return { on: new Set(RITUALS2), unknown: [] };
  const names = field.split(/\s+/).filter(Boolean);
  const known = (n2) => RITUALS2.includes(n2);
  return { on: new Set(names.filter(known)), unknown: names.filter((n2) => !known(n2)) };
}

// js/shared/covermigrate.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync3, lstatSync, readFileSync as readFileSync12, unlinkSync as unlinkSync7, writeFileSync as writeFileSync9 } from "node:fs";
import { join as join7 } from "node:path";

// js/shared/folderreg.ts
import { existsSync as existsSync2, mkdirSync as mkdirSync6, readFileSync as readFileSync11, realpathSync as realpathSync2, writeFileSync as writeFileSync8 } from "node:fs";
import { dirname as dirname2, join as join6, resolve as resolve5 } from "node:path";
function canonFolder(dir) {
  try {
    return realpathSync2(dir);
  } catch {
    return resolve5(dir);
  }
}
function registryPath(authDir = authDirFromEnv(), file = COVER.registryFile) {
  return join6(authDir, file);
}
function loadStore2(authDir = authDirFromEnv(), file = COVER.registryFile) {
  const path = registryPath(authDir, file);
  if (!existsSync2(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync11(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function saveStore2(store, authDir = authDirFromEnv(), file = COVER.registryFile) {
  const path = registryPath(authDir, file);
  mkdirSync6(dirname2(path), { recursive: true, mode: 448 });
  writeFileSync8(path, `${JSON.stringify(store, null, 2)}
`, { mode: 384 });
}
function readRegistryBinding(dir, authDir = authDirFromEnv(), file = COVER.registryFile) {
  const key = canonFolder(dir);
  const hit = loadStore2(authDir, file).bindings?.[key];
  return hit && typeof hit === "object" ? { ...hit } : null;
}
function writeRegistryBinding(dir, data, authDir = authDirFromEnv(), file = COVER.registryFile) {
  const store = loadStore2(authDir, file);
  const key = canonFolder(dir);
  store.bindings = { ...store.bindings ?? {}, [key]: { ...data } };
  saveStore2(store, authDir, file);
}
function isOnboardMuted(dir, authDir = authDirFromEnv(), file = COVER.registryFile) {
  const store = loadStore2(authDir, file);
  if (store.muteAll === true) return true;
  const muted = store.muted;
  if (!muted) return false;
  let at3 = canonFolder(dir);
  for (; ; ) {
    if (muted[at3] === true) return true;
    const up = dirname2(at3);
    if (up === at3) return false;
    at3 = up;
  }
}
function recordCoverMigrationNotice(dir, dropped, authDir = authDirFromEnv(), file = COVER.registryFile) {
  const store = loadStore2(authDir, file);
  store.migratedCover = { ...store.migratedCover ?? {}, [canonFolder(dir)]: { dropped } };
  saveStore2(store, authDir, file);
}

// js/shared/covermigrate.ts
var GRAPH_RE = /^(?:r\d+|@[\w.-]+\/[\w.-]*\w)$/;
var SAFE_LEGACY_KEYS = /* @__PURE__ */ new Set([
  "graph",
  "holon",
  "agent_role",
  "contract",
  "stamp",
  "rituals",
  "repository",
  "subpath"
]);
function yamlScalar(v) {
  const s = String(v);
  if (s === "") return "''";
  return /^[A-Za-z0-9_][\w/.-]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`;
}
var BINDING_FIELDS = [
  "graph",
  "repository",
  "subpath",
  "holon",
  "agent_role",
  "rituals"
];
function renderBindingYaml(data) {
  const lines = BINDING_FIELDS.filter(
    (k) => k === "rituals" ? data.rituals !== void 0 : data[k] !== void 0 && data[k] !== ""
  ).map((k) => `${k}: ${yamlScalar(data[k])}`);
  return `${lines.join("\n")}
`;
}
function originRepository(dir) {
  const r = spawnSync("git", ["-C", dir, "remote", "get-url", "origin"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (r.status !== 0) return null;
  const url = r.stdout.trim();
  if (!url) return null;
  const scp = /^(?:[^/:]+@)?([^/:]+):(?![/])(.+)$/.exec(url);
  const path = scp ? `${scp[1]}/${scp[2]}` : url.replace(/^[a-z][\w+.-]*:\/\//i, "").replace(/^[^/@]+@/, "").replace(/:\d+\//, "/");
  return path.replace(/\.git$/, "").replace(/\/+$/, "") || null;
}
function isLinkedWorktree(dir) {
  try {
    return lstatSync(join7(dir, ".git")).isFile();
  } catch {
    return false;
  }
}
function hasOnlySafeFlatChildren(text4, root) {
  const f = fences(text4);
  if (!f) return false;
  const inner = f.lines.slice(1, f.end);
  const seen2 = /* @__PURE__ */ new Set();
  for (let i = 0; i < inner.length; i++) {
    const top = TOP.exec(inner[i]);
    if (!top || unquote(top[1]) !== root) continue;
    if (top[2] && !/^#/.test(top[2].trim())) return false;
    while (i + 1 < inner.length) {
      const next = inner[i + 1];
      if (/^\s*(?:#|$)/.test(next)) {
        if (/^\s*$/.test(next) && !CHILD.test(inner[i + 2] ?? "")) break;
        i++;
        continue;
      }
      if (!/^\s/.test(next)) break;
      const m = CHILD.exec(next);
      if (!m) return false;
      const key = unquote(m[1]);
      const rawVal = (m[2] ?? "").trim();
      if (!SAFE_LEGACY_KEYS.has(key) || seen2.has(key) || /^[[\]{}|>-]/.test(rawVal)) return false;
      seen2.add(key);
      i++;
    }
  }
  return seen2.size > 0;
}
function stripBlock(text4, root) {
  const eol = text4.includes("\r\n") ? "\r\n" : "\n";
  const bom = text4.startsWith("\uFEFF") ? "\uFEFF" : "";
  const f = fences(text4);
  if (!f) return text4;
  const inner = f.lines.slice(1, f.end);
  const kept4 = [];
  for (let i = 0; i < inner.length; i++) {
    const line = inner[i];
    const top = TOP.exec(line);
    if (top && unquote(top[1]) === root) {
      while (i + 1 < inner.length && /^(\s+\S|\s*$)/.test(inner[i + 1])) {
        if (/^\s*$/.test(inner[i + 1]) && !CHILD.test(inner[i + 2] ?? "")) break;
        i++;
      }
      continue;
    }
    kept4.push(line);
  }
  const hasContent = kept4.some((l) => !/^\s*(?:#|$)/.test(l));
  const tail2 = f.lines.slice(f.end + 1);
  if (!hasContent) {
    while (tail2.length > 0 && tail2[0]?.trim() === "") tail2.shift();
    return bom + tail2.join(eol);
  }
  return bom + ["---", ...kept4, "---", ...tail2].join(eol);
}
function migrateLegacyCover(dir, cover = COVER, authDir) {
  if (!cover.bindingFile || cover.noMigrate || !cover.allowLinkedWorktree && isLinkedWorktree(dir))
    return false;
  const target = join7(dir, cover.bindingFile);
  if (existsSync3(target)) return false;
  const agentsPath = join7(dir, cover.file);
  let text4;
  try {
    text4 = readFileSync12(agentsPath, "utf8");
  } catch {
    return false;
  }
  if (!hasOnlySafeFlatChildren(text4, cover.root) || repeatedKeys(text4).length > 0) return false;
  const block = coverBlock(text4, cover.root);
  if (!block) return false;
  const contractRaw = block.get("contract")?.trim();
  if (!cover.allowUnsupportedContract && contractRaw && /^\d+$/.test(contractRaw) && Number(contractRaw) < CONTRACT_SUPPORT.minimum) {
    return false;
  }
  const graph = block.get("graph")?.trim();
  const holon = block.get("holon")?.trim();
  const role2 = block.get("agent_role")?.trim();
  const rituals = block.get("rituals");
  if (!graph || !GRAPH_RE.test(graph)) return false;
  if (holon && !/^\d+$/.test(holon)) return false;
  if (role2 && !/^\d+$/.test(role2)) return false;
  const data = {
    graph,
    ...holon ? { holon } : {},
    ...role2 ? { agent_role: role2 } : {},
    ...rituals !== void 0 ? { rituals } : {}
  };
  const repository = existsSync3(join7(dir, ".git")) ? originRepository(dir) : null;
  if (repository && !data.repository) data.repository = repository;
  const boundSet = new Set(BINDING_FIELDS);
  const dropped = [...block.keys()].filter((k) => !boundSet.has(k));
  try {
    writeFileSync9(target, renderBindingYaml(data), { flag: "wx" });
  } catch {
    return false;
  }
  try {
    writeFileSync9(agentsPath, stripBlock(text4, cover.root));
    try {
      recordCoverMigrationNotice(dir, dropped, authDir);
    } catch {
    }
    return true;
  } catch {
    try {
      unlinkSync7(target);
    } catch {
    }
    return false;
  }
}

// js/shared/binding.ts
var PAIR_RE = /^\s*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^\s'"#][^:]*?)\s*:(?:\s+(.*))?$/;
var stripComment = (v) => unquote(
  /^['"]/.test(v.trim()) ? v.trim().replace(/^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")\s+#.*$/, "$1") : v.replace(/\s+#.*$/, "")
);
function parseBindingYaml(text4, rootKey = COVER.root) {
  const block = coverBlock(`---
${text4.replace(/^---\r?\n|\r?\n---\s*$/g, "")}
---`, rootKey);
  if (block && block.size > 0) return block;
  const map = /* @__PURE__ */ new Map();
  for (const line of text4.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t === "---" || t.startsWith("#") || /^\s/.test(line)) continue;
    const m = PAIR_RE.exec(line);
    if (!m) continue;
    const key = unquote(m[1]);
    if (key) map.set(key, stripComment(m[2] ?? ""));
  }
  return map;
}
function mapToBindingData(map) {
  const out2 = {};
  for (const k of ["graph", "repository", "subpath", "holon", "agent_role"]) {
    const v = map.get(k)?.trim();
    if (v) out2[k] = v;
  }
  const rituals = map.get("rituals");
  if (rituals !== void 0) out2.rituals = rituals;
  return out2;
}
function bindingDataToMap(data) {
  const map = /* @__PURE__ */ new Map();
  for (const k of ["graph", "repository", "subpath", "holon", "agent_role", "rituals"]) {
    if (data[k] !== void 0) map.set(k, data[k]);
  }
  return map;
}
function readDirectBinding(dir, cover = COVER, authDir) {
  if (!cover.bindingFile) return null;
  migrateLegacyCover(dir, cover, authDir);
  const file = join8(dir, cover.bindingFile);
  if (existsSync4(file)) {
    try {
      const raw = parseBindingYaml(readFileSync13(file, "utf8"), cover.root);
      return { source: "file", data: mapToBindingData(raw), raw };
    } catch {
      return { source: "file", data: {} };
    }
  }
  const reg = readRegistryBinding(dir, authDir);
  return reg ? { source: "registry", data: reg, raw: bindingDataToMap(reg) } : null;
}
function findBindingUpward(dir, cover = COVER, authDir, ceiling) {
  const start = resolve6(dir);
  const stop = ceiling ? resolve6(ceiling) : null;
  const home = resolve6(homedir2());
  let at3 = start;
  for (; ; ) {
    if (!stop && at3 !== start && (at3 === home || at3 === dirname3(at3))) return null;
    const stepCover = !stop && at3 !== start ? { ...cover, noMigrate: true } : cover;
    const hit = readDirectBinding(at3, stepCover, authDir);
    if (hit) {
      const rel = at3 === start ? "" : relative(at3, start).split(sep2).join("/");
      return {
        dir: at3,
        source: hit.source,
        data: hit.data,
        ...rel ? { inheritedSubpath: rel } : {}
      };
    }
    if (stop && at3 === stop) return null;
    const up = dirname3(at3);
    if (up === at3) return null;
    at3 = up;
  }
}
function writeBindingFile(dir, data, bindingFile = COVER.bindingFile) {
  const path = join8(dir, bindingFile);
  writeFileSync10(path, renderBindingYaml(data));
  return path;
}
function backfillLocalOrigin(gitRoot, authDir) {
  const bound2 = readDirectBinding(gitRoot, COVER, authDir);
  if (!bound2?.data.graph) return null;
  const repository = bound2.data.repository || originRepository(gitRoot);
  if (!repository) return null;
  if (!bound2.data.repository) {
    const next = { ...bound2.data, repository };
    try {
      if (bound2.source === "registry") writeRegistryBinding(gitRoot, next, authDir);
      else writeBindingFile(gitRoot, next, COVER.bindingFile);
    } catch {
      return null;
    }
  }
  return { graph: bound2.data.graph, holon: bound2.data.holon, repository };
}

// js/shared/realitymigrate.ts
var C3 = scoped(() => ({ populated: /* @__PURE__ */ new Map() }));

// js/shared/reposigns.ts
import { readFileSync as readFileSync14, statSync as statSync3 } from "node:fs";
import { dirname as dirname4, join as join9, resolve as resolve7 } from "node:path";

// js/shared/graphslot.ts
var SLUG = String.raw`@[\w.-]+\/[\w.-]*\w`;
var ADDRESS = String.raw`(?:${SLUG}(?=[.-]*(?:$|[\s)\x60'",;.:]))|r\d+(?=$|[\s)\x60'",;.:]))`;
var FRAME = String.raw`[\s\x60'"]*`;
var HEAD = new RegExp(String.raw`^(${ADDRESS})(?:${FRAME}\(${FRAME}(${ADDRESS})${FRAME}\))?`);
var ANY = new RegExp(String.raw`${SLUG}|(?<![\w/])r\d+(?!\w)`, "gu");
var PROSE = new RegExp("^[—–\\-:.(]*\\s*(?!r\\d)\\p{L}", "u");

// js/shared/cover.ts
var formsIn = (pairs, cover) => Object.entries(cover.forms).filter(([, f]) => pairs.has(f.graph) || pairs.has(f.role));
function stampOf2(text4, cover = COVER) {
  const block = coverBlock(text4, cover.root);
  if (block && stamped2(block) || Object.values(cover.forms).some((f) => f.stamp.test(text4)))
    return "own";
  if (block) return null;
  return foreignBlock(text4, cover.root) || cover.stampShape.test(text4) ? "foreign" : null;
}
function hasCover(text4, cover = COVER) {
  if (coverBlock(text4, cover.root)) return true;
  const pairs = frontMatter(text4);
  return !!pairs && formsIn(pairs, cover).length > 0;
}
function formOf2(pairs, cover = COVER) {
  const W4 = words(ROOT_SEAT);
  const listed = (keys) => keys.map((k) => `'${k}'`).join(", ");
  const found = formsIn(pairs, cover);
  if (found.length > 1)
    return { why: W4.manyForms(cover.file, listed(found.map(([, f]) => f.graph))) };
  const [lang2, form] = found[0] ?? [];
  const all = [cover.root, ...Object.values(cover.forms).map((f) => f.graph)];
  if (!lang2 || !form) return { why: W4.noForm(cover.file, listed(all)) };
  return { lang: lang2, form };
}

// js/shared/reposigns.ts
var exists = (path) => {
  try {
    statSync3(path);
    return true;
  } catch {
    return false;
  }
};
var text3 = (path) => {
  try {
    return readFileSync14(path, "utf8");
  } catch {
    return null;
  }
};
function repoRoot(dir) {
  let at3 = resolve7(dir);
  for (; ; ) {
    if (exists(join9(at3, ".git"))) return at3;
    const up = dirname4(at3);
    if (up === at3) return null;
    at3 = up;
  }
}
function startHook(settings, mark) {
  if (settings === null) return false;
  try {
    const entries = JSON.parse(settings)?.hooks?.SessionStart;
    if (!Array.isArray(entries)) return false;
    return entries.some(
      (e) => Array.isArray(e?.hooks) && e.hooks.some((h) => {
        const command = h?.command;
        return typeof command === "string" && mark.test(command);
      })
    );
  } catch {
    return false;
  }
}
function scopedBinding(dir, ceiling, cover, authDir) {
  if (!cover.bindingFile) return null;
  if (ceiling) migrateLegacyCover(ceiling, cover, authDir);
  return findBindingUpward(dir, cover, authDir, ceiling);
}
function repoSigns(dir, harness, keys = REPO_SIGNS, cover = COVER, authDir) {
  const root = repoRoot(dir);
  const hooks = { "claude-code": false, opencode: false };
  const bound2 = scopedBinding(dir, root, cover, authDir);
  if (bound2) {
    const base = root ?? bound2.dir;
    const hooked2 = {
      "claude-code": startHook(text3(join9(base, keys.settings)), keys.startMark),
      opencode: exists(join9(base, keys.rituals))
    };
    const hasGraph = !!bound2.data.graph;
    const full = hasGraph && !!bound2.data.holon && !!bound2.data.agent_role;
    return {
      root: base,
      cover: hasGraph,
      stamp: full,
      hooks: hooked2,
      verdict: full ? "aligned" : hasGraph ? "partial" : root ? "invite" : "outside"
    };
  }
  if (root === null) return { root, cover: false, stamp: false, hooks, verdict: "outside" };
  const agents = text3(join9(root, cover.file));
  const stamped3 = agents === null ? null : stampOf2(agents, cover);
  const signs = {
    cover: agents !== null && stamped3 !== "foreign" && hasCover(agents, cover),
    stamp: stamped3 === "own",
    hooks: {
      "claude-code": startHook(text3(join9(root, keys.settings)), keys.startMark),
      opencode: exists(join9(root, keys.rituals))
    }
  };
  const hooked = signs.hooks["claude-code"] || signs.hooks.opencode;
  const any = signs.cover || signs.stamp || hooked;
  const block = agents === null ? null : coverBlock(agents, cover.root);
  const carried = !!block?.get("graph") && !!block.get("holon") && !!block.get("agent_role");
  const complete = signs.cover && signs.stamp && (harness === null || harness === "dsh" || harness === "antigravity" || harness === "pi" || harness === "codex" || carried || signs.hooks[harness]);
  const verdict = stamped3 === "foreign" && !hooked ? "foreign" : !any ? cover.bindingFile && isOnboardMuted(dir, authDir) ? "outside" : "invite" : complete ? "aligned" : "partial";
  return { root, ...signs, verdict };
}

// js/shared/standardslice.ts
var C4 = scoped(() => ({ byRealm: /* @__PURE__ */ new Map() }));

// js/bridge/seatorigin.ts
import { AsyncLocalStorage as AsyncLocalStorage2 } from "node:async_hooks";

// js/shared/serviceid.ts
var SERVICE_ID = `${ID_PREFIX}service-`;

// js/bridge/seatorigin.ts
var origin = new AsyncLocalStorage2();

// js/shared/home.ts
import { homedir as homedir3 } from "node:os";
import { join as join10 } from "node:path";
var homeBridgePath = () => join10(homedir3(), HOME_DIR, HOME_BRIDGE_FILE);

// js/bridge/releases.ts
var RELEASES_URL = process.env[envName("BRIDGE_RELEASES_URL")]?.trim() || `https://api.github.com/repos/${SKILL_SET}/releases/latest`;
var RELEASES_PAGE_URL = process.env[envName("BRIDGE_RELEASES_PAGE_URL")]?.trim() || (process.env[envName("BRIDGE_RELEASES_URL")]?.trim() ? null : `https://github.com/${SKILL_SET}/releases/latest`);
var TAG_TTL_MS = 60 * 60 * 1e3;

// js/bridge/update.ts
var RAW_URL = process.env[envName("BRIDGE_RAW_URL")]?.trim() || `https://raw.githubusercontent.com/${SKILL_SET}`;
var envMs2 = (name, dflt) => {
  const v = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(v) && v >= 0 ? v : dflt;
};
var CHECK_INTERVAL_MS = envMs2(envName("BRIDGE_CHECK_INTERVAL_MS"), 6 * 60 * 60 * 1e3);
var FAILED_RETRY_MS = 15 * 60 * 1e3;
var CHECK_SPREAD_MS = CHECK_INTERVAL_MS / 10;
var FIRST_SPREAD_MS = 10 * 60 * 1e3;
var RETRY_FLOOR_MS = envMs2(envName("BRIDGE_RETRY_FLOOR_MS"), 6e4);
var RETRY_JITTER_MS = envMs2(envName("BRIDGE_RETRY_JITTER_MS"), 6e4);
var N = scoped(() => ({ pending: null }));

// js/bridge/standtail.ts
var given = scoped(() => ({
  gen: null,
  standardsGen: null,
  standardsRealms: /* @__PURE__ */ new Set(),
  realityHolons: /* @__PURE__ */ new Set()
}));

// js/bridge/context-gate.ts
var S9 = scoped(() => ({ last: null }));

// js/bridge/passportmodel.ts
var S10 = scoped(() => /* @__PURE__ */ new Map());

// js/shared/ratelimit.ts
var RATE_LIMIT_WAIT_S = 60;
var RESUME_MARGIN_S = 15;
var RESUME_ANSWER_MS = (RATE_LIMIT_WAIT_S + RESUME_MARGIN_S) * 1e3;

// js/bridge/usage.ts
var MIN_GAP_MS = Number(process.env[envName("USAGE_GAP_MS")] || 6e4);
var FLUSH_CAP_MS = Number(process.env[envName("CASE_LEAVE_MS")]) || 1500;
var U = scoped(() => ({
  published: null,
  latest: null,
  at: 0
}));
var USAGE_MAX = Math.min(Number(process.env[envName("USAGE_MAX_BYTES")]) || 2048, 2048);

// js/bridge/runend.ts
var R3 = scoped(() => ({
  run: null,
  /** the run's seats and busy address while a handover pause lasts */
  held: null,
  /**
   * the session's own seats left on the board at its end, their platform ids by key, the status
   * address of their socket, and its address when the main seat is among them: the death
   * window's; `now` — a satellite's, it has no window
   */
  dead: null,
  /**
   * how a seat answered after the run's end goes — never by a socket: with the death window
   * (the run ended closing its seats), at once (a satellite's end), or into the hold record
   * for the return (a handover, a pause or an announced absence: latehold.ts)
   */
  late: null,
  /** the platform ids of the seats this run's end covered — the plugin's `end` answers them */
  ids: []
}));

// js/bridge/claimseat.ts
var S11 = scoped(() => ({
  identities: /* @__PURE__ */ new Map(),
  receipts: /* @__PURE__ */ new Map(),
  /** The seats behind the receipts, as asked. */
  claimed: /* @__PURE__ */ new Map()
}));

// js/bridge/spawned-for.ts
var S12 = scoped(() => ({
  target: null,
  pair: void 0,
  refused: null
}));

// js/bridge/taking.ts
import { mkdirSync as mkdirSync7, readFileSync as readFileSync15, unlinkSync as unlinkSync8, writeFileSync as writeFileSync11 } from "node:fs";
var pathOf = (key) => takingFilePathOf(CFG.authDir, key);
var alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
function takerOf(key) {
  try {
    const t = JSON.parse(readFileSync15(pathOf(key), "utf8"));
    return typeof t.session === "string" && alive(t.pid) ? t.session : null;
  } catch {
    return null;
  }
}
var OWN = scoped(() => /* @__PURE__ */ new Map());
var ownTaking = (key) => OWN.get(key) ?? null;

// js/bridge/seatmoves.ts
import { AsyncLocalStorage as AsyncLocalStorage3 } from "node:async_hooks";
var Q = scoped(() => ({ chain: Promise.resolve() }));
var inMove = new AsyncLocalStorage3();

// js/bridge/holdcanon.ts
var unsaid = scoped(() => /* @__PURE__ */ new Set());

// js/bridge/leave.ts
var K = scoped(() => ({
  /** Busy line cleared by the leave — restored with the seat. */
  status: "",
  /** Busy lines of seats in other graphs cleared by the same leave — each to its seat (#5838). */
  beside: []
}));

// js/bridge/registergate.ts
var MAIN_SEAT = Object.freeze({ id: null, main: true });

// js/bridge/lostplaces.ts
var THIN_RESUME_ID = `${ID_PREFIX}thin-resume-`;

// js/bridge/resumewords.ts
var resumeWords = new Proxy({}, {
  get: (_, k) => words(RESUME)[k]
});

// js/bridge/skillrefresh.ts
var S13 = scoped(() => ({ refreshing: null }));

// js/bridge/suspend.ts
var PAUSE_TTL_S = Math.floor(HOLD_RECORD_MAX_AGE_MS / 1e3);

// js/bridge/resume.ts
var RJ = scoped(() => ({ lapsed: false }));
var D = scoped(() => ({ reopens: 0, said: false }));

// js/bridge/separate.ts
var baseOf2 = (realm, karta, name) => seatBaseOf(keyOf(realm, karta, name)) ?? name;

// js/bridge/evicted.ts
var LOOK_MS = 100;
var RETRY_MS2 = 2e3;
function announceEvicted(code, text4) {
  log(text4);
  const ev = { kind: "evicted", code, text: text4 };
  H2.evictedEvent = ev;
  broadcast(ev);
  notify("warning", ev);
}
async function takenBySession(key, url) {
  const me = sessionOfBridge();
  const ours = (r) => me ? r.session === me : !!r.session && r.client === harnessName() && sameDir(r.cwd, H2.standCwd ?? void 0);
  const changed = () => {
    const r = readHoldRecord(key, true);
    return r && r.url !== url ? ours(r) : null;
  };
  for (; ; ) {
    const got = changed();
    if (got !== null) return got;
    const taker = takerOf(key);
    if (me ? taker !== me : !taker) return changed() ?? false;
    await new Promise((res) => setTimeout(res, LOOK_MS));
  }
}
async function standBeside(key, s, name, beside, once = false) {
  let moved2 = false;
  let reopened = false;
  let retry = once;
  for (; ; ) {
    if (!moved2 && !wasEvicted(s.realm, s.karta, name)) return null;
    try {
      return await beside(s, H2.standCwd);
    } catch (e) {
      moved2 ||= ledKey() !== key;
      if (e instanceof UpstreamError && e.kind === "session" && !reopened) {
        reopened = true;
        const back = await reinitialize().then(
          () => true,
          () => false
        );
        if (back) continue;
      }
      const why = e instanceof Error ? e.message : String(e);
      standingLog(`evicted ${key}: standing beside failed (${why})${retry ? "" : " — one retry"}`);
      if (retry) return { ok: false, text: why };
      retry = true;
      await new Promise((res) => setTimeout(res, RETRY_MS2));
    }
  }
}
async function yieldPlace(key, url, code) {
  const own = ownTaking(key);
  if (own) {
    await own;
    if (H2.currentUrl !== url) return;
  }
  const s = state2.standing;
  const beside = B2.beside;
  if (await takenBySession(key, url)) {
    if (ledKey() !== key) return;
    standingLog(`evicted ${key} by this session's new bridge — released quietly`);
    releaseStanding(holdWords().takenBySession(), false, false, true);
    return;
  }
  const name = s?.name ?? "";
  if (CFG.satellite || !s || !name || !beside)
    return announceEvicted(code, holdWords().evicted(code));
  const base = baseOf2(s.realm, s.karta, name);
  announceEvicted(code, holdWords().evictedBeside(code, name, base));
  F.failed = null;
  await besideAndSay(key, s, name, base, beside, [...state2.places]);
}
async function besideAndSay(key, s, name, base, beside, extras3, once = false) {
  const r = await standBeside(key, s, name, beside, once);
  if (!r) return;
  const others = [];
  if (r.ok)
    for (const x of extras3) {
      const again = await beside(x, H2.standCwd).catch((e) => ({
        ok: false,
        text: e instanceof Error ? e.message : String(e)
      }));
      others.push(
        holdWords().besideOther(`${x.name ?? ""} (${x.realm})`, !!again?.ok, again?.text ?? "")
      );
    }
  F.failed = r.ok ? null : { key, s, name, base, extras: extras3 };
  const text4 = [
    r.ok ? holdWords().besideDone(name, r.text) : holdWords().besideFailed(name, base, r.text),
    ...others
  ].join("\n");
  log(text4);
  standingLog(`evicted ${key}: ${r.ok ? "stood beside" : "could not stand beside"}`);
  notify("warning", { kind: "resumed", text: text4 });
}
var F = scoped(() => ({
  failed: null,
  again: null,
  /** The post-eviction move in flight — a harness call awaits it. */
  pending: null
}));
var B2 = { beside: null };
whenEvicted((key, url, code) => {
  F.pending = yieldPlace(key, url, code).finally(() => {
    F.pending = null;
  });
});

// js/bridge/standing.ts
var seatLeft2 = () => {
  const s = state2.standing;
  return !!s && isParked(s.realm, s.karta, s.name ?? "");
};
seatLeftJudgedBy(seatLeft2);
mainSeatIdBy(() => state2.standing ? standingIdIn(state2.standing.realm) : null);
var R4 = scoped(() => ({ inFlight: null }));

// js/bridge/doorout.ts
function notify(level, data) {
  emit({
    jsonrpc: "2.0",
    method: "notifications/message",
    // A wake takes the session's missed hints open now (hints.ts).
    params: { level, logger: LOGGERS.channel, data: stampHints(data) }
  });
}

// js/bridge/spool.ts
import { appendFileSync as appendFileSync3, mkdirSync as mkdirSync8, readFileSync as readFileSync16, unlinkSync as unlinkSync9 } from "node:fs";
import { dirname as dirname5 } from "node:path";
var HANDOFF_MS = Number(process.env[envName("BRIDGE_DAEMON_HANDOFF_MS")]) || 12e3;
var DRAIN_MS = HANDOFF_MS + 5e3;
function append(path, entry) {
  try {
    appendFileSync3(path, JSON.stringify(entry) + "\n", { mode: 384 });
  } catch (e) {
    const id = entry.frame === void 0 ? "" : `, frame ${String(parseFrame(entry.frame)?.id ?? "?")}`;
    log(`handover spool not written (${path}${id}): ${e.message}`);
  }
}
function openSpool(path) {
  try {
    mkdirSync8(dirname5(path), { recursive: true, mode: 448 });
  } catch {
  }
  append(path, { open: Date.now() });
}
var spoolFrame = (path, raw) => append(path, { frame: raw, at: Date.now() });
var closeSpool = (path) => append(path, { done: Date.now() });
function parseFrame(raw) {
  try {
    const f = JSON.parse(raw);
    return f && typeof f === "object" ? f : null;
  } catch {
    return null;
  }
}

// js/bridge/handoff.ts
var pending = /* @__PURE__ */ new Set();
function keepUntilEvicted(holder, key, statusUrl2) {
  const path = spoolFilePathOf(CFG.authDir, key);
  const door = socketPathOf(CFG.authDir, key);
  openSpool(path);
  const spilled = spillHeld((raw) => spoolFrame(path, raw));
  if (spilled) log(`place ${key}: ${spilled} frame(s) held by the gate go to the handover spool`);
  let timer;
  let over = false;
  const done2 = new Promise((resolve10) => {
    const end = (why, after2) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      closeSpool(path);
      log(`place ${key} handed over: ${why}`);
      void Promise.resolve(after2).then(() => resolve10());
    };
    timer = setTimeout(() => {
      const cleared = statusUrl2 ? clearBusy(key, statusUrl2, door) : void 0;
      end(`no successor took the socket in ${HANDOFF_MS / 1e3}s — closed`, cleared);
      holder.close("the successor did not take the place");
    }, HANDOFF_MS);
    holder.handOff(
      (raw) => spoolFrame(path, raw),
      (code) => end(
        code === EVICTED_CODE ? "the successor took the socket (close 4000)" : `the socket closed (${code})`
      )
    );
  });
  pending.add(done2);
}
async function clearBusy(key, statusUrl2, door) {
  if (onDispatcher(statusUrl2))
    return log(`place ${key}: busy line left — the dispatcher's channel`);
  if (await localSocketAlive(door)) {
    log(`place ${key}: busy line left — the successor's door is up`);
    return;
  }
  const st = await publishStatusTo(statusUrl2, "", 3e3);
  log(`place ${key}: ${st.ok ? "busy line cleared" : `busy line not cleared — ${st.body}`}`);
}
function letGo2(holder, keepFor, reason, statusUrl2 = null) {
  if (holder && keepFor) return keepUntilEvicted(holder, keepFor, statusUrl2);
  if (holder?.alive) E.pulse?.("last", holder);
  holder?.close(reason);
}

// js/bridge/hold.ts
function keyFor() {
  const s = state2.standing;
  return s ? keyOf(s.realm, s.karta, s.name ?? "") : ENV_KEY;
}
var ledKey = () => H2.currentKey;
var doors = () => [
  ...H2.door ? [H2.door] : [],
  ...extraPlaces().map((p) => p.door)
];
function isOwn(realm, karta, name) {
  const s = state2.standing;
  if (!H2.currentKey) return false;
  if (extraOf(realm, karta, name)) return true;
  return !!s && (s.realm === realm || sameRealm(s.realm, realm)) && String(s.karta) === String(karta) && (s.name ?? "") === name && H2.currentKey === keyFor();
}
function wasEvicted(realm, karta, name) {
  return !!H2.evictedKey && H2.evictedKey === H2.currentKey && isOwn(realm, karta, name);
}
var isParked = (realm, karta, name) => H2.parked && isOwn(realm, karta, name);
function broadcast(ev) {
  for (const d of doors()) d.broadcast(ev);
}
var standingIdIn = (realm) => (extraIn(realm)?.door ?? H2.door)?.standingId ?? null;
function releaseStanding(reason, forget = false, keepBeside = false, own = false, keepBusy = false, ended = false) {
  if (forget && H2.currentKey) dropOwnHoldRecord(H2.currentKey, H2.currentUrl);
  if (!keepBeside) dropAllExtras(reason, forget, own, ended);
  if (!H2.holder && !H2.door) return;
  void (ended ? H2.door?.dropBatches() : H2.door?.flushBatches());
  const key = H2.currentKey ?? void 0;
  const handover = handoverReason();
  if (handover && !forget) {
    standingLog(`handed over ${H2.currentKey ?? "?"}: ${handover}`);
    broadcast({ kind: "handover", key, text: handover });
  } else {
    standingLog(`released ${H2.currentKey ?? "?"}: ${reason}${forget ? " (record dropped)" : ""}`);
    const released2 = {
      kind: "released",
      key,
      text: reason,
      ...own && { own },
      ...ended && { ended }
    };
    broadcast(released2);
    notify("info", released2);
  }
  const busy = keepBusy ? null : H2.currentStatusUrl;
  letGo2(H2.holder, handover && !forget ? key ?? null : null, reason, busy);
  Object.assign(H2, { holder: null, proven: false });
  for (const w of [...H2.helloWaiters]) w(null);
  H2.door?.close();
  H2.door = null;
  Object.assign(H2, { parked: false, unheard: false, currentKey: null, currentUrl: null });
  Object.assign(H2, { currentStatusUrl: null, evictedKey: null, evictedEvent: null });
}

// js/shared/graph-receipt.ts
import { lstatSync as lstatSync2, realpathSync as realpathSync3 } from "node:fs";
import { basename, dirname as dirname6, isAbsolute, resolve as resolve8 } from "node:path";
var receipts = /* @__PURE__ */ new WeakMap();
function carryGraphReceipt(frame, seen2, root) {
  if (frame && isGraphInbox(frame) && typeof seen2 === "string")
    receipts.set(frame, { path: seen2, root });
}
function receiptGraph(frames) {
  const paths = /* @__PURE__ */ new Map();
  for (const f of frames) {
    const receipt = receipts.get(f);
    if (!receipt) continue;
    const { path, root } = receipt;
    if (!isAbsolute(path) || dirname6(resolve8(path)) !== resolve8(standingsDirOf(root)) || !/^[a-f0-9]{16}(?:\.[a-f0-9]{8})?\.seen$/.test(basename(path)) || realpathSync3(dirname6(path)) !== resolve8(realpathSync3(root), "standings"))
      throw new Error("graph receipt outside its bridge standings directory");
    try {
      if (lstatSync2(path).isSymbolicLink()) throw new Error("graph receipt path is a link");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const keys = paths.get(path) ?? /* @__PURE__ */ new Set();
    for (const k of deliveryKeys(f)) keys.add(k);
    paths.set(path, keys);
  }
  for (const [path, keys] of paths) {
    const seen2 = seenIds(path);
    for (const k of keys) noteSeenStrict(path, k, seen2);
  }
}

// js/shared/softbatch.ts
function separateGraphBatch(ev) {
  const graph = ev.frames?.filter(isGraphInbox) ?? [];
  if (!graph.length) return { graph, rest: ev };
  const other = splitBatch(ev.frames ?? [], Infinity, () => false).kept.filter(
    (f) => !isGraphInbox(f)
  );
  const graphMarks2 = new Set(graph.flatMap((f) => deliveryKeys(f)));
  const text4 = !other.length ? "" : ev.kind === "stale" ? staleBatch(other, () => false, [], false).text : batchText(other);
  return {
    graph,
    rest: {
      ...ev,
      frames: other,
      marks: ev.marks?.filter((key) => !graphMarks2.has(key)),
      text: text4,
      body: void 0
      // its indexes point into the frames before the split
    }
  };
}

// js/extension/channel.ts
var ASIDE_MS = Number(process.env[envName("PI_ASIDE_MS")]) || 3e3;
var TACT_POLL_MS = 1e3;
function setupChannel(pi) {
  const P4 = words(PLUGIN);
  let ctxRef = null;
  let ended = true;
  pi.on("session_start", async (_event, ctx) => {
    ended = false;
    ctxRef = ctx;
  });
  pi.on("session_shutdown", async () => {
    ended = true;
    ctxRef = null;
    dropTact();
    if (asideTimer) clearTimeout(asideTimer);
    asideTimer = null;
    aside.splice(0);
    graphHandoff = null;
  });
  function loud(text4, fatal = true) {
    if (ctxRef?.hasUI) ctxRef.ui.notify(text4, fatal ? "error" : "warning");
    pi.sendMessage(
      { customType: LOGGERS.channel, content: markFrame(text4), display: true, details: { fatal } },
      { triggerTurn: true, deliverAs: "steer" }
    );
  }
  const aside = [];
  const contextOnly = (f) => isGraphInbox(f) || f.type === "hello";
  let graphHandoff = null;
  let asideTimer = null;
  const marks = /* @__PURE__ */ new Set();
  function noteText(keys) {
    for (const k of keys ?? []) marks.add(k);
    for (const old of marks) if (marks.size > 500) marks.delete(old);
  }
  function takeAsides() {
    if (asideTimer) clearTimeout(asideTimer);
    asideTimer = null;
    const unit = aside.splice(0);
    const out2 = splitBatch(unit, Infinity, (k) => marks.has(k));
    aside.push(...unit.filter(contextOnly));
    return out2.kept.filter((f) => !contextOnly(f));
  }
  function flushAsides() {
    const got = takeAsides();
    if (!got.length) return;
    pi.sendMessage(
      {
        customType: LOGGERS.channel,
        content: markFrame(batchText(got)),
        display: true,
        details: { count: got.map((f) => f.id ?? null) }
      },
      { triggerTurn: false, deliverAs: "nextTurn" }
    );
  }
  pi.on("before_agent_start", async () => {
    if (ended || halted || !aside.some(contextOnly)) return;
    if (asideTimer) clearTimeout(asideTimer);
    asideTimer = null;
    const unit = [...aside];
    const out2 = splitBatch(unit, Infinity, (k) => marks.has(k));
    if (!out2.kept.length) return;
    const token = randomUUID();
    graphHandoff = { token, unit, kept: out2.kept, keys: out2.keys };
    return {
      message: {
        customType: LOGGERS.channel,
        content: markFrame(batchText(out2.kept)),
        display: true,
        details: { graphInbox: true, receipt: token }
      }
    };
  });
  pi.on("context", async (event) => {
    const h = graphHandoff;
    if (halted || !h || !event.messages.some((m) => m.details?.receipt === h.token)) return;
    try {
      receiptGraph(h.kept);
    } catch (e) {
      ctxRef?.ui?.notify?.(`graph receipt failed: ${e.message}`, "error");
      throw e;
    }
    noteText(h.keys);
    for (let i = aside.length - 1; i >= 0; i--) if (h.unit.includes(aside[i])) aside.splice(i, 1);
    graphHandoff = null;
  });
  function sendBatch(ev) {
    const frames = ev.frames ?? [];
    const gathered = aside.filter((f) => !isGraphInbox(f));
    const got = ev.body && ridesIn(gathered, frames, ev.body) ? takeAsides() : [];
    pi.sendMessage(
      {
        customType: LOGGERS.channel,
        content: markFrame(
          Array.isArray(ev.frames) && ev.body ? batchBodyText(frames, ev.body, got) : ev.text ?? ""
        ),
        display: true,
        details: ev.kind === "stale" ? { stale: true } : { backlog: true }
      },
      { triggerTurn: true, deliverAs: "steer" }
    );
  }
  let tact = null;
  let tactPoll = null;
  function dropTact() {
    if (tactPoll) clearInterval(tactPoll);
    tactPoll = null;
    tact = null;
  }
  function releaseTact() {
    if (tactPoll) clearInterval(tactPoll);
    tactPoll = null;
    const t = tact;
    tact = null;
    if (t && !ended) sendBatch(t);
  }
  function olderTact(ev) {
    const at3 = tactAt(ev.frames);
    const was = tact ? tactAt(tact.frames) : "";
    return !!at3 && !!was && at3 < was;
  }
  function holdTact(ev) {
    if (olderTact(ev)) return;
    tact = ev;
    tactPoll ??= setInterval(() => {
      if (ctxRef?.isIdle?.() !== false) releaseTact();
    }, TACT_POLL_MS);
    tactPoll.unref?.();
  }
  pi.on("agent_end", async () => releaseTact());
  let halted = false;
  function stopped(text4) {
    halted = true;
    graphHandoff = null;
    if (tactPoll) clearInterval(tactPoll);
    tactPoll = null;
    tact = null;
    if (asideTimer) clearTimeout(asideTimer);
    asideTimer = null;
    aside.splice(0);
    if (ctxRef?.isIdle?.() === false) ctxRef.abort?.();
    if (ctxRef?.hasUI) ctxRef.ui.notify(text4, "error");
    pi.sendMessage(
      {
        customType: LOGGERS.channel,
        content: markFrame(text4),
        display: true,
        details: { stopped: true }
      },
      { triggerTurn: false, deliverAs: "nextTurn" }
    );
  }
  return (params) => {
    if (ended) return;
    let ev = params?.data;
    if (!ev || typeof ev !== "object") return;
    if (ev.kind === "held") halted = false;
    if (halted && ev.kind !== "stopped") return;
    switch (ev.kind) {
      case "frame": {
        const frame = cardFrame(ev.frame ?? null);
        carryGraphMarks(frame, ev.marks);
        carryGraphReceipt(frame, ev.seen, authDirFromEnv());
        const raw = ev.raw ?? "";
        if (frame?.type === "hello") {
          for (let i = aside.length - 1; i >= 0; i--)
            if (aside[i].type === "hello") aside.splice(i, 1);
          aside.push(frame);
          if (ctxRef?.hasUI) ctxRef.ui.setStatus?.(PRODUCT, P4.listening());
          return;
        }
        if (frame?.type === "status") return;
        if (frame && eventIn(frame, (k) => marks.has(k))) return;
        if (frame?.type === "message") {
          for (let i = aside.length - 1; i >= 0; i--)
            if (aside[i].type === "hello") aside.splice(i, 1);
        }
        if (isGraphInbox(frame)) {
          aside.push(frame);
          return;
        }
        if (frame && (byKind(frame) || roomKind(frame)?.aside) && !addressedToMine(frame)) {
          aside.push(frame);
          asideTimer ??= setTimeout(flushAsides, ASIDE_MS);
          asideTimer.unref?.();
          return;
        }
        noteText(deliveryKeys(frame));
        const own = frame && caseKey(frame);
        const ride = !!own && aside.some((f) => !isGraphInbox(f) && caseKey(f) === own);
        if (!ride) flushAsides();
        const got = ride ? takeAsides() : [];
        const text4 = frame ? countsWithShown(got, [
          ...batchShown(got),
          { frame, text: (w) => frameToText(frame, raw, w) }
        ]).join("\n") : raw;
        const later = byKind(frame) && stackOf(frame) === "batch";
        pi.sendMessage(
          {
            customType: LOGGERS.channel,
            content: markFrame(text4),
            display: true,
            details: frame ?? { raw }
          },
          { triggerTurn: true, deliverAs: later ? "followUp" : "steer" }
        );
        return;
      }
      case "dead":
        loud(P4.dead(String(ev.code)));
        return;
      case "stale":
      case "backlog":
        {
          const parts2 = separateGraphBatch(ev);
          aside.push(...parts2.graph.filter((f) => !eventIn(f, (k) => marks.has(k))));
          ev = parts2.rest;
        }
        noteText(ev.marks);
        if (!ev.text) return;
        if (onlyTacts(ev.frames) && ctxRef?.isIdle?.() === false) return holdTact(ev);
        if (ev.frames?.some(isTact) && !olderTact(ev)) tact = null;
        sendBatch(ev);
        return;
      case "stopped":
        stopped(P4.stopped(ev.text ?? ""));
        return;
      case "evicted":
        loud(P4.evicted(String(ev.code)));
        return;
      case "alive":
        loud(P4.alive(ev.version ?? ""), false);
        return;
      case "note":
        if (ctxRef?.hasUI && ev.text) ctxRef.ui.notify(P4.note(ev.text), "warning");
        return;
      case "released":
        if (ev.ended) dropTact();
        return;
      case "attached":
      case "held":
      case "lost":
      case "resumed":
        return;
    }
  };
}

// js/shared/ritualcover.ts
import { readdirSync as readdirSync4, readFileSync as readFileSync17 } from "node:fs";
import { join as join11 } from "node:path";
function headings(text4) {
  const lines = text4.split("\n");
  let i = lines[0]?.trim() === "---" ? lines.findIndex((l, n2) => n2 > 0 && l.trim() === "---") + 1 : 0;
  let fenced = false;
  const out2 = [];
  for (; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (/^\s*(?:```|~~~)/.test(l)) fenced = !fenced;
    else if (!fenced && /^#{1,6}\s/.test(l)) out2.push(l.replace(/^#+\s*|\s+#+\s*$/g, "").trim());
  }
  return out2;
}
function bodyLang(text4) {
  const heads = headings(text4).map((h) => h.toLowerCase());
  return LANGS.find((l) => heads.some((h) => h.startsWith(RITES[l].lifecycle().toLowerCase())));
}
function sectionsOf(text4) {
  const heads = headings(text4);
  const out2 = {};
  for (const k of Object.keys(SECTIONS)) {
    const h = heads.find(SECTIONS[k]);
    if (h) out2[k] = h;
  }
  return out2;
}
function boundInScope(dir, ceiling, cover, authDir) {
  if (ceiling) migrateLegacyCover(ceiling, cover, authDir);
  return findBindingUpward(dir, cover, authDir, ceiling);
}
function ritualCover(dir, cover = COVER, authDir) {
  const gitTop = repoRoot(dir);
  if (cover.bindingFile) {
    const bound2 = boundInScope(dir, gitTop, cover, authDir);
    if (bound2) {
      const graph2 = bound2.data.graph;
      if (!graph2) return null;
      const holon2 = bound2.data.holon || void 0;
      const role3 = bound2.data.agent_role || void 0;
      let md = "";
      try {
        md = readFileSync17(join11(bound2.dir, cover.file), "utf8");
      } catch {
        if (gitTop && gitTop !== bound2.dir) {
          try {
            md = readFileSync17(join11(gitTop, cover.file), "utf8");
          } catch {
          }
        }
      }
      const lang3 = md ? bodyLang(md) : void 0;
      const { on: on2 } = ritualsOf(bindingDataToMap(bound2.data));
      const sections2 = md ? sectionsOf(md) : {};
      return {
        root: bound2.dir,
        graph: graph2,
        ...holon2 ? { holon: holon2 } : {},
        ...role3 ? { role: role3 } : {},
        lang: lang3,
        on: on2,
        sections: sections2
      };
    }
  }
  const root = gitTop;
  if (!root) return null;
  let text4;
  try {
    text4 = readFileSync17(join11(root, cover.file), "utf8");
  } catch {
    return null;
  }
  if (stampOf2(text4, cover) === "foreign") return null;
  const block = coverBlock(text4, cover.root);
  const graph = block?.get("graph");
  if (!block || !graph) return null;
  const holon = block.get("holon") || void 0;
  const role2 = block.get("agent_role") || void 0;
  const lang2 = bodyLang(text4);
  const { on } = ritualsOf(block);
  const sections = sectionsOf(text4);
  return {
    root,
    graph,
    ...holon ? { holon } : {},
    ...role2 ? { role: role2 } : {},
    lang: lang2,
    on,
    sections
  };
}
function mergeHeads(s, trunk) {
  return trunk && s.trunk ? [s.trunk] : [s.lifecycle, s.merge];
}
function startWord(c) {
  const { graph, holon, role: role2, lang: lang2 } = c;
  return holon && role2 ? wordsIn(RITUAL_START, lang2).start({ graph, holon, role: role2 }) : wordsIn(RITES, lang2).early(graph);
}

// js/shared/trunkpush.ts
import { execFileSync } from "node:child_process";
var TRUNK = /^(?:refs\/heads\/)?(?:main|master)$/;
var REF_LINE = /^ ([ *+-]) \S+(?: \S+)*? +\S+ -> (\S+)/gm;
var words2 = (args) => args.match(/(?:\\.|'[^']*'|"(?:[^"\\]|\\.)*"|[^ '"\\])+/g) ?? [];
function git(cwd, ...a) {
  try {
    const stdio = ["ignore", "pipe", "ignore"];
    return execFileSync("git", a, { cwd, encoding: "utf8", stdio, windowsHide: true }).trim();
  } catch {
    return "";
  }
}
function targets(args) {
  const pos = [];
  let skip = false;
  for (const t of words2(args)) {
    if (skip) skip = false;
    else if (/^[0-9]*(?:>>?|<|>&)$/.test(t)) skip = true;
    else if (/^[0-9]*(?:>>?|<|>&)/.test(t)) continue;
    else if (/['"\\$`]/.test(t)) return null;
    else if (/^--(?:all|mirror)$/.test(t)) return null;
    else if (/^(?:-o|--push-option|--receive-pack|--exec|--repo)$/.test(t)) skip = true;
    else if (!t.startsWith("-")) pos.push(t);
  }
  const out2 = [];
  let tag = false;
  for (const r of pos.slice(1)) {
    if (tag) tag = false;
    else if (r === "tag") tag = true;
    else out2.push(r.replace(/^\+/, "").split(":").at(-1) || "HEAD");
  }
  return out2.length ? out2 : ["HEAD"];
}
var isTrunk = (branch) => TRUNK.test(branch);
var namesTrunk = (runs) => runs.some((args) => (targets(args) ?? []).some((r) => TRUNK.test(r)));
var refFlags = (output) => [...output.matchAll(REF_LINE)].map((m) => m[1] ?? "");
var REF_LIKE = /^ ?[ *+\-!=][\t ](?=.* -> |\s*\[|\s*[0-9a-f]{4,}\.\.)/;
var unreadRefLines = (output) => output.split("\n").filter((l) => REF_LIKE.test(l) && !new RegExp(REF_LINE.source).test(l)).length;
function toTrunk(runs, output, cwd, quiet = false) {
  const printed = [...output.matchAll(REF_LINE)].map((m) => m[2] ?? "");
  if (printed.length) return printed.some((r) => TRUNK.test(r));
  const branch = () => cwd ? git(cwd, "symbolic-ref", "--short", "-q", "HEAD") : "";
  if (quiet) return namesTrunk(runs) ? true : isTrunk(branch()) ? null : false;
  return runs.some(
    (args) => (targets(args) ?? []).some((r) => TRUNK.test(r === "HEAD" ? branch() : r))
  );
}

// js/shared/ritualjudge.ts
var ARG = String.raw`(?:>&|\\.|'[^']*'|"(?:[^"\\]|\\.)*"|[^;&|)\n'"\\])*`;
var ENV = String.raw`(?:env +)?(?:[A-Za-z_]+=\S+ +)*`;
var PUSH = String.raw`${ENV}git(?: -C \S+)* push`;
var at2 = (head, noop) => String.raw`(?:^|[;&|(\n] *)${head}(?=[ ;&|)\n]|$)(?!${ARG} (?:${noop})(?:[ ;&|)\n]|$))`;
var PULL = new RegExp(
  at2(String.raw`${ENV}git(?: -C \S+)* (?:checkout|switch)`, "-h|--help") + String.raw` (?:main|master)(?=[ ;&|)\n]|$)` + String.raw`(?:${ARG}(?:&&|;|\n))+ *${ENV}git(?: -C \S+)* pull(?=[ ;&|)\n]|$)`
);
var REFUSED = /^(?:fatal:|error:| ! \[(?:remote )?rejected\])/m;
var PUSH_REPORT = /To [^\n]+(?:\n [!=] .*)*\n [ *+-]/;
var HELD = /^(?:[Ee]rror:|fatal:|GraphQL:|X )|not mergeable|merge failed/m;
var TAGS_OUT = /^(?=[\s\S]*\n [*] \[new tag\])(?![\s\S]*\n (?:[ +-] |\* (?!\[new tag\])))/;
var QUIET = new RegExp(
  String.raw`^(?:${ARG}[;&|(\n] *)*` + PUSH + String.raw`(?=[ ;&|)\n]|$)(?!${ARG} (?:-h|--help)(?:[ ;&|)\n]|$))` + ARG + String.raw` (?:-q|--quiet)(?=[ ;&|)\n]|$)`
);
function ran(c, head, noop, said) {
  if (!new RegExp(at2(head, noop)).test(c.command)) return false;
  const last = new RegExp(at2(head, noop) + ARG + String.raw`\s*(?:&&|$)`).test(c.command);
  return (c.exit ?? 0) === 0 && last || said.test(c.output);
}
function tagOnly(args) {
  let skip = false;
  let tags = false;
  let broad = false;
  const pos = [];
  for (const t of words2(args)) {
    if (skip) skip = false;
    else if (/^[0-9]*(?:>>?|<|>&)$/.test(t)) skip = true;
    else if (/^[0-9]*(?:>>?|<|>&)/.test(t)) continue;
    else if (/['"\\$`]/.test(t)) broad = true;
    else if (t === "--tags") tags = true;
    else if (/^(?:--(?:all|mirror|follow-tags|delete)(?:=|$)|-d$)/.test(t)) broad = true;
    else if (/^(?:-o|--push-option|--receive-pack|--exec)$/.test(t)) skip = true;
    else if (!t.startsWith("-")) pos.push(t);
  }
  const refs = pos.slice(1);
  let name = false;
  let ok = true;
  for (const r of refs) {
    if (name) name = false;
    else if (r === "tag") name = true;
    else if (!/^\+?refs\/tags\/[^:]+(?::refs\/tags\/[^:]+)?$/.test(r)) ok = false;
  }
  if (broad) return "no";
  if (ok && !name && (refs.length > 0 || tags)) return "tag";
  return refs.length === 1 && !tags && /^(?!refs\/|tag$)[^:+]+$/.test(refs[0] ?? "") ? "bare" : "no";
}
var pushRuns = (c) => {
  const all = new RegExp(String.raw`(?:^|[;&|(\n] *)${PUSH}(?=[ ;&|)\n]|$)(${ARG})`, "g");
  return [...c.command.matchAll(all)].map((m) => m[1] ?? "");
};
function tagsOnly(c) {
  const kinds = pushRuns(c).map(tagOnly);
  return kinds.length > 0 && !kinds.includes("no") && (!kinds.includes("bare") || TAGS_OUT.test(`
${c.output}`));
}
function quietLanded(c, cwd) {
  if (!cwd) return false;
  const head = git(cwd, "rev-parse", "HEAD");
  const trunk = isTrunk(git(cwd, "rev-parse", "--abbrev-ref", "HEAD"));
  return head !== "" && head === git(cwd, "rev-parse", "@{push}") && (!trunk || namesTrunk(pushRuns(c)));
}
function exitRefused(c) {
  const last = new RegExp(at2(PUSH, "-h|--help") + ARG + String.raw`\s*$`);
  return c.exit != null && c.exit !== 0 && last.test(c.command) && !PUSH_REPORT.test(c.output);
}
function pushed(c, cwd) {
  if (REFUSED.test(c.output) || tagsOnly(c) || exitRefused(c)) return false;
  if (ran(c, PUSH, "-h|--help", PUSH_REPORT)) return true;
  return QUIET.test(c.command) && !c.command.includes("<<") && quietLanded(c, cwd);
}
function pushedTo(c, cwd) {
  if (!pushed(c, cwd)) return null;
  const to = toTrunk(pushRuns(c), c.output, cwd, QUIET.test(c.command));
  return to === null ? null : to ? "trunk" : "branch";
}
function pushedAgain(c) {
  const flags = refFlags(c.output);
  if (!flags.length || unreadRefLines(c.output) > 0) return false;
  return flags.every((f) => f === " " || f === "+");
}
function merged(c) {
  if (HELD.test(c.output)) return false;
  const noop = "-h|--help|--auto|--disable-auto";
  return ran(c, "gh pr merge", noop, /(Merged|Squashed and merged|Rebased and merged) pull request/) || ran(c, "fj pr merge", noop, /Merged PR #/) || (c.exit ?? 0) === 0 && PULL.test(c.command);
}

// js/shared/ritenotes.ts
function shellNotes(cover, call, dir, skip = () => false) {
  const W4 = wordsIn(RITES, cover.lang);
  const { on, holon, sections } = cover;
  const push = on.has("push") && !skip("push") ? pushedTo(call, dir) : null;
  const said = [];
  if (push === "branch") said.push((pushedAgain(call) ? W4.again : W4.push)(sections.check));
  if (push === "trunk" || on.has("merge") && !skip("merge") && merged(call))
    said.push(W4.merge(holon, ...mergeHeads(sections, push === "trunk")));
  return said;
}

// js/shared/lifecycle-core.ts
var QUESTION_TOOLS = /* @__PURE__ */ new Set([
  "AskUserQuestion",
  "question",
  "ask_question",
  "ask_user_question"
]);
var isKnownLang = (v) => LANGS.includes(v ?? "");
function evaluateLifecycleCore(req, deps = {}) {
  const dir = req.cwd || process.cwd();
  const harness = req.harness;
  const authDir = deps.authDir;
  const reqLang = isKnownLang(req.lang) ? req.lang : void 0;
  if (req.event === "PreToolUse") {
    const toolName = String(req.tool_name ?? "");
    if (!QUESTION_TOOLS.has(toolName)) return null;
    const signs = repoSigns(dir, harness, REPO_SIGNS, COVER, authDir);
    const blocked = QUESTION_SCOPE === "all" || signs.cover;
    if (!blocked) return { decision: "allow" };
    const cover = ritualCover(dir, COVER, authDir);
    return { decision: "deny", reason: wordsIn(QUESTION_GUARD, cover?.lang ?? reqLang).guard() };
  }
  if (req.event === "SessionStart") {
    const source = req.source || "startup";
    if (source === "compact") return null;
    const cover = ritualCover(dir, COVER, authDir);
    const effectiveLang = cover?.lang ?? reqLang;
    if (cover) {
      const skip = deps.skipRite?.(cover.root, source, "start") ?? false;
      const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
      return cover.on.has("start") && !skip ? { messages: [startWord(effective)] } : {};
    }
    return repoSigns(dir, harness, REPO_SIGNS, COVER, authDir).verdict === "invite" ? { messages: [wordsIn(ONBOARD_START, reqLang).start()] } : {};
  }
  if (req.event === "PostToolUse" || req.event === "PostInvocation") {
    if (req.shell_calls?.some((c) => pushed(c, dir))) {
      deps.onPush?.(dir);
    }
    const cover = ritualCover(dir, COVER, authDir);
    if (!cover || !req.shell_calls?.length) return {};
    const effectiveLang = cover.lang ?? reqLang;
    const effective = effectiveLang ? { ...cover, lang: effectiveLang } : cover;
    const messages = [];
    for (const call of req.shell_calls) {
      messages.push(
        ...shellNotes(
          effective,
          call,
          dir,
          (kind2) => deps.skipRite?.(cover.root, "Bash", kind2) ?? false
        )
      );
    }
    return messages.length ? { messages } : {};
  }
  return null;
}

// js/shared/covercontract.ts
import { readFileSync as readFileSync18 } from "node:fs";
import { join as join12 } from "node:path";
function contractOf(text4, cover = COVER) {
  if (stampOf2(text4, cover) === "foreign") return { kind: "foreign" };
  if (repeatedKeys(text4).length) return { kind: "ambiguous" };
  const block = coverBlock(text4, cover.root);
  const pairs = frontMatter(text4);
  const stamps = Object.values(cover.forms).flatMap((f) => {
    const re = f.contractStamp ?? f.stamp;
    return [...text4.matchAll(new RegExp(re.source, `${re.flags.replace("g", "")}g`))].map(
      (m) => m[1]
    );
  });
  if (pairs) {
    const form = formOf2(pairs, cover);
    const count = Object.values(cover.forms).filter(
      (f) => pairs.has(f.graph) || pairs.has(f.role)
    ).length;
    if ("why" in form && count > 1 || block && count > 0) return { kind: "ambiguous" };
  }
  const values = [...block?.has("contract") ? [block.get("contract")] : [], ...stamps];
  if (!values.length) return { kind: "missing" };
  if (values.length > 1) return { kind: "ambiguous" };
  const value = values[0] ?? "";
  const n2 = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(n2) ? { kind: "known", contract: n2 } : { kind: "invalid" };
}
function contractWarning(c, lang2) {
  return c.kind === "known" && c.contract < CONTRACT_SUPPORT.minimum ? wordsIn(CONTRACT_WORDS, lang2).unsupported(c.contract) : null;
}
function repoContractWarning(dir, lang2) {
  if (readDirectBinding(dir)) return null;
  const root = repoRoot(dir);
  if (!root || readDirectBinding(root)) return null;
  try {
    return contractWarning(contractOf(readFileSync18(join12(root, COVER.file), "utf8")), lang2);
  } catch {
    return null;
  }
}

// js/shared/memorypath.ts
import { lstatSync as lstatSync3, readlinkSync } from "node:fs";
import { homedir as homedir4 } from "node:os";
import { dirname as dirname7, isAbsolute as isAbsolute2, join as join13, parse } from "node:path";
var slash = (p) => p.replaceAll("\\", "/");
var parts = (p) => p.slice(parse(p).root.length).split(/[\\/]+/);
function real(p, inMemory = () => false) {
  let r = parse(p).root;
  let rest = parts(p);
  let hops = 0;
  while (rest.length) {
    const c = rest.shift();
    if (!c || c === ".") continue;
    if (c === "..") {
      r = dirname7(r);
      continue;
    }
    const q = join13(r, c);
    let link = false;
    try {
      link = lstatSync3(q).isSymbolicLink();
    } catch {
    }
    if (!link) {
      r = q;
      continue;
    }
    let l = "";
    try {
      l = readlinkSync(q);
    } catch {
    }
    if (++hops > 40 || !l || inMemory(q)) return null;
    if (isAbsolute2(l)) r = parse(l).root;
    rest = [...parts(l), ...rest];
  }
  return r;
}
function inLocalMemory(path, base) {
  const home = join13(homedir4(), ".claude", "projects");
  const projects = slash(real(home) ?? home).toLowerCase();
  const inMemory = (p) => {
    const x = `${slash(p)}/`.toLowerCase();
    return /\/\.claude\/projects\/.*\/memory\//.test(x) || x.startsWith(`${projects}/`) && /\/memory\//.test(x.slice(projects.length));
  };
  const abs = isAbsolute2(path) ? path : `${base || process.cwd()}/${path}`;
  const r = real(abs, inMemory);
  return r === null || inMemory(abs) || inMemory(r);
}

// js/shared/seatbydir.ts
import { readdirSync as readdirSync5, readFileSync as readFileSync19 } from "node:fs";
import { join as join14 } from "node:path";
function seatByDir(authDir, cwd, client, now2 = Date.now()) {
  const seats = /* @__PURE__ */ new Map();
  let files;
  try {
    files = readdirSync5(standingsDirOf(authDir)).filter((f) => f.endsWith(".hold"));
  } catch {
    return null;
  }
  for (const f of files) {
    try {
      const r = JSON.parse(readFileSync19(join14(standingsDirOf(authDir), f), "utf8"));
      if (r?.client !== client || r.left === true || !sameDir(r.cwd, cwd)) continue;
      if (typeof r.at !== "number" || now2 - r.at > HOLD_RECORD_MAX_AGE_MS) continue;
      if (typeof r.realm !== "string" || !r.realm || r.karta == null) continue;
      if (typeof r.name !== "string" || !r.name) continue;
      const seat = { realm: r.realm, karta: String(r.karta), name: r.name };
      seats.set(`${seat.realm}\0${seat.karta}\0${seat.name}`, seat);
    } catch {
    }
  }
  return seats.size === 1 ? [...seats.values()][0] : null;
}

// js/shared/turnend.ts
var TURN_RITE = "turn";
var SPEAKING = /* @__PURE__ */ new Map([
  [tool("case"), /* @__PURE__ */ new Set(["ask", "say", "answer", "talk", "line"])],
  [tool("channel"), /* @__PURE__ */ new Set(["send"])]
]);
var WATCHED_MS = 30 * 6e4;

// js/shared/lifecycle-hook.ts
var WRITE_TOOLS = /* @__PURE__ */ new Set([
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "write_file",
  "edit_file",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "edit_notebook",
  "write",
  "edit",
  "patch",
  "apply_patch"
]);
function writePathsOf(toolName, input) {
  const i = input ?? {};
  if (toolName === "patch" || toolName === "apply_patch") {
    return [
      ...String(i.patchText ?? "").matchAll(
        /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm
      )
    ].map((m) => (m[1] ?? "").trim());
  }
  if (!WRITE_TOOLS.has(toolName)) return [];
  const candidates = [i.file_path, i.notebook_path, i.Path, i.TargetFile, i.path, i.filePath];
  return candidates.filter((v) => typeof v === "string" && v.length > 0);
}
function evaluateLifecycleHook(req, deps = {}) {
  const dir = req.cwd || process.cwd();
  const harness = req.harness;
  const authDir = deps.authDir ?? authDirFromEnv();
  const reqLang = LANGS.includes(req.lang ?? "") ? req.lang : void 0;
  const core = evaluateLifecycleCore(req, {
    ...deps,
    authDir,
    onPush: deps.onPush ?? ((d) => {
      const top = repoRoot(d);
      if (top) backfillLocalOrigin(top, authDir);
    })
  });
  if (core !== null) {
    if (req.event === "SessionStart" && (req.source || "startup") !== "compact") {
      const cover = ritualCover(dir, COVER, authDir);
      const warning = repoContractWarning(dir, cover?.lang ?? reqLang);
      if (warning) return { ...core, messages: [warning, ...core.messages ?? []] };
    }
    return core;
  }
  if (req.event === "PreToolUse") {
    const paths = writePathsOf(String(req.tool_name ?? ""), req.tool_input);
    if (paths.length) {
      const cover = ritualCover(dir, COVER, authDir);
      if (cover?.on.has("guard") && paths.some((p) => inLocalMemory(p, dir))) {
        return {
          decision: "deny",
          reason: wordsIn(RITUAL_START, cover.lang ?? reqLang).guard(
            cover.graph,
            cover.sections.persist ?? null
          )
        };
      }
    }
    return { decision: "allow" };
  }
  if (req.event === "SessionStart" && (req.source || "startup") === "compact") {
    const W4 = wordsIn(COMPACTION, reqLang);
    const seat = seatByDir(authDir, dir, req.harness);
    if (seat) {
      return {
        messages: [
          W4.back(seat.karta, seat.name, seat.realm) + W4.restand(seat.karta, seat.name, seat.realm)
        ]
      };
    }
    const { verdict } = repoSigns(dir, harness, REPO_SIGNS, COVER, authDir);
    return verdict === "aligned" || verdict === "partial" ? { messages: [W4.bare()] } : {};
  }
  if (req.event === "Stop") {
    if (req.stop_hook_active || req.continuation_active || !req.transcript_path) return {};
    const cover = ritualCover(dir, COVER, authDir);
    if (cover && !cover.on.has(TURN_RITE)) return {};
    if (deps.turnLost?.(req.transcript_path)) {
      return { system_message: wordsIn(TURN, cover?.lang ?? reqLang).wake() };
    }
    return {};
  }
  return {};
}

// js/shared/seam-hook-client.ts
import { connect } from "node:net";
function sendHook(socketPath, cwd, build, req, timeoutMs) {
  return new Promise((resolve10) => {
    let done2 = false;
    const finish = (v) => {
      if (done2) return;
      done2 = true;
      clearTimeout(timer);
      so.destroy();
      resolve10(v);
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

// js/extension/lifecycle.ts
var TIMEOUT_MS2 = Number(process.env[envName("SESSION_HOOK_TIMEOUT_MS")]) || 250;
var HOOK_BUILD = `v${VERSION}+pi-extension`;
var WRITE_GUARD_TOOLS = /* @__PURE__ */ new Set(["write", "edit", "patch", "apply_patch"]);
function ctxDir(ctx, fallback) {
  const c = ctx?.cwd;
  return typeof c === "string" && c.trim() ? c.trim() : fallback;
}
async function runPiHook(req) {
  const authDir = authDirFromEnv();
  const dir = req.cwd || process.cwd();
  const lang2 = process.env[envName("BRIDGE_LANG")];
  const full = lang2 ? { ...req, lang: lang2 } : req;
  const daemonReply = await sendHook(seamSocketPath(authDir), dir, HOOK_BUILD, full, TIMEOUT_MS2);
  return daemonReply?.evaluated ? daemonReply : evaluateLifecycleHook(full, { authDir });
}
function sessionKey(ctx, cwd) {
  const mgr = ctx?.sessionManager;
  const id = typeof mgr?.getSessionId === "function" ? mgr.getSessionId() : void 0;
  return typeof id === "string" && id ? id : cwd;
}
function setupLifecycle(pi) {
  const seenSessions = /* @__PURE__ */ new Set();
  const sessionDir = process.cwd();
  pi.on("before_agent_start", async (event, ctx) => {
    const cwd = ctxDir(ctx, sessionDir);
    const key = sessionKey(ctx, cwd);
    if (seenSessions.has(key)) return;
    seenSessions.add(key);
    const reply = await runPiHook({
      harness: "pi",
      event: "SessionStart",
      source: "startup",
      cwd
    });
    if (!reply.messages?.length) return;
    const block = reply.messages.join("\n\n");
    const base = typeof event?.systemPrompt === "string" ? event.systemPrompt : "";
    return { systemPrompt: base ? `${base}

${block}` : block };
  });
  pi.on("tool_call", async (event, ctx) => {
    const toolName = String(event?.toolName ?? "");
    if (!WRITE_GUARD_TOOLS.has(toolName) && !QUESTION_TOOLS.has(toolName)) return;
    const cwd = ctxDir(ctx, sessionDir);
    const input = event?.input && typeof event.input === "object" ? event.input : {};
    const reply = await runPiHook({
      harness: "pi",
      event: "PreToolUse",
      cwd,
      tool_name: toolName,
      tool_input: input
    });
    if (reply.decision === "deny") {
      return { block: true, reason: reply.reason || "Blocked by workspace policy." };
    }
  });
  pi.on("tool_result", async (event, ctx) => {
    if (event?.toolName !== "bash" || event.isError) return;
    const command = String(event.input?.command ?? "");
    if (!command) return;
    const output = (event.content ?? []).map((c) => "text" in c && typeof c.text === "string" ? c.text : "").join("\n");
    const cwd = ctxDir(ctx, sessionDir);
    const reply = await runPiHook({
      harness: "pi",
      event: "PostToolUse",
      cwd,
      tool_name: "Bash",
      shell_calls: [{ command, output, exit: 0 }]
    });
    if (!reply.messages?.length) return;
    return {
      content: [
        ...event.content ?? [],
        { type: "text", text: `

${reply.messages.join("\n\n")}` }
      ]
    };
  });
  pi.on("session_compact", async (_event, ctx) => {
    const cwd = ctxDir(ctx, sessionDir);
    const reply = await runPiHook({
      harness: "pi",
      event: "SessionStart",
      source: "compact",
      cwd
    });
    if (!reply.messages?.length) return;
    pi.sendMessage(
      {
        customType: LOGGERS.channel,
        content: markFrame(reply.messages.join("\n\n")),
        display: true,
        details: { compacted: true }
      },
      { triggerTurn: false, deliverAs: "nextTurn" }
    );
  });
}

// js/extension/tools.ts
import { existsSync as existsSync5 } from "node:fs";
import { dirname as dirname9 } from "node:path";

// js/shared/bridge-client.ts
import { spawn } from "node:child_process";
import { basename as basename2 } from "node:path";
var W3 = () => words(BRIDGE_CLIENT);
function bridgeRuntime() {
  const own = process.env[envName("NODE")]?.trim();
  if (own) return { bin: own, env: process.env };
  if (process.versions?.bun)
    return { bin: process.execPath, env: { ...process.env, BUN_BE_BUN: "1" } };
  if (!/^node/i.test(basename2(process.execPath))) return { bin: "node", env: process.env };
  return { bin: process.execPath, env: process.env };
}
var STOP_GRACE_MS = 5e3;
var Bridge = class {
  proc = null;
  buf = "";
  nextId = 1;
  pending = /* @__PURE__ */ new Map();
  tail = [];
  dead = null;
  bin;
  onLog;
  onNotification;
  onDie;
  args;
  constructor(bin, onLog, onNotification = () => {
  }, onDie = () => {
  }, args = []) {
    this.bin = bin;
    this.onLog = onLog;
    this.onNotification = onNotification;
    this.onDie = onDie;
    this.args = args;
  }
  /** The bridge exited or failed to start — calls to it are refused with this. */
  get failure() {
    return this.dead;
  }
  /** env — over the runtime's: host version for attrs.harness_version (#6226). */
  start(env = {}) {
    const rt = bridgeRuntime();
    const proc = spawn(rt.bin, [this.bin, ...this.args], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...rt.env, ...env },
      windowsHide: true
    });
    this.proc = proc;
    proc.stdin?.on("error", () => {
    });
    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk) => this.feed(chunk));
    proc.stderr?.setEncoding("utf8");
    let errBuf = "";
    proc.stderr?.on("data", (chunk) => {
      errBuf += chunk;
      const lines = errBuf.split("\n");
      errBuf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        this.tail.push(line);
        if (this.tail.length > 20) this.tail.shift();
        this.onLog(line);
      }
    });
    proc.on("error", (e) => this.die(new Error(W3().failedToStart(e.message))));
    proc.on("exit", (code, signal) => this.die(new Error(W3().exited(code, signal, this.why()))));
  }
  why() {
    return this.tail.length ? W3().lastFromBridge(this.tail.slice(-3).join(" | ")) : "";
  }
  die(e) {
    if (this.dead) return;
    this.dead = e;
    for (const [, p] of this.pending) p.reject(e);
    this.pending.clear();
    try {
      this.onDie(e);
    } catch {
    }
  }
  feed(chunk) {
    this.buf += chunk;
    const lines = this.buf.split("\n");
    this.buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed2 = line.replace(/\r$/, "").trim();
      if (!trimmed2) continue;
      let msg;
      try {
        msg = JSON.parse(trimmed2);
      } catch {
        continue;
      }
      const service = typeof msg?.id === "string" && msg.id.startsWith(SERVICE_ID);
      if (typeof msg?.id !== "number" && !service) {
        if (typeof msg?.method === "string") this.onNotification(msg.method, msg.params);
        continue;
      }
      const waiter = this.pending.get(msg.id);
      if (!waiter) continue;
      this.pending.delete(msg.id);
      if (msg.error)
        waiter.reject(
          Object.assign(new Error(msg.error.message || JSON.stringify(msg.error)), {
            code: msg.error.code
          })
        );
      else waiter.resolve(msg.result);
    }
  }
  notify(method2, params) {
    if (this.dead || !this.proc?.stdin?.writable) return;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: method2, params }) + "\n");
  }
  request(method2, params, opts = {}) {
    if (this.dead) return Promise.reject(this.dead);
    const id = opts.service ? `${SERVICE_ID}${this.nextId++}` : this.nextId++;
    return new Promise((res, rej) => {
      let timer = null;
      const settle = (fn) => (v) => {
        if (timer) clearTimeout(timer);
        opts.signal?.removeEventListener("abort", onAbort);
        fn(v);
      };
      const resolve10 = settle(res);
      const reject = settle(rej);
      function onAbort() {
        reject(new Error(W3().aborted()));
      }
      this.pending.set(id, { resolve: resolve10, reject });
      if (opts.signal) {
        if (opts.signal.aborted) return onAbort();
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }
      const ms = opts.timeoutMs;
      if (ms) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(W3().noAnswer(method2, ms, this.why())));
        }, ms);
        timer.unref?.();
      }
      if (!this.proc?.stdin?.writable) return reject(new Error(W3().noWrites()));
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method: method2, params }) + "\n");
    });
  }
  stop() {
    this.die(new Error(W3().sessionClosed()));
    const proc = this.proc;
    this.proc = null;
    if (!proc || proc.killed || proc.exitCode !== null) return;
    try {
      proc.stdin?.end();
      proc.kill("SIGTERM");
      const hard = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
        }
      }, STOP_GRACE_MS);
      hard.unref?.();
      proc.on("exit", () => clearTimeout(hard));
    } catch {
    }
  }
};
function toParameters(inputSchema) {
  const schema = inputSchema && typeof inputSchema === "object" ? { ...inputSchema } : { type: "object", properties: {} };
  delete schema.$schema;
  if (!schema.type) schema.type = "object";
  if (schema.type === "object" && !schema.properties) schema.properties = {};
  return schema;
}
function snippet(description) {
  const first = (description || "").split("\n").find((l) => l.trim()) ?? "";
  const cut = first.trim().split(/(?<=[.。!?])\s/)[0] ?? first.trim();
  return cut.length > 160 ? cut.slice(0, 157) + "…" : cut;
}
function resultToContent(result) {
  const blocks = Array.isArray(result?.content) ? result.content : [];
  const out2 = blocks.map((b) => {
    if (b?.type === "text") return { type: "text", text: String(b.text ?? "") };
    if (b?.type === "image" && b.data) {
      return {
        type: "image",
        data: String(b.data),
        mimeType: String(b.mimeType ?? "image/png")
      };
    }
    return { type: "text", text: JSON.stringify(b) };
  });
  if (out2.length) return out2;
  const structured = result?.structuredContent;
  return [
    {
      type: "text",
      text: structured ? JSON.stringify(structured) : W3().emptyAnswer()
    }
  ];
}

// js/shared/launch.ts
var LINE = LAUNCH_LINE;
function parseLaunch(text4) {
  const [, realm, karta, no, of] = LINE.exec(text4) ?? [];
  return realm && karta && no ? { realm, karta, no, of: of ?? null } : null;
}
function withWord(text4, word2) {
  const m = LINE.exec(text4);
  if (!m) return `${text4}
${word2}`;
  const nl = text4.indexOf("\n", m.index);
  return nl < 0 ? `${text4}
${word2}` : `${text4.slice(0, nl)}
${word2}${text4.slice(nl)}`;
}
async function enterCase(l, call, satelliteOf, placeName) {
  const W4 = words(LAUNCH);
  const room = `#${l.no}`;
  const stand = { realm: l.realm, karta: l.karta };
  if (satelliteOf) stand.satellite_of = satelliteOf;
  let rules = null;
  const said = (word2) => rules ? `${word2}
${rules}` : word2;
  try {
    rules = sliceIn(await call(tool("stand"), stand));
  } catch (e) {
    const why = e.message;
    const join15 = `${tool("case")}(action="join", room="${room}")`;
    return W4.notSeated(why, l.no, join15);
  }
  const place = placeName() || W4.ownSeat();
  try {
    await call(tool("case"), { action: "join", realm: l.realm, room });
  } catch (e) {
    return said(W4.notEntered(place, l.no, e.message));
  }
  return said(W4.entered(place, l.no));
}

// js/shared/seatmodel.ts
function withHarnessModel(args, model, heldRealms) {
  if (!args.satellite_of) return args;
  const { model: _said, ...own } = args;
  const realm = typeof own.realm === "string" ? own.realm.trim() : "";
  const holds = !!realm && (heldRealms.includes(realm) || heldRealms.length > 0 && !own.karta);
  const busy = holds && typeof own.status === "string" && takingArgs(own).length === 0;
  return model && !busy ? { ...own, model } : own;
}
function createSeatRealms() {
  const seats = /* @__PURE__ */ new Map();
  let main = null;
  return {
    see(data) {
      const d = data ?? {};
      const key = typeof d.key === "string" && d.key ? d.key : null;
      const realm = typeof d.place?.realm === "string" ? d.place.realm.trim() : "";
      if ((d.kind === "held" || d.kind === "beside") && key && realm) {
        if (d.kind === "held") {
          if (main && main !== key) seats.delete(main);
          main = key;
        }
        seats.set(key, realm);
      } else if (typeof d.kind === "string" && ["beside-gone", "released", "stopped", "dead", "evicted"].includes(d.kind)) {
        if (key) seats.delete(key);
        else if (d.kind !== "beside-gone") seats.clear();
      }
    },
    realms: () => [...new Set(seats.values())],
    clear: () => {
      seats.clear();
      main = null;
    }
  };
}

// js/extension/home-copy.ts
import {
  accessSync,
  chmodSync,
  constants,
  readFileSync as readFileSync20,
  renameSync as renameSync5,
  unlinkSync as unlinkSync10,
  writeFileSync as writeFileSync12
} from "node:fs";
import { dirname as dirname8, resolve as resolve9 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var BRIDGE_PATH_ENV = envName("BRIDGE_PATH");
function newer(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  if (pa.length !== 3 || pb.length !== 3 || [...pa, ...pb].some((n2) => !Number.isInteger(n2)))
    return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
}
function packagedBridgePath() {
  return resolve9(
    dirname8(fileURLToPath2(import.meta.url)),
    "..",
    "skills",
    BRIDGE_SKILL,
    "scripts",
    BRIDGE_FILE
  );
}
function refreshHomeBridge(notify2, canSpeak) {
  if (process.env[BRIDGE_PATH_ENV]?.trim()) return;
  if (!canSpeak) return;
  const W4 = words(PI);
  let packagedPath;
  try {
    packagedPath = packagedBridgePath();
  } catch {
    return;
  }
  const homePath = homeBridgePath();
  let packaged;
  try {
    packaged = readFileSync20(packagedPath);
  } catch {
    return;
  }
  const vPackaged = versionIn(packaged.toString("utf8"));
  if (!vPackaged) {
    notify2(W4.versionUnreadable(), "warning");
    return;
  }
  if (!releaseBuildIn(packaged.toString("utf8"))) return;
  let home;
  try {
    home = readFileSync20(homePath);
  } catch {
    return;
  }
  if (home.equals(packaged)) return;
  const vHome = versionIn(home.toString("utf8"));
  if (vHome && newer(vHome, vPackaged) > 0) {
    notify2(W4.homeNewer(vHome, vPackaged), "warning");
    return;
  }
  if (vHome === vPackaged && !devBuildIn(home.toString("utf8"))) return;
  const was = vHome ?? W4.noVersion();
  const tmp = `${homePath}.tmp-${process.pid}`;
  try {
    writeFileSync12(tmp, packaged);
    chmodSync(tmp, 493);
    renameSync5(tmp, homePath);
    notify2(vHome === vPackaged ? W4.replacedSame(vPackaged) : W4.updated(was, vPackaged), "info");
  } catch (e) {
    try {
      unlinkSync10(tmp);
    } catch {
    }
    notify2(W4.replaceFailed(was, vPackaged, e.message), "warning");
  }
}
function findBridge() {
  const tried = [];
  const push = (p) => {
    if (!p) return;
    tried.push(p);
  };
  const named2 = process.env[BRIDGE_PATH_ENV]?.trim();
  push(named2 ? resolve9(named2) : null);
  try {
    push(packagedBridgePath());
  } catch {
  }
  push(homeBridgePath());
  for (const candidate of tried) {
    try {
      accessSync(candidate, constants.R_OK);
      return { path: candidate, tried };
    } catch {
    }
  }
  return { path: null, tried };
}

// js/shared/pulseword.ts
var RETRY_MS3 = 2e3;
function wordLine(bridge) {
  let word2 = {};
  let owed = false;
  let flying2 = false;
  let dropped = false;
  let retry;
  const flush = () => {
    if (dropped || flying2 || !owed) return;
    const b = bridge();
    if (!b) return;
    clearTimeout(retry);
    retry = void 0;
    owed = false;
    flying2 = true;
    const done2 = (taken) => {
      if (dropped) return;
      flying2 = false;
      if (taken || owed) return flush();
      owed = true;
      retry = setTimeout(() => {
        retry = void 0;
        flush();
      }, RETRY_MS3);
      retry.unref?.();
    };
    b.request(method("pulse"), word2, { timeoutMs: 5e3 }).then(
      () => done2(true),
      () => done2(false)
    );
  };
  return {
    word: () => word2,
    tell(change) {
      if (dropped) return;
      const next = { ...word2, ...change };
      if (JSON.stringify(next) !== JSON.stringify(word2)) {
        word2 = next;
        owed = true;
      }
      flush();
    },
    again() {
      if (dropped || !Object.keys(word2).length) return;
      owed = true;
      flush();
    },
    drop() {
      dropped = true;
      clearTimeout(retry);
      retry = void 0;
    }
  };
}

// js/extension/pulse.ts
function endOf(messages) {
  const last = [...messages ?? []].reverse().find((m) => m?.role === "assistant");
  if (last?.stopReason === "aborted") return "interrupted";
  if (last?.stopReason === "error") return "failed";
  return "idle";
}
var seatedBy = (ev) => ev?.kind === "held" || ev?.kind === "attached" || ev?.kind === "resumed" || ev?.frame?.type === "hello";
function setupPulse(pi, live) {
  let line = wordLine(live);
  const tell3 = (change) => line.tell(change);
  const at3 = () => (/* @__PURE__ */ new Date()).toISOString();
  const acted = async () => tell3({ act_at: at3() });
  const output = async (event) => {
    if (event?.message?.role === "assistant") tell3({ act_at: at3() });
  };
  pi.on("agent_start", async () => tell3({ state: "busy" }));
  pi.on("agent_end", async (event) => tell3({ state: endOf(event.messages), turn_at: at3() }));
  pi.on("message_start", async (event) => {
    const m = event.message;
    if (m?.role === "custom" && m.customType === LOGGERS.channel) tell3({ read_at: at3() });
  });
  pi.on("tool_execution_start", acted);
  pi.on("tool_execution_update", acted);
  pi.on("tool_execution_end", acted);
  pi.on("message_update", output);
  pi.on("message_end", output);
  return {
    reset: () => {
      line.drop();
      line = wordLine(live);
    },
    seated: () => line.again(),
    stop: () => line.drop()
  };
}

// js/extension/usage.ts
var n = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
var zero = () => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 });
var add = (s, u) => {
  s.input += n(u.input);
  s.output += n(u.output);
  s.cache_read += n(u.cacheRead);
  s.cache_write += n(u.cacheWrite);
};
function spent(entries) {
  const s = zero();
  const by = {};
  for (const e of entries) {
    const m = e?.type === "message" && e.message?.role === "assistant" ? e.message : null;
    if (!m?.usage) continue;
    add(s, m.usage);
    if (typeof m.model === "string" && m.model) add(by[m.model] ??= zero(), m.usage);
  }
  const split = Object.keys(by).length ? { by_model: by } : {};
  return { tokens: s.input + s.output + s.cache_write, ...s, ...split };
}
function setupUsage(pi, live) {
  pi.on("turn_end", async (_event, ctx) => {
    const bridge = live();
    if (!bridge) return;
    const c = ctx.getContextUsage?.();
    const p = spent(ctx.sessionManager?.getEntries?.() ?? []);
    const model = ctx.model?.id;
    if (typeof model === "string" && model) p.model = model;
    if (typeof c?.tokens === "number") p.context = c.tokens;
    if (n(c?.contextWindow)) p.window = c.contextWindow;
    await bridge.request(method("usage"), p, { timeoutMs: 1e4 }).catch(() => {
    });
  });
}

// js/extension/tools.ts
var READY_WAIT_MS = Number(process.env[envName("MCP_READY_WAIT_MS")] || 2e4);
var HANDSHAKE_MS = Number(process.env[envName("MCP_HANDSHAKE_MS")] || 6e5);
var TICK_MS = 15e3;
var AUTH_POLL_MS = Number(process.env[envName("MCP_AUTH_POLL_MS")] || 3e3);
var AUTH_PENDING = /authorization required/i;
var PROTOCOL = "2025-06-18";
function textOrThrow(name, result) {
  const text4 = resultToContent(result).map((c) => c.type === "text" ? c.text : "[image]").join("\n");
  if (result?.isError) throw new Error(text4 || words(PLUGIN).refusalNoText(name));
  return text4;
}
async function hostEnv() {
  const env = {};
  try {
    const bridge = packagedBridgePath();
    if (existsSync5(bridge)) env[SKILLS_ROOT_ENV] = dirname9(dirname9(dirname9(bridge)));
  } catch {
  }
  try {
    const { VERSION: VERSION2 } = await import("@earendil-works/pi-coding-agent");
    if (typeof VERSION2 === "string" && VERSION2.trim()) env[HARNESS_VERSION_ENV] = VERSION2.trim();
  } catch {
  }
  return env;
}
var withModel = (name, args, ctx, seats) => name === tool("stand") ? withHarnessModel(args, ctx?.model?.id, seats.realms()) : args;
var callVia = (b, ctx, seats) => async (name, args) => textOrThrow(
  name,
  await b.request(
    "tools/call",
    { name, arguments: withModel(name, args, ctx, seats) },
    { service: true }
  )
);
function setupBridge(pi, onChannel) {
  const W4 = words(PI);
  const P4 = words(PLUGIN);
  let bridge = null;
  const offByUs = /* @__PURE__ */ new Set();
  const known = /* @__PURE__ */ new Set();
  let notify2 = () => {
  };
  let canSpeak = false;
  let heldName = null;
  const seats = createSeatRealms();
  let satellite = false;
  let sessionId = null;
  async function raise(args = []) {
    refreshHomeBridge(notify2, canSpeak);
    const found = findBridge();
    if (!found.path) {
      notify2(P4.noBridge(found.tried.join(", ")), "error");
      return;
    }
    const env = {
      ...await hostEnv(),
      ...sessionId ? { [envName("HARNESS_SESSION")]: sessionId } : {}
    };
    const b = new Bridge(
      found.path,
      (line) => notify2(P4.bridgeLine(line), "info"),
      (method2, params) => {
        if (method2 === "notifications/message" && params?.logger === LOGGERS.channel) {
          const name = params?.data?.kind === "held" ? params?.data?.place?.name : null;
          if (typeof name === "string" && name) heldName = name;
          seats.see(params?.data);
          onChannel(params);
          if (seatedBy(params?.data)) pulse.seated();
        }
        if (method2 === "notifications/tools/list_changed") void relist(b);
      },
      void 0,
      args
    );
    bridge = b;
    satellite = args.includes("--satellite");
    b.start(env);
    let toldLogin = false;
    let toldLinks = "";
    const deadline = Date.now() + HANDSHAKE_MS;
    const untilAuthed = async (ask2) => {
      for (; ; ) {
        try {
          return await ask2();
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (!AUTH_PENDING.test(message) || bridge !== b || Date.now() + AUTH_POLL_MS > deadline)
            throw e;
          const links = [/open in a browser: (\S+)/, /from another device: (\S+)/].map((re) => re.exec(message)?.[1] ?? "").join(" ");
          if (!toldLogin || links !== toldLinks) {
            toldLogin = true;
            toldLinks = links;
            notify2(W4.needLogin(message), "warning");
          }
          await new Promise((r) => setTimeout(r, AUTH_POLL_MS));
        }
      }
    };
    const init = await untilAuthed(
      () => b.request(
        "initialize",
        {
          protocolVersion: PROTOCOL,
          capabilities: {
            experimental: { ...FIELDS_CAPABILITIES.experimental, ...COMPACT_COUNTS }
          },
          clientInfo: { name: PI_CLIENT, version: "1" }
        },
        { timeoutMs: HANDSHAKE_MS }
      )
    );
    if (bridge !== b) return b.stop();
    b.notify("notifications/initialized");
    const tools = [];
    let cursor;
    do {
      const page = await untilAuthed(
        () => b.request("tools/list", cursor ? { cursor } : {}, {
          timeoutMs: HANDSHAKE_MS
        })
      );
      for (const t of page?.tools ?? []) tools.push(t);
      cursor = page?.nextCursor;
    } while (cursor);
    if (bridge !== b) return b.stop();
    function registerAll(list) {
      for (const t of list) known.add(String(t.name));
      for (const tool2 of list) {
        const name = String(tool2.name);
        pi.registerTool({
          name,
          label: name,
          description: String(tool2.description ?? ""),
          promptSnippet: snippet(String(tool2.description ?? "")),
          parameters: toParameters(tool2.inputSchema),
          async execute(_toolCallId, params, signal, onUpdate, c) {
            const live = bridge;
            if (!live) throw new Error(W4.notUp(name));
            const started = Date.now();
            onUpdate?.({ content: [{ type: "text", text: W4.calling(name) }], details: {} });
            const tick = setInterval(() => {
              onUpdate?.({
                content: [
                  {
                    type: "text",
                    text: W4.stillWaiting(name, Math.round((Date.now() - started) / 1e3))
                  }
                ],
                details: {}
              });
            }, TICK_MS);
            tick.unref?.();
            try {
              const result = await live.request(
                "tools/call",
                { name, arguments: withModel(name, params ?? {}, c, seats) },
                { signal }
                // no ceiling: the first call may go to the human's browser
              );
              if (result?.isError) textOrThrow(name, result);
              const content = resultToContent(result);
              return {
                content,
                details: { tool: name, structuredContent: result?.structuredContent }
              };
            } finally {
              clearInterval(tick);
            }
          }
        });
      }
    }
    async function relist(from) {
      if (bridge !== from) return;
      try {
        const fresh = [];
        let next;
        do {
          const page = await from.request("tools/list", next ? { cursor: next } : {}, {
            timeoutMs: HANDSHAKE_MS
          });
          for (const t of page?.tools ?? []) fresh.push(t);
          next = page?.nextCursor;
        } while (next);
        if (bridge !== from) return;
        const kept4 = new Set(fresh.map((t) => String(t.name)));
        const dropped = tools.map((t) => String(t.name)).filter((n2) => !kept4.has(n2));
        registerAll(fresh);
        const back = [...offByUs].filter((n2) => kept4.has(n2));
        for (const n2 of dropped) offByUs.add(n2);
        for (const n2 of back) offByUs.delete(n2);
        if (dropped.length || back.length)
          pi.setActiveTools([
            .../* @__PURE__ */ new Set([...pi.getActiveTools().filter((n2) => !dropped.includes(n2)), ...back])
          ]);
        tools.splice(0, tools.length, ...fresh);
        notify2(W4.serverChanged(fresh.length), "info");
      } catch (e) {
        if (bridge !== from) return;
        notify2(P4.relistFailed(e.message), "warning");
      }
    }
    const listed = new Set(tools.map((t) => String(t.name)));
    const gone = [...known].filter((n2) => !listed.has(n2));
    const returned = [...offByUs].filter((n2) => listed.has(n2));
    registerAll(tools);
    for (const n2 of gone) offByUs.add(n2);
    for (const n2 of returned) offByUs.delete(n2);
    if (gone.length || returned.length)
      pi.setActiveTools([
        .../* @__PURE__ */ new Set([...pi.getActiveTools().filter((n2) => !gone.includes(n2)), ...returned])
      ]);
    const server = init?.serverInfo;
    const raised = toldLogin ? W4.raisedSignedIn : W4.raised;
    notify2(raised(server?.name ?? W4.server(), server?.version ?? "", tools.length), "info");
  }
  let raising = Promise.resolve();
  const raiseLoud = (args = []) => raise(args).catch((e) => {
    notify2(P4.notRaised(e.message), "error");
    bridge?.stop();
    bridge = null;
  });
  let prompted = false;
  let pulse = { reset: () => {
  }, seated: () => {
  }, stop: () => {
  } };
  pi.on("input", async (event, ctx) => {
    if (prompted) return { action: "continue" };
    prompted = true;
    const l = parseLaunch(event.text);
    if (!l) return { action: "continue" };
    const of = l.of ?? (process.env[envName("SATELLITE_OF")]?.trim() || null);
    if (of && !satellite) {
      bridge?.stop();
      bridge = null;
      raising = raiseLoud(["--satellite"]);
    }
    await raising;
    const live = bridge;
    const word2 = live ? await enterCase(l, callVia(live, ctx, seats), of, () => heldName) : W4.launchNoBridge(String(l.no));
    return { action: "transform", text: withWord(event.text, word2) };
  });
  pi.on("session_start", async (_event, ctx) => {
    notify2 = ctx.hasUI ? (t, l) => ctx.ui.notify(t, l ?? "info") : () => {
    };
    canSpeak = Boolean(ctx.hasUI);
    bridge?.stop();
    bridge = null;
    pulse.reset();
    prompted = false;
    heldName = null;
    seats.clear();
    const id = ctx.sessionManager?.getSessionId?.();
    sessionId = typeof id === "string" && id.trim() ? id.trim() : null;
    const work = raiseLoud();
    raising = work;
    let done2 = false;
    void work.then(() => {
      done2 = true;
    });
    await Promise.race([
      work,
      new Promise((r) => {
        const t = setTimeout(() => {
          if (!done2) notify2(W4.stillRaising(), "info");
          r();
        }, READY_WAIT_MS);
        t.unref?.();
      })
    ]);
  });
  setupUsage(pi, () => heldName ? bridge : null);
  pulse = setupPulse(pi, () => bridge);
  pi.on("session_shutdown", async () => {
    pulse.stop();
    bridge?.stop();
    bridge = null;
  });
}

// js/extension/main.ts
function main_default(pi) {
  const broken = [];
  pi.on("session_start", async (_event, ctx) => {
    if (!broken.length || !ctx.hasUI) return;
    ctx.ui.notify(words(PI).broken(broken.join("; ")), "error");
  });
  let onChannel = () => {
  };
  try {
    onChannel = setupChannel(pi);
  } catch (e) {
    broken.push(words(PI).channelPart(e instanceof Error ? e.message : String(e)));
  }
  try {
    setupBridge(pi, (params) => onChannel(params));
  } catch (e) {
    broken.push(words(PI).toolsPart(e instanceof Error ? e.message : String(e)));
  }
  try {
    setupLifecycle(pi);
  } catch (e) {
    broken.push(words(PI).lifecyclePart(e instanceof Error ? e.message : String(e)));
  }
}
export {
  main_default as default
};
