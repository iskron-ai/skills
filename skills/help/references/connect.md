# Подключить агента — один шаг по харнесу

Справка скилла **help**: прочти целиком, прежде чем человеку подключать агента. Команды — побайтно отсюда, их источник — `SETUP.md` поставки (`https://github.com/iskron-ai/skills/blob/main/SETUP.md`). Другой команды, флага, адреса или пути не давай и не сочиняй; нужного агента здесь нет — скажи, что точного шага у тебя нет, и дай ссылку на `SETUP.md`.

**Сначала один вопрос:** каким агентом он работает и где — Claude Code в терминале, **bb** (`getbb.app`), Claude Desktop, Codex, OpenCode, Antigravity, pi, Cursor. Если он работает в **bb**, начни с шага «bb» ниже; для тредов Claude Code, Codex и pi дай ещё шаг этого провайдера. Где лежит код (GitHub, GitLab) не спрашивай. Человек говорит не по-русски — один вопрос, нужна ли английская версия: её подключение — по `SETUP.md`, «Прежде всего: язык».

**Один шаг** — блок команд его агента; после него — одной фразой, что будет: первый вызов тула Искрона откроет браузер на вход, войти — той же учёткой, что в окне. Конфиги, пути на диске и версии Node не называй, пока человек сам не спросит.

**Claude Code в терминале:**

```sh
claude plugin marketplace add iskron-ai/skills
claude plugin install iskron@iskron
```

Затем новая сессия Claude Code.

**Codex** (сначала создайте каталог настроек):

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}"
codex plugin marketplace add https://github.com/iskron-ai/skills
codex plugin add iskron@iskron
```

**pi** (из доверенного каталога):

```sh
pi install git:github.com/iskron-ai/skills </dev/null
```

**OpenCode, Antigravity, Cursor и другие** — одна строка ставит всё сразу, отдельного шага для скиллов нет; нужен Node 22+, без него она скажет, что поставить. macOS и Linux:

```sh
curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh
```

Windows, PowerShell:

```powershell
irm https://github.com/iskron-ai/skills/releases/latest/download/install.ps1 | iex
```

Затем новое окно терминала — там появится команда `iskron` — и новая сессия агента. OpenCode уже подключён; остальным сказать агенту: «подключи граф Искрона».

**bb** — плагин сам поставит Искрон на машину, где работает bb; нужен Node 22+:

```sh
bb plugin install https://github.com/iskron-ai/skills.git --plugin iskron --yes
bb iskron login
```

Вторая строка даёт ссылку входа и, если сервер его даёт, код для телефона; говорит, что Искрона ещё нет, — `bb iskron status` покажет, чем кончилась установка. Затем новый тред.

**Спросил сам — ответь этим, не раньше:**

- что ляжет на машину — та же установка с показом вместо записи:

  ```sh
  curl -fsSL https://github.com/iskron-ai/skills/releases/latest/download/install.sh | sh -s -- --plan
  ```

  в bb — `bb iskron setup --plan`;
- войти заранее — `iskron login` в новом окне терминала; `iskron login --no-browser` только печатает ссылку и код;
- сами ли запускаются агенты — да, это включено по умолчанию там, где есть чем их запускать: на зов роли из дела, только в графах, где сейчас открыт его агент, только по его зовам и в осторожном режиме: агент может встать и ждать подтверждения. Чтобы не ждал — человек сам набирает в терминале `iskron orchestra auto on`, один раз на всю машину (вернуть — `auto off`). Выключить — `iskron orchestra off`, вернуть — `iskron orchestra on`; отказ помнится. Отказаться сразу при установке — ключ `--no-orchestra`; в bb — сперва установка одной строкой с этим ключом, потом плагин: он ставит сразу и не спрашивает. Orca и pi сами не включаются;
- как снять — сначала плагин Искрона в самом агенте, иначе он вернёт мост; затем `iskron uninstall`, вместе со входом — `iskron uninstall --purge`. Изменённые им файлы остаются и названы. Команды снятия плагинов — `SETUP.md`, «Обновление и снятие».

Ставил только плагин Claude Code, Codex или pi — проверь команду и файл моста по **establish-mcp**, «Первый ход». До первого запуска плагина домашней копии может ещё не быть. Подробные ветки клиентов и снятие — [справочник](https://github.com/iskron-ai/skills/blob/main/SETUP-DETAILS.md).

**Claude Desktop** — одного шага пока нет: путь к графу один — мост поставки, и для Desktop он длиннее. Скажи это прямо и предложи Claude Code в терминале; хочет именно Desktop — веди по `SETUP.md`, ветка Claude Desktop, шагом за шагом. Коннектор по адресу сервера не предлагай: он обходит мост.
