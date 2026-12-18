# js/watchdog — сторожа: локальные клиенты сокета стояния, который держит мост

Подкоманды того же `iskron.mjs`; секрета не несут, ничего не держат и не переоткрывают (граф @nks/nks-dev, узел #4234).

- `client.ts` — какое стояние слушать, прицепление к двери места и разбор событий моста; общий для всех сторожей. Ворота конца (#11359): `released` с `ended` (конец сессии агента словом харнеса или конец спутника) — сторож уходит нулём сразу, ни кадра, ни пачки, ни слова в ход; проба — `standing-rooms.test.mjs`.
- `watchdog.ts` — `watchdog`: строка за строкой на stdout, под `Monitor` Claude Code каждая строка — событие хода.
- `replay.ts` — ворота строки прицепления `watchdog`: ждёт кадров кольца, названных мостом, считает напечатанное, hello кольца — один (#5671).
- `watchdog-exit.ts` — `watchdog-exit`: короткий сбор доступных сообщений и один выход нулём, для харнесов без наблюдателя.
- `codex.ts` — `watchdog-codex`: кадр в идущий тред Codex через дверь app-server (#4286).
- `defer.ts` — удержание сторожа Codex: слово с `defer` и вопрос месту не входят в идущий ход (`turn/start` на занятом треде — steer), а ждут прежнего окна пачки или едут со следующим прерывающим кадром одним ходом (#11433); проба — `standing-codex-defer.test.mjs`.
- `openclaw.ts`, `openclaw-args.ts`, `openclaw-format.ts`, `openclaw-http.ts`, `openclaw-outbox.ts`, `openclaw-hold.ts` — `watchdog-openclaw`: долгоживущая подкоманда под launchd для внешнего HTTP-хука OpenClaw `POST <url>/hooks/agent` (#13507, #13508, #13509). Поддерживает как самостоятельное удержание места (`--realm`, `--karta`, `--name`) независимо от рестарта OpenClaw, так и прицепление к локальному сокету моста/демона; включает полные поля карточек `ask` (`form`, `options`, `recommendation`), держит долговечный outbox на диске (переживает `SIGTERM`/`SIGKILL` самого `watchdog-openclaw` во время `503`), повторяет доставку при сетевом отказе и 503/502/504/429/408 и помечает `.seen` только после 2xx. Проба — `standing-openclaw.test.mjs`.
- `words.ts` — доступ к словам сторожей на языке сессии (#6080); сами слова — `js/delivery/words/watchdog.ts`.

Пробы — `js/tests/standing.test.mjs` (`make test-watchdog`), устаревшие сторожа нативного транспорта — `js/tests/watchdog-legacy.test.mjs`.
