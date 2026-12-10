# Поверхности харнесов — куда реально ложатся ритуалы

**Ритуалы** (ориентация на старте сессии, приглашение к онбордингу непривязанной папки, пуш — самопроверка и автодополнение `repository`, мерж — обновление графа, запрет блокирующих опросников после привязки, память вне локальных хранилищ) несёт **демон моста** через глобальные хуки и плагины поставки по привязке `.iskron.yaml` (или записи папки в `~/.iskron-bridge/folders.json`). В рабочее дерево репозитория `prepare` локальных хуков больше не кладёт (а при опциональном оформлении `AGENTS.md` по справке двери **iskron** `repo-setup.md` для Claude Code создаёт только указатель `CLAUDE.md`). Пути файлов харнесов не взаимозаменяемы; никогда не пиши конфиг формата, о котором гадаешь.

| Харнес | Читает | Нужен файл-указатель (при наличии `AGENTS.md`) | Поверхность автоматизации |
|---|---|---|---|
| Claude Code | `CLAUDE.md` | **да** — указатель (симлинк, иначе копия или `@AGENTS.md`) | старт, пуш, мерж, запрет `AskUserQuestion` и memory-guard — глобальные хуки плагина поставки (`hooks/hooks.json`) через демон моста по `.iskron.yaml` |
| Antigravity (`agy`) | `AGENTS.md` | нет | старт, пуш, мерж, запрет `ask_question`, расход и стоп — глобальный плагин `~/.gemini/config/plugins/iskron-agy/` (`hooks.json` и тонкий бандл хука из `establish-mcp`) через демон моста по `.iskron.yaml` |
| OpenCode | `AGENTS.md` | нет | старт, пуш, мерж, запрет `question`, автопосадка и memory-guard — глобальный плагин поставки `~/.config/opencode/plugins/iskron.js` по `.iskron.yaml` |
| Codex CLI | `AGENTS.md` | нет | старт, пуш, мерж, запрет блокирующих опросников и memory-guard — пользовательский `hooks.json` в `CODEX_HOME` (`node ~/.iskron-bridge/iskron-bridge.mjs codex-hook --install`) через демон моста по `.iskron.yaml`, вне worktree |
| pi | `AGENTS.md` | нет | расширение пакета поставки держит тулы, слух канала и делегированные в демон хуки старта, пуша/мержа, запрета опросников и memory-guard по `.iskron.yaml` |
| DeepSeek Harness (`dsh`) | `AGENTS.md` | нет | плагин поставки из `establish-mcp` держит слух канала, автопосадку, старт, пуш/мерж с дозаписью `repository` и динамический запрет `ask_user_question` после привязки по `.iskron.yaml` |

Определи до выбора: `.claude/` или кэш плагинов → Claude Code; `~/.gemini/config/` → Antigravity (`agy`); `opencode.json` / `.opencode/` → OpenCode; `.codex/` или `~/.codex/` → Codex. Истинным может быть не одно — проверь через `doctor` каждый присутствующий харнес; `.iskron.yaml` (и опциональный `AGENTS.md`) общие.

## Claude Code

Читает `CLAUDE.md`, не `AGENTS.md` — поэтому, если в репозитории есть `AGENTS.md`, нужен указатель. Штатные хуки и `memory-guard` живут в глобальном плагине поставки и работают через демон моста по `.iskron.yaml`; в `.claude/settings.json` проекта `prepare` ничего не записывает, а при прогоне автоматически снимает устаревшие одноцелевые проектные копии наших хуков, сохраняя пользовательские хуки и многоветочные скрипты. Домашний комплект ролевых файлов субагентов без пина модели (`~/.claude/agents/*.md`, #12948) раскладывает `prepare --roles` (и `update`); контракт запуска — справка `delegation.md` скилла **standing**. Эталон конверта и ручных фильтров (`spec-write`, `pre-push`) — `hooks.md`.

## Antigravity (`agy`)

**Читает `AGENTS.md` нативно — файл-указатель не нужен.** Глобальный плагин `~/.gemini/config/plugins/iskron-agy/` (`hooks.json` и тонкий бандл хука из `establish-mcp`) делегирует в демон моста `SessionStart`, `PreToolUse` (блокировка `ask_question` после привязки `.iskron.yaml`), `PreInvocation`, `PostInvocation` (пуш/мерж и расход) и `Stop`, с локальным резервным режимом, если демон ещё холодный. Никаких проектных файлов хуков в репозитории не создаётся.

## Codex CLI

**Читает `AGENTS.md` нативно — файл-указатель не создавать.** Обнаружение идёт от корня проекта вниз до cwd и мержит каждый найденный `AGENTS.md` поверх пользовательского `~/.codex/AGENTS.md`; пользовательский файл поведение агента не настраивает. `AGENTS.override.md` — локальный оверрайд с приоритетом над `AGENTS.md` той же директории: дом машинно-локальных заметок; коммитить его нельзя.

**Хуки Codex живут в `hooks.json` в CODEX_HOME — вне worktree, и в репозиторий ничего не пишется**: машинно-локальная команда `node ~/.iskron-bridge/iskron-bridge.mjs codex-hook --install` идемпотентно добавляет делегированные в демон моста записи `SessionStart`, `PreToolUse`, `PostToolUse` и `Stop` рядом с существующими пользовательскими хуками (Orca и др.), а привязку рабочей папки даёт `.iskron.yaml` (или реестр моста). CODEX_HOME — не обязательно `~/.codex`: его печатает строкой `codex doctor`.

## OpenCode

**Читает `AGENTS.md` нативно — без указателя.** Дополнительные файлы правил перечисляются в `instructions` в `opencode.json` проекта (глобальный `~/.config/opencode/opencode.json` поведение агента не настраивает), глобы разрешены — используй это, чтобы переиспользовать существующие файлы правил, а не копировать их в `AGENTS.md`.

Файла хуков нет. Эквивалент — **плагин**: ритуалы, запрет `question` и memory-guard несёт глобальный плагин поставки в `~/.config/opencode/plugins/iskron.js` по `.iskron.yaml`; чистый сгенерированный локальный плагин ритуалов `.opencode/plugins/iskron-rituals.js` проекта глушит глобальный и автоматически снимается командой `prepare` (пользовательские плагины с собственным гейтом мержа сохраняются). Образец ниже сохранён только как исторический эталон фильтра для старых поставок без глобального плагина. Плагин автозагружается на старте — по разу на каждую локацию сервиса. **Форма — OpenCode 2 (`@opencode/plugin` 2.0.4): default-экспорт объекта `{ id, setup(ctx) }`.** Прежняя форма 1.x — экспорт async-функции, возвращающей карту хуков `"tool.execute.before"` — загрузчиком 2.x отвергается (`Plugin must export a default definition with an id and an effect or setup function`; в логе сервиса — `failed to load plugin … SchemaError(Missing key at ["default"])`), и ритуалы молча не действуют. Импортов плагину не нужно: всё приходит в `ctx`.

```js
// .opencode/plugins/iskron-rituals.js — OpenCode 2
export default {
  id: "iskron-rituals",
  async setup(ctx) {
    // свой каталог: у тул-хука во входе только sessionID — каталог сессии
    // (SessionInfo.location.directory, 2.0.4) сверяется с каталогом экземпляра (ctx.location).
    // Молчит только известно чужая сессия: неизвестный каталог не глушит guard молча.
    // Каталоги сравниваются канонизированными: одна папка приходит то /private/tmp/…, то /tmp/… —
    // realpath, при ошибке исходная строка, без завершающего разделителя.
    const { realpath } = await import("node:fs/promises");
    const canon = async (p) => {
      if (typeof p !== "string" || !p) return p;
      const r = await realpath(p).catch(() => p);
      return r.replace(/(?<=.)[\\/]+$/, "");
    };
    const own = await canon(ctx.location?.directory);
    const dirOf = async (sessionID) => {
      const info = await ctx.session.get({ sessionID }).catch(() => null);
      return canon(info?.location?.directory ?? info?.data?.location?.directory);
    };
    const mine = async (sessionID) => {
      const dir = await dirOf(sessionID);
      return !own || typeof dir !== "string" || !dir || dir === own;
    };
    // сервер заводит экземпляр плагина на каждое написание каталога (/tmp/… и /private/tmp/…), после canon
    // оба считают сессию своей — слово однократно на процесс: общий для экземпляров набор,
    // ключ — sessionID приветствия, id вызова (callID) напоминания; нет ключа — не дедуплицируется,
    // иначе первый вызов без id занял бы ключ undefined и заглушил все следующие
    const said = (globalThis.__iskronRitualsSaid ??= new Set());
    const once = (key) => key == null || (!said.has(key) && !!said.add(key));
    // тул оболочки на 2.0.24 — shell; bash — для прежних версий
    const isShell = (tool) => ["shell", "bash"].includes(tool);
    // memory-guard: бросок из execute.before блокирует вызов; правило пути — то же, что у guard'а Claude Code:
    // относительный — от каталога сессии; путь раскрывается по компонентам слева направо, как realpath -m:
    // существующая ссылка заменяется своей целью, и та раскрывается дальше, «..» применяется к уже
    // раскрытому префиксу, несуществующий хвост — текстом. Больше 40 переходов, цикл или ссылка, лежащая
    // в памяти, — отказ (закрыто на отказ); память узнаётся и по ~/.claude/projects за ссылкой, и без учёта
    // регистра (на APFS и Windows MEMORY и .Claude — та же папка)
    const { lstatSync, readlinkSync } = await import("node:fs");
    const { dirname, isAbsolute, join, parse } = await import("node:path");
    const { homedir } = await import("node:os");
    const slash = (p) => p.replaceAll("\\", "/");
    const parts = (p) => p.slice(parse(p).root.length).split(/[\\/]+/);
    // раскрытый путь; null — не раскрыт (предел, цикл, ссылка не читается) или ссылка лежит в памяти
    const real = (p, inMemory = () => false) => {
      let r = parse(p).root, rest = parts(p), hops = 0;
      while (rest.length) {
        const c = rest.shift();
        if (!c || c === ".") continue;
        if (c === "..") { r = dirname(r); continue; }
        const q = join(r, c);
        let link = false;
        try { link = lstatSync(q).isSymbolicLink(); } catch { /* нет такого — хвост текстом */ }
        if (!link) { r = q; continue; }
        let l = "";
        try { l = readlinkSync(q); } catch { /* не читается — не раскрыт */ }
        if (++hops > 40 || !l || inMemory(q)) return null;
        if (isAbsolute(l)) r = parse(l).root;
        rest = [...parts(l), ...rest];
      }
      return r;
    };
    const home = join(homedir(), ".claude", "projects");
    const projects = slash(real(home) ?? home).toLowerCase();
    const inMemory = (p) => {
      const x = `${slash(p)}/`.toLowerCase();
      return /\/\.claude\/projects\/.*\/memory\//.test(x) || (x.startsWith(`${projects}/`) && /\/memory\//.test(x.slice(projects.length)));
    };
    const isLocalMemoryPath = (p, base) => {
      const abs = isAbsolute(String(p)) ? String(p) : `${base || process.cwd()}/${p}`;
      const r = real(abs, inMemory);
      return r === null || inMemory(abs) || inMemory(r);
    };
    // отказ — маршрут, как у guard'а Claude Code: подставляется граф (graph привязки .iskron.yaml, rN)
    // и заголовок его раздела о персистентности, как он стоит в файле, — угловых скобок в плагине репо не остаётся;
    // текст — на языке AGENTS.md (английский — в hooks.md, «Memory-guard»)
    const REFUSAL =
      "BLOCKED: локальная память запрещена целиком (AGENTS.md, «<Раздел персистентности>»). " +
      "Правила/команды/свойства кода репо → AGENTS.md; ловушки → дом по «Раскладке»; смысл кода и состояние проекта → граф <Граф>; " +
      "личное вне проекта, включая факты машины → minding. Полный маршрут — в AGENTS.md; директорию памяти не меняй.";
    // пути вызова: write и edit — поле path (filePath прежних версий); patch (apply_patch) — заголовки
    // patchText «*** Add File: », «*** Update File: », «*** Delete File: » и цель «*** Move to: »
    const pathsOf = (input) =>
      ["patch", "apply_patch"].includes(input.tool)
        ? [...String(input.input?.patchText ?? "").matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((m) => m[1].trim())
        : ["write", "edit"].includes(input.tool) ? [input.input?.path ?? input.input?.filePath ?? ""] : [];
    await ctx.tool.hook("execute.before", async (input) => {
      const paths = pathsOf(input);
      if (!paths.length) return;
      const base = (await dirOf(input.sessionID)) || own;
      if (!paths.some((p) => isLocalMemoryPath(p, base))) return;
      if (!(await mine(input.sessionID))) return;
      throw new Error(REFUSAL);
    });
    // пуш и мерж: после shell-вызова дописать одну строку в результат — пуш
    // не отгрузка, мерж — акты после мержа AGENTS.md.
    // Будит исход, не форма: справка и --auto не будят; код выхода говорит за команду,
    // только когда она последняя в цепочке или стоит перед &&, иначе — строка подтверждения в выводе.
    // Поля result только для чтения — заменяется сам result; content — строка или массив частей.
    await ctx.tool.hook("execute.after", async (input) => {
      if (!isShell(input.tool) || input.status !== "completed") return;
      const cmd = String(input.input?.command ?? "");
      const c = input.result.content;
      const out = typeof c === "string" ? c : (c ?? []).map((p) => p.text ?? "").join("\n");
      const exit = input.result.metadata?.exit; // ключ не сверен живьём; нет его — держится форма хвоста
      const arg = String.raw`(?:>&|\\.|'[^']*'|"(?:[^"\\]|\\.)*"|[^;&|)\n'"\\])*`; // кавычки — целиком: флаг в них текст
      const at = (head, noop) => String.raw`(?:^|[;&|(\n] *)${head}(?=[ ;&|)\n]|$)(?!${arg} (?:${noop})(?:[ ;&|)\n]|$))`;
      const ran = (head, noop, said) =>
        new RegExp(at(head, noop)).test(cmd) &&
        (((exit ?? 0) === 0 && new RegExp(at(head, noop) + arg + String.raw`\s*(?:&&|$)`).test(cmd)) || said.test(out));
      const env = String.raw`(?:env +)?(?:[A-Za-z_]+=\S+ +)*`;
      const pull = new RegExp( // подтяжка ствола — командой; до pull цепочка через &&, ; или перевод строки
        at(String.raw`${env}git(?: -C \S+)* (?:checkout|switch)`, "-h|--help") + String.raw` (?:main|master)(?=[ ;&|)\n]|$)` +
          String.raw`(?:${arg}(?:&&|;|\n))+ *${env}git(?: -C \S+)* pull(?=[ ;&|)\n]|$)`,
      );
      const push = String.raw`(?:env +)?(?:[A-Za-z_]+=\S+ +)*git(?: -C \S+)* push`;
      // тихий пуш (-q/--quiet) не печатает «To <remote>» и по выводу неотличим от отказа: судит состояние git —
      // команда от начала строки через цельные кавычки, без <<, HEAD непуст и равен @{push}, ветка не main и не master
      // видимый отказ git (fatal:, error:, ! [rejected]) — вето на всё решение пуша: код выхода (и неизвестный), строку
      // подтверждения, равенство ссылок; вето читает весь вывод вызова — fatal:/error: соседней команды глушит и принятый пуш
      const refused = /^(?:fatal:|error:| ! \[(?:remote )?rejected\])/m.test(out);
      // пуш только меток (метка выпуска — не ветка на ревью) судит форма команды: после remote каждый refspec —
      // tag <имя>, refs/tags/…, +refs/tags/…, либо refspec'ов нет и стоит --tags; один голый refspec (без tag, :, +, refs/)
      // судит вывод — все обновлённые ссылки [new tag]; удаление (:refs/tags/…, --delete, -d), --all, --mirror,
      // --follow-tags, кавычка, $ или ` в слове, непризнанный refspec — не меточный, будит
      const tagOnly = (args) => {
        let skip = false, tags = false, broad = false;
        const pos = [];
        for (const t of args.match(/(?:\\.|'[^']*'|"(?:[^"\\]|\\.)*"|[^ '"\\])+/g) ?? []) {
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
        let name = false, ok = true;
        for (const r of refs) {
          if (name) name = false;
          else if (r === "tag") name = true;
          else if (!/^\+?refs\/tags\/[^:]+(?::refs\/tags\/[^:]+)?$/.test(r)) ok = false;
        }
        if (broad) return "no";
        if (ok && !name && (refs.length > 0 || tags)) return "tag";
        return refs.length === 1 && !tags && /^(?!refs\/|tag$)[^:+]+$/.test(refs[0]) ? "bare" : "no";
      };
      const tagsOut = /^(?=[\s\S]*\n [*] \[new tag\])(?![\s\S]*\n (?:[ +-] |\* (?!\[new tag\])))/;
      const kinds = [...cmd.matchAll(new RegExp(String.raw`(?:^|[;&|(\n] *)${push}(?=[ ;&|)\n]|$)(${arg})`, "g"))].map((m) => tagOnly(m[1]));
      const tagCmd = kinds.length > 0 && !kinds.includes("no") && (!kinds.includes("bare") || tagsOut.test(`\n${out}`));
      let quiet = false;
      if (!refused && !tagCmd && new RegExp(String.raw`^(?:${arg}[;&|(\n] *)*` + push + String.raw`(?=[ ;&|)\n]|$)(?!${arg} (?:-h|--help)(?:[ ;&|)\n]|$))` + arg + String.raw` (?:-q|--quiet)(?=[ ;&|)\n]|$)`).test(cmd) && !cmd.includes("<<")) {
        // каталог сессии, не процесса сервера; нет его — хук молчит
        const cwd = await dirOf(input.sessionID);
        if (typeof cwd === "string" && cwd) {
          const { execFileSync } = await import("node:child_process");
          const git = (...a) => { try { return execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
          const head = git("rev-parse", "HEAD");
          quiet = head !== "" && head === git("rev-parse", "@{push}") && !["main", "master"].includes(git("rev-parse", "--abbrev-ref", "HEAD"));
        }
      }
      // видимый отказ мержа — вето на побудку мержа; маркера успеха не требует: gh вне терминала успех не печатает
      const held = !/^(?:[Ee]rror:|fatal:|GraphQL:|X )|not mergeable|merge failed/m.test(out);
      // пуш и мерж судятся порознь, как два хука Claude Code: «пуш && мерж» будит обоими словами
      const pushed = !refused && !tagCmd && (ran(push, "-h|--help", /To [^\n]+(?:\n [!=] .*)*\n [ *+-]/) || quiet);
      const merged = held && (ran("gh pr merge", "-h|--help|--auto|--disable-auto", /(Merged|Squashed and merged|Rebased and merged) pull request/) ||
        ran("fj pr merge", "-h|--help|--auto|--disable-auto", /Merged PR #/) || ((exit ?? 0) === 0 && pull.test(cmd)));
      const note = [
        pushed && "[iskron] пуш — не отгрузка. Исполни самопроверку и правила ревью/PR по AGENTS.md.",
        merged && "[iskron] мерж: исполни акты после мержа по AGENTS.md.",
      ].filter(Boolean).join("\n\n");
      if (!note || !(await mine(input.sessionID)) || !once(input.id)) return;
      input.result = {
        ...input.result,
        content: typeof c === "string" ? `${c}\n\n${note}` : [...(c ?? []), { type: "text", text: note }],
      };
    });
    // ориентация: слово в новую сессию — ctx.event.subscribe даёт async-итерируемое событий;
    // поток общий для сервиса на машину и несёт сессии всех каталогов — слово только в сессию
    // своего: каталог события совпадает с каталогом этого экземпляра (ctx.location), и только
    // корневой (без parentID) — дочерние сессии (субагенты и служебные) пропускаются.
    // Сбой промпта одной сессии ловится на месте; отказ цикла пишется в stderr сервиса.
    // Ручной конверт для поставки старше; нынешние слова поставки, не установка SessionStart через prepare.
    // Как в образце hooks.md, адреса из привязки .iskron.yaml
    // этого репо (graph, holon, agent_role); подставляются при ручной проекции,
    // угловых скобок в плагине репо не остаётся.
    const START =
      "До действий исполни «Старт» двери iskron до готовности. " +
      "Привязка .iskron.yaml: граф <Граф>, контур #<Фокус-контур>, роль #<Роль агента>. " +
      "Своё место повторно не занимай; субагент пишет только своим мостом-спутником.";
    const ac = new AbortController();
    (async () => {
      for await (const ev of await ctx.event.subscribe({ signal: ac.signal })) {
        if (ev.type !== "session.created" || !own || (await canon(ev.data?.location?.directory)) !== own) continue;
        if (typeof ev.data?.parentID === "string" || !once(ev.data?.sessionID)) continue;
        try {
          await ctx.session.prompt({ sessionID: ev.data.sessionID, text: START, delivery: "queue" });
        } catch (e) {
          console.error("[iskron-rituals] ориентация сессии не дошла:", e);
        }
      }
    })().catch((e) => console.error("[iskron-rituals] ориентация остановилась:", e));
    return () => ac.abort(); // cleanup при выгрузке плагина
  },
};
```

`ctx.tool.hook("execute.before", …)` / `("execute.after", …)` оборачивают вызовы тулов — **throw из `execute.before` и есть блокировка**: memory-guard здесь — throw, не код выхода; в `execute.after` у завершившегося вызова (`status: "completed"`) заменяется поле `result` целиком (его собственные поля только для чтения). Формы сверены с типами пакета 2.0.4 (`@opencode/plugin` → `dist/promise/tool.d.ts`, `plugin.d.ts`; событие `session.created` — `@opencode/schema`, `session-event.d.ts`: `data.sessionID`, `data.projectID`, `data.location`, необязательный `data.parentID`); живьём на 2.0.24 (изолированный `opencode serve`, два каталога, проектный плагин в одном) наблюдены область хуков и потока и список тулов: оболочка — `shell` (образец держит и `bash` прежних версий), запись — `write` и `edit`, путь во входе — `path` (образец читает и `filePath`); тул `patch` (псевдоним `apply_patch`) несёт пути в `patchText` заголовками `*** Add File:`, `*** Update File:`, `*** Delete File:` и `*** Move to:` — прочитано в бинаре 2.0.24, прогоном guard на `patch` не наблюдался; прогон самого образца показал приветствие корневой сессии своего каталога — дважды, по экземпляру на каждое написание каталога, отсюда общий набор однократности на `globalThis`; с ним приветствие ровно одно и только корню своего каталога, чужому корню и дочерней сессии нет. Guard: `write` по памяти своей сессии отказан, обычный файл и память чужой сессии проходят. Напоминание на настоящем `git push` — одна строка в своей сессии, в чужой нет. Не наблюдены напоминание после мержа и тул `edit` — сверяй по типам и строке `REALITY.md` при апгрейде. TUI у серверного плагина нет: слово человеку идёт промптом в сессию или в stderr сервиса. Ключ фронтматтера `slash: true` парсер 2.x отбрасывает: команды палитры «/» регистрирует плагин через `ctx.command.transform`.

**Поток событий общий для сервиса OpenCode на машину**: проектный плагин лежит в `.opencode/plugins/` своего рабочего дерева, но `ctx.event.subscribe` несёт создание сессий всех каталогов, открытых в сервисе. Ориентация без условия на каталог кладёт адреса этого `AGENTS.md` первым словом в чужие сессии, и агент там встаёт под чужой ролью. Поэтому образец сверяет `ev.data.location.directory` события с `ctx.location.directory` экземпляра плагина (`ctx.location` — `@opencode/plugin` 2.0.4, `plugin.d.ts`) и молчит, когда каталога экземпляра нет. Приветствие получает только корневая сессия (`data.parentID` не строка; поле — `session-event.d.ts`, `Created.data`): дочерние сессии (субагенты и служебные) пропускаются — слово туда либо тратит ход модели, либо уходит в уже удалённую сессию; поэтому же промпт обёрнут в try/catch — отказ одной сессии иначе бросает из `await` и гасит весь цикл ориентации. Область `ctx.tool.hook` типы 2.0.4 не называют (у `Hooks` нет опции области, во входе `execute.before`/`execute.after` — `sessionID` без каталога, `dist/promise/tool.d.ts`, `registration.d.ts`); на 2.0.24 наблюдено: tool-хуки срабатывают только для сессий каталога экземпляра; поток событий общий. Условие `mine` в тул-хуках образца остаётся поясом поверх наблюдённого — дёшево и держит, если область сменится в другой версии: каталог сессии из `ctx.session.get` сверяется с тем же `ctx.location.directory`, и хук молчит, только когда оба известны и разошлись (неизвестный каталог guard не глушит). Каталоги сравниваются после `realpath` (при ошибке — исходная строка) без завершающего разделителя: одна и та же папка приходит то `/private/tmp/…`, то `/tmp/…`, и сырое сравнение отсекло бы собственную сессию.

Маппинг ритуалов: ориентация → `ctx.event.subscribe` на `session.created` своего каталога; memory-guard → `ctx.tool.hook("execute.before")` с throw по `write`/`edit`; пуш и мерж → `ctx.tool.hook("execute.after")` по тулу оболочки (`shell` на 2.0.24, прежде `bash`) — оба только для сессий своего каталога; приветствие и напоминание — однократно на процесс сервиса при наличии id сессии или вызова; без id каждый экземпляр каталога говорит сам (два написания каталога — два слова), guard — без однократности (двойной отказ безвреден). Домашний комплект ролевых файлов субагентов без пина модели: `~/.config/opencode/agents/*.md` (`prepare --roles`, справка `delegation.md` скилла **standing**).
