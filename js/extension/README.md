# js/extension — расширение pi

Один выход `extensions/iskron.js`, собираемый из `main.ts`. Тулы и канал независимы; транспорт и удержание места остаются в мосту.

- `main.ts` — регистрация половин расширения и сообщений об их отказах.
- `tools.ts` — процесс моста, MCP-тулы и передача уведомлений каналу; мост поднимается на `session_start` с id сессии pi в окружении `ISKRON_HARNESS_SESSION` (`ctx.sessionManager.getSessionId()`, #12751) и путём файла транскрипта в `ISKRON_HARNESS_TRANSCRIPT` (`ctx.sessionManager.getSessionFile()`, #12952); флаг `--iskron-capabilities` (или `ISKRON_BRIDGE_CAPABILITIES`) пробрасывает `--capabilities` дочернему мосту (#12951); `relist` сериализован и включает через `setActiveTools` и возвращающиеся, и впервые появившиеся при смене `flow_mode` тулы.
- `channel.ts` — доставка в pi: адресованные слова и ответы сохраняют свой путь; мягкие вопросы графа ждут `before_agent_start`, возвращаются одним служебным сообщением и не вызывают `sendMessage`/`triggerTurn` (#7334 → #7333). Стоп и завершение сессии удаляют ожидающее; такт, ждущий конца хода, снимает и `released` с `ended` (конец сессии агента, #11362).
- `pulse.ts` — линия живости сессии; `usage.ts` — расход, с `by_model` по модели, которую называет ответ модели (#6401); `home-copy.ts` — где лежит мост и слово о домашней копии; саму её расширение не пишет — это делает привезённый мост (`../bridge/homealign.ts`, #14570).
- `lifecycle.ts` — делегированные хуки жизненного цикла для `pi` (#12926): слово старта/приглашения на первом `before_agent_start`, гейт опросника и `memory-guard` на `tool_call`, строки пуша/мержа и дозапись `repository` на `tool_result` (`bash`), возврат роли на `session_compact` — через локальный шов демона с резервной локальной оценкой.

Распознавание вопросов, свёртка и память событий общие с мостом/OpenCode: `../shared/graph-inbox.ts`, `seen.ts`, `softbatch.ts`. Пробы — `../tests/extension.test.mjs`; наводка на прежнюю сборку — `ISKRON_EXTENSION`.
