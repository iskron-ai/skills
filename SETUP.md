# Искрон: установка и первый проект

Нужен Node.js 22+. [Подробный справочник](https://github.com/iskron-ai/skills/blob/main/SETUP-DETAILS.md): язык, настройки клиентов, сверка всех клиентов, обновление и снятие. Открывайте только нужный раздел.

## 0. План

Уточните, какие клиенты подключить. Если просят все, проверьте установленные программы. Покажите план и дождитесь согласия до записи. Для общего ядра посмотрите пути без установки:

```sh
curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh -s -- --plan
```

```powershell
& ([scriptblock]::Create((irm https://github.com/iskron-ai/skills/releases/latest/download/install.ps1))) --plan
```

По умолчанию Искрон может запускать агентов по вашим приглашениям в открытых проектах с запросами подтверждения. Для отказа добавьте `--no-orchestra` вместо `--plan` при установке или выполните `iskron orchestra off`.

## 1. Установка

**OpenCode, Antigravity, Cursor, Windsurf, dsh, Claude Desktop** — общее ядро один раз на машину. macOS и Linux:

```sh
curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://github.com/iskron-ai/skills/releases/latest/download/install.ps1 | iex
```

OpenCode получает плагин автоматически. Для остальных завершите подключение по шагу 2 справочника. Если клиент установили позже, выполните `iskron skills install`.

**Клиенты со своим плагином** могут обойтись без скрипта. Выполните блок своего клиента.

Claude Code:

```sh
claude plugin marketplace add iskron-ai/skills
claude plugin install iskron@iskron
```

Codex (создайте каталог настроек до добавления источника):

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}"
codex plugin marketplace add https://github.com/iskron-ai/skills
codex plugin add iskron@iskron
```

Pi: из доверенного каталога, без интерактивного запроса доверия к проекту:

```sh
pi install git:github.com/iskron-ai/skills </dev/null
```

bb (для Claude Code, Codex и Pi нужен также их плагин):

```sh
bb plugin install https://github.com/iskron-ai/skills.git --plugin iskron --yes
bb iskron login
```

## 2. Вход и проверка

Откройте новый терминал. Войдите сами командой `iskron login` и подтвердите вход в браузере той же учёткой, что на сайте. Агенту: не ждите входа в своей оболочке. В bb передайте ссылку из `bb iskron login`.

Только плагин и нет команды `iskron`? Откройте новую сессию клиента, вызовите `iskron_me(action="whoami")` и пройдите вход по ссылке. Для команд вместо `iskron` используйте `node ~/.iskron-bridge/iskron-bridge.mjs`, если файл есть. Иначе найдите `skills/establish-mcp/scripts/iskron.mjs` в установленном пакете и вызывайте через `node` по полному пути.

### Сверка всех клиентов

Запустите `iskron doctor` в папке проекта. Проверьте вход и строку каждого выбранного клиента (`connected`). При `partial` исправьте пропуск по таблице «Сверка всех клиентов» в шаге 2 справочника и повторите проверку.

## 3. Обновление и снятие

Команды по клиентам — в разделе 3 справочника.

## 4. Первая сессия

Если используется служба OpenCode, после сохранения работы перезапустите её: `opencode service restart`. Откройте новую сессию в той же папке. Вызовите `/iskron` (Claude Code: `/iskron:iskron`) и скажите:

> Подключи эту папку к Искрону, уточни, где хранить привязку, и покажи, что удалось узнать о проекте.
