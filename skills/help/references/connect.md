# Подключить агента — один шаг по харнесу

Справка скилла **help**: прочти целиком, прежде чем человеку подключать агента. Команды — побайтно отсюда, их источник — `SETUP.md` поставки (`https://github.com/iskron-ai/skills/blob/main/SETUP.md`). Другой команды, флага, адреса или пути не давай и не сочиняй; нужного агента здесь нет — скажи, что точного шага у тебя нет, и дай ссылку на `SETUP.md`.

**Сначала один вопрос:** каким агентом он работает и где — Claude Code в терминале, **bb** (`getbb.app`), Claude Desktop, Codex, OpenCode, Antigravity, pi, Cursor. Если он работает в **bb**, спроси, каким провайдером открыт тред (Claude Code, Codex, OpenCode, Antigravity или pi), и дай одношаговую команду этого провайдера ниже — `bb` подхватит его поставку и общий мост `~/.iskron-bridge` сам (а про автоподъём агентов через `bb` ведёт `SETUP.md`, «bb и автоподъём агентов»). Где лежит код (GitHub, GitLab) не спрашивай. Человек говорит не по-русски — один вопрос, нужна ли английская версия: её подключение — по `SETUP.md`, «Прежде всего: язык».

**Один шаг** — блок команд его агента; после него — одной фразой, что будет: первый вызов тула Искрона откроет браузер на вход, войти — той же учёткой, что в окне. Конфиги, пути на диске и версии Node не называй, пока человек сам не спросит.

**Claude Code в терминале:**

```sh
claude plugin marketplace add iskron-ai/skills
claude plugin install iskron@iskron
```

Затем новая сессия Claude Code.

**Codex:**

```sh
codex plugin marketplace add https://github.com/iskron-ai/skills
codex plugin add iskron@iskron
```

**pi:**

```sh
pi install git:github.com/iskron-ai/skills
```

**OpenCode, Antigravity, Cursor и другие** — нужен Node 22+; эти строки кладут мост и скиллы, а подключение доделает сам агент:

```sh
TAG=$(curl -fsSI https://github.com/iskron-ai/skills/releases/latest | tr -d '\r' | sed -n 's|^[Ll]ocation: .*/releases/tag/||p')
mkdir -p ~/.iskron-bridge
curl -fsSL "https://raw.githubusercontent.com/iskron-ai/skills/$TAG/skills/establish-mcp/scripts/iskron.mjs" -o ~/.iskron-bridge/iskron-bridge.mjs
node ~/.iskron-bridge/iskron-bridge.mjs skills install
```

На Windows мост скачивается командами PowerShell из `SETUP.md` (ветка Claude Desktop), последняя строка та же.

Затем в новой сессии агента — словами: «подключи граф Искрона».

**Claude Desktop** — одного шага пока нет: путь к графу один — мост поставки, и для Desktop он длиннее. Скажи это прямо и предложи Claude Code в терминале; хочет именно Desktop — веди по `SETUP.md`, ветка Claude Desktop, шагом за шагом. Коннектор по адресу сервера не предлагай: он обходит мост.
