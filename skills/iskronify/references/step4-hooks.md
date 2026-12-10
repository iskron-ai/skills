# Шаг 4 — Хуки демона моста и уборка старых локальных хуков — iskronify

Справка Шага 4 «Хуки» скилла **iskronify**: прочти целиком перед ревизией хуков и уборкой прежних проектных файлов.

## Как работают хуки на `.iskron.yaml`

Все штатные хуки жизненного цикла и защиты исполняет **демон моста** (`handleDaemonHook`) через тонкие глобальные клиенты поставки — без единого файла хуков внутри репозитория:
- **Claude Code** — `hooks/hooks.json` плагина поставки (`hooks/onboard.mjs` на `SessionStart`, `hooks/rituals.mjs` на `PreToolUse` для `AskUserQuestion` и `Write|Edit|MultiEdit|NotebookEdit`, `PostToolUse` для `Bash`, `Stop`);
- **OpenCode** — плагин поставки `~/.config/opencode/plugins/iskron.js`;
- **Antigravity (`agy`)** — плагин `~/.gemini/config/plugins/iskron-agy/` (`hooks.json` + тонкий `agy-plugin/hook.mjs` на `SessionStart`, `PreToolUse` для `ask_question`, `PreInvocation`, `PostInvocation`, `Stop`);
- **pi** — расширение пакета поставки (`extensions/iskron.js`);
- **DeepSeek Harness (`dsh`)** — плагин поставки `dsh-plugin` из скилла **establish-mcp**;
- **Codex CLI** — пользовательский `$CODEX_HOME/hooks.json` (`node ~/.iskron-bridge/iskron-bridge.mjs codex-hook --install`).

### Гейт блокирующих опросников (`question` / `AskUserQuestion` / `ask_question` / `ask_user_question`)

- **Пока папка не привязана** (нет `.iskron.yaml` и нет записи в `~/.iskron-bridge/folders.json`): нативный селектор выбора **разрешён** во всех харнесах — обычная работа вне Искрона не ломается, а Шаг 2 онбординга папки может показать человеку удобный селектор графа и режима привязки.
- **Как только `.iskron.yaml` (или запись реестра) стоит**: демон моста и плагины поставки механически **блокируют** (`deny`) `AskUserQuestion` в Claude Code, `question` в OpenCode, `ask_question` в Antigravity, `ask_user_question` в `dsh`, а также опросники в `pi` и Codex CLI — даже если человек уже закрыл окно сессии и отвечает только в Telegram. Вопросы человеку после привязки идут карточкой `iskron_case(action="ask")` в деле. Этот запрет не является отключаемым ритуалом и не снимается полем `rituals:`.

### Защита от локальной памяти харнеса (memory-guard)

Когда папка привязана и `guard` не выключен в поле `rituals:` файла `.iskron.yaml`, демон моста сам блокирует запись в машинно-локальные директории памяти (`~/.claude/projects/*/memory/` и аналогичные хранилища) в Claude Code, OpenCode, Antigravity, `pi` и Codex CLI, подсказывая маршрут факта (граф проекта или личный `mind` через скилл `minding`). Коммитить `.claude/settings.json` ради memory-guard больше не нужно.

## Уборка прежних локальных хуков репозитория

`node ~/.iskron-bridge/iskron-bridge.mjs prepare --json` ничего не пишет в `.claude/settings.json` и `.opencode/`, но проверяет, не остались ли от прежних версий локальные хуки Искрона, и перечисляет их в `left`:
- `hook.start`, `hook.push`, `hook.merge` — в `.claude/settings.json` стоят старые проектные хуки Искрона (заодно проверь, не остался ли там старый проектный `PreToolUse` memory-guard или `permissions.deny` только с `AskUserQuestion`, которые теперь несёт плагин поставки). Сними **только** записи Искрона, сохранив все пользовательские хуки, `env` и чужие `permissions` нетронутыми; если после снятия наших записей `.claude/settings.json` опустел целиком (`{}`), удали пустой файл.
- `opencode.rituals` — в `.opencode/plugins/` лежит старый локальный плагин ритуалов (`iskron-rituals.js`). Если он не несёт собственных проектных проверок команды — удали его: глобальный плагин поставки `~/.config/opencode/plugins/iskron.js` уже ведёт старт, пуш, мерж, запрет `question` и защиту памяти по `.iskron.yaml`. Если в `.opencode/plugins/` остаются пользовательские плагины команды, проверь их командой `node ~/.iskron-bridge/iskron-bridge.mjs check-rituals` на утечку в чужие сессии сервера OpenCode.

## Самопроверка

- `node ~/.iskron-bridge/iskron-bridge.mjs doctor` из рабочей папки подтверждает свежий мост и глобальные хуки используемых на машине харнесов (включая `iskron-agy` при установленном Antigravity).
- `node ~/.iskron-bridge/iskron-bridge.mjs check-rituals` проверяет отсутствие дыр в оставшихся локальных плагинах `.opencode/plugins/` и состояние защиты от блокирующих опросников.
- Ни одна чужая запись в `.claude/settings.json` или `.opencode/` не потеряна.
