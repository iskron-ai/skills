# Миграция прежних обложек и локальных хуков на `.iskron.yaml` — iskronify

Справка скилла **iskronify**: прочти при переводе репозитория со старых форм обложки `AGENTS.md` и локальных проектных хуков на `.iskron.yaml` и хуки демона моста.

## Автоматическая невидимая миграция плоского блока `iskron:` в `AGENTS.md`

- Когда `.iskron.yaml` ещё нет, а во фронтматтере `AGENTS.md` стоит плоский блок `iskron:` (`graph`, `holon`, `agent_role`, старые `contract`, `stamp`, опционально `rituals`), демон моста и `prepare` автоматически создают `.iskron.yaml` (дополняя `repository` из `origin`) и вырезают блок `iskron:` из `AGENTS.md` **на месте**, сохраняя inode файла, симлинк `CLAUDE.md -> AGENTS.md` и соседние ключи фронтматтера.
- Счётчик `contract` и дата `stamp` выведены из употребления и в `.iskron.yaml` не переносятся. Как только `.iskron.yaml` создан, фронтматтер `AGENTS.md` как обложка больше никогда не читается.
- Если под `iskron:` в `AGENTS.md` стояли нестандартные вложенные списки, дублирующиеся ключи или очень старая обложка с `contract < 39`, автоматическая миграция намеренно не трогает `AGENTS.md` (а `prepare` без `--graph` и `doctor` выдают предупреждение о старой обложке): перенеси `graph`, `holon`, `agent_role` и `rituals` в `.iskron.yaml` явным вызовом `prepare --graph <граф> --holon <seq> --agent-role <seq>`, сними старый блок `iskron:` из `AGENTS.md` вручную и убери устаревшие локальные хуки по `references/step4-hooks.md`.
- Чужую обложку другой поставки мост не трогает (`foreign` — смену поставки решает только человек).

## Старые текстовые формы обложек и содержимое `AGENTS.md`

Если человек попросил ревизию старого `AGENTS.md` (плоские текстовые слоты `Graph:`/`Agent role:`, таблица «Обложка», хвостовая строка штампа `*(iskronify: contract …)*`):
- Перенеси адреса (`graph`, `holon`, `agent_role`) в `.iskron.yaml` вызовом `node ~/.iskron-bridge/iskron-bridge.mjs prepare --graph <граф> --holon <seq> --agent-role <seq> --json`, а текстовую таблицу/штамп обложки сними из `AGENTS.md`.
- Сними из `AGENTS.md` устаревшие проекции старых переходов: поиск человека по вершине цепи `group`, перечисление ролей людей как адресатов вопроса и строку автопрогона по «КОНТРАКТ AGENTS.md: N».
- В разделе «Дисциплина веток» (если он есть в `AGENTS.md`) убедись, что правило о брошенных деревьях защищает деревья оркестратора `.worktrees/orchestra-<операция>` (`unlock`, `move`, `remove --force`, `rm -rf` по ним запрещены).
- Старые локальные хуки Искрона в `.claude/settings.json` (`hook.start`, `hook.push`, `hook.merge`, старый проектный memory-guard) и `.opencode/plugins/iskron-rituals.js` (`opencode.rituals`) убери по `references/step4-hooks.md`, сохранив все чужие записи побайтно.
- Способы проверки из встроенной таблицы `Reality` по запросу человека вынеси в крии `attrs.slice="reality"` внутри контура папки (Шаг 2 `iskronify`).
