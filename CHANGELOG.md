# Changelog

## [8.53.3](https://github.com/iskron-ai/skills/compare/v8.53.2...v8.53.3) (2027-01-01)


### Bug Fixes

* **skills:** после ревью делатель возвращается к графу, годность посева судит чтение соседа ([#1257](https://github.com/iskron-ai/skills/issues/1257)) ([00628a0](https://github.com/iskron-ai/skills/commit/00628a05c2ee08fa9f536750fdba950e98310b45))

## [8.53.2](https://github.com/iskron-ai/skills/compare/v8.53.1...v8.53.2) (2027-01-01)


### Bug Fixes

* **bridge:** конец места запуска читается точечно, а не из списка мест учётки ([#15943](https://github.com/iskron-ai/skills/issues/15943)) ([#1255](https://github.com/iskron-ai/skills/issues/1255)) ([fc75654](https://github.com/iskron-ai/skills/commit/fc756540db6b6d9ac9829c3ad419cf6364e55a0f))

## [8.53.1](https://github.com/iskron-ai/skills/compare/v8.53.0...v8.53.1) (2027-01-01)


### Bug Fixes

* **skills:** найденная передача ложится связью, пары шва — в дело, срок входа и слово о подписке названы верно ([#1251](https://github.com/iskron-ai/skills/issues/1251)) ([dcb4d51](https://github.com/iskron-ai/skills/commit/dcb4d511d84a415c3b176c9544ff93c4fd70fb79))

## [8.53.0](https://github.com/iskron-ai/skills/compare/v8.52.0...v8.53.0) (2027-01-01)


### Features

* **skills:** проектирование хранит идущий ход, след сценария честен, планировщик бережёт вход и слово о подписке ([#1249](https://github.com/iskron-ai/skills/issues/1249)) ([52f78fa](https://github.com/iskron-ai/skills/commit/52f78fa8aec0d53da9270aa07fe2d94359e4d408))
* **skills:** шаг шва до правки и стенд исследовательских сценариев навыков ([#1247](https://github.com/iskron-ai/skills/issues/1247)) ([56373e5](https://github.com/iskron-ai/skills/commit/56373e56ff81e9be8b52af0ccda44e69155c1053))

## [8.52.0](https://github.com/iskron-ai/skills/compare/v8.51.0...v8.52.0) (2026-12-31)


### Features

* **bridge:** планировщик Оракула в OpenCode, Codex, dsh и pi, подписка по поставщику ([#15832](https://github.com/iskron-ai/skills/issues/15832)) ([#1244](https://github.com/iskron-ai/skills/issues/1244)) ([f7255cc](https://github.com/iskron-ai/skills/commit/f7255cc99bde88ad7e444cf54126e569ba7fcc2a))


### Bug Fixes

* **bridge:** планировщик ждёт настроек OpenCode после простоя и не теряет слово о подписке ([#15840](https://github.com/iskron-ai/skills/issues/15840)) ([#1246](https://github.com/iskron-ai/skills/issues/1246)) ([c09573f](https://github.com/iskron-ai/skills/commit/c09573fd36342dfd46417373855d2e8cb1b5f6cf))

## [8.51.0](https://github.com/iskron-ai/skills/compare/v8.50.2...v8.51.0) (2026-12-31)


### Features

* **bridge:** локальный планировщик Оракула и сверка ([#15812](https://github.com/iskron-ai/skills/issues/15812)) ([#1242](https://github.com/iskron-ai/skills/issues/1242)) ([c597ea7](https://github.com/iskron-ai/skills/commit/c597ea7dc4be4b7761911f1925397464a6863aed))


### Bug Fixes

* **bridge:** ограничить параллельные запуски планировщика и учесть время после 404 ([#1243](https://github.com/iskron-ai/skills/issues/1243)) ([460db23](https://github.com/iskron-ai/skills/commit/460db236ea7570cc2c10b750284d0f0f8a095610))
* **opencode:** не считать побудку и служебные сообщения BB вводом человека ([#1240](https://github.com/iskron-ai/skills/issues/1240)) ([7f114bb](https://github.com/iskron-ai/skills/commit/7f114bb170beb13405c4c43d80ebc2ce5e70b50e))

## [8.50.2](https://github.com/iskron-ai/skills/compare/v8.50.1...v8.50.2) (2026-12-30)


### Bug Fixes

* **bridge:** direct secretary notices to the original case or author ([#1238](https://github.com/iskron-ai/skills/issues/1238)) ([d08247a](https://github.com/iskron-ai/skills/commit/d08247a2535aa970fc88d67c743d37debe512b62))

## [8.50.1](https://github.com/iskron-ai/skills/compare/v8.50.0...v8.50.1) (2026-12-30)


### Bug Fixes

* **bridge:** версия и учётка спрашиваются на app.&lt;домен&gt;, когда на mcp.&lt;домен&gt; дверей api нет ([#1236](https://github.com/iskron-ai/skills/issues/1236)) ([46bd275](https://github.com/iskron-ai/skills/commit/46bd275c8aa9e915a17646e38753bd1d141e0485))

## [8.50.0](https://github.com/iskron-ai/skills/compare/v8.49.0...v8.50.0) (2026-12-30)


### Features

* **bridge:** публичные адреса мест, дел и запусков вместо внутренних ключей ([#1229](https://github.com/iskron-ai/skills/issues/1229)) ([2c43fc4](https://github.com/iskron-ai/skills/commit/2c43fc4decb0efd7b52513766151c43eab1c6aeb))

## [8.49.0](https://github.com/iskron-ai/skills/compare/v8.48.1...v8.49.0) (2026-12-29)


### Features

* **oracle:** три вопроса на входе Оракула — intention, text, provenance ([#1232](https://github.com/iskron-ai/skills/issues/1232)) ([66f3095](https://github.com/iskron-ai/skills/commit/66f3095f0864222531b5b34ae73850bbc89da306))

## [8.48.1](https://github.com/iskron-ai/skills/compare/v8.48.0...v8.48.1) (2026-12-29)


### Bug Fixes

* **collab:** bad отвергает путь, остаток взятого поручения — partial ([#1230](https://github.com/iskron-ai/skills/issues/1230)) ([5dedacd](https://github.com/iskron-ai/skills/commit/5dedacd7d8abe4902a8fd4c79637e9423b207077))

## [8.48.0](https://github.com/iskron-ai/skills/compare/v8.47.1...v8.48.0) (2026-12-28)


### Features

* **bridge:** isolate repository-free invitations in temporary folders ([#1227](https://github.com/iskron-ai/skills/issues/1227)) ([b748863](https://github.com/iskron-ai/skills/commit/b74886311466758d882196186270485dc4bc1e1d))


### Bug Fixes

* упростить установку и первое подключение папки ([#1226](https://github.com/iskron-ai/skills/issues/1226)) ([d8e2b67](https://github.com/iskron-ai/skills/commit/d8e2b677594baffe9cf67200346633c6f570f18b))

## [8.47.1](https://github.com/iskron-ai/skills/compare/v8.47.0...v8.47.1) (2026-12-28)


### Bug Fixes

* **bridge:** preserve live BB threads when the seat changes hands ([#1224](https://github.com/iskron-ai/skills/issues/1224)) ([0a68ff0](https://github.com/iskron-ai/skills/commit/0a68ff05cc9dfd0df8305e3be455a90b18b96b8a))

## [8.47.0](https://github.com/iskron-ai/skills/compare/v8.46.4...v8.47.0) (2026-12-28)


### Features

* **onboarding:** verify first project context and report folder entry via MCP ([#1219](https://github.com/iskron-ai/skills/issues/1219)) ([5da0a43](https://github.com/iskron-ai/skills/commit/5da0a4317e250791b6fb96866b03405542f405d8))


### Bug Fixes

* **bridge:** judge no_realm by the session's folder on a shared OpenCode server ([#1222](https://github.com/iskron-ai/skills/issues/1222)) ([d7a98b9](https://github.com/iskron-ai/skills/commit/d7a98b987a14a77264751b466920f892f669b3e4))
* **bridge:** remember the OpenCode session directory before the first graph list ([#1223](https://github.com/iskron-ai/skills/issues/1223)) ([6885074](https://github.com/iskron-ai/skills/commit/6885074cc7960c39f5bb1bac0d6a03d9bb332b6a))
* **bridge:** восстановить подписку спящего запуска после обрыва mux ([#1218](https://github.com/iskron-ai/skills/issues/1218)) ([b659ee3](https://github.com/iskron-ai/skills/commit/b659ee30b4c115df013d3d7f772ed6435df284d2))

## [8.46.4](https://github.com/iskron-ai/skills/compare/v8.46.3...v8.46.4) (2026-12-27)


### Bug Fixes

* **bridge:** skip explicitly handled child entries across sleeps ([#1216](https://github.com/iskron-ai/skills/issues/1216)) ([920432a](https://github.com/iskron-ai/skills/commit/920432a360d557d5014ba9f8a22821266b0c4638))

## [8.46.3](https://github.com/iskron-ai/skills/compare/v8.46.2...v8.46.3) (2026-12-27)


### Bug Fixes

* **install:** ставить плагин до первого запуска OpenCode ([#1214](https://github.com/iskron-ai/skills/issues/1214)) ([13c3798](https://github.com/iskron-ai/skills/commit/13c3798766793c8bd0dd1a0d2076b4a9111958af))

## [8.46.2](https://github.com/iskron-ai/skills/compare/v8.46.1...v8.46.2) (2026-12-27)


### Bug Fixes

* **bridge:** различать рабочий граф без хэндла и личную память при входе ([#1212](https://github.com/iskron-ai/skills/issues/1212)) ([4785e4d](https://github.com/iskron-ai/skills/commit/4785e4d7edabc1bc9e420aaa63a7a6798c34858d))

## [8.46.1](https://github.com/iskron-ai/skills/compare/v8.46.0...v8.46.1) (2026-12-26)


### Bug Fixes

* **bridge:** match refused Codex launches against the stand directory ([#1209](https://github.com/iskron-ai/skills/issues/1209)) ([09db32d](https://github.com/iskron-ai/skills/commit/09db32de90d63ae9d1be7b0aa7421d6eb5d79d17))
* **bridge:** retire refused BB launches and preserve live seats across daemon changes ([#1205](https://github.com/iskron-ai/skills/issues/1205)) ([354d838](https://github.com/iskron-ai/skills/commit/354d838b95edba60b3b1fc7affe886be69e5d105))
* согласовать границы ревью, исход поручения и решение владельца ([#1211](https://github.com/iskron-ai/skills/issues/1211)) ([dd7b12a](https://github.com/iskron-ai/skills/commit/dd7b12a65710ad2e0c040b4803a35e770f84fd1d))
* согласовать инструкции агентов и восстановление после сжатия без кэша ([#1206](https://github.com/iskron-ai/skills/issues/1206)) ([53ed2fd](https://github.com/iskron-ai/skills/commit/53ed2fdf86c95c9290413aedcea0e3399a8dacb2))
* уточнить разрешение на правила, границы резерва и независимость проверяющих ([#1210](https://github.com/iskron-ai/skills/issues/1210)) ([ecba4f9](https://github.com/iskron-ai/skills/commit/ecba4f9778defd8ca862b951bf2cfa2f8809cb1b))

## [8.46.0](https://github.com/iskron-ai/skills/compare/v8.45.0...v8.46.0) (2026-12-26)


### Features

* **bridge:** локальный журнал метаданных вызовов мест ([#1197](https://github.com/iskron-ai/skills/issues/1197)) ([a28a9e2](https://github.com/iskron-ai/skills/commit/a28a9e2a88f5a26d4f7e7125cb1ce8e37e20f637))


### Bug Fixes

* **bb:** привязка к спящему месту треда молчит и снимается с концом места ([#1204](https://github.com/iskron-ai/skills/issues/1204)) ([9586bf7](https://github.com/iskron-ai/skills/commit/9586bf7f972ac89dc85541cb6d31a3938ca7c85b))
* **bridge:** дождаться повтора register без Секретаря до отказа запуска ([#1201](https://github.com/iskron-ai/skills/issues/1201)) ([a0e3196](https://github.com/iskron-ai/skills/commit/a0e3196b57be0f7c2243746b744f307d6d32c5b1))
* **bridge:** сохранять родителя спутника при передаче демона ([#1199](https://github.com/iskron-ai/skills/issues/1199)) ([4d25f54](https://github.com/iskron-ai/skills/commit/4d25f54241f81247ba3ad968f17ed7a559377f56))
* **onboarding:** молча привязывать заготовленную роль человека по имени ([#1203](https://github.com/iskron-ai/skills/issues/1203)) ([d9b94ef](https://github.com/iskron-ai/skills/commit/d9b94efb066b2fec9e120265387365a73000098c))
* **onboarding:** подключать рабочую папку через настройки, prepare и посредников ([#1200](https://github.com/iskron-ai/skills/issues/1200)) ([cae3752](https://github.com/iskron-ai/skills/commit/cae37528ae9ada861ac8b5742b69da7d246abb85))

## [8.45.0](https://github.com/iskron-ai/skills/compare/v8.44.0...v8.45.0) (2026-12-26)


### Features

* bind Oracle evidence to the current turn and verify delegated mind targets ([#1194](https://github.com/iskron-ai/skills/issues/1194)) ([08ad984](https://github.com/iskron-ai/skills/commit/08ad984e9a673b117334e31e9b71700def8a1e49))
* report local harness readiness and model pauses on live invite reads ([#1195](https://github.com/iskron-ai/skills/issues/1195)) ([e05d3a7](https://github.com/iskron-ai/skills/commit/e05d3a72796a6a2e957a3a141cbbfa4140598283))
* teach skills through oracle and collab with a stable mixed catalog ([#1191](https://github.com/iskron-ai/skills/issues/1191)) ([d85ff60](https://github.com/iskron-ai/skills/commit/d85ff6085bc2aca2f73be74aab34a54c724b0844))


### Bug Fixes

* allow mediated foreman and autonomous methods in the single-door layout ([#1193](https://github.com/iskron-ai/skills/issues/1193)) ([202895c](https://github.com/iskron-ai/skills/commit/202895c95b649086144976ca56273e47f110397e))
* **opencode:** report provider rate limits and pause wakes and launches ([e2cf11b](https://github.com/iskron-ai/skills/commit/e2cf11b0c33ebe75b843c78a67a1844e55bb7150))

## [8.44.0](https://github.com/iskron-ai/skills/compare/v8.43.0...v8.44.0) (2026-12-25)


### Features

* **bridge:** orchestra liveness signals ([#14921](https://github.com/iskron-ai/skills/issues/14921)) and bb/dsh triggers ([#14987](https://github.com/iskron-ai/skills/issues/14987)) ([#1182](https://github.com/iskron-ai/skills/issues/1182)) ([2da9495](https://github.com/iskron-ai/skills/commit/2da9495e56f2cff4c0f9c5b6a7f59fdf69c69d8a))
* **oracle:** distinguish memory revision intents in what/why/provenance ([#1184](https://github.com/iskron-ai/skills/issues/1184)) ([34875f9](https://github.com/iskron-ai/skills/commit/34875f9a0e6af52bde2c65d13b11b3a9d8f2fa6f))


### Bug Fixes

* **bb:** deliver iskron wakes strictly as agent-only and guard idle/join send races ([#1179](https://github.com/iskron-ai/skills/issues/1179)) ([cdfaa5b](https://github.com/iskron-ai/skills/commit/cdfaa5bde515fc0f57165174b8d64966fda0e3c5))
* **bridge:** bind codex/bb launches to orchestra registry and guard live worktrees ([#1181](https://github.com/iskron-ai/skills/issues/1181)) ([a47c0da](https://github.com/iskron-ai/skills/commit/a47c0da99fe495dc155faab2fd08724144ffc74e))
* **bridge:** gitlink diff, elapsed due precedence, [#14982](https://github.com/iskron-ai/skills/issues/14982) Codex & error-exit guards ([#15067](https://github.com/iskron-ai/skills/issues/15067)) ([#1189](https://github.com/iskron-ai/skills/issues/1189)) ([460d378](https://github.com/iskron-ai/skills/commit/460d37876df4beae844c58db0b48db8c376c3c9a))
* **bridge:** harden daemon CPU/fsync, standings GC, BB archival, auto-continue, and empty park TTL ([#15067](https://github.com/iskron-ai/skills/issues/15067)) ([#1187](https://github.com/iskron-ai/skills/issues/1187)) ([faac989](https://github.com/iskron-ai/skills/commit/faac989d3ca0e6447434093ac31a32060e7485a6))
* **bridge:** rejoin conversation seat on daemon restart for neighbour ([#14972](https://github.com/iskron-ai/skills/issues/14972)) ([#1178](https://github.com/iskron-ai/skills/issues/1178)) ([2f1aec8](https://github.com/iskron-ai/skills/commit/2f1aec8ed58592b3c053b91a99979d398fe85ed6))
* **bridge:** release delta — auto-wake accounting, prune race, bbpark look timer ([#15067](https://github.com/iskron-ai/skills/issues/15067)) ([#1188](https://github.com/iskron-ai/skills/issues/1188)) ([808c43e](https://github.com/iskron-ai/skills/commit/808c43e0d0cf793536c8699da733b0d25d670af5))
* **bridge:** show invite outcomes and allow explicit replacement after stop ([#1183](https://github.com/iskron-ai/skills/issues/1183)) ([0a1d801](https://github.com/iskron-ai/skills/commit/0a1d801b366b437f0ffa957346866f6eaa225ee0))
* **skills:** clarify local background orchestrator setup for bb and dsh ([#1185](https://github.com/iskron-ai/skills/issues/1185)) ([f05973d](https://github.com/iskron-ai/skills/commit/f05973df233d4e9e99d32df3ed87a365c5d64881))
* **skills:** enforce protocol-only agent launch and iskron CLI in PATH ([#1186](https://github.com/iskron-ai/skills/issues/1186)) ([7742da3](https://github.com/iskron-ai/skills/commit/7742da3f6e3d09af7d5a9c036a4ef6cd2036c660))
* **watchdog:** разбирать версию Codex с пробелом в имени ([#1176](https://github.com/iskron-ai/skills/issues/1176)) ([9d722e8](https://github.com/iskron-ai/skills/commit/9d722e84f2af93058d079274450808b07c0997c5))

## [8.43.0](https://github.com/iskron-ai/skills/compare/v8.42.0...v8.43.0) (2026-12-24)


### Features

* **bb:** кадр в треде BB — строкой-подписью, полный текст — только модели ([#1165](https://github.com/iskron-ai/skills/issues/1165)) ([f413b81](https://github.com/iskron-ai/skills/commit/f413b8122e5eb53e6e224c909574e581a8c605d4))
* **bridge,bb:** место агента принадлежит беседе, а не процессу ([#1173](https://github.com/iskron-ai/skills/issues/1173)) ([1990d29](https://github.com/iskron-ai/skills/commit/1990d29eb1956dc491f00fc2bdd164a7be1d8420))
* **bridge,opencode,pi:** правила доходят до каждой сессии папки, промах узнавания виден, у подачи есть след ([#1167](https://github.com/iskron-ai/skills/issues/1167)) ([c0dc5d5](https://github.com/iskron-ai/skills/commit/c0dc5d53bc84a5d8fe19ce018d6a3d6547e9103f))
* **bridge,pi,opencode:** закрепить oracle,collab за одним запуском bb ([#1153](https://github.com/iskron-ai/skills/issues/1153)) ([ea41c76](https://github.com/iskron-ai/skills/commit/ea41c7626eb0016a6550255f9d62462f3c060587))
* **bridge,skills:** личная запись одной машины подаётся агенту только на ней ([#1163](https://github.com/iskron-ai/skills/issues/1163)) ([702d599](https://github.com/iskron-ai/skills/commit/702d599736ae3455de07cae32ecbd7824745f5d6))
* **bridge,skills:** мост показывает ведущему вставшие дочерние единицы, дочернее дело будит спящий запуск ([#1166](https://github.com/iskron-ai/skills/issues/1166)) ([f9e6e94](https://github.com/iskron-ai/skills/commit/f9e6e946fef621bf9934fd907b8b163be2f79854))
* **bridge,skills:** поднятые агенты работают без подтверждений по одному шагу человека ([#1171](https://github.com/iskron-ai/skills/issues/1171)) ([2a414b9](https://github.com/iskron-ai/skills/commit/2a414b9852d98f2ee36f3a9090b06c33ec6d0bc0))
* **bridge:** doctor сводит всех клиентов машины строкой на каждого и данными по --json ([#1160](https://github.com/iskron-ai/skills/issues/1160)) ([6a17dd6](https://github.com/iskron-ai/skills/commit/6a17dd6e32ee458530cd6a22fa81e9853c5f299e))
* **bridge:** выборка правил контура просит у графа только собственные записи (membership=own) ([#1172](https://github.com/iskron-ai/skills/issues/1172)) ([bb24f88](https://github.com/iskron-ai/skills/commit/bb24f8881e78c599c72744b20a75b00e6e3152e2))
* **bridge:** кадр в ленте человека — одной строкой-подписью, модели — весь текст (№6999) ([#1162](https://github.com/iskron-ai/skills/issues/1162)) ([18ebee9](https://github.com/iskron-ai/skills/commit/18ebee9d83cc94cc17329c6edbbb75cf92444b22))


### Bug Fixes

* **bridge,bb:** открытый человеком тред OpenCode или pi в BB не глохнет после выгрузки — место держит и будит демон ([#1161](https://github.com/iskron-ai/skills/issues/1161)) ([550c8a7](https://github.com/iskron-ai/skills/commit/550c8a7635de4eeebd757f8983711fe9062c284a))
* **bridge,opencode:** тред bb не глохнет между ходами — рантайм живёт, пока работает фон, место спящего держит демон ([#1157](https://github.com/iskron-ai/skills/issues/1157)) ([d609b6c](https://github.com/iskron-ai/skills/commit/d609b6cbb73b6cb78215f983f72b1fa62f4c7d68))
* **bridge,pi:** Секретарь работает только на бэкенде — мост проксирует iskron_collab и отдаёт кадры как пришли ([#1159](https://github.com/iskron-ai/skills/issues/1159)) ([a47cf5c](https://github.com/iskron-ai/skills/commit/a47cf5c55a869edd08001a6344861741e580985e))
* **bridge,skills:** мост сам кончает свои запуски и снимает их места ([#1156](https://github.com/iskron-ai/skills/issues/1156)) ([bd8829d](https://github.com/iskron-ai/skills/commit/bd8829d7a7ce1f668f275d20746dc6354c0a3772))
* **bridge:** запрос до initialize, которого мост не держит, сразу получает -32601 — Codex не ждёт server/discover ([#1154](https://github.com/iskron-ai/skills/issues/1154)) ([d29daab](https://github.com/iskron-ai/skills/commit/d29daabd0f37a483d07099c7147d88843420cae6))
* **bridge:** оборванный ответ bb — попытка побудки, а не «bb недоступен»: слово не уйдёт в тред без счёта ([#1175](https://github.com/iskron-ai/skills/issues/1175)) ([e6ffc6d](https://github.com/iskron-ai/skills/commit/e6ffc6d46c3d2f5ba8bbd6d2632ef3e9ff88eac4))
* **bridge:** Оракул работает только на бэкенде — ответ и отказ сервера приходят как есть ([#1169](https://github.com/iskron-ai/skills/issues/1169)) ([f3bef06](https://github.com/iskron-ai/skills/commit/f3bef06db722b42665ca0b693020425b21098ae8))
* **bridge:** подсказка сырого кадра в узкой сессии зовёт iskron_collab, а не скрытые тулы дел ([#1164](https://github.com/iskron-ai/skills/issues/1164)) ([6124371](https://github.com/iskron-ai/skills/commit/6124371d82758216d46ff54e2661920b2b4087f1))
* **bridge:** разбуженный тред bb с живым своим местом не гасится по окну подъёма ([#1158](https://github.com/iskron-ai/skills/issues/1158)) ([6804a2f](https://github.com/iskron-ai/skills/commit/6804a2ff5048c6aa074a922fbde7bac1078ac4a0))
* **bridge:** спящий запуск не кончается от разового сбоя чтения и не будится чужой строкой ([#1168](https://github.com/iskron-ai/skills/issues/1168)) ([98b34bc](https://github.com/iskron-ai/skills/commit/98b34bc0a72533823f94eba7313a090bf7bd19c0))
* **skills,bridge:** системные побудки пачки — один раздел под одной шапкой, все места в голове; шаг по кадру такта — в скилл двери ([#1151](https://github.com/iskron-ai/skills/issues/1151)) ([c5e6d06](https://github.com/iskron-ai/skills/commit/c5e6d060d6b47a53daa0bbf8bba66353ff4e16c5))
* **skills:** SETUP.md настраивает все харнессы машины, а не один ([#1155](https://github.com/iskron-ai/skills/issues/1155)) ([50e396e](https://github.com/iskron-ai/skills/commit/50e396e31034876c1aebad82c0d43ae985ffd288))

## [8.42.0](https://github.com/iskron-ai/skills/compare/v8.41.1...v8.42.0) (2026-12-24)


### Features

* **bb:** плагин BB сам ставит ядро, показывает план и исход, отдаёт вход ссылкой и кодом ([#1141](https://github.com/iskron-ai/skills/issues/1141)) ([9c724c2](https://github.com/iskron-ai/skills/commit/9c724c22c636a94567289aca95e2bf0e944ff4ae))
* **bridge,skills:** правила для агентов приходят на своём этапе работы ([#1139](https://github.com/iskron-ai/skills/issues/1139)) ([9b5c72d](https://github.com/iskron-ai/skills/commit/9b5c72d0e955a8285d8473aa79ccde3b88c27f04))
* **bridge:** оркестратор включён по умолчанию, запускатели регистрируются сами, команда login ([#1143](https://github.com/iskron-ai/skills/issues/1143)) ([ea4cbbe](https://github.com/iskron-ai/skills/commit/ea4cbbe7277a51fc9bd9888f54b47fd21f146452))
* **bridge:** скиллы кладёт и догоняет сам мост — без стороннего установщика ([#1131](https://github.com/iskron-ai/skills/issues/1131)) ([1733e87](https://github.com/iskron-ai/skills/commit/1733e878520615cbf2ed87d11bad6b36b3e89b19))
* **bridge:** установка ядра командой install, команда iskron в PATH и снятие ([#1142](https://github.com/iskron-ai/skills/issues/1142)) ([caa9712](https://github.com/iskron-ai/skills/commit/caa97128168aa241fb11f0c4f9c50bbc49530356))
* первая установка одной строкой — скрипты для macOS, Linux и Windows, живая проба в CI ([#1138](https://github.com/iskron-ai/skills/issues/1138)) ([d063fad](https://github.com/iskron-ai/skills/commit/d063fad830e7a73a246a6736747eea7c0b4e26c3))


### Bug Fixes

* **bridge,cli,hooks:** способы проверки под нынешним признаком, оставленный скилл, хук один раз, mind и пробы выпуска — по ревью кандидата 8.42.0 ([#1150](https://github.com/iskron-ai/skills/issues/1150)) ([fa6af39](https://github.com/iskron-ai/skills/commit/fa6af39317e94ba0e8c0c153c2bedb8383b674f5))
* **bridge,opencode:** отказ посредника не заводит узкую сессию к скрытым тулам ([#1135](https://github.com/iskron-ai/skills/issues/1135)) ([34687a3](https://github.com/iskron-ai/skills/commit/34687a3c681cdf27cdc502ce1567dbae69818088))
* **bridge:** граница согласия сверяется в миг рождения агента — сверка и запуск одно место ([#1144](https://github.com/iskron-ai/skills/issues/1144)) ([4785ea7](https://github.com/iskron-ai/skills/commit/4785ea7fee5cc176ddd8a6cb17870fd42a2bd677))
* **bridge:** правка человека в скилле переживает обрыв укладки на любом шаге ([#1146](https://github.com/iskron-ai/skills/issues/1146)) ([42a87e2](https://github.com/iskron-ai/skills/commit/42a87e237c58c2d40e6cfdc7c162bdf72ec3b93d))
* **bridge:** решение об оркестраторе ложится на диск целиком ([#1148](https://github.com/iskron-ai/skills/issues/1148)) ([f7a4855](https://github.com/iskron-ai/skills/commit/f7a4855c4bf18e82be67bda167e067ec32c4a20a))
* **bridge:** такт оркестратора в покое не читает личную память ([#1147](https://github.com/iskron-ai/skills/issues/1147)) ([64495b2](https://github.com/iskron-ai/skills/commit/64495b226ba6e17eeed90703856702d957cf9942))
* **bridge:** этап узнаёт команду git за путём в кавычках, отпущенный контур стандартов не подаёт правил ([#1149](https://github.com/iskron-ai/skills/issues/1149)) ([0d81487](https://github.com/iskron-ai/skills/commit/0d814870452bd83fc99a07cfb9ec849ce4eaa3a1))
* **orchestra:** взятый зов не пропадает при сбое запуска ([#1132](https://github.com/iskron-ai/skills/issues/1132)) ([5b7f6e5](https://github.com/iskron-ai/skills/commit/5b7f6e5090c7030121202085d1a12403a4d7ae0a))
* **orchestra:** два писателя реестра запусков не теряют записей ([#1140](https://github.com/iskron-ai/skills/issues/1140)) ([ac16491](https://github.com/iskron-ai/skills/commit/ac16491c51d2c50d05e85b538f501a4962d737b7))
* **skills:** плоские скиллы ставит команда самого моста — тексты для людей ([#1137](https://github.com/iskron-ai/skills/issues/1137)) ([656c6c8](https://github.com/iskron-ai/skills/commit/656c6c89a46331cd8a27569a8f86d4ae16f47842))

## [8.41.1](https://github.com/iskron-ai/skills/compare/v8.41.0...v8.41.1) (2026-12-23)


### Bug Fixes

* **bridge:** основная модель слота идёт раньше запасной, корневая модель Спутника роль не подменяет ([#1133](https://github.com/iskron-ai/skills/issues/1133)) ([f3cc478](https://github.com/iskron-ai/skills/commit/f3cc47837839e2416f57a3a2aba89f7607993b05))

## [8.41.0](https://github.com/iskron-ai/skills/compare/v8.40.0...v8.41.0) (2026-12-23)


### Features

* **bridge:** накопленные кадры ложатся в тред BB одной раскладкой по секциям ([#1129](https://github.com/iskron-ai/skills/issues/1129)) ([ea062af](https://github.com/iskron-ai/skills/commit/ea062af2d1cf616e53d5ba1cb52bdb5a52f81ce7))

## [8.40.0](https://github.com/iskron-ai/skills/compare/v8.39.4...v8.40.0) (2026-12-23)


### Features

* **orchestra:** тред поднятого агента стоит под тредом позвавшего, заголовок — роль и суть дела ([#1126](https://github.com/iskron-ai/skills/issues/1126)) ([eb17216](https://github.com/iskron-ai/skills/commit/eb172166dc75e4b9226759052fe87132c48c7039))


### Bug Fixes

* **bb:** the BB plugin refuses a seat whose harness hears itself, and lets go of one bound before ([#1127](https://github.com/iskron-ai/skills/issues/1127)) ([9867aa2](https://github.com/iskron-ai/skills/commit/9867aa2e11b81ca615bfa5a66d92db4f0ba82ea6))
* **orchestra:** a dsh run's end written just before its exit is read — a clean end sleeps instead of being torn down ([#1124](https://github.com/iskron-ai/skills/issues/1124)) ([c016f47](https://github.com/iskron-ai/skills/commit/c016f47828f8e4450232a3c0446eaa565d55012e))

## [8.39.4](https://github.com/iskron-ai/skills/compare/v8.39.3...v8.39.4) (2026-12-23)


### Bug Fixes

* **bridge:** при лежащем сервере стучит один мост; три пробы ждут события, а не срока ([#1120](https://github.com/iskron-ai/skills/issues/1120)) ([3c34f73](https://github.com/iskron-ai/skills/commit/3c34f733faf607fccf966470f291030a2e94aa0e))
* **orchestra:** запуск через bb не теряет взятый зов; догон скиллов закреплён за установщиком ([#1118](https://github.com/iskron-ai/skills/issues/1118)) ([b0796fe](https://github.com/iskron-ai/skills/commit/b0796febda59af09bd6d140d3e8a7f4759c4191c))
* **skills:** вернуть тексты до [#1116](https://github.com/iskron-ai/skills/issues/1116); механика срезов убрана из скиллов ([#1122](https://github.com/iskron-ai/skills/issues/1122)) ([55cc40a](https://github.com/iskron-ai/skills/commit/55cc40a9985d3c7ab65f9442faea022be6d8d9f1))
* **skills:** проба держателя и подхват своего имени по молчанию убраны до конца ([#1125](https://github.com/iskron-ai/skills/issues/1125)) ([35947dc](https://github.com/iskron-ai/skills/commit/35947dcd36ac5d6a592878a2c81f104cdbfa5e9d))
* **skills:** узкий запуск codex exec и тексты о местах снова сходятся с мостом ([#1123](https://github.com/iskron-ai/skills/issues/1123)) ([5f1547c](https://github.com/iskron-ai/skills/commit/5f1547c6ae49baafc583a75b9352451761b48b39))

## [8.39.3](https://github.com/iskron-ai/skills/compare/v8.39.2...v8.39.3) (2026-12-23)


### Bug Fixes

* **bb:** one seat's stop spares its neighbour, seats of a thread wake it in turn; rules slice skips inactive rows on the server; a gate keeps the launch entry behind its bridge ([#1114](https://github.com/iskron-ai/skills/issues/1114)) ([a3e7865](https://github.com/iskron-ai/skills/commit/a3e7865905fc5feb362a7cd6c0f25ab66a69870a))
* **bridge:** возврат мест и новое подключение больше не ждут друг друга; пробы ждут события, а не срока ([#1117](https://github.com/iskron-ai/skills/issues/1117)) ([8b33dbd](https://github.com/iskron-ai/skills/commit/8b33dbd0689043f76af64fba4087b4692ab46b02))
* **skills:** агент говорит, что делает за человека; занятое место — только словом человека ([#1116](https://github.com/iskron-ai/skills/issues/1116)) ([b61fe27](https://github.com/iskron-ai/skills/commit/b61fe277f70bd23bcb2726ada8a4b6b0a523c925))

## [8.39.2](https://github.com/iskron-ai/skills/compare/v8.39.1...v8.39.2) (2026-12-22)


### Bug Fixes

* **codex:** the bridge answers Codex's handshake before the sign-in, so spawned subagents wait for it ([#1112](https://github.com/iskron-ai/skills/issues/1112)) ([abe94bf](https://github.com/iskron-ai/skills/commit/abe94bff683e2970b4369666f2743dd4ca938a43))

## [8.39.1](https://github.com/iskron-ai/skills/compare/v8.39.0...v8.39.1) (2026-12-22)


### Bug Fixes

* **codex:** the bridge is not a required server, so Codex opens before the sign-in ([#1110](https://github.com/iskron-ai/skills/issues/1110)) ([415630f](https://github.com/iskron-ai/skills/commit/415630fed753234a0e12825006245b26b27b8569))

## [8.39.0](https://github.com/iskron-ai/skills/compare/v8.38.1...v8.39.0) (2026-12-22)


### Features

* **bb:** native BB plugin for non-blocking Iskron wakeups ([#1105](https://github.com/iskron-ai/skills/issues/1105)) ([9e2f915](https://github.com/iskron-ai/skills/commit/9e2f9159dfb3625956ef44d1ba145f99f9722a5d))
* **bb:** the BB plugin is named iskron and installs from GitHub with one command ([#1108](https://github.com/iskron-ai/skills/issues/1108)) ([5e806fd](https://github.com/iskron-ai/skills/commit/5e806fd352c1a59c58e38bf36f583b9502790ac0))
* **bridge:** the repository slice serves only rules marked slice:agents ([#1109](https://github.com/iskron-ai/skills/issues/1109)) ([525a967](https://github.com/iskron-ai/skills/commit/525a967f244e585f24f7627d091bf60cd54db4c7))
* **bridge:** wake a BB thread natively, once ([#1100](https://github.com/iskron-ai/skills/issues/1100)) ([f00a62b](https://github.com/iskron-ai/skills/commit/f00a62ba8080c2ccb0f802af86b3ca0638f5cb87))
* repository holon rules and acceptance reach every session; whole rule bodies; skills keep repo rules in the holon ([#1103](https://github.com/iskron-ai/skills/issues/1103)) ([6685426](https://github.com/iskron-ai/skills/commit/668542638e6bd0dd0cd54e595a77e77a61199fc0))


### Bug Fixes

* **bb:** wakes wait for a free thread and leave as one message; kept frames stay with their thread ([#1107](https://github.com/iskron-ai/skills/issues/1107)) ([2d1be64](https://github.com/iskron-ai/skills/commit/2d1be64bf0b1cb4fab54bbc963f551631da6960e))
* **bridge:** close seat lifecycles by harness — park headless sleeps, agy pair binding, satellites by id, SSE answer kept ([#1104](https://github.com/iskron-ai/skills/issues/1104)) ([19eb78f](https://github.com/iskron-ai/skills/commit/19eb78f398379f2e11d251a4ffb85e33643e74af))
* **bridge:** inside a BB thread iskron_stand never prints a blocking watchdog command ([#1106](https://github.com/iskron-ai/skills/issues/1106)) ([a85628f](https://github.com/iskron-ai/skills/commit/a85628f5d96347c7de2620dde7669741618112ed))
* **codex:** mark the bridge MCP server required so spawned subagents wait for it ([#1099](https://github.com/iskron-ai/skills/issues/1099)) ([87f1259](https://github.com/iskron-ai/skills/commit/87f1259c13bb47b2210b757a3f2884ff104a6484))

## [8.38.1](https://github.com/iskron-ai/skills/compare/v8.38.0...v8.38.1) (2026-12-20)


### Bug Fixes

* **bridge:** a parked dsh seat carries stop orders; stop finds parked seats ([#1097](https://github.com/iskron-ai/skills/issues/1097)) ([a30c899](https://github.com/iskron-ai/skills/commit/a30c899ef1eb0cb35fc460efe628db1c5e005136))
* **bridge:** a sleeping dsh run keeps its seat, wakes on any word, retires only by the platform's signal ([#1096](https://github.com/iskron-ai/skills/issues/1096)) ([bd80228](https://github.com/iskron-ai/skills/commit/bd8022878024c85efdc2411cfa8701269792c307))
* **bridge:** handle reasoning_tokens and omit chat_template_kwargs ([#13565](https://github.com/iskron-ai/skills/issues/13565)) ([#1093](https://github.com/iskron-ai/skills/issues/1093)) ([12af84b](https://github.com/iskron-ai/skills/commit/12af84bc7e6be06f3158e7b6c1e69064fb5cdf9e))

## [8.38.0](https://github.com/iskron-ai/skills/compare/v8.37.0...v8.38.0) (2026-12-20)


### Features

* **oracle,work:** return loop, whole-answer reading, no answer templates ([#1088](https://github.com/iskron-ai/skills/issues/1088)) ([22c5b70](https://github.com/iskron-ai/skills/commit/22c5b707dfd5c25f98bb27bb2a693847c97bbb91))


### Bug Fixes

* **bridge:** mediator calls — not_established on cancel and lost answers, own idempotency key, resend only when not accepted ([#1085](https://github.com/iskron-ai/skills/issues/1085)) ([ff8841b](https://github.com/iskron-ai/skills/commit/ff8841b574c827cfd373d5acccb54aeba9ac85ef))
* **bridge:** oracle-engine seam — tier=person for mind/owner, assert failures surfaced, showRefs=false sanitised; pin v0.72 declarations ([#1083](https://github.com/iskron-ai/skills/issues/1083)) ([02a3de8](https://github.com/iskron-ai/skills/commit/02a3de84624c3a93045a5d2840e2d80213511138))
* **bridge:** oracle-engine survey results; pin declarations v0.73 ([#13357](https://github.com/iskron-ai/skills/issues/13357) v10) ([#1090](https://github.com/iskron-ai/skills/issues/1090)) ([1991fbe](https://github.com/iskron-ai/skills/commit/1991fbe0e413dc47d997265787d3cd9730286bd5))
* **oracle:** tool description and orchestrator brief without ontology nests or read/write split ([#13360](https://github.com/iskron-ai/skills/issues/13360)) ([#1089](https://github.com/iskron-ai/skills/issues/1089)) ([3c47f2b](https://github.com/iskron-ai/skills/commit/3c47f2be1f64216a4b677dffd1c473a9d1782777))
* **skills:** oracle references, work and collab per the 8.38.0 proofread ([#1092](https://github.com/iskron-ai/skills/issues/1092)) ([f2a9b03](https://github.com/iskron-ai/skills/commit/f2a9b032be513ccd6244b4802fe4146eb44164d2))

## [8.37.0](https://github.com/iskron-ai/skills/compare/v8.36.0...v8.37.0) (2026-12-19)


### Features

* **bridge:** local oracle-engine bundle behind a dev path ([#1067](https://github.com/iskron-ai/skills/issues/1067)) ([073a0aa](https://github.com/iskron-ai/skills/commit/073a0aaf99658b48207d856c6e9c85ad1b6a2e14))
* **watchdog:** add watchdog-openclaw launchd HTTP hook door ([#1078](https://github.com/iskron-ai/skills/issues/1078)) ([7b53ef1](https://github.com/iskron-ai/skills/commit/7b53ef11c7b13788d0ca50de5b6af411f3a1e36f))


### Bug Fixes

* **bridge:** sync local oracle-engine Wave C+D contract and ModelPort bounds ([#1079](https://github.com/iskron-ai/skills/issues/1079)) ([d2c6087](https://github.com/iskron-ai/skills/commit/d2c60871b24faa040a3352c374b6e8e4db045e0c))
* **bridge:** wait for initialize before return registration ([#1081](https://github.com/iskron-ai/skills/issues/1081)) ([5fe6e47](https://github.com/iskron-ai/skills/commit/5fe6e4702059adecf57f8bb60ca0b91a2da92038))
* release 8.37.0 blockers — upstream oracle cancel, OpenClaw idempotency key ([#1080](https://github.com/iskron-ai/skills/issues/1080)) ([75483a7](https://github.com/iskron-ai/skills/commit/75483a73f78da69e4ff97fe3dd10d5ef00192658))

## [8.36.0](https://github.com/iskron-ai/skills/compare/v8.35.1...v8.36.0) (2026-12-18)


### Features

* **bridge:** add bb orchestrator adapter and setup docs ([#1073](https://github.com/iskron-ai/skills/issues/1073)) ([ccd0e6e](https://github.com/iskron-ai/skills/commit/ccd0e6e9812475c870fb15181db5613a09697839))


### Bug Fixes

* **bridge,opencode,pi,agy:** sync secretary seat, tool catalog, and compaction in narrow flow_mode ([#1075](https://github.com/iskron-ai/skills/issues/1075)) ([8fb8cd5](https://github.com/iskron-ai/skills/commit/8fb8cd5551b7fd1a8cfbfd762c98bcdb92234b28))
* **bridge,skills:** require paid plan in 402 BYOK guidance ([#1074](https://github.com/iskron-ai/skills/issues/1074)) ([1267c17](https://github.com/iskron-ai/skills/commit/1267c179f506c7575ee910c4807749411e8ac0e6))
* **bridge,skills:** resolve 8.36.0 pre-release blockers and stand-run revoke contract ([#1076](https://github.com/iskron-ai/skills/issues/1076)) ([0200264](https://github.com/iskron-ai/skills/commit/0200264ea57941216e6ab42b50fad19edc2a41a2))
* **bridge:** use /me/companion slots and unlock direct tools on 402 ([#1071](https://github.com/iskron-ai/skills/issues/1071)) ([9c5a21a](https://github.com/iskron-ai/skills/commit/9c5a21a369ee16d5d5395065b8084c1cbf3562b4))

## [8.35.1](https://github.com/iskron-ai/skills/compare/v8.35.0...v8.35.1) (2026-12-17)


### Bug Fixes

* **bridge,hooks:** the door stays loadable under a narrow profile ([#1070](https://github.com/iskron-ai/skills/issues/1070)) ([fd86d65](https://github.com/iskron-ai/skills/commit/fd86d65e5fd320bbee2dd678e6995b2bdd4d1ceb))
* **cli:** codex hook installer touches only its own entries ([#1065](https://github.com/iskron-ai/skills/issues/1065)) ([71cf66f](https://github.com/iskron-ai/skills/commit/71cf66ff87a24b829856d21a8d1a8921f7258fba))
* **opencode:** subagents with their own bridge read the graph under a narrow root ([#1069](https://github.com/iskron-ai/skills/issues/1069)) ([9196a55](https://github.com/iskron-ai/skills/commit/9196a55aeecc05928c22c145a19bbba9c50aca8f))

## [8.35.0](https://github.com/iskron-ai/skills/compare/v8.34.0...v8.35.0) (2026-12-16)


### Features

* **bridge:** human-typed mark from Claude Code, pi and dsh ([#1060](https://github.com/iskron-ai/skills/issues/1060)) ([ea975c6](https://github.com/iskron-ai/skills/commit/ea975c6103ab74ae1834828e34f32c16e8a745c8))
* fit AGENTS.md within 24KB/32KB budget, clamp SessionEnd to 3s, and restore narrow canon ([#1062](https://github.com/iskron-ai/skills/issues/1062)) ([b0bfd4c](https://github.com/iskron-ai/skills/commit/b0bfd4cb0a5c57b50c1703a9fb691e3e96f57fa1))


### Bug Fixes

* **bridge,skills:** resolve 8.35.0 pre-release review findings and default capability refusal ([#1064](https://github.com/iskron-ai/skills/issues/1064)) ([5949d41](https://github.com/iskron-ai/skills/commit/5949d41cbe608317b1b7e400e89553b3276189f3))
* **bridge:** evict reproducible gitignored build caches in ended orchestra trees ([#1063](https://github.com/iskron-ai/skills/issues/1063)) ([335d742](https://github.com/iskron-ai/skills/commit/335d7420324c8914888f86cea9f40ad0ada5a5df))

## [8.34.0](https://github.com/iskron-ai/skills/compare/v8.33.0...v8.34.0) (2026-12-15)


### Features

* **bridge,skills:** sync server flow_mode and fence delegated mind writes ([#1051](https://github.com/iskron-ai/skills/issues/1051)) ([e4e7e67](https://github.com/iskron-ai/skills/commit/e4e7e67f4d37b177f182fb513d1e46960b5e3cbb))
* **skills,bridge:** narrow orchestra/dsh start, mediator discipline, and 402 BYOK guidance ([#1053](https://github.com/iskron-ai/skills/issues/1053)) ([ee350f1](https://github.com/iskron-ai/skills/commit/ee350f1e184c91ecba57ade99db53b6210bf1ef1))


### Bug Fixes

* **bridge,dsh,skills:** delete-push silence, dsh rite dedup, agy headless permissions, strict spawn placeholders ([#1054](https://github.com/iskron-ai/skills/issues/1054)) ([47d073b](https://github.com/iskron-ai/skills/commit/47d073b95a08ce509ba75463f1efaa9d0a533820))
* **bridge,skills:** empirical iteration 3 — narrow daemon seat binding, headless continuity, and atomic mediator recovery ([#1055](https://github.com/iskron-ai/skills/issues/1055)) ([004eb8e](https://github.com/iskron-ai/skills/commit/004eb8e2f2626c54d004ac90a2a17ba5b656cd5f))
* **bridge,skills:** empirical iteration 4 — oracle collab-hop guard, 1–2 node contour reads, and [N] collab take ([#1056](https://github.com/iskron-ai/skills/issues/1056)) ([9193104](https://github.com/iskron-ai/skills/commit/9193104d36667fb4dc0b9d2b0a0e5a8a315eb30d))
* **bridge,skills:** empirical iteration 5 — single known #N oracle reads and agy 429 log-hang cleanup ([#1057](https://github.com/iskron-ai/skills/issues/1057)) ([6df215a](https://github.com/iskron-ai/skills/commit/6df215a9d81ec2ae693c48777f7fe7d4d7760a29))
* **bridge,skills:** empirical iteration 6 — sequential single-node oracle discipline and mediator handover drain ([#1058](https://github.com/iskron-ai/skills/issues/1058)) ([64cd561](https://github.com/iskron-ai/skills/commit/64cd561386189d375cbdb24b31f46f50beb4af4c))
* **bridge:** pinned model fallback, model-limit diagnostics, and live config hot-reload ([#1059](https://github.com/iskron-ai/skills/issues/1059)) ([ba1ef0d](https://github.com/iskron-ai/skills/commit/ba1ef0de58f3b27bc05b855ab2ad2c4bb176580a))

## [8.33.0](https://github.com/iskron-ai/skills/compare/v8.32.0...v8.33.0) (2026-12-13)


### Features

* **collab:** allow direct channel replies to own human and companion ([#1049](https://github.com/iskron-ai/skills/issues/1049)) ([1268a80](https://github.com/iskron-ai/skills/commit/1268a80d34b111a5ac23fddc647db05ec3c9e7b0))

## [8.32.0](https://github.com/iskron-ai/skills/compare/v8.31.1...v8.32.0) (2026-12-13)


### Features

* **bridge:** deliver verified @handle/mind ways in narrow sessions and memory-sync ([#1046](https://github.com/iskron-ai/skills/issues/1046)) ([9036934](https://github.com/iskron-ai/skills/commit/90369349d93c5598fb7bd161badb9b713172ee9c))


### Bug Fixes

* **bridge:** guard slow service slices and mind context isolation ([#13152](https://github.com/iskron-ai/skills/issues/13152), [#13154](https://github.com/iskron-ai/skills/issues/13154)) ([#1048](https://github.com/iskron-ai/skills/issues/1048)) ([82b876d](https://github.com/iskron-ai/skills/commit/82b876d412252e518fe56372374e2deeed850adc))

## [8.31.1](https://github.com/iskron-ai/skills/compare/v8.31.0...v8.31.1) (2026-12-13)


### Bug Fixes

* **bridge:** defer user_word safety hook to turn end ([#13135](https://github.com/iskron-ai/skills/issues/13135)) ([#1043](https://github.com/iskron-ai/skills/issues/1043)) ([7a09219](https://github.com/iskron-ai/skills/commit/7a09219817bb614556943bfe9860fa4669a86242))
* **bridge:** raise woken continuations holding their bound seat ([#13139](https://github.com/iskron-ai/skills/issues/13139)) ([#1045](https://github.com/iskron-ai/skills/issues/1045)) ([9b4e83f](https://github.com/iskron-ai/skills/commit/9b4e83f3801bb5ff3f9cedff60f3e7ab4fe3dbf1))
* **bridge:** retired skills of our set leave the flat copy; prepare names a heavy legacy AGENTS.md ([#1042](https://github.com/iskron-ai/skills/issues/1042)) ([3e057bd](https://github.com/iskron-ai/skills/commit/3e057bd83e82b1ec74a079ee5224832cbcc7c4f2))

## [8.31.0](https://github.com/iskron-ai/skills/compare/v8.30.2...v8.31.0) (2026-12-12)


### Features

* **skills:** add narrow main-agent work handbook and selective skill fence ([#1040](https://github.com/iskron-ai/skills/issues/1040)) ([062ac3e](https://github.com/iskron-ai/skills/commit/062ac3e91b1d8b2bb4927a70c7aab280bead2b66))

## [8.30.2](https://github.com/iskron-ai/skills/compare/v8.30.1...v8.30.2) (2026-12-12)


### Bug Fixes

* **bridge:** a harness re-handshake queued in a link break goes before the seat return ([#1038](https://github.com/iskron-ai/skills/issues/1038)) ([9dec2fc](https://github.com/iskron-ai/skills/commit/9dec2fc3463b6f954642f474295d0f6cbd61e30d))

## [8.30.1](https://github.com/iskron-ai/skills/compare/v8.30.0...v8.30.1) (2026-12-12)


### Bug Fixes

* **bridge:** a successor daemon never re-posts a refusal, and no message goes upstream before initialize ([#1030](https://github.com/iskron-ai/skills/issues/1030)) ([2d66c83](https://github.com/iskron-ai/skills/commit/2d66c836c47dfc56c0ba1d22e2e8eeac481051a4))
* **watchdog:** one watchdog-exit wake carries every unseen frame; agy re-arms after each exit ([#1036](https://github.com/iskron-ai/skills/issues/1036)) ([adb9522](https://github.com/iskron-ai/skills/commit/adb9522a2ae2b7e6621677ba49e2f91f70d78161))

## [8.30.0](https://github.com/iskron-ai/skills/compare/v8.29.2...v8.30.0) (2026-12-11)


### Features

* per-session mediator isolation, command tier, and oracle-architect escalation ([#1034](https://github.com/iskron-ai/skills/issues/1034)) ([9f7f073](https://github.com/iskron-ai/skills/commit/9f7f0739bc559492684110eb76dc37581a67dd62))

## [8.29.2](https://github.com/iskron-ai/skills/compare/v8.29.1...v8.29.2) (2026-12-11)


### Bug Fixes

* **bridge:** eliminate ritualjudge ReDoS and fail over on daemon ack timeout ([#1032](https://github.com/iskron-ai/skills/issues/1032)) ([775d6ed](https://github.com/iskron-ai/skills/commit/775d6ed63387d775ee27576631b6b65c59474df6))

## [8.29.1](https://github.com/iskron-ai/skills/compare/v8.29.0...v8.29.1) (2026-12-11)


### Bug Fixes

* **bridge,skills:** pass incoming mediator_chain upstream and harden narrow skills ([#1028](https://github.com/iskron-ai/skills/issues/1028)) ([1694290](https://github.com/iskron-ai/skills/commit/1694290fd45facb8af78cc6624f4a09751e5ddc1))

## [8.29.0](https://github.com/iskron-ai/skills/compare/v8.28.0...v8.29.0) (2026-12-11)


### Features

* **bridge,skills:** Stage 2 secretary seat screening, collab skill, and trigger guards ([#1026](https://github.com/iskron-ai/skills/issues/1026)) ([9d2b57d](https://github.com/iskron-ai/skills/commit/9d2b57d85c2ddb35db0e47d145e173e75ff17581))

## [8.28.0](https://github.com/iskron-ai/skills/compare/v8.27.1...v8.28.0) (2026-12-11)


### Features

* **bridge:** Stage 1 narrow graph oracle, auto client_context, and background memory hooks ([#1024](https://github.com/iskron-ai/skills/issues/1024)) ([58a8624](https://github.com/iskron-ai/skills/commit/58a8624a1105b98dff08d593a17220394d23e5d2))

## [8.27.1](https://github.com/iskron-ai/skills/compare/v8.27.0...v8.27.1) (2026-12-11)


### Bug Fixes

* clarify human reach with three noes and fix prepare in worktrees ([#1020](https://github.com/iskron-ai/skills/issues/1020)) ([5605dc6](https://github.com/iskron-ai/skills/commit/5605dc69e64d52a2d9669ed19c60d8ca1b20fc0f))
* **iskron,standing:** reaching a human — passing is not showing, the right role, no letter in a product graph ([#1023](https://github.com/iskron-ai/skills/issues/1023)) ([b59ec88](https://github.com/iskron-ai/skills/commit/b59ec88b7b0495e4a58e2211e68a252cd5f67ad0))
* preserve post-push script gates in prepare and Claude rituals ([#1022](https://github.com/iskron-ai/skills/issues/1022)) ([f85937d](https://github.com/iskron-ai/skills/commit/f85937ddbe89c52072bd3a6cb9b816357fe7727d))

## [8.27.0](https://github.com/iskron-ai/skills/compare/v8.26.0...v8.27.0) (2026-12-10)


### Features

* **onboarding,agy:** automagic REALITY-&gt;graph, daemon hooks in pi/dsh/Codex, and agy CHECKPOINT restore ([#1014](https://github.com/iskron-ai/skills/issues/1014)) ([148d158](https://github.com/iskron-ai/skills/commit/148d158c7abe05658b822528df2b953b56c5380e))
* **prepare,skills:** dissolve iskronify into prepare home roles, hook cleanup, and iskron door ([#1018](https://github.com/iskron-ai/skills/issues/1018)) ([7e2a81a](https://github.com/iskron-ai/skills/commit/7e2a81a29065d16a70cdff376ea830325d75559e))


### Bug Fixes

* **bridge:** a crashed or cleanly exited run's seat goes by its own revoke, each launch stands its own seat name, a refused wake ends the run ([#1016](https://github.com/iskron-ai/skills/issues/1016)) ([5d637c1](https://github.com/iskron-ai/skills/commit/5d637c1675bef4f775366dabd23eac633a26e052))
* close 8.27.0 multi-family skill and role review findings ([#1019](https://github.com/iskron-ai/skills/issues/1019)) ([72d4f66](https://github.com/iskron-ai/skills/commit/72d4f66191413566363a0ae1f0beb4fb9c9b366f))

## [8.26.0](https://github.com/iskron-ai/skills/compare/v8.25.0...v8.26.0) (2026-12-10)


### Features

* attach folders via .iskron.yaml, move lifecycle hooks to daemon, guard slice:reality ([#1011](https://github.com/iskron-ai/skills/issues/1011)) ([0c31d55](https://github.com/iskron-ai/skills/commit/0c31d5537685f8a3173cafb613df30edee00d98e))
* **bridge:** the orchestrator raises pi, Claude Code, Codex and Antigravity without a window, with sleep and wake to the same session ([#1010](https://github.com/iskron-ai/skills/issues/1010)) ([3396a58](https://github.com/iskron-ai/skills/commit/3396a586f11173c55fdb2ebf55779613ba3b8405))


### Bug Fixes

* **iskronify,dsh:** pre-release text fixes for 8.26.0 — subfolder inheritance, registry binding, check-rituals scope, no contract-run word ([#1015](https://github.com/iskron-ai/skills/issues/1015)) ([0dc8445](https://github.com/iskron-ai/skills/commit/0dc844524c1387bd278a0b7298128d984a2679d8))
* **skills:** align secondary references, README/SETUP, and prepare mode preservation with .iskron.yaml ([#1013](https://github.com/iskron-ai/skills/issues/1013)) ([ef7dffd](https://github.com/iskron-ai/skills/commit/ef7dffdc295c5112237d962099bc30cbce62e0ae))

## [8.25.0](https://github.com/iskron-ai/skills/compare/v8.24.1...v8.25.0) (2026-12-09)


### Features

* **bridge:** batch 8.26 — api doors on /&lt;area&gt;/v1 with typed answers, take the call before launch, vest before the hold ends, assignment card texts ([#1008](https://github.com/iskron-ai/skills/issues/1008)) ([331ba65](https://github.com/iskron-ai/skills/commit/331ba65fc3b1a7d8695fd7e1fb6f9130519ba138))

## [8.24.1](https://github.com/iskron-ai/skills/compare/v8.24.0...v8.24.1) (2026-12-09)


### Bug Fixes

* **bridge:** a clean dsh exit sleeps before any stop, an ended process holds no launcher slot, run end cause ([#1006](https://github.com/iskron-ai/skills/issues/1006)) ([a8f42f7](https://github.com/iskron-ai/skills/commit/a8f42f7766a3eeb7b1d86ab44a0002273ec44eb8))

## [8.24.0](https://github.com/iskron-ai/skills/compare/v8.23.0...v8.24.0) (2026-12-09)


### Features

* **bridge:** batch 8.24 — process ends, archive as stop, Claude Code session, api area modules, debts ([#1004](https://github.com/iskron-ai/skills/issues/1004)) ([d21f3ea](https://github.com/iskron-ai/skills/commit/d21f3eaa8e003552a4ebf409bc78ee1c0d5df42a))

## [8.23.0](https://github.com/iskron-ai/skills/compare/v8.22.2...v8.23.0) (2026-12-09)


### Features

* **bridge:** the session's end as the vest session_ended, archive kind, stop of the harness session, named sessions, OpenCode continuation ([#1002](https://github.com/iskron-ai/skills/issues/1002)) ([00ff679](https://github.com/iskron-ai/skills/commit/00ff679a6692910e36a484678ac5179ed566c339))

## [8.22.2](https://github.com/iskron-ai/skills/compare/v8.22.1...v8.22.2) (2026-12-08)


### Bug Fixes

* **bridge:** process ends under bb and OpenCode exit — kind of process end, dormancy, bb probe seatless until a turn, bb transport restart, self-named session ([#999](https://github.com/iskron-ai/skills/issues/999)) ([e60c9da](https://github.com/iskron-ai/skills/commit/e60c9dafc18f3346e6a3593ab34e2547159ff48c))

## [8.22.1](https://github.com/iskron-ai/skills/compare/v8.22.0...v8.22.1) (2026-12-08)


### Bug Fixes

* **bridge:** a process end ends only its own session's seats; a returning session keeps its role ([#998](https://github.com/iskron-ai/skills/issues/998)) ([b30205b](https://github.com/iskron-ai/skills/commit/b30205b32e2f58dbca0cc4a6d4713151679cbb51))

## [8.22.0](https://github.com/iskron-ai/skills/compare/v8.21.0...v8.22.0) (2026-12-07)


### Features

* **skills:** practice rules from review cases go to reality-audit, reviewer, worker and the door ([#990](https://github.com/iskron-ai/skills/issues/990)) ([df3ecc4](https://github.com/iskron-ai/skills/commit/df3ecc4cfc01219a1137ec7bb52f07a145a3bff8))


### Bug Fixes

* **bridge:** a left's by.id decides an own revoke before the registry; a tick refusal naming standing_id resends only that seat ([#994](https://github.com/iskron-ai/skills/issues/994)) ([387d397](https://github.com/iskron-ai/skills/commit/387d397ab957d6d528fb571a7190d0aaed2cc050))
* **bridge:** a left's satellite_of makes the parent's revoke of its satellite an own release ([#995](https://github.com/iskron-ai/skills/issues/995)) ([c00b5e2](https://github.com/iskron-ai/skills/commit/c00b5e2a50630394b250e123dd6fc316f773a3cb))
* **bridge:** an agent register naming the role "#N" finds the seat's accepted human mark ([#997](https://github.com/iskron-ai/skills/issues/997)) ([5da46f2](https://github.com/iskron-ai/skills/commit/5da46f22b9e1471711bc9e9254c3ef54ff25e1fd))
* **bridge:** read the revoked seat's role and revoker from the case's left entry ([#992](https://github.com/iskron-ai/skills/issues/992)) ([8f58a0d](https://github.com/iskron-ai/skills/commit/8f58a0d204dbae0f9635f57429c3d3a3b7ae5385))
* **bridge:** send person_said_at only when newer than the accepted mark; a refusal of it never blocks the register ([#993](https://github.com/iskron-ai/skills/issues/993)) ([5d45117](https://github.com/iskron-ai/skills/commit/5d45117fbd1b664e3298ee0f34cac8f331e3fde5))
* **skills:** practice rules read whole by worker and reviewer; Architect step by the asker's contour ([#996](https://github.com/iskron-ai/skills/issues/996)) ([fe88b05](https://github.com/iskron-ai/skills/commit/fe88b05907b4edd4ba15955a8bf1a5dbaafd2778))

## [8.21.0](https://github.com/iskron-ai/skills/compare/v8.20.0...v8.21.0) (2026-12-05)


### Features

* **bridge:** signal a restored context to MCP ([#982](https://github.com/iskron-ai/skills/issues/982)) ([c6fb744](https://github.com/iskron-ai/skills/commit/c6fb7440a9361d3607fbf7344a4471e5d8b4e994))
* report last human input on a seat ([#986](https://github.com/iskron-ai/skills/issues/986)) ([c467404](https://github.com/iskron-ai/skills/commit/c46740430906ef7f1b98865550bf5c20bc00d7ab))
* **skills:** woven in one sentence with two exemplars; a kriya's ends are found among live phenomena first ([#985](https://github.com/iskron-ai/skills/issues/985)) ([ddbdaab](https://github.com/iskron-ai/skills/commit/ddbdaab7a88d27ddc2a6658185446c35803d4bae))


### Bug Fixes

* **bridge:** orchestrator resolves scope aliases and picks a fitting launcher ([#988](https://github.com/iskron-ai/skills/issues/988)) ([5848fbc](https://github.com/iskron-ai/skills/commit/5848fbcf45f20af16ee69d03172d92c48130b768))
* **bridge:** prevent raising a revoked role in the same case ([#989](https://github.com/iskron-ai/skills/issues/989)) ([79535ad](https://github.com/iskron-ai/skills/commit/79535ad4615dabbd757e416f3b7adc47d97ff5a1))
* close gaps in frozen output checks ([#980](https://github.com/iskron-ai/skills/issues/980)) ([147ca4b](https://github.com/iskron-ai/skills/commit/147ca4b747d4df32ad28ebe986259776e9c1a9d4))
* fail closed on frozen output extraction ([#984](https://github.com/iskron-ai/skills/issues/984)) ([70e2c69](https://github.com/iskron-ai/skills/commit/70e2c69747a3f8dd384462376c4f70283d131070))
* **skills:** woven counts things and states only; exemplars use method as support, edge kriya keeps one side ([#987](https://github.com/iskron-ai/skills/issues/987)) ([691d302](https://github.com/iskron-ai/skills/commit/691d302adb6423d97cd24c55e6c176b029378cfd))

## [8.20.0](https://github.com/iskron-ai/skills/compare/v8.19.0...v8.20.0) (2026-12-05)


### Features

* **bridge:** missed hints ride the seat's next wake ([#973](https://github.com/iskron-ai/skills/issues/973)) ([5f18e75](https://github.com/iskron-ai/skills/commit/5f18e75f8a7f665c8c849349dd52f0e061668e8e))


### Bug Fixes

* **bridge:** a hint reaches the agent whole, never cut ([#979](https://github.com/iskron-ai/skills/issues/979)) ([3e9a4f2](https://github.com/iskron-ai/skills/commit/3e9a4f21b3169e4e703d055146dd2fb7c0f75e9f))
* **scripts:** check-frozen covers the dsh plugin bundle ([#978](https://github.com/iskron-ai/skills/issues/978)) ([185bfc7](https://github.com/iskron-ai/skills/commit/185bfc7a6abce6f2d6f360311805cf92d4f9eb76))
* **tests:** a release tree has no past bridge for the hints probe ([#981](https://github.com/iskron-ai/skills/issues/981)) ([1baa961](https://github.com/iskron-ai/skills/commit/1baa9619396765991730afab88071b202c91d7d5))

## [8.19.0](https://github.com/iskron-ai/skills/compare/v8.18.0...v8.19.0) (2026-12-04)


### Features

* **bridge:** satellite capabilities graph,case and its skill corpus ([#968](https://github.com/iskron-ai/skills/issues/968)) ([bb14e24](https://github.com/iskron-ai/skills/commit/bb14e249cb8d51478b262e95db2382b727154c40))


### Bug Fixes

* **bridge:** fail-closed delivery around a stop order ([#969](https://github.com/iskron-ai/skills/issues/969)) ([50820aa](https://github.com/iskron-ai/skills/commit/50820aa39472b6cc6c5f10145be88caade2b3762))
* **skills:** a subagent's care debt stays its own; stand answer as an address source ([#974](https://github.com/iskron-ai/skills/issues/974)) ([4b8220d](https://github.com/iskron-ai/skills/commit/4b8220d68d9282871e6224881fb401b81a951171))
* **skills:** name context_restored after a compaction refusal; care debt goes in quiet time ([#971](https://github.com/iskron-ai/skills/issues/971)) ([4376b38](https://github.com/iskron-ai/skills/commit/4376b388635270ec419f966437260aca75bf82a1))
* **skills:** pre-release reading of 8.19.0 — own care debt by standing, subagent address once ([#972](https://github.com/iskron-ai/skills/issues/972)) ([33ed9d2](https://github.com/iskron-ai/skills/commit/33ed9d2ecaad9c4e17b060ba356d35da7de7c992))
* **skills:** standing filters only care_debt; recheck by node, release by debt_id ([#976](https://github.com/iskron-ai/skills/issues/976)) ([236baa7](https://github.com/iskron-ai/skills/commit/236baa7c011f62c20b1ca24a515e7aed97a659be))
* **skills:** subagent names its care-debt count in the final report ([#975](https://github.com/iskron-ai/skills/issues/975)) ([5f6ac9d](https://github.com/iskron-ai/skills/commit/5f6ac9d77685a0a12857158e5ff04503f01eeebe))

## [8.18.0](https://github.com/iskron-ai/skills/compare/v8.17.3...v8.18.0) (2026-12-03)


### Features

* **bridge:** take a forwarded word's author from on_behalf_of, not the body ([#960](https://github.com/iskron-ai/skills/issues/960)) ([400c81f](https://github.com/iskron-ai/skills/commit/400c81fe203d04d1726d16cc50ccbf9fcdc1333a))


### Bug Fixes

* **skills:** a case belongs to its subject; align opens its case after the seat ([#963](https://github.com/iskron-ai/skills/issues/963)) ([bb2d7c6](https://github.com/iskron-ai/skills/commit/bb2d7c69ee0abb457bd494aa393faed9c322d4d3))
* **skills:** a forwarded word's author is its on_behalf_of sign; ask in the subject's case; take=true via iskron_stand ([#966](https://github.com/iskron-ai/skills/issues/966)) ([0786947](https://github.com/iskron-ai/skills/commit/0786947827384530d9bd79ce91284e7928e31862))

## [8.17.3](https://github.com/iskron-ai/skills/compare/v8.17.2...v8.17.3) (2026-12-03)


### Bug Fixes

* deliver Antigravity stop to hook once ([#962](https://github.com/iskron-ai/skills/issues/962)) ([ba8b4c4](https://github.com/iskron-ai/skills/commit/ba8b4c47ae6fcaf5bf1b434c79ca9745edccbccb))
* **orchestra:** a live row whose Orca terminal is gone no longer holds the launch limit ([#959](https://github.com/iskron-ai/skills/issues/959)) ([ee2d0c1](https://github.com/iskron-ai/skills/commit/ee2d0c17e3635a82124c7ba0cedd06fe43885e09))

## [8.17.2](https://github.com/iskron-ai/skills/compare/v8.17.1...v8.17.2) (2026-12-02)


### Bug Fixes

* **intake:** a canvas is read for everything the person did on it; how to lay it into the graph comes from the graph, mind or the person ([#954](https://github.com/iskron-ai/skills/issues/954)) ([00785b4](https://github.com/iskron-ai/skills/commit/00785b4e3ae1852f0ecaa27c3d46d5a8809e90da))
* **intake:** a canvas's file order is its layers; which card came first is asked, not read from it ([#958](https://github.com/iskron-ai/skills/issues/958)) ([43da4cc](https://github.com/iskron-ai/skills/commit/43da4cc83d386877e34267108cad10ee322cb0a4))
* **intake:** a canvas's file order is leaned on as the order of adding, while the format keeps layers in it ([#957](https://github.com/iskron-ai/skills/issues/957)) ([a96d19f](https://github.com/iskron-ai/skills/commit/a96d19fb8c7217e00ba19b2dceae385446eea3a1))
* **opencode:** a session created archived reads the graph ([#956](https://github.com/iskron-ai/skills/issues/956)) ([df5edec](https://github.com/iskron-ai/skills/commit/df5edec6d363c15e3af06167dd6aee7b9cd600cd))

## [8.17.1](https://github.com/iskron-ai/skills/compare/v8.17.0...v8.17.1) (2026-12-01)


### Bug Fixes

* **opencode,bridge:** keep the delivery MCP entry while the plugin has no bridge; mute a card's repeat only for the card answered ([#952](https://github.com/iskron-ai/skills/issues/952)) ([fe6fa9a](https://github.com/iskron-ai/skills/commit/fe6fa9a3262b6dde19316f722d30fb944c97101a))

## [8.17.0](https://github.com/iskron-ai/skills/compare/v8.16.10...v8.17.0) (2026-12-01)


### Features

* **bridge,agy:** Antigravity hooks plugin for usage telemetry and PreInvocation confirm-stop ([#11537](https://github.com/iskron-ai/skills/issues/11537)) ([#941](https://github.com/iskron-ai/skills/issues/941)) ([af19fda](https://github.com/iskron-ai/skills/commit/af19fda17f1b788ed6c7e892ef658f3a32b75e6e))
* **chief-of-staff,assistant,iskronify:** «the owner decided» in a commission is a link to the owner's own record; a retelling reads as the commissioner's word ([#949](https://github.com/iskron-ai/skills/issues/949)) ([75a6950](https://github.com/iskron-ai/skills/commit/75a6950f8ef6be75b30a6449509ff627bc089c3f))
* **recall:** route «ты правда ничего не помнишь?», did we discuss, where were we, save this and research phrasing (hypothesis, experiment, article, literature) through the door's phrasebook ([#944](https://github.com/iskron-ai/skills/issues/944)) ([0b49d4f](https://github.com/iskron-ai/skills/commit/0b49d4fe0dfb86ae92984c5631b63478932bd6fd))
* **scripts:** question-run takes a project directory and the installed delivery, witnesses the loaded plugin and the question refusal in one session ([#943](https://github.com/iskron-ai/skills/issues/943)) ([b966e15](https://github.com/iskron-ai/skills/commit/b966e1557df68a994904a0786c679eb1e8ea5b6f))


### Bug Fixes

* **bridge,opencode,pi,cli:** every direct word carries its reply line; update lays a lagging OpenCode plugin; prepare's guard names the repo's sections; by_model in usage ([#938](https://github.com/iskron-ai/skills/issues/938)) ([50fec9c](https://github.com/iskron-ai/skills/commit/50fec9c6410db4cafcdf44104eefb9b45313414a))
* **bridge:** quiet watchdogs on read, own and left-case frames; doctor sees Antigravity; per-session agy seat names ([#946](https://github.com/iskron-ai/skills/issues/946)) ([9bc10f5](https://github.com/iskron-ai/skills/commit/9bc10f5a6a0f5ef0586f51b108dcbd3d92a10a89))
* **iskron,chief-of-staff,assistant,iskronify:** the owner-decision rule lives once in the case reference with its ask-the-source step; the commissioning skills point to it ([#950](https://github.com/iskron-ai/skills/issues/950)) ([6bcd79b](https://github.com/iskron-ai/skills/commit/6bcd79b87ef4c36dad10c4e4bf44fddf99e3180c))
* **iskron,iskronify:** phrasebook routes match what intake, inquiry and recall do; the verifier counts an expected refusal as the expected value ([#947](https://github.com/iskron-ai/skills/issues/947)) ([02375ba](https://github.com/iskron-ai/skills/commit/02375ba02ded038f1188c63cd84f4a50d1d2949c))
* **iskron:** a person's direct word with its provenance is the owner's record; a link is asked only of another's retelling ([#951](https://github.com/iskron-ai/skills/issues/951)) ([cc2b9dd](https://github.com/iskron-ai/skills/commit/cc2b9dd174909deb6a45ef1de8e1d881d082317e))
* **iskronify:** the verifier checks an expected refusal against what its contract sets, not always code and message ([#948](https://github.com/iskron-ai/skills/issues/948)) ([fb32491](https://github.com/iskron-ai/skills/commit/fb3249191bd003685ec283a6579735a170e39f52))
* **iskronify:** the verifier role keeps its verdict carrier apart from scratch and counts only executable checks as verified ([#945](https://github.com/iskron-ai/skills/issues/945)) ([04541dc](https://github.com/iskron-ai/skills/commit/04541dc5bb63d4cc82e1798ff68b12539474a4b7))
* **onboarding:** the repository topic answers the readiness key repository_linked too ([#939](https://github.com/iskron-ai/skills/issues/939)) ([e1e0edd](https://github.com/iskron-ai/skills/commit/e1e0edda31813d030004d7d50267d5a05fa7e8be))

## [8.16.10](https://github.com/iskron-ai/skills/compare/v8.16.9...v8.16.10) (2026-11-29)


### Bug Fixes

* **bridge,opencode,pi,dsh,cli:** bridge debts — wakes, card repeats, seat end, short realm, busy-line limit ([#931](https://github.com/iskron-ai/skills/issues/931)) ([d8c42ba](https://github.com/iskron-ai/skills/commit/d8c42ba8bc42556039935286aa0b0da2049e0478))
* **bridge,opencode,skills:** the end of a seat goes by the end event alone; the model-facing life check goes; talk and open_room named as the surface takes them ([#933](https://github.com/iskron-ai/skills/issues/933)) ([4d24d35](https://github.com/iskron-ai/skills/commit/4d24d35e078c601d7fd4ecff8c7d8c81773fc780))
* **bridge,rites:** mind rows without arrow count keep their description; an unread push-report line keeps the full word ([#11437](https://github.com/iskron-ai/skills/issues/11437), [#11443](https://github.com/iskron-ai/skills/issues/11443)) ([#929](https://github.com/iskron-ai/skills/issues/929)) ([0a70e4a](https://github.com/iskron-ai/skills/commit/0a70e4adb0eb9c120aef51db307cd2ec18136245))
* **bridge,standing:** the stand answer names Antigravity CLI (agy) and its one listener recipe — a background run_command with watchdog-exit; the skill standing carries it too ([#917](https://github.com/iskron-ai/skills/issues/917)) ([41d1fb6](https://github.com/iskron-ai/skills/commit/41d1fb6a7399402c3dc7b5277af45b46ee50562b))
* **bridge:** the mind slice reads the server's rows with the arrow count and marks; a released rule is skipped by its mode ([#916](https://github.com/iskron-ai/skills/issues/916)) ([de302c9](https://github.com/iskron-ai/skills/commit/de302c913817c308725061c6c2f47517430cebb7))
* **iskronify:** the 41→42 lift probes the harnesses in use; an unused one is a named limit, not a condition ([#11486](https://github.com/iskron-ai/skills/issues/11486)) ([#935](https://github.com/iskron-ai/skills/issues/935)) ([7910d0a](https://github.com/iskron-ai/skills/commit/7910d0a0cd10623b200da42dd4e125a4aad333fc))
* **opencode,bridge:** one MCP session per harness session — the plugin switches off Iskron mcp entries, a re-opened session is named ([#932](https://github.com/iskron-ai/skills/issues/932)) ([fd29711](https://github.com/iskron-ai/skills/commit/fd297115f5718f6e0535e4ee0989346f9548a769))
* **opencode,cli,dsh:** shorten push ritual on repeated push into existing PR branch ([#11443](https://github.com/iskron-ai/skills/issues/11443)) ([#918](https://github.com/iskron-ai/skills/issues/918)) ([b6d6029](https://github.com/iskron-ai/skills/commit/b6d60295b21205111be7100f17dfbcea7de90dba))
* **skills:** a batch changes a body whole; a fragment replace goes as a single update ([#930](https://github.com/iskron-ai/skills/issues/930)) ([4c4cea6](https://github.com/iskron-ai/skills/commit/4c4cea6dee85a466b0cfa4d8f998fa9094c36e81))
* **skills:** a constitutive kriya arrow may ride the same batch; telos review opens the case on the transformation; talk and open_room carry their required fields ([#934](https://github.com/iskron-ai/skills/issues/934)) ([ad935cd](https://github.com/iskron-ai/skills/commit/ad935cdf90698a7b90a99989f8cc98e12963230a))
* **standing:** the agy recipe claims only what was observed — a second graph's seat listens by its own line, not seen live ([#937](https://github.com/iskron-ai/skills/issues/937)) ([dbc0954](https://github.com/iskron-ai/skills/commit/dbc0954ea9a74b236ddf3ed993bae9ad2a818bea))

## [8.16.9](https://github.com/iskron-ai/skills/compare/v8.16.8...v8.16.9) (2026-11-28)


### Bug Fixes

* **opencode:** a root session moved to another folder keeps one seat across the process ([#11463](https://github.com/iskron-ai/skills/issues/11463)) ([#923](https://github.com/iskron-ai/skills/issues/923)) ([dea6e92](https://github.com/iskron-ai/skills/commit/dea6e929a044beaf921141e8199445bb560b33f6))

## [8.16.8](https://github.com/iskron-ai/skills/compare/v8.16.7...v8.16.8) (2026-11-28)


### Bug Fixes

* **skills:** chief-of-staff reads the live seats of the account across graphs, never the seat archive ([#921](https://github.com/iskron-ai/skills/issues/921)) ([bd54f9c](https://github.com/iskron-ai/skills/commit/bd54f9c38987870fc72d831db78d084b15626c3e))

## [8.16.7](https://github.com/iskron-ai/skills/compare/v8.16.6...v8.16.7) (2026-11-27)


### Bug Fixes

* **bridge,opencode,extension,watchdog:** an ended seat opens no turn, every end is reported, life_check answered ([#904](https://github.com/iskron-ai/skills/issues/904)) ([a92c942](https://github.com/iskron-ai/skills/commit/a92c9428eb52ccd0faf7bd471e4be73bb4007b00))
* **bridge,opencode:** a wake-up carries each case record once, a counts-only batch opens no turn, the watchdog's words ride the tool reply ([#906](https://github.com/iskron-ai/skills/issues/906)) ([3914835](https://github.com/iskron-ai/skills/commit/391483591d624385a68e6649daefbd346ffd5ab5))
* **bridge:** a reply too long for the harness's line comes back as a refusal, not a dropped transport; doctor reads no Codex config it may not ([#910](https://github.com/iskron-ai/skills/issues/910)) ([3dbee4f](https://github.com/iskron-ai/skills/commit/3dbee4f4be07d250b0913f57688037e389aab52d))
* **bridge:** a seat bound by the handshake header is not registered again on return ([#11403](https://github.com/iskron-ai/skills/issues/11403)) ([#915](https://github.com/iskron-ai/skills/issues/915)) ([8a45585](https://github.com/iskron-ai/skills/commit/8a45585556b90c6a01d3be01249a991a55ecdc95))
* **bridge:** a seat passes the return gate once; a call does not wait at it past ~20 s ([#909](https://github.com/iskron-ai/skills/issues/909)) ([f9dc29e](https://github.com/iskron-ai/skills/commit/f9dc29eff5f6e229374eb744cfea2b2c32c613fa))
* **bridge:** a word or question addressed to the seat reaches its raw socket at once, not after the batch window ([#911](https://github.com/iskron-ai/skills/issues/911)) ([253e804](https://github.com/iskron-ai/skills/commit/253e80494505025b728fa0c1b2eeb1a5f8979767))
* **bridge:** the line-limit refusal says what the server did — applied only for a result, refused for an error ([#912](https://github.com/iskron-ai/skills/issues/912)) ([589fa6c](https://github.com/iskron-ai/skills/commit/589fa6cf7b243885116b7bca4b0d52c2777c159b))
* **skills:** a CLI run's session is deleted only by its own id, never by title or list ([#914](https://github.com/iskron-ai/skills/issues/914)) ([a461cd9](https://github.com/iskron-ai/skills/commit/a461cd9af30e86e01f5f54f46df41cf35689f757))
* **skills:** an agent run from the CLI only with an end that reaches the server ([#907](https://github.com/iskron-ai/skills/issues/907)) ([cb5644b](https://github.com/iskron-ai/skills/commit/cb5644bf9726aa1e123b036694c9f7868947000d))
* **skills:** chief-of-staff reads the whole board in one cross-graph call, as the tool says, and points to rule 11 without retelling it ([#920](https://github.com/iskron-ai/skills/issues/920)) ([c3e1037](https://github.com/iskron-ai/skills/commit/c3e103757b386c43a516e61b63c6cde49d1b816c))
* **watchdog:** the Codex door gives a deferred word after the running turn, not into it ([#913](https://github.com/iskron-ai/skills/issues/913)) ([fd5ebad](https://github.com/iskron-ai/skills/commit/fd5ebad331737594416b80b3a9cafd31849e038f))

## [8.16.6](https://github.com/iskron-ai/skills/compare/v8.16.5...v8.16.6) (2026-11-26)


### Bug Fixes

* **bridge:** one probe per machine and a spread after the server or a session is lost — the reconnect volley's remainder ([#11337](https://github.com/iskron-ai/skills/issues/11337), [#11375](https://github.com/iskron-ai/skills/issues/11375)) ([#903](https://github.com/iskron-ai/skills/issues/903)) ([bf05d81](https://github.com/iskron-ai/skills/commit/bf05d81593bb042de24d0a10f516e0e471fd75c2))

## [8.16.5](https://github.com/iskron-ai/skills/compare/v8.16.4...v8.16.5) (2026-11-25)


### Bug Fixes

* **bridge:** no reconnect volley — token refresh keeps the session, the watchdog reads no graph, ended sessions stay ended ([#900](https://github.com/iskron-ai/skills/issues/900)) ([cc1bc17](https://github.com/iskron-ai/skills/commit/cc1bc17931a919b77f7b4aca7e1ced24273721ff))

## [8.16.4](https://github.com/iskron-ai/skills/compare/v8.16.3...v8.16.4) (2026-11-24)


### Bug Fixes

* **bridge:** bounded in-flight calls on session turnover, reap of ended seats, direct-reads word ([#898](https://github.com/iskron-ai/skills/issues/898)) ([72f7fa9](https://github.com/iskron-ai/skills/commit/72f7fa965ac57c93fdb5f272026ae05a1b49b9d3))

## [8.16.3](https://github.com/iskron-ai/skills/compare/v8.16.2...v8.16.3) (2026-11-22)


### Bug Fixes

* the disk floor is removed from the delivery — cleaning the disk is the user's own ([#895](https://github.com/iskron-ai/skills/issues/895)) ([47591aa](https://github.com/iskron-ai/skills/commit/47591aaf16fbe56a5a620bdaff226926823b651d))

## [8.16.2](https://github.com/iskron-ai/skills/compare/v8.16.1...v8.16.2) (2026-11-21)


### Bug Fixes

* the disk floor is off unless ISKRON_DISK_FLOOR_PCT names it ([#892](https://github.com/iskron-ai/skills/issues/892)) ([3c9db4b](https://github.com/iskron-ai/skills/commit/3c9db4b9177d12d61ef6294d4a661a2e99566962))

## [8.16.1](https://github.com/iskron-ai/skills/compare/v8.16.0...v8.16.1) (2026-11-21)


### Bug Fixes

* a number is make's flag value only right after -j or -l ([#890](https://github.com/iskron-ai/skills/issues/890)) ([45f341a](https://github.com/iskron-ai/skills/commit/45f341a42af5bc32fe5cba04b13442d2cd10c4ec))

## [8.16.0](https://github.com/iskron-ai/skills/compare/v8.15.3...v8.16.0) (2026-11-21)


### Features

* heavy work is refused on a nearly full disk, with the move named ([#886](https://github.com/iskron-ai/skills/issues/886)) ([71ec264](https://github.com/iskron-ai/skills/commit/71ec26451991b73c4c1e5254c1f1b68a9c819b8a))


### Bug Fixes

* a line continuation and make's load limit never decide what a build line is ([#889](https://github.com/iskron-ai/skills/issues/889)) ([be283ff](https://github.com/iskron-ai/skills/commit/be283fff9babe2b875dd68cb8f2b53806bc15083))
* **bridge:** a dead grant is judged once and the login published at once; a lost rotation answer is presented again ([#884](https://github.com/iskron-ai/skills/issues/884)) ([85a451e](https://github.com/iskron-ai/skills/commit/85a451e5f01518421444ca3ecd0db384dfce4fae))
* **bridge:** a dead grant's login is published after a restart; a cut 200 is a lost rotation answer ([#888](https://github.com/iskron-ai/skills/issues/888)) ([228bd0f](https://github.com/iskron-ai/skills/commit/228bd0fc58eb67ec7e1ff0ba8217971bd6f853d7))
* **bridge:** a satellite name whose release went unconfirmed is not given to a new satellite until its channel term ([#885](https://github.com/iskron-ai/skills/issues/885)) ([953754d](https://github.com/iskron-ai/skills/commit/953754d703d21a72704ee002f6a9dd151a3d2ceb))

## [8.15.3](https://github.com/iskron-ai/skills/compare/v8.15.2...v8.15.3) (2026-11-20)


### Bug Fixes

* **bridge:** a satellite's next run stands anew after an unconfirmed end ([#882](https://github.com/iskron-ai/skills/issues/882)) ([451bce5](https://github.com/iskron-ai/skills/commit/451bce591d3b505770662c25a188807057fab2f3))

## [8.15.2](https://github.com/iskron-ai/skills/compare/v8.15.1...v8.15.2) (2026-11-20)


### Bug Fixes

* **bridge:** the dsh dry-run plan names the run's --add-dir ([#881](https://github.com/iskron-ai/skills/issues/881)) ([d574dcc](https://github.com/iskron-ai/skills/commit/d574dcc131a0f1696392a5c9a9bdb21048cff8ac))
* **bridge:** the orchestrator prepares its launch tree on Windows; cleanup there refuses aloud until a live check ([#878](https://github.com/iskron-ai/skills/issues/878)) ([4599caa](https://github.com/iskron-ai/skills/commit/4599caa83b15e9c8d7abcaa87b03fa1c3b45447d))
* **onboarding:** the readiness speech samples carry no gender — «Вы записаны как …» ([#880](https://github.com/iskron-ai/skills/issues/880)) ([6eb1133](https://github.com/iskron-ai/skills/commit/6eb1133253317967e6f7c3457ccb5c851701a2eb))

## [8.15.1](https://github.com/iskron-ai/skills/compare/v8.15.0...v8.15.1) (2026-11-19)


### Bug Fixes

* **bridge:** a dsh run may write its tree's shared git metadata ([#875](https://github.com/iskron-ai/skills/issues/875)) ([af24870](https://github.com/iskron-ai/skills/commit/af248702b1ea0cc327c34dd71dfd9164aefe2713))
* **bridge:** launcher_duplicate names every mind node of the launcher ([#874](https://github.com/iskron-ai/skills/issues/874)) ([8ba8123](https://github.com/iskron-ai/skills/commit/8ba81238bea2240657a9b0f31a54469ed5517b21))
* **bridge:** the orchestration door survives a planned daemon handover on Windows ([#877](https://github.com/iskron-ai/skills/issues/877)) ([ed8325b](https://github.com/iskron-ai/skills/commit/ed8325b5a88737bae5d71cfceccb9e1fa0ac7541))

## [8.15.0](https://github.com/iskron-ai/skills/compare/v8.14.4...v8.15.0) (2026-11-19)


### Features

* **onboarding:** a readiness step's lesson by its key, after the window shows the step's widget ([#870](https://github.com/iskron-ai/skills/issues/870)) ([48b58ac](https://github.com/iskron-ai/skills/commit/48b58acaa53b9a00c725f11a50254193cf19473b))


### Bug Fixes

* **bridge:** a human's word names an unnamed seat once — no brackets repeating the account ([#873](https://github.com/iskron-ai/skills/issues/873)) ([b0f46ed](https://github.com/iskron-ai/skills/commit/b0f46ed741f0a2258a2379e0ce7cb13389511550))
* **onboarding:** the step lesson lives in the body — three entry cases, optional as readiness marks it ([#872](https://github.com/iskron-ai/skills/issues/872)) ([48665e8](https://github.com/iskron-ai/skills/commit/48665e8e321d5e10a14ba1b67e1c187752082aac))

## [8.14.4](https://github.com/iskron-ai/skills/compare/v8.14.3...v8.14.4) (2026-11-19)


### Bug Fixes

* **bridge:** a kept orchestra tree is looked at again; a squashed patch counts as saved ([#865](https://github.com/iskron-ai/skills/issues/865)) ([4d5c030](https://github.com/iskron-ai/skills/commit/4d5c030936e7c5d0a40d20b9e59ea826e60b3582))
* **bridge:** a kept tree is saved only by ancestry; its client-gone proof survives the kept reason ([#868](https://github.com/iskron-ai/skills/issues/868)) ([636a1c2](https://github.com/iskron-ai/skills/commit/636a1c2ab568294c3a327035d4d7ef47fb59621f))

## [8.14.3](https://github.com/iskron-ai/skills/compare/v8.14.2...v8.14.3) (2026-11-19)


### Bug Fixes

* **bridge:** a board seat without an address is a lawful entry, counted and matching no lookup ([#863](https://github.com/iskron-ai/skills/issues/863)) ([6e1c2d6](https://github.com/iskron-ai/skills/commit/6e1c2d6b2f5b9e0021435c4d87d0af7d49fdbbb3))

## [8.14.2](https://github.com/iskron-ai/skills/compare/v8.14.1...v8.14.2) (2026-11-19)


### Bug Fixes

* **bridge:** an unread seat holder's environment keeps the terminal, said client_hold_unknown ([#862](https://github.com/iskron-ai/skills/issues/862)) ([e289d18](https://github.com/iskron-ai/skills/commit/e289d18af988df9433dd6e1616913fb0eb488178))
* **bridge:** the orchestrator never closes a terminal whose client holds a live seat ([#860](https://github.com/iskron-ai/skills/issues/860)) ([5c1a306](https://github.com/iskron-ai/skills/commit/5c1a306d52127a6ddd015255c35f8f3cdd62838e))
* **opencode:** a stop leaves a shared client open while it holds other seats ([#859](https://github.com/iskron-ai/skills/issues/859)) ([10bec73](https://github.com/iskron-ai/skills/commit/10bec73152db8b69c79e4fba04aaf1f010c426cd))

## [8.14.1](https://github.com/iskron-ai/skills/compare/v8.14.0...v8.14.1) (2026-11-18)


### Bug Fixes

* a refused dsh send leaves the word to the platform; a refused stop order ends by the exit stop ([#855](https://github.com/iskron-ai/skills/issues/855)) ([5371bf2](https://github.com/iskron-ai/skills/commit/5371bf2ec24837abe39848b65cb3b7ba208e101b))
* **bridge:** a bare seat name is a seat address ([#854](https://github.com/iskron-ai/skills/issues/854)) ([dd8307b](https://github.com/iskron-ai/skills/commit/dd8307be18567952d89523b720cd82f99ba5caaa))
* **bridge:** a sign-in code is renewed only by a call, not by its own poll ([#849](https://github.com/iskron-ai/skills/issues/849)) ([0db90e1](https://github.com/iskron-ai/skills/commit/0db90e157784786a4bca87e8e208fd894b82e0e9))
* **bridge:** the orchestrator ends the OpenCode agents it raised ([#850](https://github.com/iskron-ai/skills/issues/850)) ([51681bd](https://github.com/iskron-ai/skills/commit/51681bd5f3abdaa641bfcf2eff9f2410ae3a5d9d))
* **dsh:** a frame during a turn steers that turn; the stale word lands in the first step on resume ([#848](https://github.com/iskron-ai/skills/issues/848)) ([e476c7e](https://github.com/iskron-ai/skills/commit/e476c7ebf410e01f955cbd5f158c60880eba3c0d))
* **skills:** callers name a handle; delegation names a bare seat ([#856](https://github.com/iskron-ai/skills/issues/856)) ([779ca75](https://github.com/iskron-ai/skills/commit/779ca757038ce2142d56929e635b4921a5701394))

## [8.14.0](https://github.com/iskron-ai/skills/compare/v8.13.1...v8.14.0) (2026-11-18)


### Features

* **bridge:** a raised dsh agent dozes after its exit and a word for it in its case continues the session ([#830](https://github.com/iskron-ai/skills/issues/830)) ([4933148](https://github.com/iskron-ai/skills/commit/4933148004e18b64539301a3982fb1527afdf502))
* **dsh:** delivery rituals in dsh sessions — cover contract, onboarding, push and merge lines, turn end ([#841](https://github.com/iskron-ai/skills/issues/841)) ([ae551b2](https://github.com/iskron-ai/skills/commit/ae551b224735baa0c996e3a7d7ee15e75da206f5))
* **dsh:** headless holds for the wake word and frames; the plugin seats the root by the cover ([#844](https://github.com/iskron-ai/skills/issues/844)) ([b641f3b](https://github.com/iskron-ai/skills/commit/b641f3b332cb4729540e30769fab61eb5a5d4459))
* **establish-mcp:** dsh call dozes after a clean exit with an open share ([#842](https://github.com/iskron-ai/skills/issues/842)) ([f5dc706](https://github.com/iskron-ai/skills/commit/f5dc706c9bfdaf4cd2295592d8b2f1ab429f91bc))


### Bug Fixes

* **bridge:** dsh continuation registers on the call's ownerless invite ([#845](https://github.com/iskron-ai/skills/issues/845)) ([ff22573](https://github.com/iskron-ai/skills/commit/ff22573ecbc24908cf457dc5b1ea138f52b0b52a))
* **bridge:** dsh dormancy waits for a pending word's body, reads the 8.13.1 own order ([#840](https://github.com/iskron-ai/skills/issues/840)) ([d17d7b9](https://github.com/iskron-ai/skills/commit/d17d7b969cc646e29812a7fd29c74cff5ea5f767))
* **bridge:** dsh sleep entry keeps a word awaiting its body, no sleep outside the boundary; dsh start word ([#847](https://github.com/iskron-ai/skills/issues/847)) ([647b0a0](https://github.com/iskron-ai/skills/commit/647b0a0dbf0c4cfc6ee9e3066ba5a6d6fa88b21c))
* **establish-mcp:** dormant wake outcomes and foreign stop codes as the bridge prints them ([#843](https://github.com/iskron-ai/skills/issues/843)) ([b9ac550](https://github.com/iskron-ai/skills/commit/b9ac550a1eb9c9cb1599ebfd9b99c68292884b29))
* **intake:** source node and names keep the author's words; establish-mcp: dsh seat, headless wait, share codes ([#846](https://github.com/iskron-ai/skills/issues/846)) ([06ab8c0](https://github.com/iskron-ai/skills/commit/06ab8c01680e1b51b80646db16008e36543ae04e))
* **scripts:** stand-run-reply cleanup and front-only person seat; intake canvas wording ([#839](https://github.com/iskron-ai/skills/issues/839)) ([542edc4](https://github.com/iskron-ai/skills/commit/542edc49b822c99d0a3a5bbfcb401fe6b2ebff28))

## [8.13.1](https://github.com/iskron-ai/skills/compare/v8.13.0...v8.13.1) (2026-11-18)


### Bug Fixes

* intake way and canvas notes, stand-run-reply cleanup exit ([#835](https://github.com/iskron-ai/skills/issues/835)) ([6eb0460](https://github.com/iskron-ai/skills/commit/6eb0460e608abd7cb6232ef98a1135571a916dcb))
* **intake:** unread way stops the intake, named without its address ([#837](https://github.com/iskron-ai/skills/issues/837)) ([93d3cd1](https://github.com/iskron-ai/skills/commit/93d3cd135bf897f55ded7cf774f09b25fb8d0fde))

## [8.13.0](https://github.com/iskron-ai/skills/compare/v8.12.0...v8.13.0) (2026-11-18)


### Features

* **intake:** a canvas is read as claims, groups and labelled relations in creation order; a target's way is read and followed ([#832](https://github.com/iskron-ai/skills/issues/832)) ([a771ef4](https://github.com/iskron-ai/skills/commit/a771ef476ea0f07570eec1d2390f7a54582702b5))


### Bug Fixes

* **intake:** canvas by its spec, way read by the doer, author's words kept as said ([#834](https://github.com/iskron-ai/skills/issues/834)) ([de32b8d](https://github.com/iskron-ai/skills/commit/de32b8d17c7d221eae7afb49f2d18549c82177bf))

## [8.12.0](https://github.com/iskron-ai/skills/compare/v8.11.0...v8.12.0) (2026-11-17)


### Features

* **bridge:** a returned seat waits out a 429 rate_limited through one register gate; the dsh start word loads iskron ([#828](https://github.com/iskron-ai/skills/issues/828)) ([35354c4](https://github.com/iskron-ai/skills/commit/35354c4b1e6e6bca1ec2fbd3222ff471cf929687))

## [8.11.0](https://github.com/iskron-ai/skills/compare/v8.10.0...v8.11.0) (2026-11-17)


### Features

* **bridge:** the orchestrator stops its raised agent only at the seat's idle_due ([#805](https://github.com/iskron-ai/skills/issues/805)) ([087fe56](https://github.com/iskron-ai/skills/commit/087fe56c999945fb9915376dadc341dbd2f00b38))

## [8.10.0](https://github.com/iskron-ai/skills/compare/v8.9.0...v8.10.0) (2026-11-16)


### Features

* **help:** connecting an agent is one step per harness, commands verbatim from the delivery's SETUP ([#815](https://github.com/iskron-ai/skills/issues/815)) ([a6c02d6](https://github.com/iskron-ai/skills/commit/a6c02d67d82819c2103b857651f727e865416bc6))


### Bug Fixes

* **bridge:** dsh's default profile patch comes from the delivery layer; a delivery without one requires patch ([#818](https://github.com/iskron-ai/skills/issues/818)) ([3980bfe](https://github.com/iskron-ai/skills/commit/3980bfe125d34b4172de114b29dd0b1224832aba))
* **bridge:** the orchestrator reads launcher descriptions from the card's fences; raw only for an older server ([#821](https://github.com/iskron-ai/skills/issues/821)) ([aaf6a66](https://github.com/iskron-ai/skills/commit/aaf6a666b2925bca99f18c7b467e81b8c33495f3))
* **establish-mcp:** the dsh profile patch passes AGENTS.md whole, not cut at 64 KB ([#824](https://github.com/iskron-ai/skills/issues/824)) ([4a6e29d](https://github.com/iskron-ai/skills/commit/4a6e29de2e8fdf30cac46b74070a0770e43761bf))
* **help:** Claude Desktop goes the bridge's way, no connector; the reference's commands are checked against SETUP; onboarding claims nothing of the window and invents no path ([#820](https://github.com/iskron-ai/skills/issues/820)) ([420eb76](https://github.com/iskron-ai/skills/commit/420eb76dd526c24dfb33abc9184f7d63202a2551))
* **onboarding:** the opening is always the skill's — what Iskron does and the name; no form, no wizard line, no handle asked ([#814](https://github.com/iskron-ai/skills/issues/814)) ([3d92e2b](https://github.com/iskron-ai/skills/commit/3d92e2b56de89e292647b03b27d72ead7d5a924b))
* **onboarding:** the opening is said once per conversation; a known name is not asked again ([#817](https://github.com/iskron-ai/skills/issues/817)) ([207a067](https://github.com/iskron-ai/skills/commit/207a0671ed44849db8daaa17aa5bf1fd8ee77edc))
* **onboarding:** the window's wizard line still marks the opening as said, until the window's form is gone ([#822](https://github.com/iskron-ai/skills/issues/822)) ([9a623bc](https://github.com/iskron-ai/skills/commit/9a623bccd0f7c42aaa71e843074bd9d952df376e))
* **onboarding:** the wizard line marks both the opening and the completion as shown ([#823](https://github.com/iskron-ai/skills/issues/823)) ([e655b84](https://github.com/iskron-ai/skills/commit/e655b84ef2fa5ac39ae07d0efbebc2cc0c496d37))
* readthrough findings on the 8.10.0 candidate (establish-mcp, onboarding) ([#826](https://github.com/iskron-ai/skills/issues/826)) ([f05a854](https://github.com/iskron-ai/skills/commit/f05a8549dd134e4aeb07d85a69a9c0a58f34c387))

## [8.9.0](https://github.com/iskron-ai/skills/compare/v8.8.1...v8.9.0) (2026-11-16)


### Features

* **opencode:** graph-reading tools stand outside code mode ([#809](https://github.com/iskron-ai/skills/issues/809)) ([aaa3c58](https://github.com/iskron-ai/skills/commit/aaa3c588a6c4bbf2e997d656e2cce9b1acd81cf1))


### Bug Fixes

* **writing:** a node's body is taken byte for byte as the look tool's description says, not from the card ([#813](https://github.com/iskron-ai/skills/issues/813)) ([fad0138](https://github.com/iskron-ai/skills/commit/fad0138fd197a4a677eea2bee69ca802c2b7ec87))
* **writing:** how to take a node's body byte for byte is the look tool's description, not a retold format ([#811](https://github.com/iskron-ai/skills/issues/811)) ([62928c1](https://github.com/iskron-ai/skills/commit/62928c1358271780c9dce1191355219df6b0e0d7))

## [8.8.1](https://github.com/iskron-ai/skills/compare/v8.8.0...v8.8.1) (2026-11-16)


### Bug Fixes

* **intake:** a forwarded message with no graph named goes to a remembered target, never the session's graph by default ([#806](https://github.com/iskron-ai/skills/issues/806)) ([0ca201b](https://github.com/iskron-ai/skills/commit/0ca201b7c1698afad66e0e4582275090b7204f76))
* **intake:** the human chooses among remembered targets; the no-target case stays in its minding home ([#808](https://github.com/iskron-ai/skills/issues/808)) ([13da032](https://github.com/iskron-ai/skills/commit/13da0324a71eff6621a75164e3f764cb08939b8f))

## [8.8.0](https://github.com/iskron-ai/skills/compare/v8.7.0...v8.8.0) (2026-11-16)


### Features

* **dsh:** the plugin puts the start word into the session's system prompt by the repository cover; a resumed session hears its seat went with the last process ([#796](https://github.com/iskron-ai/skills/issues/796)) ([8386e02](https://github.com/iskron-ai/skills/commit/8386e0286ab3c20b3c63f4386735d23577606a0e))
* **minding:** the launcher description names the dsh harness and its keys; intake points the target choice to minding ([#794](https://github.com/iskron-ai/skills/issues/794)) ([c11f891](https://github.com/iskron-ai/skills/commit/c11f8918934bd33595a874bb1ab11808b86aa935))
* **minding:** the launcher description raises dsh under its own launcher with adapter bridge; opencode stays under orca ([#800](https://github.com/iskron-ai/skills/issues/800)) ([8a30cf1](https://github.com/iskron-ai/skills/commit/8a30cf16c2e8bcddeb244d09bafa2b098fbfbe8e))
* **orchestra:** launcher adapter bridge raises dsh without Orca; a harness of the other adapter is harness_adapter_mismatch ([#799](https://github.com/iskron-ai/skills/issues/799)) ([ed074ab](https://github.com/iskron-ai/skills/commit/ed074abd76aca8f9b5e8693bb84c81652c199719))


### Bug Fixes

* **dsh:** each session of a long dsh process gets its start word; REALITY names the start-word class ([#797](https://github.com/iskron-ai/skills/issues/797)) ([999fdf2](https://github.com/iskron-ai/skills/commit/999fdf244d03cbc9580fcf76e5be8c145697d76e))
* **establish-mcp:** a homes role is checked by graph only; homes and the graph's full address are named where a role lacks repository ([#804](https://github.com/iskron-ai/skills/issues/804)) ([992d846](https://github.com/iskron-ai/skills/commit/992d8469ad48a8254676c5ada4279debe3f97126))
* **establish-mcp:** the bridge orchestrator door names adapter bridge for dsh and its refusal codes; minding marks clone as orca-only ([#801](https://github.com/iskron-ai/skills/issues/801)) ([3e16e64](https://github.com/iskron-ai/skills/commit/3e16e643522b94ae1d2fc7aa3160079f096f8a89))
* **minding:** an adapter-bridge description takes checkouts or homes; intake says the target is chosen not by the text ([#802](https://github.com/iskron-ai/skills/issues/802)) ([20175f6](https://github.com/iskron-ai/skills/commit/20175f6604b717825da8660bfdda20efcfc5e5b2))
* **minding:** homes raises a role without repository under any adapter; the door, cases and establish-mcp say so and know dsh ([#803](https://github.com/iskron-ai/skills/issues/803)) ([a8a75a8](https://github.com/iskron-ai/skills/commit/a8a75a8de32215568cf82d98ec8908fc3072df26))

## [8.7.0](https://github.com/iskron-ai/skills/compare/v8.6.0...v8.7.0) (2026-11-16)


### Features

* **bridge:** the orchestrator raises a dsh agent itself — dsh headless in its own tree, the pair in the environment ([#793](https://github.com/iskron-ai/skills/issues/793)) ([b24693e](https://github.com/iskron-ai/skills/commit/b24693e30223128642e14d96cabcda2e656417c3))


### Bug Fixes

* **intake:** a forwarded message's targets are found through minding; REALITY names the dsh hearing class ([#791](https://github.com/iskron-ai/skills/issues/791)) ([a94421c](https://github.com/iskron-ai/skills/commit/a94421c9dd7d490a8d6931fe38c37023ca1f7462))

## [8.6.0](https://github.com/iskron-ai/skills/compare/v8.5.0...v8.6.0) (2026-11-15)


### Features

* **dsh:** a standing's frames become next-turn messages of a live dsh session ([#787](https://github.com/iskron-ai/skills/issues/787)) ([4908bd8](https://github.com/iskron-ai/skills/commit/4908bd85fc978afa909758cd53d753cbbcdde717))
* **establish-mcp:** the dsh section names the hearing plugin and how it is installed ([#789](https://github.com/iskron-ai/skills/issues/789)) ([868101b](https://github.com/iskron-ai/skills/commit/868101baa0d45637318f81760fc310701264a4dc))
* **intake:** foreign text is content, a repeated source is found first, a forwarded message goes in one pass ([#786](https://github.com/iskron-ai/skills/issues/786)) ([a4f31d0](https://github.com/iskron-ai/skills/commit/a4f31d0ad19bbef0f82ac1d5dadaf42f23b9288c))
* **minding:** an intake target is remembered as one card per graph, found by slice:intake ([#785](https://github.com/iskron-ai/skills/issues/785)) ([d4e49fe](https://github.com/iskron-ai/skills/commit/d4e49fef8b579d49c3e696399e39267737671406))


### Bug Fixes

* **bridge:** isolate orchestra reads with a process session header ([#788](https://github.com/iskron-ai/skills/issues/788)) ([24756e7](https://github.com/iskron-ai/skills/commit/24756e739670a9b1576f6a0b01aa02f24fa6f2dd))
* **minding:** the intake target's three keys are a privacy exception; the body is back under its limit ([#790](https://github.com/iskron-ai/skills/issues/790)) ([5fff851](https://github.com/iskron-ai/skills/commit/5fff851a6410eb16d00c7220b975fe02b1eec266))
* one home for the wizard line after the 8.5.0 readthrough; stand-run-reply hides seat secrets ([#783](https://github.com/iskron-ai/skills/issues/783)) ([f54e534](https://github.com/iskron-ai/skills/commit/f54e5342edbf61c53741ef9e4fa28b13ad7b3ffb))

## [8.5.0](https://github.com/iskron-ai/skills/compare/v8.4.0...v8.5.0) (2026-11-15)


### Features

* **iskron:** a quota refusal on any axis, or a suspended source, is not retried ([#781](https://github.com/iskron-ai/skills/issues/781)) ([6a06ea9](https://github.com/iskron-ai/skills/commit/6a06ea93b90a59035c4276444686f63ec7d5f10d))
* **onboarding:** the window wizard's prompt is told by an explicit line, not guessed ([#782](https://github.com/iskron-ai/skills/issues/782)) ([0e7cc30](https://github.com/iskron-ai/skills/commit/0e7cc30670e35e94a4ec26bb4591cd3c15c7657a))


### Bug Fixes

* **establish-mcp:** the dsh section names what the environment loses, the web question tool and the unverified hearing ([#777](https://github.com/iskron-ai/skills/issues/777)) ([948cb8c](https://github.com/iskron-ai/skills/commit/948cb8c9e8246ae9f5e2d757fecb3512f3a41675))
* **opencode:** a burst of sessions cannot pass the admission bound ([#780](https://github.com/iskron-ai/skills/issues/780)) ([7bbf840](https://github.com/iskron-ai/skills/commit/7bbf8406e25c6c447288d8951278a2d79c76f293))
* **opencode:** bound spawned_for retries across sessions and fold repeating journal lines ([#779](https://github.com/iskron-ai/skills/issues/779)) ([d7c9c62](https://github.com/iskron-ai/skills/commit/d7c9c62153ac2a3e9ace41c55e9ee0fd44a568c5))

## [8.4.0](https://github.com/iskron-ai/skills/compare/v8.3.0...v8.4.0) (2026-11-15)


### Features

* **establish-mcp:** профиль-патч DeepSeek Harness в поставке ([#773](https://github.com/iskron-ai/skills/issues/773)) ([ab02ea5](https://github.com/iskron-ai/skills/commit/ab02ea527a98e58dc063a30c0af0d2ce76144d3e))


### Bug Fixes

* **bridge:** a provisional seat is adopted only by an accepted write, through any alias of its graph ([#776](https://github.com/iskron-ai/skills/issues/776)) ([e8539fd](https://github.com/iskron-ai/skills/commit/e8539fd79c7d74f5fc25b302bb4f8c559c7aef32))
* **bridge:** first write through a provisional seat makes it the session's own ([#775](https://github.com/iskron-ai/skills/issues/775)) ([72918de](https://github.com/iskron-ai/skills/commit/72918de28c72ffe484fb4fdb4902ee02def50f0a))

## [8.3.0](https://github.com/iskron-ai/skills/compare/v8.2.3...v8.3.0) (2026-11-14)


### Features

* **iskronify:** contract 44 — iterate on the touched checks, run the full gate once on the merge candidate ([#770](https://github.com/iskron-ai/skills/issues/770)) ([0497ccc](https://github.com/iskron-ai/skills/commit/0497cccc588f8fe65076410477942e470e0f4060))


### Bug Fixes

* hold the AGENTS.md cover at 41 until the Claude Code live check ([#767](https://github.com/iskron-ai/skills/issues/767)) ([2c626b2](https://github.com/iskron-ai/skills/commit/2c626b2588cae956a3409c9dd57ad057dc72478e))
* **iskronify:** no full gate before every push or PR update in the template ([#772](https://github.com/iskron-ai/skills/issues/772)) ([e289211](https://github.com/iskron-ai/skills/commit/e289211fbe05ed9a5abbfd9631ba0d6c396b946f))
* **iskronify:** the iteration rule has one home; the gate line points to it ([#771](https://github.com/iskron-ai/skills/issues/771)) ([688a93d](https://github.com/iskron-ai/skills/commit/688a93d7b38dc3940e4427ea1f326c8f22636ae0))

## [8.2.3](https://github.com/iskron-ai/skills/compare/v8.2.2...v8.2.3) (2026-11-14)


### Bug Fixes

* **iskron:** the review-findings moment row is a pointer, keeping the door under 40 KB ([#766](https://github.com/iskron-ai/skills/issues/766)) ([99cddde](https://github.com/iskron-ai/skills/commit/99cddded31c3a4cfac4b938bd2d1e8bf3d06b954))
* unify review findings handling across agent workflows ([#740](https://github.com/iskron-ai/skills/issues/740)) ([b7dcb04](https://github.com/iskron-ai/skills/commit/b7dcb04ef7efb35dc11d7049590a69094610c7ec))

## [8.2.2](https://github.com/iskron-ai/skills/compare/v8.2.1...v8.2.2) (2026-11-14)


### Bug Fixes

* **iskronify:** the OpenCode replacement probe gets a bare origin to push to ([#762](https://github.com/iskron-ai/skills/issues/762)) ([8f58f06](https://github.com/iskron-ai/skills/commit/8f58f0688e18ff61211ad8006dd84bf3efdd0f70))

## [8.2.1](https://github.com/iskron-ai/skills/compare/v8.2.0...v8.2.1) (2026-11-13)


### Bug Fixes

* **check-rituals:** find the Claude plugin's hooks where Claude Code installed it; probe OpenCode replacement outside the repo tree ([#759](https://github.com/iskron-ai/skills/issues/759)) ([df7cd06](https://github.com/iskron-ai/skills/commit/df7cd06c8fc31d9d645f6bd469e8bfa24d90d7a5))
* **orchestra:** a role with a home is raised even when its call names no repository ([#761](https://github.com/iskron-ai/skills/issues/761)) ([a50a770](https://github.com/iskron-ai/skills/commit/a50a7708f8dae79afb0a789c8acaf9385a7d20de))

## [8.2.0](https://github.com/iskron-ai/skills/compare/v8.1.0...v8.2.0) (2026-11-13)


### Features

* **orchestra:** raise a role in the home the launcher description names ([#756](https://github.com/iskron-ai/skills/issues/756)) ([29275ac](https://github.com/iskron-ai/skills/commit/29275acc84a3c6120eb431427bf7715222f82eb1))

## [8.1.0](https://github.com/iskron-ai/skills/compare/v8.0.2...v8.1.0) (2026-11-13)


### Features

* **iskronify:** contract 43 — the orchestrator tree is no agent's to remove or move ([#757](https://github.com/iskron-ai/skills/issues/757)) ([e4e7a1e](https://github.com/iskron-ai/skills/commit/e4e7a1ecbecea78e485aa9fb0ad974482344de92))


### Bug Fixes

* **orchestra:** raise without hands — wait for Orca to see the tree, lock it, free a removed tree's slot ([#754](https://github.com/iskron-ai/skills/issues/754)) ([f2589b0](https://github.com/iskron-ai/skills/commit/f2589b0ef54c84198f0a5b83376bab385e4ebe53))

## [8.0.2](https://github.com/iskron-ai/skills/compare/v8.0.1...v8.0.2) (2026-11-13)


### Bug Fixes

* admit owned ready trees for native exec ([#750](https://github.com/iskron-ai/skills/issues/750)) ([04afb8b](https://github.com/iskron-ai/skills/commit/04afb8b5b62d9af769d624259ddf2d8b8ecd244b))
* isolate orchestra runs and resolve ordinary calls ([#748](https://github.com/iskron-ai/skills/issues/748)) ([d65337f](https://github.com/iskron-ai/skills/commit/d65337f442b36279b198081c5028d6b244a97569))
* keep the browser and leaked dev daemons out of every test run ([#751](https://github.com/iskron-ai/skills/issues/751)) ([3054044](https://github.com/iskron-ai/skills/commit/3054044973d9bab19c1505f6112dd61935738fed))
* **opencode:** find bundled bridge beside plugin ([#752](https://github.com/iskron-ai/skills/issues/752)) ([96fdfeb](https://github.com/iskron-ai/skills/commit/96fdfeb3630e9862261c30280eecae34003fcdba))
* raise an ordinary orchestrator call end to end and ship the OpenCode release archive ([#753](https://github.com/iskron-ai/skills/issues/753)) ([5fc5974](https://github.com/iskron-ai/skills/commit/5fc59742e088057c54e06fb80d19f44807b8845f))

## [8.0.1](https://github.com/iskron-ai/skills/compare/v8.0.0...v8.0.1) (2026-11-13)


### Bug Fixes

* scope question guards and preserve verified JSONC policies ([#746](https://github.com/iskron-ai/skills/issues/746)) ([5fdea27](https://github.com/iskron-ai/skills/commit/5fdea27472a24655e9f35d3a421572b4c96921d4))

## [8.0.0](https://github.com/iskron-ai/skills/compare/v7.39.1...v8.0.0) (2026-11-12)


### ⚠ BREAKING CHANGES

* unify owned exec lifecycle and graph-led work ([#744](https://github.com/iskron-ai/skills/issues/744))

### Features

* unify owned exec lifecycle and graph-led work ([#744](https://github.com/iskron-ai/skills/issues/744)) ([768c0cf](https://github.com/iskron-ai/skills/commit/768c0cf345c2dbf9097bf95db47fea61079b0b86))

## [7.39.1](https://github.com/iskron-ai/skills/compare/v7.39.0...v7.39.1) (2026-11-12)


### Bug Fixes

* admit Orca by capabilities instead of a pinned version ([#742](https://github.com/iskron-ai/skills/issues/742)) ([5294860](https://github.com/iskron-ai/skills/commit/52948607228cf462f43f05544175cf60f4edecc9))
* defer companion case management to its host method ([#741](https://github.com/iskron-ai/skills/issues/741)) ([fbd04f9](https://github.com/iskron-ai/skills/commit/fbd04f9276a2e1627adba9287cb9b3cd7feedf95))
* require squash when merging release PRs ([#738](https://github.com/iskron-ai/skills/issues/738)) ([b086e6e](https://github.com/iskron-ai/skills/commit/b086e6e657f3a478f18c119b5e9b414ef59b2add))
* scope companion tracking to hosts that provide it ([#743](https://github.com/iskron-ai/skills/issues/743)) ([3645ac3](https://github.com/iskron-ai/skills/commit/3645ac3328258ca3a12b4031170ce6bb77e26aed))

## [7.39.0](https://github.com/iskron-ai/skills/compare/v7.38.1...v7.39.0) (2026-11-11)


### Features

* gate context writes and catch up stale skill sets ([5510d28](https://github.com/iskron-ai/skills/commit/5510d2842a4757240a6e316d9f7b8cddfdbd002d))


### Bug Fixes

* correct context recovery and skill catchup guards ([#737](https://github.com/iskron-ai/skills/issues/737)) ([19152f3](https://github.com/iskron-ai/skills/commit/19152f3fc7d1f3e2546e86523e9bdfd51bf8df52))

## [7.38.1](https://github.com/iskron-ai/skills/compare/v7.38.0...v7.38.1) (2026-11-10)


### Bug Fixes

* align case reporting and deputy role instructions ([7f973ac](https://github.com/iskron-ai/skills/commit/7f973ac7a45b4bb12467f852938a67d9d28eae1a))
* align role summary with deputy case binding ([dc0da88](https://github.com/iskron-ai/skills/commit/dc0da889741e13c8f9e4a7a0f8698ed617ba260d))
* clarify review ownership and delegated case limits ([42bead0](https://github.com/iskron-ai/skills/commit/42bead0339f110c84beedc6a630cb483a648b044))
* **orchestra:** runtime_timeout of the orca client is a clone still running ([#732](https://github.com/iskron-ai/skills/issues/732)) ([a70c349](https://github.com/iskron-ai/skills/commit/a70c34911bf4e13eb50f832e6a8387b3a08a6c05))
* record work progress as ledger lines and address receipts ([#730](https://github.com/iskron-ai/skills/issues/730)) ([6999ff7](https://github.com/iskron-ai/skills/commit/6999ff71133c4be4eef9d7f883b0b5faac3ce114))
* render the latest card snapshot once in clipped batches ([86a1055](https://github.com/iskron-ai/skills/commit/86a10551d8ff3d8c841ac900b7548b645ee31f88))
* resolve release review findings in batches and skill text ([9d1566e](https://github.com/iskron-ai/skills/commit/9d1566e48f69e960b549bae37909dd84fdded270))
* separate delegated work key from open card ([df0cd24](https://github.com/iskron-ai/skills/commit/df0cd24c0576a73489f713e807ca6a6d99bf2644))

## [7.38.0](https://github.com/iskron-ai/skills/compare/v7.37.0...v7.38.0) (2026-11-10)


### Features

* **orchestra:** clone an unknown repository through Orca by the launcher's allow list ([#727](https://github.com/iskron-ai/skills/issues/727)) ([1abbfae](https://github.com/iskron-ai/skills/commit/1abbfae79e99b31742548970e08da906f50ba9c6))


### Bug Fixes

* 7.38.0 body findings — repository on the invite's holon, clone only on no_checkout, orca_schema_unverified named ([#728](https://github.com/iskron-ai/skills/issues/728)) ([d965446](https://github.com/iskron-ai/skills/commit/d96544671372a2491d48e44368a3967d51c8aa08))
* one home for the clone credential norm — establish-mcp points to minding's launcher reference ([#731](https://github.com/iskron-ai/skills/issues/731)) ([75f7952](https://github.com/iskron-ai/skills/commit/75f795295029a8e99e06a171b433250cb4b3d5e3))
* orchestra clone in the form Orca 1.4.242 answers ([#729](https://github.com/iskron-ai/skills/issues/729)) ([4dde7b3](https://github.com/iskron-ai/skills/commit/4dde7b34d5be7b88096d20c67680bbe1a955b867))
* post-7.37.0 body findings and live-run reality rows ([#725](https://github.com/iskron-ai/skills/issues/725)) ([5966609](https://github.com/iskron-ai/skills/commit/59666099d13c3d541b92e72ea3182b7aa339ab3f))

## [7.37.0](https://github.com/iskron-ai/skills/compare/v7.36.2...v7.37.0) (2026-11-09)


### Features

* **bridge:** orchestrator raises by launcher attrs through orca and stops empty compositions ([#716](https://github.com/iskron-ai/skills/issues/716)) ([6412e67](https://github.com/iskron-ai/skills/commit/6412e67efc67ec12f79fd2da9977b90803f66411))


### Bug Fixes

* release 7.37.0 findings — invite boundary, orchestrator consent and stops ([#724](https://github.com/iskron-ai/skills/issues/724)) ([ec46903](https://github.com/iskron-ai/skills/commit/ec469035496fc6f98a00a71016914843540c9f41))

## [7.36.2](https://github.com/iskron-ai/skills/compare/v7.36.1...v7.36.2) (2026-11-09)


### Bug Fixes

* preserve human authority and independent graph boundaries ([#719](https://github.com/iskron-ai/skills/issues/719)) ([2ba9d60](https://github.com/iskron-ai/skills/commit/2ba9d60d59a9f192d1fc196d5d00a724b22b66a4))
* route session messages without an owner-role alias ([#720](https://github.com/iskron-ai/skills/issues/720)) ([9b59d73](https://github.com/iskron-ai/skills/commit/9b59d73279430f59f55519f0c5d502dc406d43cc))
* separate repository roles from session people ([#717](https://github.com/iskron-ai/skills/issues/717)) ([493930a](https://github.com/iskron-ai/skills/commit/493930a65e3ea2775091c0cf07eadeaf6e7107c4))
* trim startup reference and clarify roadmap wording ([#722](https://github.com/iskron-ai/skills/issues/722)) ([73d8192](https://github.com/iskron-ai/skills/commit/73d8192c643d5d773c88d8ff328f0e18b9c03bf9))

## [7.36.1](https://github.com/iskron-ai/skills/compare/v7.36.0...v7.36.1) (2026-11-09)


### Bug Fixes

* **bridge:** name a case once in a frame — records under its count, a seat by one address ([#709](https://github.com/iskron-ai/skills/issues/709)) ([f37d407](https://github.com/iskron-ai/skills/commit/f37d4075270d8ce32ecb7b338f0fd5387414ceea))
* **bridge:** validate spawned-for admission and preserve unsupported contracts ([#712](https://github.com/iskron-ai/skills/issues/712)) ([ce2f2ab](https://github.com/iskron-ai/skills/commit/ce2f2abd7c695da9bfc0f48e38b80895eb5ca900))
* **opencode:** read a claim before the stand reply — a session removed during connect keeps an unmarked claim seat ([#715](https://github.com/iskron-ai/skills/issues/715)) ([c9967c1](https://github.com/iskron-ai/skills/commit/c9967c1c689f07c2edb44606726f127260349222))

## [7.36.0](https://github.com/iskron-ai/skills/compare/v7.35.3...v7.36.0) (2026-11-09)


### Features

* **bridge:** expose read-only agent demands and Orca planning ([#703](https://github.com/iskron-ai/skills/issues/703)) ([a19db04](https://github.com/iskron-ai/skills/commit/a19db0476893451f4fd8c4c1d34fa7dc1fc7faa0))
* **bridge:** name the bridge in every request to the API with user-agent ([#705](https://github.com/iskron-ai/skills/issues/705)) ([973998c](https://github.com/iskron-ai/skills/commit/973998cca7f99f88e548425ae39e080a3d8977b1))


### Bug Fixes

* distinguish greeting dispatch from incoming reachability ([#708](https://github.com/iskron-ai/skills/issues/708)) ([3f93367](https://github.com/iskron-ai/skills/commit/3f93367e849dd8259931080ae3822308dcd84575))
* reconcile release corpus contracts and source recipes ([#711](https://github.com/iskron-ai/skills/issues/711)) ([4a2dc08](https://github.com/iskron-ai/skills/commit/4a2dc088871bcb55d09a23b258371554121804e1))
* resolve demands boundary and align skill entry routes ([#706](https://github.com/iskron-ai/skills/issues/706)) ([8c2a0f6](https://github.com/iskron-ai/skills/commit/8c2a0f67f950303ece97a0325d46a74bb2435e64))
* validate CLI before home updates and align skill contracts ([#710](https://github.com/iskron-ai/skills/issues/710)) ([ea75d39](https://github.com/iskron-ai/skills/commit/ea75d39e68ee11557d5b03a132e66e3da9e10055))

## [7.35.3](https://github.com/iskron-ai/skills/compare/v7.35.2...v7.35.3) (2026-11-08)


### Bug Fixes

* **bridge:** the personal mark follows the owner's word — cite a rule in a case it describes ([#701](https://github.com/iskron-ai/skills/issues/701)) ([656c407](https://github.com/iskron-ai/skills/commit/656c40741424d54738d10482e654b3ccb615bf16))

## [7.35.2](https://github.com/iskron-ai/skills/compare/v7.35.1...v7.35.2) (2026-11-08)


### Bug Fixes

* **opencode:** a satellite revoke in a short graph is not sent again ([#7599](https://github.com/iskron-ai/skills/issues/7599)) ([#699](https://github.com/iskron-ai/skills/issues/699)) ([123d383](https://github.com/iskron-ai/skills/commit/123d38363f0e40afa84712fa929a468cd4e6c1ba))

## [7.35.1](https://github.com/iskron-ai/skills/compare/v7.35.0...v7.35.1) (2026-11-07)


### Bug Fixes

* **iskron,minding,recall:** the delivery feeds the personal slice; the mark forbids mentioning it ([#697](https://github.com/iskron-ai/skills/issues/697)) ([ff70b23](https://github.com/iskron-ai/skills/commit/ff70b238eb5bddb2634dbd81bacb5b7d31a57016))

## [7.35.0](https://github.com/iskron-ai/skills/compare/v7.34.2...v7.35.0) (2026-11-07)


### Features

* **bridge:** give the human's rules from mind with the stand answer, after compaction and at launch ([#695](https://github.com/iskron-ai/skills/issues/695)) ([bb73004](https://github.com/iskron-ai/skills/commit/bb7300422673efdbfe47dc106ddcaa3fccd2b574))

## [7.34.2](https://github.com/iskron-ai/skills/compare/v7.34.1...v7.34.2) (2026-11-07)


### Bug Fixes

* deliver role questions in the next context without interruption ([#693](https://github.com/iskron-ai/skills/issues/693)) ([62477c1](https://github.com/iskron-ai/skills/commit/62477c11e1d1623d39abf0bed70704783f3d362f))

## [7.34.1](https://github.com/iskron-ai/skills/compare/v7.34.0...v7.34.1) (2026-11-07)


### Bug Fixes

* separate hook context from user input and shorten service words ([#691](https://github.com/iskron-ai/skills/issues/691)) ([d52efe9](https://github.com/iskron-ai/skills/commit/d52efe99638e2f54ea22d3bf4ba078709065a3d2))

## [7.34.0](https://github.com/iskron-ai/skills/compare/v7.33.0...v7.34.0) (2026-11-06)


### Features

* **iskronify:** контракт 40 — сокращение скилла и шаблона, migrations.md, отказ понижать контракт, слова guard ([#686](https://github.com/iskron-ai/skills/issues/686)) ([fb81445](https://github.com/iskron-ai/skills/commit/fb81445ce271ba9343ad43b387d5e4c8fa0e9992))


### Bug Fixes

* **bridge:** preserve parent binding on another seat's id revoke ([#687](https://github.com/iskron-ai/skills/issues/687)) ([d8451ac](https://github.com/iskron-ai/skills/commit/d8451accbca4b438d18c21e62e0509d4d811bbf9))

## [7.33.0](https://github.com/iskron-ai/skills/compare/v7.32.0...v7.33.0) (2026-11-06)


### Features

* **assistant,minding:** the person hears about their graph in their own words — no rN, node kinds, empty counts or transport ([#680](https://github.com/iskron-ai/skills/issues/680)) ([e2c3e1a](https://github.com/iskron-ai/skills/commit/e2c3e1acf4825cd74c61bd9a96e3127e9de0f8a1))
* **help:** a new skill helps the person on the spot with Iskron itself — one step together and how to do it alone; an honest 'not working' with what works now ([#681](https://github.com/iskron-ai/skills/issues/681)) ([bfeec62](https://github.com/iskron-ai/skills/commit/bfeec62f317d802dd338621d39b774c099b48254))
* **iskron:** a refusal reaches the person in product words — what, why, what instead — without codes or tool names ([#678](https://github.com/iskron-ai/skills/issues/678)) ([e852e06](https://github.com/iskron-ai/skills/commit/e852e06f59bf8e715a9a7715cb81a49827717ea6))
* **iskron:** picking up abandoned cases starts with your own open questions to the person — re-ask in a live case or withdraw ([#679](https://github.com/iskron-ai/skills/issues/679)) ([6a752b8](https://github.com/iskron-ai/skills/commit/6a752b80687c86fc6732aa39e3b82b6004aa69b1))
* **iskron:** the person's refusal of a question ([#677](https://github.com/iskron-ai/skills/issues/677)) ([d945a3e](https://github.com/iskron-ai/skills/commit/d945a3e11437659864389d40847bf0728db98378))
* **minding:** the person's instruction to their Companion lands as one principle with slice companion, outside the agents slice the door reads ([#676](https://github.com/iskron-ai/skills/issues/676)) ([0c3169f](https://github.com/iskron-ai/skills/commit/0c3169f82251128ea2ed59d919807e9836f03095))


### Bug Fixes

* **bridge:** negotiate compact counts with readers ([1ff96d2](https://github.com/iskron-ai/skills/commit/1ff96d25fed6e8504a3c5b900cb71e69f9c4fa78))
* **bridge:** negotiate compact counts with readers ([ee10ae8](https://github.com/iskron-ai/skills/commit/ee10ae82755d755a4b2124b2315ffd9867536e45))
* **bridge:** retain full addressed text in frame batches ([7a05dc0](https://github.com/iskron-ai/skills/commit/7a05dc055de95262bb48c32c3b985ddc360fd88c))
* **help:** access offered, not letter sent; retry yourself ([#683](https://github.com/iskron-ai/skills/issues/683)) ([e5d0a74](https://github.com/iskron-ai/skills/commit/e5d0a740c55ab44358197f8310656c2a1698a27d))
* **minding:** only a way written by steps is restructured into a task kriya, and its old card is retired ([#674](https://github.com/iskron-ai/skills/issues/674)) ([971589d](https://github.com/iskron-ai/skills/commit/971589de147370e45de352218eb0e48924ec6d85))
* **minding:** the person's rule for how agents work goes to mind ([#685](https://github.com/iskron-ai/skills/issues/685)) ([220bd63](https://github.com/iskron-ai/skills/commit/220bd637e75f2c4f5939f8dc95b736a8d3bf48e0))
* render compact case frames without repeated facts ([b40df46](https://github.com/iskron-ai/skills/commit/b40df46b92f0d8f705bd97b1714e34fadd922704))

## [7.32.0](https://github.com/iskron-ai/skills/compare/v7.31.2...v7.32.0) (2026-11-06)


### Features

* **minding:** a way dictated by steps lands as a task kriya with ordered step kriyas; a new task of that kind is checked with the person first ([#668](https://github.com/iskron-ai/skills/issues/668)) ([0b3e4f7](https://github.com/iskron-ai/skills/commit/0b3e4f7b2ad337c26ebd88d2818f4560d7236915))


### Bug Fixes

* **minding:** the start read keeps preferences beside ways; a found step climbs to its task, a prose way is restructured; shown only where the person reads; triggers ([#670](https://github.com/iskron-ai/skills/issues/670)) ([1e94d7f](https://github.com/iskron-ai/skills/commit/1e94d7f338c091a32c2f608e4efc27dd2ac50e10))
* **minding:** the way's task kriya carries the check in its outcome, so an agent finding it without the skill still asks first ([#673](https://github.com/iskron-ai/skills/issues/673)) ([db79185](https://github.com/iskron-ai/skills/commit/db79185941448b0e8d2596ecce052e7144e6b2a8))

## [7.31.2](https://github.com/iskron-ai/skills/compare/v7.31.1...v7.31.2) (2026-11-04)


### Bug Fixes

* **evals:** distinguish relation traversal from text matches ([15ca7d9](https://github.com/iskron-ai/skills/commit/15ca7d971fec4b72b3752c7bc3669b6dec5529d4))
* **skills:** read graph relationships before reactive changes ([b199bbf](https://github.com/iskron-ai/skills/commit/b199bbf4be8011bf18e2b28012f6749726880fce))
* **skills:** read graph relationships before reactive changes ([064eb3d](https://github.com/iskron-ai/skills/commit/064eb3d24318f80e0e1d87829693093a4b0c75f9))

## [7.31.1](https://github.com/iskron-ai/skills/compare/v7.31.0...v7.31.1) (2026-11-04)


### Bug Fixes

* **onboarding:** agents are stewards, never the person ([#662](https://github.com/iskron-ai/skills/issues/662)) ([8ffb25d](https://github.com/iskron-ai/skills/commit/8ffb25dcaf2bee441f60e0765da284a12ace738d))
* **onboarding:** closing in the harness after AGENTS.md, in the window after the first material; the opening's answer spares the question; standing's exception narrowed ([#663](https://github.com/iskron-ai/skills/issues/663)) ([51274e7](https://github.com/iskron-ai/skills/commit/51274e778075a29106a4b30ef2b5a8f921d1a88c))
* **onboarding:** first graph asks the one question only when the opening's answer left it open; standing names the identifier-like attribute ([#665](https://github.com/iskron-ai/skills/issues/665)) ([bc1dda5](https://github.com/iskron-ai/skills/commit/bc1dda57fc7723ca2b70a9cebedf18fdce866d6e))
* **onboarding:** key entry opens only when the window has not ([#664](https://github.com/iskron-ai/skills/issues/664)) ([201fbfa](https://github.com/iskron-ai/skills/commit/201fbfa5c37b299e8adbcd324a52015ebbc90088))
* **onboarding:** opening and closing words, minimal load per message, first-graph branch registers the person without a question ([#658](https://github.com/iskron-ai/skills/issues/658)) ([64d6d7d](https://github.com/iskron-ai/skills/commit/64d6d7d3b63733ac75493da876b5e3a9cfcc62a1))
* **onboarding:** the person is registered by name without a question, then one human question; no method words, no contours or repositories before their word, one readiness read ([#657](https://github.com/iskron-ai/skills/issues/657)) ([d4188e0](https://github.com/iskron-ai/skills/commit/d4188e01ee54a31bf0b190d4d16597e815b7c877))
* **onboarding:** the person's role is an unbound role with their name or a new one, never a guess; repository once, offered in the closing ([#660](https://github.com/iskron-ai/skills/issues/660)) ([a0f8c42](https://github.com/iskron-ai/skills/commit/a0f8c4257b78bae306035e338c16754e0589290f))
* **onboarding:** window wizard owns opening and closing; closing after role, answer and first area; no steward for the person; one closing in the harness branch ([#661](https://github.com/iskron-ai/skills/issues/661)) ([7981e49](https://github.com/iskron-ai/skills/commit/7981e49e8f3d4f6b77ece6111005046844999c52))
* **rituals:** a push before && keeps its word when its report shows it landed — the exit is the last command's ([#655](https://github.com/iskron-ai/skills/issues/655)) ([430d109](https://github.com/iskron-ai/skills/commit/430d10963d7a3379ed5cd1e5ab958408e64d7252))

## [7.31.0](https://github.com/iskron-ai/skills/compare/v7.30.1...v7.31.0) (2026-11-03)


### Features

* **chief-of-staff:** where you run — harness or house; the house's hands for each move of the tier ([#652](https://github.com/iskron-ai/skills/issues/652)) ([14b3488](https://github.com/iskron-ai/skills/commit/14b348850badeffc920a1890d0eee543c879bd93))


### Bug Fixes

* **chief-of-staff:** house fork — card and seat, stop, wake ([#653](https://github.com/iskron-ai/skills/issues/653)) ([05d3b30](https://github.com/iskron-ai/skills/commit/05d3b30e5853c5cc744a809a0686a0aee7370a49))
* **rituals:** a quiet push with no trunk refspec from a folder on the trunk says neither word ([#654](https://github.com/iskron-ai/skills/issues/654)) ([ac4668b](https://github.com/iskron-ai/skills/commit/ac4668bbd7123fa20a37449f6c202d1fb71617f0))
* **rituals:** quiet push — known refusal vetoes, trunk only by refspec ([#650](https://github.com/iskron-ai/skills/issues/650)) ([87e148d](https://github.com/iskron-ai/skills/commit/87e148da644b999d6177581b5aa5774f49c75844))

## [7.30.1](https://github.com/iskron-ai/skills/compare/v7.30.0...v7.30.1) (2026-11-03)


### Bug Fixes

* **iskronify:** the repo's guard does not read the rituals field — turning guard off removes the hook ([#644](https://github.com/iskron-ai/skills/issues/644)) ([94225ee](https://github.com/iskron-ai/skills/commit/94225ee16abcc3602cc98080dfb9e38802668bc4))
* quiet turn's end, trunk push says the merge word, ritual words cite the repo's own sections. Дело №2730. ([#642](https://github.com/iskron-ai/skills/issues/642)) ([26ed671](https://github.com/iskron-ai/skills/commit/26ed671339615c04c834220d891357b05dd25d9d))
* **skills:** a cross-contour «think it through» routes to architect by its subject, not by the phrase ([#647](https://github.com/iskron-ai/skills/issues/647)) ([6108d17](https://github.com/iskron-ai/skills/commit/6108d1768d83598f0c92244ab61979b9134b8062))
* **skills:** reading of 7.30.1 — the stop step and one routing wording ([#648](https://github.com/iskron-ai/skills/issues/648)) ([afc082f](https://github.com/iskron-ai/skills/commit/afc082fc8c9d9ce09f4eb5d5dad3655688b6e1c4))
* **skills:** the chief of staff addresses only the working graph's agents ([#641](https://github.com/iskron-ai/skills/issues/641)) ([a6aa0e2](https://github.com/iskron-ai/skills/commit/a6aa0e2ccf83b4cf0408f90e70b75dda5455b1a1))

## [7.30.0](https://github.com/iskron-ai/skills/compare/v7.29.1...v7.30.0) (2026-11-03)


### Features

* rituals switched on and off by the cover's rituals: field ([#636](https://github.com/iskron-ai/skills/issues/636)) ([6173bc6](https://github.com/iskron-ai/skills/commit/6173bc6cb956c4d504ae5a2d5d1c90ed1d7ce238))
* session rituals carried by the delivery, iskronify contract 39 ([#633](https://github.com/iskron-ai/skills/issues/633)) ([346bda1](https://github.com/iskron-ai/skills/commit/346bda1751cbb58088116ff6bc31f96a61897a7c))
* turn-end word on a watch — a frame's turn does not end in the console. Дело №2664. ([#637](https://github.com/iskron-ai/skills/issues/637)) ([19709cf](https://github.com/iskron-ai/skills/commit/19709cfd3b7c1867c1fa93794c5a3a9081c1e495))


### Bug Fixes

* findings of the 7.30.0 candidate review ([#635](https://github.com/iskron-ai/skills/issues/635)) ([2c590ff](https://github.com/iskron-ai/skills/commit/2c590ffdafb8eab5434bd2848dc1127ed7843cbf))
* **skills:** reports where the person sees them, guard by the rituals field ([#638](https://github.com/iskron-ai/skills/issues/638)) ([ee92a91](https://github.com/iskron-ai/skills/commit/ee92a9128f443a814671c60d6a3e1453b839b756))

## [7.29.1](https://github.com/iskron-ai/skills/compare/v7.29.0...v7.29.1) (2026-11-02)


### Bug Fixes

* one graph by rN or slug, prepare beside script-form hooks, the owner role by the group arrow ([#630](https://github.com/iskron-ai/skills/issues/630)) ([b0c9255](https://github.com/iskron-ai/skills/commit/b0c92556e4612a70c043af0f901b918196c23627))
* **skills:** the owner role rule lives in the door, iskronify draws the group arrow ([#632](https://github.com/iskron-ai/skills/issues/632)) ([2f5f1b6](https://github.com/iskron-ai/skills/commit/2f5f1b64a1a0aa2b2321ed590775bdf9102d7421))

## [7.29.0](https://github.com/iskron-ai/skills/compare/v7.28.1...v7.29.0) (2026-11-02)


### Bug Fixes

* **bridge:** a daemon leaving within a death window closes that session's upstream session ([#626](https://github.com/iskron-ai/skills/issues/626)) ([2511389](https://github.com/iskron-ai/skills/commit/25113890f905eb53d7a20125234827569a5ff8a9))
* **skills:** review of 7.29.0 — owner role from the graph, hook samples match prepare, no gate without code ([#629](https://github.com/iskron-ai/skills/issues/629)) ([00902db](https://github.com/iskron-ai/skills/commit/00902db7c795cb53c547cd5703e0a254b439add0))


### Miscellaneous Chores

* release 7.29.0 ([#628](https://github.com/iskron-ai/skills/issues/628)) ([7994b69](https://github.com/iskron-ai/skills/commit/7994b69d2c5e9571ace1321eadee314c1f62dac2))

## [7.28.1](https://github.com/iskron-ai/skills/compare/v7.28.0...v7.28.1) (2026-11-02)


### Bug Fixes

* onboarding is offered, not required; a held seat's record stays fresh ([#622](https://github.com/iskron-ai/skills/issues/622)) ([75a17d7](https://github.com/iskron-ai/skills/commit/75a17d7e4b1ade79e2967640a2366615a6cb484a))
* **skills:** onboarding review fixes before 7.28.1 ([#624](https://github.com/iskron-ai/skills/issues/624)) ([1bcd34b](https://github.com/iskron-ai/skills/commit/1bcd34b289af398e829197c519a87915d11e41d3))

## [7.28.0](https://github.com/iskron-ai/skills/compare/v7.27.0...v7.28.0) (2026-10-31)


### Features

* пачка после 7.27.0 — хук сжатия CC, конец агента по токену, архив и закрытие клиента остановленной сессии, возврат спутника, windowsHide ([#618](https://github.com/iskron-ai/skills/issues/618)) ([08390a1](https://github.com/iskron-ai/skills/commit/08390a14c4d83f67082ff247e6262eebe0eb317d))

## [7.27.0](https://github.com/iskron-ai/skills/compare/v7.26.0...v7.27.0) (2026-10-30)


### Features

* **skills:** роли recaller (поиск лестницы recall) и ingester (впуск сложного рассказа); weaver без исключения впуска; контракт iskronify 37 ([#610](https://github.com/iskron-ai/skills/issues/610)) ([78c0b8b](https://github.com/iskron-ai/skills/commit/78c0b8b11b552d4f679466e1037fa65b69e76a6b))


### Bug Fixes

* **skills:** intake — спутник встаёт, если харнес не исполнил вход; «моста нет» — нет тулов или отказ stand ([#616](https://github.com/iskron-ai/skills/issues/616)) ([b442992](https://github.com/iskron-ai/skills/commit/b442992fb37726db6a0b6fb755564f69dd8db390))
* **skills:** вычитка 7.27.0 — поиск recaller и впуск ingester в шаблоне AGENTS.md ([#614](https://github.com/iskron-ai/skills/issues/614)) ([aafb6be](https://github.com/iskron-ai/skills/commit/aafb6be80d6205d83b0249945ea1df4696239927))
* **skills:** спутник сперва встаёт satellite_of — «своего моста нет» только по отказу этого вызова, бриф наличия моста не объявляет (intake, ingester, weaver) ([#615](https://github.com/iskron-ai/skills/issues/615)) ([67f88ab](https://github.com/iskron-ai/skills/commit/67f88ab041a1f90823b8081c3e38446d6eebf92d))

## [7.26.0](https://github.com/iskron-ai/skills/compare/v7.25.0...v7.26.0) (2026-10-30)


### Features

* **bridge:** конец агента закрывает место — удаление сессии сразу, смерть по окну, отлучка только объявленная ([#604](https://github.com/iskron-ai/skills/issues/604)) ([6d95830](https://github.com/iskron-ai/skills/commit/6d95830834d5428ac78ed5fd1a522cff164331a1))
* **opencode:** слово после сжатия — сводка указатель, не запись: опору перечитай в графе (recall) ([#606](https://github.com/iskron-ai/skills/issues/606)) ([91d7e0d](https://github.com/iskron-ai/skills/commit/91d7e0dfe5d61be5bcce4ce7b149fd120c105d58))
* **recall:** канон памяти — припоминание по лестнице, отказ и забвение, впуск рассказа ([#601](https://github.com/iskron-ai/skills/issues/601)) ([1c42def](https://github.com/iskron-ai/skills/commit/1c42def340cea82bc9831e2a6ade4d4ffae99118))
* **skills:** остановка ненужных агентов по слову человека ([#603](https://github.com/iskron-ai/skills/issues/603)) ([e04510b](https://github.com/iskron-ai/skills/commit/e04510b785e0f20f6c10dfc9b65a1b740ea2e3aa))
* **skills:** пост сам заводит свою роль в графе человека ([#599](https://github.com/iskron-ai/skills/issues/599)) ([f58384c](https://github.com/iskron-ai/skills/commit/f58384ce7e9f765b8cfad1cabd72336cfa3077ae))
* **skills:** роль searcher снята; модели ролей — рекомендация класса, выбор человека из mind; контракт iskronify 36 ([#602](https://github.com/iskron-ai/skills/issues/602)) ([fd5445f](https://github.com/iskron-ai/skills/commit/fd5445f882967a115fb1bc2a6ff2b1bd24ff1716))


### Bug Fixes

* **bridge,opencode:** мост закрывает свою сессию MCP; спутник переживает перенос родителя; упавший ход ведущего — слово родителю ([#600](https://github.com/iskron-ai/skills/issues/600)) ([1dd431e](https://github.com/iskron-ai/skills/commit/1dd431e9eebe2e04c2406949bc6b0acfb7a1aa06))
* **skills,scripts:** роли после подтяжки — граница снятия из индекса; stand-run-reply — живая проба строки ответа ([#597](https://github.com/iskron-ai/skills/issues/597)) ([9f07150](https://github.com/iskron-ai/skills/commit/9f0715024b931c47a21f9e3145e356f07bed9b9c))
* **skills:** recall снова ловит «по моим заметкам», «что у нас с этим»; standing — «адресата нет» почти никогда не правда; скрипты прогона — конец агента в составе выпуска ([#607](https://github.com/iskron-ai/skills/issues/607)) ([fbf285a](https://github.com/iskron-ai/skills/commit/fbf285af145eac188598e4469f2bd2d0b787d254))
* **skills:** вычитка 7.26.0, круг 2 — вопрос о записанном ведёт в recall, роль поста по имени только без чужого post, модель weaver по таблице, фильтры recall по приборам; REALITY — закрытие сессии MCP ([#609](https://github.com/iskron-ai/skills/issues/609)) ([c3fb79c](https://github.com/iskron-ai/skills/commit/c3fb79cd926ead2593f8a8b9949dbd73137ab18e))
* находки вычитки тел и ревью кода 7.26.0 ([#608](https://github.com/iskron-ai/skills/issues/608)) ([132bb9e](https://github.com/iskron-ai/skills/commit/132bb9edfe9a47625e66ec6b55685491611a6966))

## [7.25.0](https://github.com/iskron-ai/skills/compare/v7.24.0...v7.25.0) (2026-10-29)


### Features

* **skills:** writing перед любым iskron_update; рабочие деревья внутри репо, брошенные и кэши — уборкой; контракт iskronify 34 ([#593](https://github.com/iskron-ai/skills/issues/593)) ([080fbcc](https://github.com/iskron-ai/skills/commit/080fbcc4db4427f3d15fbaabfa99748d133c71a8))
* **skills:** ролевые файлы — проекция на машине, модель из предпочтений человека; провенанс не в узле; эмодзи в имени; контракт iskronify 35 ([#594](https://github.com/iskron-ai/skills/issues/594)) ([9653a0a](https://github.com/iskron-ai/skills/commit/9653a0a5d73bf52268d298a799427882edb14a3a))


### Bug Fixes

* **bridge:** act_at in the seat's pulse from OpenCode and pi turn movement ([#591](https://github.com/iskron-ai/skills/issues/591)) ([53ab256](https://github.com/iskron-ai/skills/commit/53ab256fc67b9edd551ab91b60e08435b409ebaa))
* **bridge:** строка ответа под прямым словом человека из окна ([#595](https://github.com/iskron-ai/skills/issues/595)) ([6f36bba](https://github.com/iskron-ai/skills/commit/6f36bba0ff7ea3ab43e6e4c4c1dcba97a12b200f))
* **skills,bridge:** находки вычитки и ревью кандидата 7.25.0 — свои ролевые файлы по именам, полный send в строке ответа ([#596](https://github.com/iskron-ai/skills/issues/596)) ([1aad253](https://github.com/iskron-ai/skills/commit/1aad253515f24abe8790b1448a053b4b470c3bcc))

## [7.24.0](https://github.com/iskron-ai/skills/compare/v7.23.0...v7.24.0) (2026-10-28)


### Features

* **skills:** брошенные дела по стейтмашине, канон опровержения и забывания, контракт iskronify 33 ([#586](https://github.com/iskron-ai/skills/issues/586)) ([1f11856](https://github.com/iskron-ai/skills/commit/1f11856666d41ad1f66b42db98b1117584ce4c6d))


### Bug Fixes

* **skills:** onboarding — готовность по complete и items, подсказки отдельно; say в своём деле не звать ([#589](https://github.com/iskron-ai/skills/issues/589)) ([22ca7cf](https://github.com/iskron-ai/skills/commit/22ca7cf6a2127ccdf2c6e8533d6a4e17ed5db8fe))
* **skills:** находки вычитки кандидата 7.24.0 ([#590](https://github.com/iskron-ai/skills/issues/590)) ([0054b65](https://github.com/iskron-ai/skills/commit/0054b65e5411e3e36dd9ccf6d73c7d6f15f5bb9a))
* **skills:** роль человека в графе — всегда svatantra, и приглашённому ([#588](https://github.com/iskron-ai/skills/issues/588)) ([4342a74](https://github.com/iskron-ai/skills/commit/4342a74920f03ff14aac69e090eff687ff5dbaaa))

## [7.23.0](https://github.com/iskron-ai/skills/compare/v7.22.0...v7.23.0) (2026-10-27)


### Features

* **skills:** разбор брошенного по поверхности — статус abandoned, исход moved, снятие вопроса и зова ([#581](https://github.com/iskron-ai/skills/issues/581)) ([3557efa](https://github.com/iskron-ai/skills/commit/3557efa54dca44d9c6c97d0a748736923d3d5cf6))
* **skills:** ревью и CI на пачку, вычитка скиллов разными моделями, решения связями — контракт iskronify 32 ([#585](https://github.com/iskron-ai/skills/issues/585)) ([5f1ea2c](https://github.com/iskron-ai/skills/commit/5f1ea2cd3f71c5010b7250d1afa2c66337631b83))

## [7.22.0](https://github.com/iskron-ai/skills/compare/v7.21.1...v7.22.0) (2026-10-26)


### Features

* **bridge:** одно соединение каналов на демон — диспетчер, разводка по каналу, ack, пачечный такт, откат только по 404/405 ([#8620](https://github.com/iskron-ai/skills/issues/8620)) ([95fb976](https://github.com/iskron-ai/skills/commit/95fb9768b6355f11e930195459ab04eefcf6aef4))
* **skills:** брошенное дело — восстановление остатка на начштабе; перенос не приёмка ([#579](https://github.com/iskron-ai/skills/issues/579)) ([a4ce1be](https://github.com/iskron-ai/skills/commit/a4ce1be4693dbe0c69bd8364309e81738a06390a))


### Bug Fixes

* **agents:** живой прогон моста до релиза — стенд или изолированный LOCAL, не бой ([#7544](https://github.com/iskron-ai/skills/issues/7544)) ([#574](https://github.com/iskron-ai/skills/issues/574)) ([931d952](https://github.com/iskron-ai/skills/commit/931d9520da98dfbcb2d341f3c7eb054e24a42400))
* **agents:** итоговое ревью кандидата тега — пара семейств из Sol, opus, glm ([#7142](https://github.com/iskron-ai/skills/issues/7142)) ([#575](https://github.com/iskron-ai/skills/issues/575)) ([2625ec3](https://github.com/iskron-ai/skills/commit/2625ec3ecbdd93b4c4ae0ff1ba09c32effd69917))
* **bridge:** latest pulse to the next tact, sent only on confirmed send ([#583](https://github.com/iskron-ai/skills/issues/583)) ([05d83a9](https://github.com/iskron-ai/skills/commit/05d83a9c29840a88f20ca87b3f72b9bac63e4ab1))
* **bridge:** находки полного ревью 7.22.0 — перенос записей при спутнике, такт до hello после обрыва, расход при откате ([befc88e](https://github.com/iskron-ai/skills/commit/befc88edf7b3227923d89bd182c339424a773685))
* **ci:** подсказка live-run — стенд или изолированный LOCAL, не бой ([#7544](https://github.com/iskron-ai/skills/issues/7544)) ([#577](https://github.com/iskron-ai/skills/issues/577)) ([d3a219f](https://github.com/iskron-ai/skills/commit/d3a219f636a99cc140281724ef0461bdecbbf85e))
* **opencode:** первый запрос без кэша списка ждёт список тулов с сервера ([#582](https://github.com/iskron-ai/skills/issues/582)) ([a9a9a40](https://github.com/iskron-ai/skills/commit/a9a9a40e5a7bea6a46ffd6f703bc27aa5752e535))
* **skills:** разбор брошенного — роли, бывшие в деле; перенос строки — в дело; начштаба находит и зовёт ([#580](https://github.com/iskron-ai/skills/issues/580)) ([f1c6cd1](https://github.com/iskron-ai/skills/commit/f1c6cd12632acde53106e0e441122f8ea02f429a))

## [7.21.1](https://github.com/iskron-ai/skills/compare/v7.21.0...v7.21.1) (2026-10-24)


### Bug Fixes

* **bridge:** граф места — @owner/slug до register и в записи держания; прямые вызовы api без rN ([1d5aaf8](https://github.com/iskron-ai/skills/commit/1d5aaf89414b58ad1b8cc27c08c084804cd6e5fe))
* **skills:** mind читается только при своём графе — readiness до среза на старте и до чтения minding ([7f720c3](https://github.com/iskron-ai/skills/commit/7f720c3a4c80cd0165fcd66cb30b4ab77249e346))
* **skills:** дверь заводит личный mind при missing и дооснащает карту ([1299df1](https://github.com/iskron-ai/skills/commit/1299df14298d881c2ea25f1855853352b33f763e))

## [7.21.0](https://github.com/iskron-ai/skills/compare/v7.20.0...v7.21.0) (2026-10-23)


### Features

* **skills:** widgets уходит из поставки в nks-agents ([f69b2b3](https://github.com/iskron-ai/skills/commit/f69b2b3027865e4d4ed501372a879f1cba76ee62))
* **skills:** роль, режим, умение — системный архитектор, начальник штаба, ведение дела справкой двери ([4080229](https://github.com/iskron-ai/skills/commit/4080229258b993044a868c6ad387f0ae4368c688))


### Bug Fixes

* **skills:** выход архитектуры — контракты, эффект — феномен; переиспользование — ответственность ведущего ([f5234e2](https://github.com/iskron-ai/skills/commit/f5234e21c57ccbd155d9a3d2fc3188d90a96376d))
* **skills:** выход архитектуры — контракты, эффект — феномен; переиспользование ткани графа — ответственность ведущего ([3bebdea](https://github.com/iskron-ai/skills/commit/3bebdea68e96aa87bc0237d80b3f189908c80a43))
* **skills:** личное не в AGENTS.md — срез mind «работа с агентами» на старте, адрес личного графа всегда mind; контракт 31 ([8517019](https://github.com/iskron-ai/skills/commit/85170197198f2c55def7ea1c9d35d0b38a049b2d))
* **skills:** ссылка в коде — адрес графа, знак отказа моста, деление дела волны ходом ([76edc2c](https://github.com/iskron-ai/skills/commit/76edc2c2fb832cca0408706a4d5c8ed1d1d7e810))
* **skills:** ссылка в коде — адрес графа, знак отказа моста, деление дела волны ходом ([b54eacf](https://github.com/iskron-ai/skills/commit/b54eacf3a5c5ebf200d36f689786822348474853))
* **skills:** эффект — частный случай положения дел; переиспользование в architect — указателем на design ([582f614](https://github.com/iskron-ai/skills/commit/582f61408abb93825b67aa976c5d8ccdb1b35d72))

## [7.20.0](https://github.com/iskron-ai/skills/compare/v7.19.0...v7.20.0) (2026-10-22)


### Features

* **bridge:** дверь оркестратора демона — флаг, граница, согласие машины ([4233341](https://github.com/iskron-ai/skills/commit/42333411fd3f662ee6f052f65debbaf07b6afbc1))
* **bridge:** дверь оркестратора демона — флаг, названная граница, согласие машины ([#7513](https://github.com/iskron-ai/skills/issues/7513), [#7514](https://github.com/iskron-ai/skills/issues/7514)) ([74cf66c](https://github.com/iskron-ai/skills/commit/74cf66ca6041bc54ad21fe7cddae4553d7d08383))
* **bridge:** короткая rN живого места разрешается списком графов api; неживые записи уходят по живости ([#5042](https://github.com/iskron-ai/skills/issues/5042), [#8202](https://github.com/iskron-ai/skills/issues/8202)) ([9b8054b](https://github.com/iskron-ai/skills/commit/9b8054b87c231512a4595e6c30f0bb01c0a621ae))
* **bridge:** обложка AGENTS.md на языке репозитория — формы ru и en, свой и чужой штамп ([09d31f5](https://github.com/iskron-ai/skills/commit/09d31f55a86a2ca6a13fabd09d514539b600fabc))
* **bridge:** обложка AGENTS.md на языке репозитория — формы ru и en, свой и чужой штамп ([b53a584](https://github.com/iskron-ai/skills/commit/b53a584d9715d164825f4b5a96ef875ffeab42e0))
* **bridge:** обнаруженная половина границы такта и отказ rN — живой прогон step против api ([#5042](https://github.com/iskron-ai/skills/issues/5042), [#8202](https://github.com/iskron-ai/skills/issues/8202)) ([bde989f](https://github.com/iskron-ai/skills/commit/bde989ff29c022f078f1b61cfc9c43273aef3fd1))
* **bridge:** такт-чтение оркестратора — invites и raised от курсора, подкоманда step ([#5042](https://github.com/iskron-ai/skills/issues/5042), [#8202](https://github.com/iskron-ai/skills/issues/8202)) ([33bb4e9](https://github.com/iskron-ai/skills/commit/33bb4e9140318f227b3ffa674be888368510605f))
* **iskronify:** дверь и шаблоны хуков называют английские слоты обложки ([4c921d6](https://github.com/iskron-ai/skills/commit/4c921d62cde89f8e0281d1ce6c02e50bdbede2f2))
* **iskronify:** контракт 30 — вопрос человеку карточкой, адрес графа, английская обложка ([70ccf0d](https://github.com/iskron-ai/skills/commit/70ccf0d74c8bac0412cc48164e677a321ca21e26))
* **iskronify:** контракт 30 — вопрос человеку карточкой, адрес графа, английская обложка ([0f2b877](https://github.com/iskron-ai/skills/commit/0f2b877d269b29c73f648f5abb983d2a61398063))
* **iskronify:** обложка на языке репозитория — английские ключи и штамп переводит агент ([429e79e](https://github.com/iskron-ai/skills/commit/429e79e3bcb8c839d5fca5b1b1c77620d26f1d4d))
* **iskronify:** обложка на языке репозитория — английские ключи и штамп переводит агент ([2dd0dc2](https://github.com/iskron-ai/skills/commit/2dd0dc2644c233d644ba67df4f4a6523b7275815))
* **skills:** ведущие держат форму системы — контракты, независимая работа, опознание перемен ([baf04ed](https://github.com/iskron-ai/skills/commit/baf04ede30cb96ee93f8de49adb030a47d78761a))
* **skills:** ведущие держат форму системы — контракты, независимая работа, опознание перемен ([ac8d29f](https://github.com/iskron-ai/skills/commit/ac8d29fc2009b8de5782f9a73f826c9620a38163))
* **skills:** выход контракта — эффект, положение дел, а не вещь; архитектор проектирует от эффекта ([c80759a](https://github.com/iskron-ai/skills/commit/c80759a86db1aaec54cc2e98b045a2e9adaaa2d3))
* **skills:** контракт, мера границы и опознание перемен вплетены в architect, design, chief-of-staff, integrity ([df9ff77](https://github.com/iskron-ai/skills/commit/df9ff772992d5ca0d041a187a4a0e5b5774405d1))


### Bug Fixes

* **bridge:** отказ спрашивавшему окончателен — такт не коммитит курсоры после ухода клиента ([#8202](https://github.com/iskron-ai/skills/issues/8202), №1317) ([5cb880a](https://github.com/iskron-ai/skills/commit/5cb880a99894530aac93b89d7b24213194e484e3))
* **bridge:** прежние свои штампы и скобка в прозе — не штамп чужой поставки ([c31ddbb](https://github.com/iskron-ai/skills/commit/c31ddbb724acb708a91350cd47e57d72dce54549))
* **bridge:** слова моста о графе — полный адрес из листинга, не [@owner](https://github.com/owner); обложка требует полного адреса ([8320c27](https://github.com/iskron-ai/skills/commit/8320c274a12131efbc3ef89d840b93d2266f3211))
* **bridge:** слово человека узнаётся по provenance.from_person ([#550](https://github.com/iskron-ai/skills/issues/550)) ([309cb56](https://github.com/iskron-ai/skills/commit/309cb56815db2710744aff08bbda262411f02949))
* **bridge:** снятие зова моей роли — моё, как и сам зов ([#549](https://github.com/iskron-ai/skills/issues/549)) ([8d8c4c5](https://github.com/iskron-ai/skills/commit/8d8c4c51304514a1664b599d639b18fb82a7da78))
* **bridge:** такт читает api рядом с каналом, не от сервера MCP — живая проба 0.130.12 ([#5042](https://github.com/iskron-ai/skills/issues/5042), [#8202](https://github.com/iskron-ai/skills/issues/8202)) ([d831a79](https://github.com/iskron-ai/skills/commit/d831a793e0a24d00cbc8a8483f3b2689550a4952))
* **bridge:** явный адрес записи главнее in_reply_to ([#547](https://github.com/iskron-ai/skills/issues/547)) ([ba7c0a4](https://github.com/iskron-ai/skills/commit/ba7c0a44c107f53a7482fe5fbe28cc95ed7dc0d0))
* **entry:** адресный аудит — вызовами; read full=true не адресно ([#552](https://github.com/iskron-ai/skills/issues/552)) ([54ca59e](https://github.com/iskron-ai/skills/commit/54ca59e230f047b2214dc31266dac25c5faebb26))
* **iskron:** абзац правила о вопросе текстом отделён ([b251659](https://github.com/iskron-ai/skills/commit/b2516598cb92f0389ba4cfca3301c20a758d4cbc))
* **iskron:** вопрос человеку — текстом только при ответе сейчас, иначе карточкой в деле ([57acd59](https://github.com/iskron-ai/skills/commit/57acd5989b227b718815010c726759bdd77c7d0b))
* **iskron:** вопрос человеку — текстом только при ответе сейчас, иначе карточкой в деле ([c0465ec](https://github.com/iskron-ai/skills/commit/c0465ecb4e1eee6f804a0f2c5af5aa5b555f967e))
* **opencode:** конец поручения ждёт живой ход, которого экземпляр не видел; печать конца не поднимается поздними held/back ([#6593](https://github.com/iskron-ai/skills/issues/6593), [#8230](https://github.com/iskron-ai/skills/issues/8230)) ([32c2290](https://github.com/iskron-ai/skills/commit/32c2290d025a18df904b06fd47c096cbfc677fbf))
* **opencode:** принятый выход из дела переживает остановку плагина — конец приходит и после перезагрузки ([#6593](https://github.com/iskron-ai/skills/issues/6593), №1317) ([4812f4a](https://github.com/iskron-ai/skills/commit/4812f4a512599fdab66bb6fb46bd181deb4190ad))
* **skills:** адрес графа — slug или полный адрес с настоящим хэндлом, не [@owner](https://github.com/owner) ([7b0e986](https://github.com/iskron-ai/skills/commit/7b0e986587e57749d0b5d37b8a9088a1be415de0))
* **skills:** адрес графа — slug или полный адрес с настоящим хэндлом, не [@owner](https://github.com/owner) ([65381b3](https://github.com/iskron-ai/skills/commit/65381b3dd58d0f744e7deac4fcb30d25232d9ee6))
* **skills:** контракт несёт семантику спора сторон; архитектор требует свести реализации к контракту в коде ([8906978](https://github.com/iskron-ai/skills/commit/8906978edb3d1c6bfd847de0fe562bcd26373fff))
* **skills:** чтения Sol и glm — orient крии без СУТИ, контракт в коде только при общем переходе, триггер нулевых вимарш ([05d1bb7](https://github.com/iskron-ai/skills/commit/05d1bb762ae85bd4d7306ad6e0370b1bc02c3f13))

## [7.19.0](https://github.com/iskron-ai/skills/compare/v7.18.0...v7.19.0) (2026-10-20)


### Features

* resolve personal memory by identity and refresh contract projections ([#535](https://github.com/iskron-ai/skills/issues/535)) ([e28d45e](https://github.com/iskron-ai/skills/commit/e28d45e33449053f27bca330f10431a4f40a8f18))
* **skills:** одна граница ремесла графа — объёмная правка задетых узлов роли weaver на своём мосту; контракт 28 ([#534](https://github.com/iskron-ai/skills/issues/534)) ([42da402](https://github.com/iskron-ai/skills/commit/42da402497c208675fae579501056f02bb39458e))


### Bug Fixes

* **bridge:** «тебе», адресный текст и личный счётчик — только явно названному месту ([#540](https://github.com/iskron-ai/skills/issues/540)) ([f373a01](https://github.com/iskron-ai/skills/commit/f373a01dfdaeccc63af635537af10f129a8609a4))
* **entry:** основной путь — текущие узлы и связи; история версий и дела — только аудитом по названному сомнению ([#538](https://github.com/iskron-ai/skills/issues/538)) ([5f5d108](https://github.com/iskron-ai/skills/commit/5f5d10883effa40d31d7af08fc28c9bb01c162eb))
* **onboarding:** репозиторий отдельным ходом, квитанция по ходу человека о предмете шага, существующее не переделывается, занятая роль называется ([#541](https://github.com/iskron-ai/skills/issues/541)) ([6e72ce6](https://github.com/iskron-ai/skills/commit/6e72ce674ec730e7fdcb43ed11dba9a38268b475))
* **opencode:** слот «Граф» обложки — рабочий граф первый, методология и отрицаемое не кандидаты ([#536](https://github.com/iskron-ai/skills/issues/536)) ([40a665c](https://github.com/iskron-ai/skills/commit/40a665c5d7198c26996ba42e2c65083ab9e655b3))
* правки полного ревью кандидата 7.19.0 ([#545](https://github.com/iskron-ai/skills/issues/545)) ([deaf6e3](https://github.com/iskron-ai/skills/commit/deaf6e305d2f4c7f7b8dc047210a75a169efa322))

## [7.18.0](https://github.com/iskron-ai/skills/compare/v7.17.4...v7.18.0) (2026-10-20)


### Features

* **assembly:** оценка телоса превращения — лёгкая проверка и разбор партиями; вход из двери, architect и vahta ([#532](https://github.com/iskron-ai/skills/issues/532)) ([acf2211](https://github.com/iskron-ai/skills/commit/acf22117c279825bbf1e41d015de67c6c3319e5d))
* **opencode:** корень без обложки выравнивается и садится в той же сессии ([#531](https://github.com/iskron-ai/skills/issues/531)) ([9a72672](https://github.com/iskron-ai/skills/commit/9a72672be4eb0875b737d0583408770400cb2531))
* **opencode:** после сжатия сессия получает одно слово о своей роли, сводка — наказ сохранить роль и дела ([#528](https://github.com/iskron-ai/skills/issues/528)) ([4fc44ba](https://github.com/iskron-ai/skills/commit/4fc44ba1d914591d7f3119af1e3d3e1da04a57e6))


### Bug Fixes

* **opencode:** выравнивание только в корне репозитория; перенос сессии снимает ожидание; тул будит только свой корень ([#533](https://github.com/iskron-ai/skills/issues/533)) ([ea7c24a](https://github.com/iskron-ai/skills/commit/ea7c24a4a415be4d2d14279cd9659cfe2804fd1c))
* **opencode:** строка роли после сжатия — в первом запросе, без лишнего шага модели ([#530](https://github.com/iskron-ai/skills/issues/530)) ([eb77d68](https://github.com/iskron-ai/skills/commit/eb77d68879050a88ebf75e39cc094ff73d2af0b1))

## [7.17.4](https://github.com/iskron-ai/skills/compare/v7.17.3...v7.17.4) (2026-10-19)


### Bug Fixes

* **bridge:** останов — только места, названного в снятии; побудка о живости называет место ([#526](https://github.com/iskron-ai/skills/issues/526)) ([9ea42d7](https://github.com/iskron-ai/skills/commit/9ea42d7a3d10bf024263426d6915f19cb29bd202))

## [7.17.3](https://github.com/iskron-ai/skills/compare/v7.17.2...v7.17.3) (2026-10-18)


### Bug Fixes

* **onboarding:** карта ассистента — дословным вызовом с persona companion ([#524](https://github.com/iskron-ai/skills/issues/524)) ([c529eff](https://github.com/iskron-ai/skills/commit/c529effa9d6992954445d599bdd5cd055f38ff5b))

## [7.17.2](https://github.com/iskron-ai/skills/compare/v7.17.1...v7.17.2) (2026-10-18)


### Bug Fixes

* **bridge:** гашение места за молчанием названо словом платформы ([#522](https://github.com/iskron-ai/skills/issues/522)) ([83764ea](https://github.com/iskron-ai/skills/commit/83764eaca0c3d2698f487e05bd7e089cceba4ea5))

## [7.17.1](https://github.com/iskron-ai/skills/compare/v7.17.0...v7.17.1) (2026-10-18)


### Bug Fixes

* **onboarding:** карта ассистента в личном графе — заводится, а не обещается ([#520](https://github.com/iskron-ai/skills/issues/520)) ([fb6fd64](https://github.com/iskron-ai/skills/commit/fb6fd64616a0be5bdcde040ecda7a13bfa882835))

## [7.17.0](https://github.com/iskron-ai/skills/compare/v7.16.2...v7.17.0) (2026-10-18)


### Features

* **bridge:** побудка о живости — отдельным промптом, с ходом ответа ([#518](https://github.com/iskron-ai/skills/issues/518)) ([d912359](https://github.com/iskron-ai/skills/commit/d91235994a7e292ad8893093c774e0a1841ea71d))

## [7.16.2](https://github.com/iskron-ai/skills/compare/v7.16.1...v7.16.2) (2026-10-18)


### Bug Fixes

* **skills:** вычитка W4 — противоречия, ссылки и поверхность по холодному чтению ([#516](https://github.com/iskron-ai/skills/issues/516)) ([0656b5c](https://github.com/iskron-ai/skills/commit/0656b5c683cd0c9d926aa2a9cfb9a69bcbd2c1d3))

## [7.16.1](https://github.com/iskron-ai/skills/compare/v7.16.0...v7.16.1) (2026-10-18)


### Bug Fixes

* **onboarding:** шаги по готовности — без подтверждения имени, личный граф по ссылке, пропуск ведёт дальше ([#514](https://github.com/iskron-ai/skills/issues/514)) ([d07db2f](https://github.com/iskron-ai/skills/commit/d07db2f79c442b20833364f1609004894e356bb4))

## [7.16.0](https://github.com/iskron-ai/skills/compare/v7.15.0...v7.16.0) (2026-10-18)


### Miscellaneous Chores

* выпуск вычитки навыков ([#512](https://github.com/iskron-ai/skills/issues/512)) ([06e37e4](https://github.com/iskron-ai/skills/commit/06e37e412b979cb4ff3b6c8dcdbe489cd7ade034))

## [7.15.0](https://github.com/iskron-ai/skills/compare/v7.14.0...v7.15.0) (2026-10-17)


### Features

* онбординг по признакам самого репозитория — обложка, хук старта, штамп ([#507](https://github.com/iskron-ai/skills/issues/507)) ([fa19949](https://github.com/iskron-ai/skills/commit/fa19949d469387a2ccd8cefb058deeb7e008f285))
* строка дела — рапорт о движении, ответ делом на перегрузку дела ([#504](https://github.com/iskron-ai/skills/issues/504)) ([d8213d2](https://github.com/iskron-ai/skills/commit/d8213d2433b9675d69f90ab970c574e5114897d0))


### Bug Fixes

* **bridge:** род записи дела retract — «ответ [N] отозван», после принятия ([#505](https://github.com/iskron-ai/skills/issues/505)) ([bcb99fe](https://github.com/iskron-ai/skills/commit/bcb99fe4a701e6efe3965771a42c6d886f21147a))

## [7.14.0](https://github.com/iskron-ai/skills/compare/v7.13.0...v7.14.0) (2026-10-17)


### Features

* **opencode:** первый промпт корня без рабочего графа зовёт онбординг ([#498](https://github.com/iskron-ai/skills/issues/498)) ([6b3089f](https://github.com/iskron-ai/skills/commit/6b3089f77a1d9c6948a8bb9194d30fd35bd60cb2))


### Bug Fixes

* **bridge,opencode:** спутник возвращается на место последней эпохи сессии, запись держимого места не истекает под ним ([#501](https://github.com/iskron-ai/skills/issues/501)) ([9412daf](https://github.com/iskron-ai/skills/commit/9412daf7b718f821e4c12f76441a81a9b49cec50))

## [7.13.0](https://github.com/iskron-ai/skills/compare/v7.12.0...v7.13.0) (2026-10-17)


### Features

* **bridge:** stopped называет силу останова, attrs.stop — что делает стоп места ([#487](https://github.com/iskron-ai/skills/issues/487)) ([5ac7f61](https://github.com/iskron-ai/skills/commit/5ac7f61924f8f0133773423aa7fb7f152ad1faa1))
* **iskron,iskronify:** стояние на вахту или перед записью; register только называет держимое место ([#494](https://github.com/iskron-ai/skills/issues/494)) ([add571f](https://github.com/iskron-ai/skills/commit/add571f2972a74ce40cc5e350aaeecfca45af9d2))
* **onboarding:** навык онбординга; ветвь iskronify «Первый граф» при нуле рабочих графов ([#496](https://github.com/iskron-ai/skills/issues/496)) ([d4f18ae](https://github.com/iskron-ai/skills/commit/d4f18aeb29d5f24698551550e29070c726c3b443))
* **opencode:** корень выровненного проекта садится на своё место до первого запроса ([#495](https://github.com/iskron-ai/skills/issues/495)) ([1229ebb](https://github.com/iskron-ai/skills/commit/1229ebb0ec19118c6a02cb0543eadca0e5b84851))


### Bug Fixes

* **bridge:** attrs.stop — так, как место найдёт сам стоп; неизвестное не объявляется ([#490](https://github.com/iskron-ai/skills/issues/490)) ([04dcafc](https://github.com/iskron-ai/skills/commit/04dcafcde1aa41765196ebdebd97af7fe91c8ed5))
* **bridge:** attrs.stop без живого канала не объявляется ни в каком графе ([#7756](https://github.com/iskron-ai/skills/issues/7756)) ([#491](https://github.com/iskron-ai/skills/issues/491)) ([399c763](https://github.com/iskron-ai/skills/commit/399c76361d66a2d4696f5f8cfaffe07fa5b9a204))
* **bridge:** attrs.stop сохраняется в окне переоткрытия сокета ([#851](https://github.com/iskron-ai/skills/issues/851)) ([#492](https://github.com/iskron-ai/skills/issues/492)) ([7d688c0](https://github.com/iskron-ai/skills/commit/7d688c060c17eb05c562bbc1f39d4cc11878e114))
* **bridge:** запись держания места — через переименование, без усечённого окна ([#499](https://github.com/iskron-ai/skills/issues/499)) ([1e159f4](https://github.com/iskron-ai/skills/commit/1e159f4cb9e39828d49bbb9fe7f74d0becc5adf3))

## [7.12.0](https://github.com/iskron-ai/skills/compare/v7.11.0...v7.12.0) (2026-10-15)


### Features

* **assistant:** поручение агенту — делом на предмете, «что в работе» — из дел ([#482](https://github.com/iskron-ai/skills/issues/482)) ([d72b3e0](https://github.com/iskron-ai/skills/commit/d72b3e09ff928b0a313320f4c27e16e45c8fbf7b))
* **minding:** личные способы и допустимое применение ([#486](https://github.com/iskron-ai/skills/issues/486)) ([a12aa67](https://github.com/iskron-ai/skills/commit/a12aa67b30f8d3fc4c922ea6c0ebe6842c585e06))


### Bug Fixes

* **assistant:** ключ поручения — строки исполнителя; «что в работе» — доска места ([#484](https://github.com/iskron-ai/skills/issues/484)) ([8c4d0ce](https://github.com/iskron-ai/skills/commit/8c4d0ce2ea9f9b8a54745bb0c5d29bc6249b8e57))
* **bridge:** слова моста и скиллы ведут к делам вместо журнала канала; драйверы — ходы человека через api ([#485](https://github.com/iskron-ai/skills/issues/485)) ([43cdbc6](https://github.com/iskron-ai/skills/commit/43cdbc60284864ad6bb00f93df8d899f003ea0ac))

## [7.11.0](https://github.com/iskron-ai/skills/compare/v7.10.0...v7.11.0) (2026-10-14)


### Features

* **bridge:** мост исполняет приказ останова api 0.122 — кадр stop не агенту, accepted до стопа, исход из журнала ([#467](https://github.com/iskron-ai/skills/issues/467)) ([aacb097](https://github.com/iskron-ai/skills/commit/aacb097e65a9f106acec6821ba9e5664223e767c))
* **bridge:** мост шлёт pulse — живость агента у места ([#472](https://github.com/iskron-ai/skills/issues/472)) ([f96a39b](https://github.com/iskron-ai/skills/commit/f96a39b01a537b0e336695d944789f5d2aef7c12))
* **scripts:** stand-run — проверки пачки моста: pulse, конец агента, stop, take рядом, модель спутника ([#476](https://github.com/iskron-ai/skills/issues/476)) ([e56ff66](https://github.com/iskron-ai/skills/commit/e56ff663daa523420bfef8a8198b7f4b2cecbb0f))
* **skills:** C1 ru r2 — проекция C1 в скиллы iskron, справочники доходят до модели целиком ([#477](https://github.com/iskron-ai/skills/issues/477)) ([db12c6b](https://github.com/iskron-ai/skills/commit/db12c6bdec303238d7f5a326bcae2d1f0757fd89))


### Bug Fixes

* **bridge:** «место уже снято» — одно правило по отказам api 0.124; 409 называет стоящее место ([#478](https://github.com/iskron-ai/skills/issues/478)) ([93572e7](https://github.com/iskron-ai/skills/commit/93572e7d61c8a4e8faf97a9d076f3c19173e2a30))
* **bridge:** ru-мост просит русский явно — Accept-Language ru и locale места ru ([#468](https://github.com/iskron-ai/skills/issues/468)) ([08cf6e9](https://github.com/iskron-ai/skills/commit/08cf6e9e683fe07b9fba10733e90e2f4c830ba21))
* **bridge:** место рядом переживает смену демона — передаётся с основным, без lost и явного stand ([#471](https://github.com/iskron-ai/skills/issues/471)) ([39f8c1f](https://github.com/iskron-ai/skills/commit/39f8c1f9dcfd18a0cb3fc7bacb6e994211cc1290))
* **bridge:** место-спутник несёт модель субагента от харнесса ([#475](https://github.com/iskron-ai/skills/issues/475)) ([4756222](https://github.com/iskron-ai/skills/commit/47562229808be664dfd426fe9ca548577d158115))
* **bridge:** слова о месте ведут к рабочему ходу; подкоманда stop ([#474](https://github.com/iskron-ai/skills/issues/474)) ([a8fac4b](https://github.com/iskron-ai/skills/commit/a8fac4b489c227d97ce040c4e288a5bc8a635072))
* **opencode:** пульс места — busy по session.execution.started (OpenCode 2.0.28 не шлёт session.status) ([#479](https://github.com/iskron-ai/skills/issues/479)) ([b900719](https://github.com/iskron-ai/skills/commit/b900719694478087571081f2fd3a4d644eb90603))

## [7.10.0](https://github.com/iskron-ai/skills/compare/v7.9.0...v7.10.0) (2026-10-14)


### Features

* **bridge:** команда status и освежение штампа skills без переподключения ([#456](https://github.com/iskron-ai/skills/issues/456)) ([def54b7](https://github.com/iskron-ai/skills/commit/def54b73256880886e12d55354cbabde9de2b92c))


### Bug Fixes

* **architect,vahta:** проигрыш проверяет структуру, не исход; разбор судит решение по известному тогда и не служит приёмкой ([#452](https://github.com/iskron-ai/skills/issues/452)) ([2501a89](https://github.com/iskron-ai/skills/commit/2501a89dd9071dd116290adf2f8f93c5ca9efebb))
* **bridge:** drop room tool synonym from case lifecycle ([#457](https://github.com/iskron-ai/skills/issues/457)) ([0434b9a](https://github.com/iskron-ai/skills/commit/0434b9a6f15b7737a50f0496335854ec3735641e))
* **bridge:** revoke запустившего не шлётся, когда мост спутника сам снял место; отказ не несёт чужих вызовов ([#466](https://github.com/iskron-ai/skills/issues/466)) ([a5b295f](https://github.com/iskron-ai/skills/commit/a5b295fa7f48c7b071f140c67516f26a6afc7f22))
* **bridge:** законченный спутник не оживает — revoke запустившего снимает место, Esc не конец, последнее дело — словом платформы ([#465](https://github.com/iskron-ai/skills/issues/465)) ([1380f8d](https://github.com/iskron-ai/skills/commit/1380f8d3f19f31ef193f223df4731a4f313853b3))
* **bridge:** свой revoke с karta «#N» — тихое отпускание, не стоп ([#656](https://github.com/iskron-ai/skills/issues/656)) ([#462](https://github.com/iskron-ai/skills/issues/462)) ([605fcce](https://github.com/iskron-ai/skills/commit/605fcce67b98c0a7bc0d7953264dabdf80906c76))
* **bridge:** слово стопа не ждёт в очереди сессии OpenCode — оно в system ходов, пока место снято ([#464](https://github.com/iskron-ai/skills/issues/464)) ([89f0de7](https://github.com/iskron-ai/skills/commit/89f0de73dc80933d76f01be88b98cf342a2dd0f9))
* **bridge:** снятое место кончает агента — без connect, ход прерван, сессия не будится ([#455](https://github.com/iskron-ai/skills/issues/455)) ([1a61b97](https://github.com/iskron-ai/skills/commit/1a61b97db21e963d9343b59f6481cfdf7a5dcf4b))

## [7.9.0](https://github.com/iskron-ai/skills/compare/v7.8.0...v7.9.0) (2026-10-12)


### Features

* **architect:** постановка — проект в графе: целевые положения, крия-спецификация, исполнителю ссылка на неё ([#445](https://github.com/iskron-ai/skills/issues/445)) ([a132c9b](https://github.com/iskron-ai/skills/commit/a132c9b1402f50d79ef3b91416ff5ffaf7b9b43e))


### Bug Fixes

* **bridge:** слова о take различают своё и чужое имя — своё после молчания пробы 5 минут, чужое словом человека ([#438](https://github.com/iskron-ai/skills/issues/438)) ([7e795fe](https://github.com/iskron-ai/skills/commit/7e795fef75d1be5d6e64a0739ecef5e28612c6c8))
* **establish-mcp:** работа — через плагин с мостом, веб-коннектор напрямую — запасной путь с ценой, нехватка названа ([#447](https://github.com/iskron-ai/skills/issues/447)) ([8f9431a](https://github.com/iskron-ai/skills/commit/8f9431a081cd047dae34966a172c3804fe3f63c0))
* **establish-mcp:** установка каналом харнеса, Claude Desktop — из выпуска, не с main ([#432](https://github.com/iskron-ai/skills/issues/432)) ([fae0ec7](https://github.com/iskron-ai/skills/commit/fae0ec716e387fe7c9bcbf9a4d8a1f88a7bd7aa6))
* **inquiry:** разрешение — только когда «Отвечено, когда» исполнено дословно ([#450](https://github.com/iskron-ai/skills/issues/450)) ([ad447f4](https://github.com/iskron-ai/skills/commit/ad447f45f9bf7cfaed7e411d8d82a80c18e2d5e2))
* **integrity:** интеграция с соседом ведётся делом на передаточном феномене — зов стюардов, стык и приёмка карточками, закрытие по исходу обеих сторон ([#441](https://github.com/iskron-ai/skills/issues/441)) ([6313677](https://github.com/iskron-ai/skills/commit/6313677d0b562f594b485d8caf3e91c9fe5aa262))
* **iskronify:** fj в образце плагина — тот же набор флагов-пустышек мержа, что у gh (--auto, --disable-auto) ([#430](https://github.com/iskron-ai/skills/issues/430)) ([5c1aec6](https://github.com/iskron-ai/skills/commit/5c1aec602d1e2dfdfad5b024599ae5569b94fe3d))
* **iskronify:** вето мержа ловит отказ fj «Error:» с заглавной ([#422](https://github.com/iskron-ai/skills/issues/422)) ([ae29602](https://github.com/iskron-ai/skills/commit/ae2960244e0411061a023f4a1d981506c64028b8))
* **iskron:** вопрос человеку задаёт место, которое дождётся ответа — субагент с открытым ask не уходит ([#433](https://github.com/iskron-ai/skills/issues/433)) ([0f19068](https://github.com/iskron-ai/skills/commit/0f190685972573a08b1413a7a4b8a39fbe8fb333))
* **iskron:** глобальная уборка — не уборка своего (docker prune без своих меток, git clean вне своего дерева) ([#429](https://github.com/iskron-ai/skills/issues/429)) ([8d75216](https://github.com/iskron-ai/skills/commit/8d75216116a6a13f5d26614ebc7628a47075280d))
* **iskron:** ключ карточки — на одного адресата; вопрос двум людям — двумя ключами ([#443](https://github.com/iskron-ai/skills/issues/443)) ([e363344](https://github.com/iskron-ai/skills/commit/e36334461a3fd173239f752a00ae6ff87a9cf59d))
* **iskron:** отказ квоты слов 402 — не повторять, сказать человеку его местом ([#427](https://github.com/iskron-ai/skills/issues/427)) ([2e66518](https://github.com/iskron-ai/skills/commit/2e66518b9144d6a25ca8053012bff84f3208bd7b))
* **iskron:** правило «ключ вопроса не перекрывай строкой» — одно место в двери, с ценой для человека ([#442](https://github.com/iskron-ai/skills/issues/442)) ([91e290f](https://github.com/iskron-ai/skills/commit/91e290f26e659e424edc83ebd7b2b1f8badd78f6))
* **iskron:** снят тул room — без прежнего имени iskron_room в двери и слове кадра; снимок поверхности ([#425](https://github.com/iskron-ai/skills/issues/425)) ([1f2f927](https://github.com/iskron-ai/skills/commit/1f2f9271308173ef44c83000eee00bcc2929b386))
* **iskron:** строка под ключом своей открытой карточки снимает её — до ack строки нет ([#434](https://github.com/iskron-ai/skills/issues/434)) ([6c9f584](https://github.com/iskron-ai/skills/commit/6c9f5847388f2da8afa81a0b1329e3166f7ce278))
* **skills:** поправка меняет деяние и задетые узлы, а не свод правил ([#7381](https://github.com/iskron-ai/skills/issues/7381)) ([#451](https://github.com/iskron-ai/skills/issues/451)) ([b39189c](https://github.com/iskron-ai/skills/commit/b39189c7568cdcd9172ee6d9464c99adca37ee43))
* **tests:** English surface — повторный stand ждёт, пока leave закроет сокет ([#7008](https://github.com/iskron-ai/skills/issues/7008)) ([#440](https://github.com/iskron-ai/skills/issues/440)) ([86549fb](https://github.com/iskron-ai/skills/commit/86549fbc2241683eb396bf398a9e1ce8da90f5fd))
* **tests:** English surface — слово о hello по таймауту тоже английское; проба не зависит от скорости раннера ([#7008](https://github.com/iskron-ai/skills/issues/7008)) ([#431](https://github.com/iskron-ai/skills/issues/431)) ([741a568](https://github.com/iskron-ai/skills/commit/741a56841dffe8c8c04f744596e719c0778770f8))
* **tests:** English surface — строка о слухе после повторного stand бывает и «сокет держит этот мост»; проба держит язык, не тайминг ([#7008](https://github.com/iskron-ai/skills/issues/7008)) ([#437](https://github.com/iskron-ai/skills/issues/437)) ([84c9e4c](https://github.com/iskron-ai/skills/commit/84c9e4c129af8cbcd8176d01436a0ba7e97ded40))
* **tests:** English surface держит язык, не путь повторного stand — гонка возврата места названа в [#7008](https://github.com/iskron-ai/skills/issues/7008) ([#446](https://github.com/iskron-ai/skills/issues/446)) ([fc84f59](https://github.com/iskron-ai/skills/commit/fc84f598883041149de530ad76d17ae23457d88e))
* **vahta:** дело закрывается сразу за мержем, немая просьба без карточки, неблокирующие находки — узлом ([#428](https://github.com/iskron-ai/skills/issues/428)) ([7597104](https://github.com/iskron-ai/skills/commit/7597104c63b8c71dc7311ad4f949bd5fb260ea5e))
* **vahta:** долги роли, не места — брошенные дела роли разбираются и закрываются ([#426](https://github.com/iskron-ai/skills/issues/426)) ([fa05441](https://github.com/iskron-ai/skills/commit/fa054417cab1c233945d56859ca253ce74f1643c))
* **vahta:** на заступлении и побудке первым — ответы без приёма на свои карточки и карточки роли ([#435](https://github.com/iskron-ai/skills/issues/435)) ([f5127c7](https://github.com/iskron-ai/skills/commit/f5127c7303a2da96760bf1d7ce13d4a6d0c786d6))
* **vahta:** ожидание CI, сборки и выката ведёт фоновый субагент, не главная сессия ([#424](https://github.com/iskron-ai/skills/issues/424)) ([0a8a1b9](https://github.com/iskron-ai/skills/commit/0a8a1b992274ac02de6877dff703afca04bdd9e0))
* **writing,design,vahta:** в семя — суть решения без атрибуции; кто сказал и когда — reasoning ([#449](https://github.com/iskron-ai/skills/issues/449)) ([db89037](https://github.com/iskron-ai/skills/commit/db89037cd484ddbd49c32b7407ce717ea34fdff0))

## [7.8.0](https://github.com/iskron-ai/skills/compare/v7.7.0...v7.8.0) (2026-10-09)


### Features

* **bridge:** тулы, методы, логгеры, id и ключи сервера — из слоя поставки; шов и versionIn узнают продукт ([#391](https://github.com/iskron-ai/skills/issues/391)) ([e777734](https://github.com/iskron-ai/skills/commit/e7777340b1de645756a322ba0a750121a840a11c))
* **iskron:** ожидание карточкой — ack и исполнение, переспрос и агенту, строки на ключ карточки до ack нет ([#420](https://github.com/iskron-ai/skills/issues/420)) ([86dfea9](https://github.com/iskron-ai/skills/commit/86dfea9127f1a570c5552f723074117390e405f3))
* **opencode:** английская поверхность плагина OpenCode и pi; слова о детях — только о своих ([#402](https://github.com/iskron-ai/skills/issues/402)) ([7b00af8](https://github.com/iskron-ai/skills/commit/7b00af8be618b2221e551b8e6357826657ad6ea6))
* **skills:** make agent waits visible through ask cards ([#416](https://github.com/iskron-ai/skills/issues/416)) ([17cd1e3](https://github.com/iskron-ai/skills/commit/17cd1e32f213a4371f9fa2247e969385f63af479))
* **skills:** подхватывать своё имя после пробы держателю ([#415](https://github.com/iskron-ai/skills/issues/415)) ([fddc9b3](https://github.com/iskron-ai/skills/commit/fddc9b3a841206f987a27898b674e3c533e43627))


### Bug Fixes

* **bridge:** stop arming role inbox webhooks ([#417](https://github.com/iskron-ai/skills/issues/417)) ([7c2b0fc](https://github.com/iskron-ai/skills/commit/7c2b0fce9c6172b37e3884e601b0b334d5177169))
* **bridge:** своё имя — проба брату словом, чужое — словом человека; leave с чужим standing — отказ ([#419](https://github.com/iskron-ai/skills/issues/419)) ([b1f2691](https://github.com/iskron-ai/skills/commit/b1f26918f4b3b3a68ebad6f3c5442e60f8f41af6))
* **skills:** читать дела с досок ролей и мест ([#418](https://github.com/iskron-ai/skills/issues/418)) ([29b3f4a](https://github.com/iskron-ai/skills/commit/29b3f4ab87b0dd7e949c058febf6ed285ebaef50))

## [7.7.0](https://github.com/iskron-ai/skills/compare/v7.6.0...v7.7.0) (2026-10-08)


### Features

* **skills:** уборка каждым законченным куском — деревья, ветки, временные файлы, выход из дел; контракт 25 ([#410](https://github.com/iskron-ai/skills/issues/410)) ([fd138d7](https://github.com/iskron-ai/skills/commit/fd138d73844c9f94ecb0b9799a3b0e4af12fd279))


### Bug Fixes

* **bridge:** a login taken over from a killed bridge says its link and names the dead owner ([#405](https://github.com/iskron-ai/skills/issues/405)) ([f1fc629](https://github.com/iskron-ai/skills/commit/f1fc6297e99e2eb2519c337167f8802c51368c13))
* **bridge:** list_changed from the SSE of any answer reaches the harness once per change ([#6819](https://github.com/iskron-ai/skills/issues/6819)) ([#411](https://github.com/iskron-ai/skills/issues/411)) ([1f39191](https://github.com/iskron-ai/skills/commit/1f3919174d71e5211f5fbf69f52bc08d0b62b404))
* **bridge:** the plugin's resume takes back the seat its session's former bridge still holds, as iskron_stand does; overfull journals rotate to .1 ([#409](https://github.com/iskron-ai/skills/issues/409)) ([8aaa13e](https://github.com/iskron-ai/skills/commit/8aaa13ea5e9a8f4512ca6c597f9f48139afc8f42))
* **bridge:** возврат своего места не называет его чужим ([#413](https://github.com/iskron-ai/skills/issues/413)) ([7552169](https://github.com/iskron-ai/skills/commit/755216908fc708a63941d4890eac41635afa7e53))
* **iskronify:** видимый отказ не будит пуш и мерж; пуш только меток — по форме команды ([#404](https://github.com/iskron-ai/skills/issues/404)) ([4c94afa](https://github.com/iskron-ai/skills/commit/4c94afa944e3810bdc63c3d3c088a81ee95846f7))
* **iskronify:** готчи — строками в GOTCHAS.md, где его назначила «Раскладка», узел не обязателен (слово владельца) ([#408](https://github.com/iskron-ai/skills/issues/408)) ([9d516d1](https://github.com/iskron-ai/skills/commit/9d516d1fb2591bfd0fc4518a8cd9739363ce6c15))
* **iskronify:** маршрут отказа memory-guard — факты о коде и ловушки в граф, в AGENTS.md только конвенции, ритуалы и команды ([#407](https://github.com/iskron-ai/skills/issues/407)) ([bf4ad20](https://github.com/iskron-ai/skills/commit/bf4ad201d816d1cbcfb09ed03ca385b52724c2a4))
* **iskronify:** приветствие плагина OpenCode несёт то же, что SessionStart — вход в дело словом start и мост-спутник субагента ([#412](https://github.com/iskron-ai/skills/issues/412)) ([08ad385](https://github.com/iskron-ai/skills/commit/08ad385dd9c6e2bfc3143c75c83cfa94a3c75593))

## [7.6.0](https://github.com/iskron-ai/skills/compare/v7.5.0...v7.6.0) (2026-10-08)


### Features

* **assistant:** check abandoned work before calling its role ([#389](https://github.com/iskron-ai/skills/issues/389)) ([2c2294c](https://github.com/iskron-ai/skills/commit/2c2294c07ed74ad39155c65c2012e4905826ae4e))
* **iskronify:** memory-guard refuses with a route from slots, role files keep the repo tail; contract 24 ([#388](https://github.com/iskron-ai/skills/issues/388)) ([30176d5](https://github.com/iskron-ai/skills/commit/30176d5927a7ed08fdf06ee09ac48da5d3a7ba28))
* **skills:** вопрос человеку — карточкой ask, ответ — ack, адрес — стояние; строка дела — сводка ([#396](https://github.com/iskron-ai/skills/issues/396)) ([1319c39](https://github.com/iskron-ai/skills/commit/1319c39b653d1bc177dcef4bf046d5255c6ae51c))
* **skills:** связать моменты двери с ходами по графу ([#384](https://github.com/iskron-ai/skills/issues/384)) ([5c59710](https://github.com/iskron-ai/skills/commit/5c59710c2646affe0282014d5bc06d345051545b))


### Bug Fixes

* **bridge:** запись держания без сессии не делает своё место чужим ([#386](https://github.com/iskron-ai/skills/issues/386)) ([8d0a0e5](https://github.com/iskron-ai/skills/commit/8d0a0e577962a4a1d7cc40f9b31ae33a4eb77680))
* **iskronify:** готчи — узлом всегда, GOTCHAS.md лишь указатель на узлы (шаблон в ногу с Шагом 7) ([#394](https://github.com/iskron-ai/skills/issues/394)) ([96aa261](https://github.com/iskron-ai/skills/commit/96aa2619954d0929435295728a9f73f33bda751b))
* **iskronify:** холодное ревью в OpenCode — ручная изоляция отрешённым деревом ведущего, не «ревью не было» ([#399](https://github.com/iskron-ai/skills/issues/399)) ([e2c48fd](https://github.com/iskron-ai/skills/commit/e2c48fdad4f83507adb8b2d028d7907b94641596))
* **iskronify:** хук мержа в ногу с ритуалом (исключение работы по ссылке, модусы по свидетельству, «протки»); строка дела — сводка, не журнал на каждое действие ([#397](https://github.com/iskron-ai/skills/issues/397)) ([1d7bae1](https://github.com/iskron-ai/skills/commit/1d7bae163c3a902c6b878284b0a379062c1a39e5))
* **tests:** перевзвод после пачки лежалых и тред Codex ждут метки сторожа, а не печати и паузы ([#398](https://github.com/iskron-ai/skills/issues/398)) ([4d7590c](https://github.com/iskron-ai/skills/commit/4d7590c0aa21d2ce615a219a04f3846b56919210))

## [7.5.0](https://github.com/iskron-ai/skills/compare/v7.4.1...v7.5.0) (2026-10-08)


### Features

* **bridge:** поля по запросу, обрезка занятости, ключ события, свёртка строк ключа ([#374](https://github.com/iskron-ai/skills/issues/374)) ([d7a4216](https://github.com/iskron-ai/skills/commit/d7a42164b3a6af001b67dd0866e91dc1e3d715f7))
* **bridge:** роды вопроса в деле — ask, answer, ack и зов роли ([#379](https://github.com/iskron-ai/skills/issues/379)) ([0417fd5](https://github.com/iskron-ai/skills/commit/0417fd50a15d97fa677367835d4e1b0e13e61460))
* **evals:** пробы чтения графа — набор и протокол двух плеч ([#361](https://github.com/iskron-ai/skills/issues/361)) ([7bd3782](https://github.com/iskron-ai/skills/commit/7bd37821b24c3e84ce7b05f5592e6f523163ed15))
* **iskronify:** чужой код в контекст не берут — интеграция у стюарда или в графе; контракт 21 ([#358](https://github.com/iskron-ai/skills/issues/358)) ([5861a6f](https://github.com/iskron-ai/skills/commit/5861a6f4695756c496c64ce15c040d90f9540f72))
* **skills:** граф — место общей работы, дело — разговор; контракт 22 ([#362](https://github.com/iskron-ai/skills/issues/362)) ([e3b558f](https://github.com/iskron-ai/skills/commit/e3b558f2f3fc157b47e40f2795bb3ceb9ffec747))


### Bug Fixes

* **bridge:** doctor называет демон, команду записи, второй путь и отставание скиллов; место без имени не занимается ([#380](https://github.com/iskron-ai/skills/issues/380)) ([5e620da](https://github.com/iskron-ai/skills/commit/5e620daef0682e9e00ecd584b518d8ffeea3e466))
* **bridge:** своё место сессии мост возвращает сам; чужое — рядом со слухом, без подписи ([#363](https://github.com/iskron-ai/skills/issues/363)) ([1cde81b](https://github.com/iskron-ai/skills/commit/1cde81b4851e0943eac82b93483e29b9613a1ed2))
* **bridge:** такт внимания до последнего, пока ход занят ([#381](https://github.com/iskron-ai/skills/issues/381)) ([0aa761d](https://github.com/iskron-ai/skills/commit/0aa761dce8117d364deedbbc0ab1860932f32303))
* **bridge:** шум сторожа и заметки раскатки ([#372](https://github.com/iskron-ai/skills/issues/372)) ([b9a3412](https://github.com/iskron-ai/skills/commit/b9a3412b1b752d878cc2eb8856e83779bb07f1cf))
* **evals:** пробы чтения графа — по повторному ревью [#361](https://github.com/iskron-ai/skills/issues/361) ([#370](https://github.com/iskron-ai/skills/issues/370)) ([6ba53db](https://github.com/iskron-ai/skills/commit/6ba53db6f33393b30659c5ff8f8738ab5d0b26ff))
* **evals:** пробы чтения графа — по разбору первого прогона ([#378](https://github.com/iskron-ai/skills/issues/378)) ([c38e4f7](https://github.com/iskron-ai/skills/commit/c38e4f77daa66e6bef95f8b1ef84998b1ec61c37))
* **feedback:** адрес фидбэка — свой граф или @nks/feedback ([#371](https://github.com/iskron-ai/skills/issues/371)) ([327b336](https://github.com/iskron-ai/skills/commit/327b3366730c9b0f0030e7999266ca3a9a56292d))
* **iskronify:** «протки», не «проткай» ([#368](https://github.com/iskron-ai/skills/issues/368)) ([cc06b95](https://github.com/iskron-ai/skills/commit/cc06b95b4c5d258c8d0dabfb8ecd5c0188501927))
* **iskronify:** роли исполнения и ревью — на opus; контракт 23 ([#373](https://github.com/iskron-ai/skills/issues/373)) ([f737e48](https://github.com/iskron-ai/skills/commit/f737e487a4a5b3b8b1fbf6f95100bb7de3f6d0b8))
* **opencode:** плагин открывает чтение файлов скиллов поставки вне рабочей копии ([#376](https://github.com/iskron-ai/skills/issues/376)) ([00c2a8a](https://github.com/iskron-ai/skills/commit/00c2a8a3f86cd1eee1fdfb1637c60c5e0cd386fe))
* **setup,plugin:** http-записи нигде — только мост ([#369](https://github.com/iskron-ai/skills/issues/369)) ([f6456cf](https://github.com/iskron-ai/skills/commit/f6456cfb25894dfeb7e4c7a5a9ae8e46f7baa026))
* **skills,setup:** один путь к графу — мост ([#366](https://github.com/iskron-ai/skills/issues/366)) ([2a5458c](https://github.com/iskron-ai/skills/commit/2a5458c21c5f0218a2912f5dc58ee9bade5b5646))
* **skills:** foreign questions are not taken or held — filter by own mandate ([#357](https://github.com/iskron-ai/skills/issues/357)) ([60ec760](https://github.com/iskron-ai/skills/commit/60ec76071374ec152188bf4e4af1e1455635bf40))
* **skills:** второй и третий круги ревью [#362](https://github.com/iskron-ai/skills/issues/362) — в main ([#364](https://github.com/iskron-ai/skills/issues/364)) ([cfca7a0](https://github.com/iskron-ai/skills/commit/cfca7a07b876b4902a5f039b009e1859a88944fb))
* **standing:** одно pending в hello глухоты не доказывает — различает history и живое получение ([#365](https://github.com/iskron-ai/skills/issues/365)) ([322afa7](https://github.com/iskron-ai/skills/commit/322afa7ca1358843077e5941c0cda62263fb0870))
* **standing:** ребёнок без места корня — отказ ([#375](https://github.com/iskron-ai/skills/issues/375)) ([7f88727](https://github.com/iskron-ai/skills/commit/7f887271ca9b7c906d714d3b5c8ba9d5e5712499))
* **standing:** своё место без take=true; безымянного места мост не занимает ([#382](https://github.com/iskron-ai/skills/issues/382)) ([b2281c7](https://github.com/iskron-ai/skills/commit/b2281c7574b22e7c1f716c3405ec71c544e6ee28))
* **tests:** нестабильные пробы плагина OpenCode — причина, не ретрай ([#377](https://github.com/iskron-ai/skills/issues/377)) ([83ebebc](https://github.com/iskron-ai/skills/commit/83ebebcd20cecb3a5a55e420b926d272575f567c))

## [7.4.1](https://github.com/iskron-ai/skills/compare/v7.4.0...v7.4.1) (2026-10-07)


### Bug Fixes

* **bridge:** a daemon handover pauses satellites with live bridges instead of ending their runs ([#355](https://github.com/iskron-ai/skills/issues/355)) ([669a281](https://github.com/iskron-ai/skills/commit/669a2817f5bdb8067f27cb05ff58d311ff70fa02))
* **iskronify:** description ролей в образце delegation.md — в двойных кавычках ([#354](https://github.com/iskron-ai/skills/issues/354)) ([8c07d2c](https://github.com/iskron-ai/skills/commit/8c07d2c868aec1ad7934da04ddf489bfe158d72e))
* **iskronify:** memory-guard блокирует путь, не раскрывшийся за 8 переходов ссылок ([#353](https://github.com/iskron-ai/skills/issues/353)) ([a54f4d3](https://github.com/iskron-ai/skills/commit/a54f4d38191ab0321a973fa1c8845e983972851d))
* **iskronify:** образец ритуалов без id не глушит напоминания; свой мост роли — харнесс-нейтрально ([#350](https://github.com/iskron-ai/skills/issues/350)) ([e1508d9](https://github.com/iskron-ai/skills/commit/e1508d91583811fc4fc22ae49f5913bff51ba506))
* **opencode:** the permission word says only the human answers, in the child's session window ([#351](https://github.com/iskron-ai/skills/issues/351)) ([60f7e3e](https://github.com/iskron-ai/skills/commit/60f7e3ebdd6151e8810d0288571d6156c5e37e2c))

## [7.4.0](https://github.com/iskron-ai/skills/compare/v7.3.0...v7.4.0) (2026-10-06)


### Features

* **iskronify:** Шаг 4 — проверка плагинов ритуалов OpenCode check-rituals; контракт 20 ([#342](https://github.com/iskron-ai/skills/issues/342)) ([273962e](https://github.com/iskron-ai/skills/commit/273962e9ba60e7b6e8592422ea634a559893da0d))
* **opencode:** родитель слышит, что субагент ждёт разрешения или прерван ([#346](https://github.com/iskron-ai/skills/issues/346)) ([b176ef4](https://github.com/iskron-ai/skills/commit/b176ef4afbe1ad3f0b5ed664b4efe5a715c919f7))


### Bug Fixes

* **cli:** check-rituals --help и неверный путь без стектрейса ([#344](https://github.com/iskron-ai/skills/issues/344)) ([ece2444](https://github.com/iskron-ai/skills/commit/ece2444874bde8dc7eccf9e8c3060b38ac417790))
* **cli:** version без дефисов — подкоманда; check-rituals понимает -- ([#349](https://github.com/iskron-ai/skills/issues/349)) ([72a3bd0](https://github.com/iskron-ai/skills/commit/72a3bd0e59e5a45f4a0c97f0517a918f295e40f1))
* **opencode,bridge:** место ведёт экземпляр точного написания каталога, близнец будит выгруженного ([#341](https://github.com/iskron-ai/skills/issues/341)) ([41463a4](https://github.com/iskron-ai/skills/commit/41463a457a81ce74aaf42d9cf6ce6690f1d3d515))
* **skills:** establish-mcp — код входа до своего срока, мост без открытой ссылки уходит по SIGTERM ([#348](https://github.com/iskron-ai/skills/issues/348)) ([f5ae70c](https://github.com/iskron-ai/skills/commit/f5ae70c889ce28cf24f0c5338bb03ba0314b6654))

## [7.3.0](https://github.com/iskron-ai/skills/compare/v7.2.8...v7.3.0) (2026-10-06)


### Features

* **bridge:** поля structuredContent вместо прозы, где сервер их даёт ([#335](https://github.com/iskron-ai/skills/issues/335)) ([937c111](https://github.com/iskron-ai/skills/commit/937c111a0ccca21b5c19758e0889a151357e0737))


### Bug Fixes

* **bridge,skills:** место вернулось после долгой выгрузки — проверить дела ([#333](https://github.com/iskron-ai/skills/issues/333)) ([888db50](https://github.com/iskron-ai/skills/commit/888db505379988574359877cc6de5098fec3e771))
* **bridge:** код входа живёт свой срок целиком, ожидание входа выходит по SIGTERM ([#339](https://github.com/iskron-ai/skills/issues/339)) ([7ef493c](https://github.com/iskron-ai/skills/commit/7ef493c07c771f87790c50906686bb4126d2ba6a))
* **bridge:** неполные поля сервера (dropped, incomplete) — в прозу ([#336](https://github.com/iskron-ai/skills/issues/336)) ([3d53826](https://github.com/iskron-ai/skills/commit/3d53826672ca14d0d32a89340129c2d116692ce3))
* **ci,opencode:** замок выходов — коммиттер выпуска и база без before; проба marker-child без гонки ([#332](https://github.com/iskron-ai/skills/issues/332)) ([7756880](https://github.com/iskron-ai/skills/commit/77568804daa37112ea313f9232244b778984003c))
* **iskronify:** плагин ритуалов пишет только в сессии своего каталога — проба и ревизор ([#340](https://github.com/iskron-ai/skills/issues/340)) ([06da1c9](https://github.com/iskron-ai/skills/commit/06da1c91e4e4e16c1ae9d6251bf7e3861a037ac3))
* **iskronify:** ритуалы OpenCode — только сессии своего каталога ([#338](https://github.com/iskron-ai/skills/issues/338)) ([7643441](https://github.com/iskron-ai/skills/commit/7643441fb997542f5bc58ca5e24ace31c18129ed))
* **opencode:** ведущий кончен с «КОНЧЕН» — его вызовы отказ, пока мост кончает прогон ([#343](https://github.com/iskron-ai/skills/issues/343)) ([5add109](https://github.com/iskron-ai/skills/commit/5add10997363e64df5ec2c65e4dd9217452a9a1d))
* **opencode:** КОНЧЕН сразу, неудача снятия места — отдельным словом без пробуждения ([#337](https://github.com/iskron-ai/skills/issues/337)) ([1e58da3](https://github.com/iskron-ai/skills/commit/1e58da3429fcd3e1a1bd4340d8ab4b8ae2ee99df))
* **opencode:** место держит каталог загруженным — побудки доходят ночью ([#334](https://github.com/iskron-ai/skills/issues/334)) ([c88ff48](https://github.com/iskron-ai/skills/commit/c88ff4815d72719c7727a236645ef97b31a215c0))
* **skills:** бот не встал — область его привязки, не членство ([#331](https://github.com/iskron-ai/skills/issues/331)) ([381d0db](https://github.com/iskron-ai/skills/commit/381d0db6802981dc7f3a33a8459235af05eeaf92))
* **skills:** владелец достижим — привязка его роли к человеку проверяется ([#329](https://github.com/iskron-ai/skills/issues/329)) ([5427b23](https://github.com/iskron-ai/skills/commit/5427b2355d6fe379a5e49087abe7936fa78a6d62))

## [7.2.8](https://github.com/iskron-ai/skills/compare/v7.2.7...v7.2.8) (2026-10-03)


### Bug Fixes

* **bridge:** запись держания переживает уход сессии — срок от ухода сокета, уборка соседа её не стирает ([#326](https://github.com/iskron-ai/skills/issues/326)) ([bc0c7e2](https://github.com/iskron-ai/skills/commit/bc0c7e2f8af0c28132d6a1983752f4145e91134c))
* **opencode,bridge:** без потолка простоя, отмена кончает спутника, dev-сборка не трогает дом ([#325](https://github.com/iskron-ai/skills/issues/325)) ([a4d5160](https://github.com/iskron-ai/skills/commit/a4d5160423109d4a1a37a29757baa642a1c4dfc5))
* **opencode,bridge:** ведущий кончается словом на evicted, пауза спутника до срока держания, main несёт сборку выпуска ([#328](https://github.com/iskron-ai/skills/issues/328)) ([12b942c](https://github.com/iskron-ai/skills/commit/12b942c5bece8bd0990645784a0f7de2505768a0))

## [7.2.7](https://github.com/iskron-ai/skills/compare/v7.2.6...v7.2.7) (2026-10-03)


### Bug Fixes

* **bridge:** доска и хуки читаются на обоих языках сервера ([#323](https://github.com/iskron-ai/skills/issues/323)) ([b8bc206](https://github.com/iskron-ai/skills/commit/b8bc2065ad9588abbcfe27c5770e62c6442d62ca))
* **bridge:** заданный клиент входа по коду отвергнут — отказ, не подмена ([#320](https://github.com/iskron-ai/skills/issues/320)) ([ed29cd8](https://github.com/iskron-ai/skills/commit/ed29cd8aeba54b9004ba0f12899191b34bde348b))
* **bridge:** своё close канала — одно слово на двух языках; занятость при занятии места называет место ([#322](https://github.com/iskron-ai/skills/issues/322)) ([4e8a718](https://github.com/iskron-ai/skills/commit/4e8a718459757e0150a7ec03ae6f35a917ecd7e9))
* **bridge:** сторож после своего close или revoke выходит нулём словом моста ([#324](https://github.com/iskron-ai/skills/issues/324)) ([fae6006](https://github.com/iskron-ai/skills/commit/fae600667dd1fb8429ef98a5e9779fd48bde82b3))

## [7.2.6](https://github.com/iskron-ai/skills/compare/v7.2.5...v7.2.6) (2026-10-03)


### Bug Fixes

* **bridge:** мост говорит языком поверхности ([#311](https://github.com/iskron-ai/skills/issues/311)) ([8c40523](https://github.com/iskron-ai/skills/commit/8c40523b25e0f5919971597432fc5e33468db28e))
* **opencode:** род 主 без отката на шапку, чужой маркер по старту процесса ([#316](https://github.com/iskron-ai/skills/issues/316)) ([92570ef](https://github.com/iskron-ai/skills/commit/92570ef22a5ab5074cb71e3dbe5c896191b72150))

## [7.2.5](https://github.com/iskron-ai/skills/compare/v7.2.4...v7.2.5) (2026-10-03)


### Bug Fixes

* **opencode:** «?» — чтение только у тулов с action ([#317](https://github.com/iskron-ai/skills/issues/317)) ([7c1d0d3](https://github.com/iskron-ai/skills/commit/7c1d0d3048fb7e41f145f40132a5c55564995aed))

## [7.2.4](https://github.com/iskron-ai/skills/compare/v7.2.3...v7.2.4) (2026-10-03)


### Bug Fixes

* **opencode,bridge:** запуск под корнем без места, слово о потере слуха только своё, род роли через поиск ([#314](https://github.com/iskron-ai/skills/issues/314)) ([05d3140](https://github.com/iskron-ai/skills/commit/05d314027df363e6d303eab3ac9ea5cb82cb7273))

## [7.2.3](https://github.com/iskron-ai/skills/compare/v7.2.2...v7.2.3) (2026-10-03)


### Bug Fixes

* **opencode,bridge:** роль владельца, запись ребёнка только спутником, передача демона, перенос с детьми ([#312](https://github.com/iskron-ai/skills/issues/312)) ([53798a1](https://github.com/iskron-ai/skills/commit/53798a10acc2712738f650898930abb93f65838a))

## [7.2.2](https://github.com/iskron-ai/skills/compare/v7.2.1...v7.2.2) (2026-10-03)


### Bug Fixes

* **bridge:** ответ занятости называет место, а не ключ записи ([#300](https://github.com/iskron-ai/skills/issues/300)) ([86488bc](https://github.com/iskron-ai/skills/commit/86488bc6c5496f224a3862876787ab28a08d9512))
* **bridge:** повтор статуса на закрытом соединении, занятость рядом до hello ([#310](https://github.com/iskron-ai/skills/issues/310)) ([63b0269](https://github.com/iskron-ai/skills/commit/63b02697d1d1d1487929d44d39caa1dd1a91b0b2))
* **opencode,bridge:** перенос сессии, пауза ребёнка без ложного take, КОНЧЕН вставкой ([#308](https://github.com/iskron-ai/skills/issues/308)) ([56a141a](https://github.com/iskron-ai/skills/commit/56a141a37b72ef399dff23030166d710bb4613a9))

## [7.2.1](https://github.com/iskron-ai/skills/compare/v7.2.0...v7.2.1) (2026-10-02)


### Bug Fixes

* **opencode,bridge:** хвост ведущего субагента и возврат места по своей локации ([#306](https://github.com/iskron-ai/skills/issues/306)) ([6cd6dd7](https://github.com/iskron-ai/skills/commit/6cd6dd787ffc9b0a6c5ab7c7f9c61456c04b1609))

## [7.2.0](https://github.com/iskron-ai/skills/compare/v7.1.0...v7.2.0) (2026-10-02)


### Features

* **opencode:** ведущий субагент — конец по уходу, кадры свои, итог родителю ([#304](https://github.com/iskron-ai/skills/issues/304)) ([9dae7e2](https://github.com/iskron-ai/skills/commit/9dae7e2bee6259c4916141e21d2a19f179164827))

## [7.1.0](https://github.com/iskron-ai/skills/compare/v7.0.0...v7.1.0) (2026-10-02)


### Features

* **bridge:** вход с другого устройства — код и ссылка страницы входа (RFC 8628) ([#298](https://github.com/iskron-ai/skills/issues/298)) ([83e37de](https://github.com/iskron-ai/skills/commit/83e37de6b48589cf771760c9e26592ff051a0198))


### Bug Fixes

* **bridge:** демон без сессий не ждёт брошенный вход дольше предела ([#302](https://github.com/iskron-ai/skills/issues/302)) ([f617b19](https://github.com/iskron-ai/skills/commit/f617b193e706c65f891cac26183579154057e2bb))

## [7.0.0](https://github.com/iskron-ai/skills/compare/v6.25.0...v7.0.0) (2026-10-02)


### ⚠ BREAKING CHANGES

* **bridge:** демон машины по умолчанию; ISKRON_BRIDGE_DAEMON=0 — полный мост ([#299](https://github.com/iskron-ai/skills/issues/299))
* **bridge,iskronify:** форма записи моста-спутника в ролевых файлах сменилась; выровненным репо нужен перегон iskronify (контракт 18).
* **bridge,delegation:** своя запись моста-спутника у каждого ролевого файла, выбор .sub-N под заявкой машины; контракт iskronify 17 ([#267](https://github.com/iskron-ai/skills/issues/267))

### Features

* **bridge,iskronify:** doctor чинит субагентов сам; единая форма записи моста-спутника node -e; контракт iskronify 18 ([#273](https://github.com/iskron-ai/skills/issues/273)) ([c17cf03](https://github.com/iskron-ai/skills/commit/c17cf0340a46b140a33dc64e8e0a86bb3c10dce9))
* **bridge,iskronify:** флаг --tools у моста и схема iskron_channel без ходов над местом ([#282](https://github.com/iskron-ai/skills/issues/282)) ([94d088d](https://github.com/iskron-ai/skills/commit/94d088df0f03aba397358c67d8662a9df7d1d516))
* **bridge,opencode,pi:** расход места — поля токенов и модель, снимок до выхода, спутник своим местом ([#297](https://github.com/iskron-ai/skills/issues/297)) ([fcf6c8b](https://github.com/iskron-ai/skills/commit/fcf6c8b41cbe73dacf8c752fe5ecc13bc5ab02f9))
* **bridge,opencode,pi:** расход сессии и полнота контекста в attrs места ([#254](https://github.com/iskron-ai/skills/issues/254)) ([bee7f0a](https://github.com/iskron-ai/skills/commit/bee7f0a23922cd2740e486665145bf5d8536b42c))
* **bridge,opencode,pi:** стояние объявляет установленный набор скиллов и версию хоста ([#257](https://github.com/iskron-ai/skills/issues/257)) ([19df489](https://github.com/iskron-ai/skills/commit/19df48929b3e21b8e54ec2e1c755f053aa3e316b))
* **bridge:** демон машины по умолчанию; ISKRON_BRIDGE_DAEMON=0 — полный мост ([#299](https://github.com/iskron-ai/skills/issues/299)) ([ae9da3d](https://github.com/iskron-ai/skills/commit/ae9da3d68708cdd251ee2978e60ce7c660f5f293))
* **bridge:** демон машины, шаг 2 — сессии в своих областях, обновление только демоном, переотправка непринятого (за флагом) ([#280](https://github.com/iskron-ai/skills/issues/280)) ([b23e148](https://github.com/iskron-ai/skills/commit/b23e148db8b8eaa633fc9403657e7b7e6a399553))
* **bridge:** занятость ставит iskron_stand(status) на держимом месте — без доски, connect, register, хука и стука ([#279](https://github.com/iskron-ai/skills/issues/279)) ([2a7afaf](https://github.com/iskron-ai/skills/commit/2a7afaf6413959ca94c87f8dae9ce20606006d59))
* **bridge:** тонкий мост и шов к демону машины, шаг 1 — за флагом ISKRON_BRIDGE_DAEMON ([#272](https://github.com/iskron-ai/skills/issues/272)) ([2bc0cb1](https://github.com/iskron-ai/skills/commit/2bc0cb141012d74a59ab9d30b6ffc0255a9962b8))
* **delegation:** роли weaver и searcher — ткач догоняет граф после события работы, поиск отвечает, что граф знает; reader на sonnet ([#274](https://github.com/iskron-ai/skills/issues/274)) ([c10e531](https://github.com/iskron-ai/skills/commit/c10e5318907deb98a619be31d8c96210e5dad753))
* **delegation:** свой мост-спутник у каждого субагента; запуск на мосту позвавшего не допускается ([#261](https://github.com/iskron-ai/skills/issues/261)) ([8e387f7](https://github.com/iskron-ai/skills/commit/8e387f795444b58d1656545dfe51ad6929394204))
* **iskron,vahta,standing:** работа субагентами в любой сессии, вход по доле, занятое место, тело PR минимально ([#290](https://github.com/iskron-ai/skills/issues/290)) ([959557b](https://github.com/iskron-ai/skills/commit/959557b1cdd1e42231ac91b01046eb61450c169d))
* **iskronify:** контракт 19 — прогон без человека, кроме принципиального; обложка — фронтматтер ([#284](https://github.com/iskron-ai/skills/issues/284)) ([37c97f5](https://github.com/iskron-ai/skills/commit/37c97f519c6e6d9f6a2aa53852152df46002c90b))
* **iskronify:** роль designer ведёт прогон iskronify; умолчание раскладки по [#6412](https://github.com/iskron-ai/skills/issues/6412); AGENTS.md под шаблон (контракт 18) ([#275](https://github.com/iskron-ai/skills/issues/275)) ([5c20c92](https://github.com/iskron-ai/skills/commit/5c20c9264a3ab22bf23caa324f7819215227b397))
* **skills:** законы дела в двери iskron — группа в дочернем деле, вход сводкой, выход по исходу ([#285](https://github.com/iskron-ai/skills/issues/285)) ([019abb6](https://github.com/iskron-ai/skills/commit/019abb69101a1e39a33edd732fadee51e36d331a))
* **skills:** сжатие, волна 2 — standing, vahta, chief-of-staff ([#250](https://github.com/iskron-ai/skills/issues/250)) ([3bfedb7](https://github.com/iskron-ai/skills/commit/3bfedb70412c3d0c1b468bb7ebb59e24c6b6446f))
* **widgets:** скилл виджетов окна собирается из узлов договора; make widgets и check-widgets ([#255](https://github.com/iskron-ai/skills/issues/255)) ([c30e0eb](https://github.com/iskron-ai/skills/commit/c30e0eb2976d843142b260f8713ace957c86769b))


### Bug Fixes

* **architect,iskronify:** ткач ведёт ткачество, ведущий принимает перечитыванием узлов; смысл кода — в граф, навигация — README компонента ([#271](https://github.com/iskron-ai/skills/issues/271)) ([cd37f78](https://github.com/iskron-ai/skills/commit/cd37f78540d316d6f2ae8adfc908ef1faae533db))
* **assistant:** раздел «Карта», граница дел и место, которое держит среда ([#256](https://github.com/iskron-ai/skills/issues/256)) ([1ebd472](https://github.com/iskron-ai/skills/commit/1ebd472577d1cee36c69d8d313ce04622188bbf6))
* **bridge,delegation:** своя запись моста-спутника у каждого ролевого файла, выбор .sub-N под заявкой машины; контракт iskronify 17 ([#267](https://github.com/iskron-ai/skills/issues/267)) ([20409c4](https://github.com/iskron-ai/skills/commit/20409c41a13da4ec8b9709b93625e9c37721cdda))
* **bridge,opencode,pi,watchdog:** законы дела в доставке — в ход адресованное месту, прочее счётом; спутник выходит из дел концом прогона ([#287](https://github.com/iskron-ai/skills/issues/287)) ([6e28e5a](https://github.com/iskron-ai/skills/commit/6e28e5abc8b2e8feca693636865218bc425fdf8d))
* **bridge,opencode:** место-спутник живёт прогоном — конец прогона и уход словом отпускают его целиком ([#258](https://github.com/iskron-ai/skills/issues/258)) ([cb550fb](https://github.com/iskron-ai/skills/commit/cb550fb1a4199ed2139a35db5aeacf67c5a6bec7))
* **bridge,watchdog:** сторож переживает SIGTERM демона, когда место возвращается ([#291](https://github.com/iskron-ai/skills/issues/291)) ([9e21d15](https://github.com/iskron-ai/skills/commit/9e21d15f330dba98d96c8ab4d45aa078ec16fe98))
* **bridge:** update и фоновая сверка не глохнут на лимите GitHub API — тег со страницы релизов, память лимита, повтор к сбросу ([#268](https://github.com/iskron-ai/skills/issues/268)) ([45f8f4e](https://github.com/iskron-ai/skills/commit/45f8f4e2cdb9db8eec9f8ccea40fce2d92c9ead6))
* **bridge:** голова пачки кадров дела без подсказки про «старый тул без since» ([#260](https://github.com/iskron-ai/skills/issues/260)) ([71dbd22](https://github.com/iskron-ai/skills/commit/71dbd22915e692c07872cbc13212897e06bb5fc5))
* **bridge:** занятое место — не предлагать и вести вперёд, а не к человеку ([#294](https://github.com/iskron-ai/skills/issues/294)) ([84cd301](https://github.com/iskron-ai/skills/commit/84cd30124e2b1a5393c16260e65b66e86c111453))
* **bridge:** кадр, принятый сокетом уходящего демона, доходит после смены ([#289](https://github.com/iskron-ai/skills/issues/289)) ([1f3fa1f](https://github.com/iskron-ai/skills/commit/1f3fa1f5f56fc9eaacbe6c4066fa012825889f53))
* **bridge:** остатки ревью передачи места; спутник уходит с места при смене демона ([#296](https://github.com/iskron-ai/skills/issues/296)) ([e29537b](https://github.com/iskron-ai/skills/commit/e29537bd17ae02b8e5858389bb545dc925ecdaaf))
* **bridge:** слова человека в полёте и адресованное — по делу и нумерации записи ([#293](https://github.com/iskron-ai/skills/issues/293)) ([7a25064](https://github.com/iskron-ai/skills/commit/7a25064d385052334f3d3bc62e24159977b06d32))
* **bridge:** сокет при длинном --auth-dir; без гранта — не ходить на сервер, пока вход ждёт ([#252](https://github.com/iskron-ai/skills/issues/252)) ([275f9d4](https://github.com/iskron-ai/skills/commit/275f9d4c47da488462c578a798b3b667e9f2d1a9))
* **intake,iskron:** внешнее слово сверяется с графом и делами прежде передачи ([#264](https://github.com/iskron-ai/skills/issues/264)) ([ca6dd37](https://github.com/iskron-ai/skills/commit/ca6dd37edbaf985ba5ccb9c2413808a1d9d61cb8))
* **iskron,weaving,architect:** работа не закрыта, пока граф её не догнал; тема — свой ключ; сводка — состояние ([#266](https://github.com/iskron-ai/skills/issues/266)) ([2f46543](https://github.com/iskron-ai/skills/commit/2f465434ab3f9dec0068654b34d4477eb2ac13fa))
* **iskronify:** пуш одних меток выпуска не будит ревью ветки ([#295](https://github.com/iskron-ai/skills/issues/295)) ([0bf485d](https://github.com/iskron-ai/skills/commit/0bf485d6761de6e41c5c6fc78ada11c5ffb5d951))
* **iskronify:** фильтр тихого пуша по состоянию git; роль reviewer о чистом брифе ([#281](https://github.com/iskron-ai/skills/issues/281)) ([6a278f5](https://github.com/iskron-ai/skills/commit/6a278f5cc5b5e63f1b91e71dce5d21070153c41d))
* **iskronify:** человек без места — зов его роли в дело выравнивания; к роли выше — только если она есть ([#259](https://github.com/iskron-ai/skills/issues/259)) ([154c0dd](https://github.com/iskron-ai/skills/commit/154c0dd3c08901eb3ea6f7c40482d3a8fc97f868))
* **iskron:** слово не твоё — сперва реши, чьё: не по предмету — автору, делать нечего — спроси ведущего и выйди ([#277](https://github.com/iskron-ai/skills/issues/277)) ([1e6de1a](https://github.com/iskron-ai/skills/commit/1e6de1a703b59457ca120ef89d74ec76fabead29))
* **iskron:** читатель дела сразу говорит автору, что слово не по предмету ([#276](https://github.com/iskron-ai/skills/issues/276)) ([b0cbbaa](https://github.com/iskron-ai/skills/commit/b0cbbaa362734b440455f03a2b313748cde591ae))
* **setup:** плоское обновление поставки — повторный add --all, не update ([#283](https://github.com/iskron-ai/skills/issues/283)) ([5ba26d7](https://github.com/iskron-ai/skills/commit/5ba26d788c5143d4b8f77f7179d3c8c42b1937eb))
* **skills:** architect делит дело волны по предметам ([#292](https://github.com/iskron-ai/skills/issues/292)) ([19e774e](https://github.com/iskron-ai/skills/commit/19e774e4c54d8595661f072d2ef2a695b52793f8))
* **skills:** санкция на тег — на строке стюарда, доля в деле — у автора ([#288](https://github.com/iskron-ai/skills/issues/288)) ([69e60ed](https://github.com/iskron-ai/skills/commit/69e60ed52316a31425729015a7eb0f2f9c2e90f8))
* **skills:** читать граф как структуру, а не поиск ([#253](https://github.com/iskron-ai/skills/issues/253)) ([a74f2ad](https://github.com/iskron-ai/skills/commit/a74f2ad1f156c7a16ecc2342f1d5c9d32c536313))
* **standing,chief-of-staff:** talk с about — дело пары о предмете ([#269](https://github.com/iskron-ai/skills/issues/269)) ([327fa62](https://github.com/iskron-ai/skills/commit/327fa623b3b24650893aa12132146749e60aee40))
* **vahta:** свои строки и долги — по событиям и в три момента; строка работы открыта, пока граф не догнал ([#265](https://github.com/iskron-ai/skills/issues/265)) ([33b62cc](https://github.com/iskron-ai/skills/commit/33b62ccc6b9216fbd2fc26aeb36acabbc98170f0))

## [6.25.0](https://github.com/iskron-ai/skills/compare/v6.24.0...v6.25.0) (2026-09-28)


### Features

* **assistant:** скилл ассистента — сводка дел и единая точка управления ([#248](https://github.com/iskron-ai/skills/issues/248)) ([2314757](https://github.com/iskron-ai/skills/commit/231475770b2dcc8b5c71f65db8e90f6bfbea4298))
* **establish-mcp:** сжатие — doctor, вход, use, update, Codex ([#247](https://github.com/iskron-ai/skills/issues/247)) ([78b3f56](https://github.com/iskron-ai/skills/commit/78b3f5612d64e6116b65b1670f14bd32d85199f8))
* **skills:** сжатие, волна 1 — iskron, entry, writing, architect, AGENTS.md и REALITY.md, контракт 16 ([#246](https://github.com/iskron-ai/skills/issues/246)) ([f3ec271](https://github.com/iskron-ai/skills/commit/f3ec271add9c88d4c96c341334346bad91bf87e6))

## [6.24.0](https://github.com/iskron-ai/skills/compare/v6.23.0...v6.24.0) (2026-09-28)


### Features

* **iskronify:** согласование слотов — делом на контуре репо, контракт 15 ([#242](https://github.com/iskron-ai/skills/issues/242)) ([7d79dc0](https://github.com/iskron-ai/skills/commit/7d79dc069eeaa501e32d0787cfc04a21ce5f81de))
* **skills:** открытые дела — в обзоре контура и в at ([#236](https://github.com/iskron-ai/skills/issues/236)) ([a1eb8f1](https://github.com/iskron-ai/skills/commit/a1eb8f17964b406bf970fcdbd4ee1df7b63d709b))
* **skills:** работа через дела — поручение в деле, строки по вещам, контракт AGENTS.md 14 ([#240](https://github.com/iskron-ai/skills/issues/240)) ([7ec1ad7](https://github.com/iskron-ai/skills/commit/7ec1ad700ff6e1cdd44f8f5c59f7aed75c381084))


### Bug Fixes

* **bridge:** место возвращается без хода агента, совет на 4001 — connect, initialize без старой сессии ([#241](https://github.com/iskron-ai/skills/issues/241)) ([57eeff2](https://github.com/iskron-ai/skills/commit/57eeff2e77325af61ce1af6bd71a29df4b10ab97))
* **iskronify:** зазор хука мержа назван — мерж на форже и ворктри ([#239](https://github.com/iskron-ai/skills/issues/239)) ([dee43a9](https://github.com/iskron-ai/skills/commit/dee43a9d281efb7469b2dd3e600c4251a292177d))
* **iskronify:** подтяжка ствола в хуке мержа — якорь команды и «;» ([#244](https://github.com/iskron-ai/skills/issues/244)) ([526c98b](https://github.com/iskron-ai/skills/commit/526c98b79ba741a1987f48ad6deeb21f075890eb))
* **iskronify:** фильтры хуков пуша и мержа будят по исходу ([#243](https://github.com/iskron-ai/skills/issues/243)) ([4ac0b4a](https://github.com/iskron-ai/skills/commit/4ac0b4a23e4057a7dd5ce7a40549bb266d31cc1a))
* **skills:** журнал дела — место SHA и провенанса; файл сессии — запасной путь ([#245](https://github.com/iskron-ai/skills/issues/245)) ([1ad3e34](https://github.com/iskron-ai/skills/commit/1ad3e34e767ff59cac49fbb5b01f394cf6a44865))

## [6.23.0](https://github.com/iskron-ai/skills/compare/v6.22.0...v6.23.0) (2026-09-26)


### Features

* дело «№N» в room и подсказке моста; слово вышедшему адресату — целиком ([#235](https://github.com/iskron-ai/skills/issues/235)) ([a5b8475](https://github.com/iskron-ai/skills/commit/a5b8475fb4eaea58a622d8c90e7809ff65d7e745))


### Bug Fixes

* **vahta:** своё «было» в деле закрывается строкой ok, как только исход наблюдён ([#233](https://github.com/iskron-ai/skills/issues/233)) ([42ccbe2](https://github.com/iskron-ai/skills/commit/42ccbe283d07fb8c23e9626a33f23c77fb950ee5))

## [6.22.0](https://github.com/iskron-ai/skills/compare/v6.21.0...v6.22.0) (2026-09-26)


### Features

* **skills:** слово — в дело своего предмета, ответ — в дело, откуда пришло ([#226](https://github.com/iskron-ai/skills/issues/226)) ([f6007fb](https://github.com/iskron-ai/skills/commit/f6007fb3527535b8210eb08c5b1f6c6aea75d546))


### Bug Fixes

* **bridge:** прозрачное переоткрытие обновляет кэш initialize ([#230](https://github.com/iskron-ai/skills/issues/230)) ([d7376fc](https://github.com/iskron-ai/skills/commit/d7376fc5e95eb24cbf8e74aab50dc994ca08e23e))
* **establish-mcp:** не звать, когда транспорт уже есть — ответил хоть один iskron_*; описание короче 900 байт ([#228](https://github.com/iskron-ai/skills/issues/228)) ([6dba2ac](https://github.com/iskron-ai/skills/commit/6dba2ac286c2e7c9a09f644e08b86c786254c792))
* **establish-mcp:** описание короче 900 байт — триггеры целы ([#232](https://github.com/iskron-ai/skills/issues/232)) ([02ad66f](https://github.com/iskron-ai/skills/commit/02ad66f03f7f89203325a8e3f50967cd42d6fd78))
* **standing:** кому и на что — полями to и in_reply_to, не обращением в тексте ([#231](https://github.com/iskron-ai/skills/issues/231)) ([b5dff74](https://github.com/iskron-ai/skills/commit/b5dff744fc8bb781b1936c70b48b2cbe7f0475e9))
* **vahta:** семя при делах — без журнала и истории дел, живые дела строкой ([#229](https://github.com/iskron-ai/skills/issues/229)) ([d55509e](https://github.com/iskron-ai/skills/commit/d55509e9aae87531b7da4cbe2ea22f5fb5241866))

## [6.21.0](https://github.com/iskron-ai/skills/compare/v6.20.0...v6.21.0) (2026-09-26)


### Features

* **bridge:** короткий кадр дела; адресное слово не мне — одной строкой без побудки ([#224](https://github.com/iskron-ai/skills/issues/224)) ([94e72eb](https://github.com/iskron-ai/skills/commit/94e72eb4cbb407c6f3e8422fe8aa652dd5f8f6d3))

## [6.20.0](https://github.com/iskron-ai/skills/compare/v6.19.0...v6.20.0) (2026-09-26)


### Features

* **bridge:** субагент своим местом в роли запускающего; OpenCode — дочерняя сессия спутником; строка запуска с делом ([#221](https://github.com/iskron-ai/skills/issues/221)) ([146578a](https://github.com/iskron-ai/skills/commit/146578a9e6c437fa26d22ef87f6ccbbbb926e8ab))
* запуск в дело строкой запуска — pi и OpenCode входят сами; мост по-английски на *.ai; строка гроссбуха по канону ([#223](https://github.com/iskron-ai/skills/issues/223)) ([fdccf6d](https://github.com/iskron-ai/skills/commit/fdccf6d1aab30548acaa7c9975ef51e5a49ad312))


### Bug Fixes

* **skills:** «комната» в смысле общей работы — «дело»; человеку — «место», «вопрос», «сообщение» ([#218](https://github.com/iskron-ai/skills/issues/218)) ([defedfa](https://github.com/iskron-ai/skills/commit/defedfa9e18d1f01585cfbdf126b61101035d4c7))
* окно человека — «место человека», не «комната» ([#220](https://github.com/iskron-ai/skills/issues/220)) ([443fc4b](https://github.com/iskron-ai/skills/commit/443fc4b4a7aee657a0377c7bb75e36e6318a3472))
* ярлык дела — «№N», не «#N» (слова моста и речь навыков) ([#222](https://github.com/iskron-ai/skills/issues/222)) ([54fda1e](https://github.com/iskron-ai/skills/commit/54fda1ec0a5e8652a6508f71ab28b3d863b7f667))

## [6.19.0](https://github.com/iskron-ai/skills/compare/v6.18.0...v6.19.0) (2026-09-25)


### Features

* **skills:** готовое, что ждёт человека или чужого слова, — своя строка partial по ключу вещи; ведущий несёт её человеку ([#214](https://github.com/iskron-ai/skills/issues/214)) ([dd07f91](https://github.com/iskron-ai/skills/commit/dd07f91a18d44812ca1671b817817723482006f5))


### Bug Fixes

* **bridge:** reasoning узла — телом записи, op узла — ещё удалён и восстановлен ([#216](https://github.com/iskron-ai/skills/issues/216)) ([8d174e2](https://github.com/iskron-ai/skills/commit/8d174e27e5ae047c012d0d6cf990e415343a9d37))
* **bridge:** уход и вход называют место из полей строки, узел в деле — op и reasoning ([#213](https://github.com/iskron-ai/skills/issues/213)) ([cbe92ff](https://github.com/iskron-ai/skills/commit/cbe92ffd94814c84220f9d94bb1ed854b7b0d94e))
* **opencode:** кадры дела — одним промптом очереди, прямое слово — вставкой отдельно ([#217](https://github.com/iskron-ai/skills/issues/217)) ([d9583e2](https://github.com/iskron-ai/skills/commit/d9583e285fc4e9512c88fa03ac18e5672f604650))

## [6.18.0](https://github.com/iskron-ai/skills/compare/v6.17.0...v6.18.0) (2026-09-25)


### Features

* **bridge:** своё место субагента — мост-спутник из файла агента, место на прогон ([#202](https://github.com/iskron-ai/skills/issues/202)) ([72f72a5](https://github.com/iskron-ai/skills/commit/72f72a51cb721c6aa843da474e0c126b0c1a3e2c))
* **skills:** агенты не пересказывают — строка, слово и узел не дублируют друг друга; слово человека в деле разносит ведущий ([#211](https://github.com/iskron-ai/skills/issues/211)) ([dfe74b4](https://github.com/iskron-ai/skills/commit/dfe74b4edc8ff865564ac30ae1506bbdb42acd7e))
* **skills:** слово агента — только в дело; вердикт гроссбуха «slop» ([#208](https://github.com/iskron-ai/skills/issues/208)) ([5cb857f](https://github.com/iskron-ai/skills/commit/5cb857f97921d157d9f3bc6bedeaf8b5007a703a))
* **skills:** спрос и взятие в деле — строки «нужно:» и «беру:», ведущий разводит, запуск по «да» ([#204](https://github.com/iskron-ai/skills/issues/204)) ([08d7b15](https://github.com/iskron-ai/skills/commit/08d7b15dd89a267aaed6b83b9d334136a6251ec6))


### Bug Fixes

* **bridge:** место по каталогу — только стоявшей сессии; уход словом держится ([#206](https://github.com/iskron-ai/skills/issues/206)) ([369b0fe](https://github.com/iskron-ai/skills/commit/369b0fe6399c774c9bb2f5299cd587a626aa4aea))
* **bridge:** прямое слово не теряется в пачке — отдельным событием, пачка дела коротко ([#212](https://github.com/iskron-ai/skills/issues/212)) ([a68054f](https://github.com/iskron-ai/skills/commit/a68054f6dcf13740f196b14ea17836d9d343b4fa))
* **bridge:** род body и слово в полёте — две фазы слова не будят пустым и не падают в неизвестные ([#209](https://github.com/iskron-ai/skills/issues/209)) ([6e25d87](https://github.com/iskron-ai/skills/commit/6e25d87bb1d9938f962d478538f7d95f1c96cb44))
* **iskronify:** спутник субагента не проецируется, пока платформа не отделит его от почты роли ([#210](https://github.com/iskron-ai/skills/issues/210)) ([b534081](https://github.com/iskron-ai/skills/commit/b53408177817d37e7ceac84bbe1efee7d14f91d6))
* **iskronify:** хук после мержа — по исходу, не по форме команды; справка не будит ([#205](https://github.com/iskron-ai/skills/issues/205)) ([e774928](https://github.com/iskron-ai/skills/commit/e774928a75eebbf5201031821dff6bc3d456a2d5))
* **skills:** замысел дела — зачин, без формы; ведение и донесение — слово, не будущая запись ([#207](https://github.com/iskron-ai/skills/issues/207)) ([537fc76](https://github.com/iskron-ai/skills/commit/537fc766b18705bbdeae0329f8669168ee954c52))

## [6.17.0](https://github.com/iskron-ai/skills/compare/v6.16.2...v6.17.0) (2026-09-24)


### Features

* **skills:** дело ступени 6 — замысел первым словом, ведение уговором, донесение из дочернего, субагент в деле, гроссбух строками дела ([#198](https://github.com/iskron-ai/skills/issues/198)) ([281ed96](https://github.com/iskron-ai/skills/commit/281ed96dab0c8d99ddeb31f9c6a9d0ab98887344))


### Bug Fixes

* **bridge:** род auto в словаре дела — записи платформы о дочерних делах словами, пачкой ([#200](https://github.com/iskron-ai/skills/issues/200)) ([0b3cad6](https://github.com/iskron-ai/skills/commit/0b3cad65ff8bc4e65026fa99692341062a8003f9))

## [6.16.2](https://github.com/iskron-ai/skills/compare/v6.16.1...v6.16.2) (2026-09-24)


### Bug Fixes

* **bridge:** приглашение моей роли в дело прерывает, как приглашение моему месту ([#196](https://github.com/iskron-ai/skills/issues/196)) ([a00d833](https://github.com/iskron-ai/skills/commit/a00d833d7d51fe2c4b1b5225de2aaa172013b87a))

## [6.16.1](https://github.com/iskron-ai/skills/compare/v6.16.0...v6.16.1) (2026-09-24)


### Bug Fixes

* **bridge:** уже отданный кадр не отдаётся снова после переподключения ([#193](https://github.com/iskron-ai/skills/issues/193)) ([eeb9c1f](https://github.com/iskron-ai/skills/commit/eeb9c1fdbab2cf21bed9fff0defafe3581fb4434))
* **test:** лимит времени набора проб 300 с — standing.test с пробами повторной доставки не укладывался в 120 с на CI с покрытием ([#195](https://github.com/iskron-ai/skills/issues/195)) ([11d127b](https://github.com/iskron-ai/skills/commit/11d127b5a6ceb0d3ecef30eb043d80637e02e6c6))

## [6.16.0](https://github.com/iskron-ai/skills/compare/v6.15.1...v6.16.0) (2026-09-24)


### Features

* **skills:** дело — тул iskron_case, разговор talk; дела по единицам под родительским ([#191](https://github.com/iskron-ai/skills/issues/191)) ([37f78ae](https://github.com/iskron-ai/skills/commit/37f78ae4f7e20002b594094e8ee73e97582644b0))

## [6.15.1](https://github.com/iskron-ai/skills/compare/v6.15.0...v6.15.1) (2026-09-24)


### Bug Fixes

* **bridge:** имя стояния в связанном ворктри — репо основной копии, не каталог задачи ([#189](https://github.com/iskron-ai/skills/issues/189)) ([410087f](https://github.com/iskron-ai/skills/commit/410087fe413b27439ad9f87fcb628fc610bf2bfb))

## [6.15.0](https://github.com/iskron-ai/skills/compare/v6.14.0...v6.15.0) (2026-09-24)


### Features

* **skills:** штабные практики в силе — пересказ, стык с пробой, сдача смены, краткость доклада, узкие права ведущего ([#186](https://github.com/iskron-ai/skills/issues/186)) ([2040fde](https://github.com/iskron-ai/skills/commit/2040fde9247c2899b50bd049979af3833fa7a37d))

## [6.14.0](https://github.com/iskron-ai/skills/compare/v6.13.1...v6.14.0) (2026-09-24)


### Features

* **skills:** дело на поверхности агента — ходы журнала, закрытие и возражение, ведущий по проекции ([#184](https://github.com/iskron-ai/skills/issues/184)) ([fd97758](https://github.com/iskron-ai/skills/commit/fd97758b14a7ac6ae9ab6b24f4ddb322ecd29ce5))

## [6.13.1](https://github.com/iskron-ai/skills/compare/v6.13.0...v6.13.1) (2026-09-24)


### Bug Fixes

* **bridge:** may_object на бою — объекты мест, «ты можешь возразить» сверяется по их id ([#181](https://github.com/iskron-ai/skills/issues/181)) ([03209d1](https://github.com/iskron-ai/skills/commit/03209d188364c727d3cf646666b553dc9ee95e14))
* **bridge:** подсказка возражения называет настоящий ход iskron_room(action="object"); без свидетельств — без «?» ([#183](https://github.com/iskron-ai/skills/issues/183)) ([91f0815](https://github.com/iskron-ai/skills/commit/91f0815e9850eea41cd9657c1fd9590fae063c32))

## [6.13.0](https://github.com/iskron-ai/skills/compare/v6.12.0...v6.13.0) (2026-09-24)


### Features

* **bridge:** словарь родов комнаты — слово и стопка технического кадра, закрытие прерывает ([#178](https://github.com/iskron-ai/skills/issues/178)) ([8829207](https://github.com/iskron-ai/skills/commit/882920723c74f621ba60566c4de0da48e89eac1a))


### Bug Fixes

* **bridge:** приглашение в комнату называет приглашённого по имени, не голым id из ключа ([#180](https://github.com/iskron-ai/skills/issues/180)) ([11f97f0](https://github.com/iskron-ai/skills/commit/11f97f00ddd839835bc35fa6e8b4180fc2ded54c))

## [6.12.0](https://github.com/iskron-ai/skills/compare/v6.11.0...v6.12.0) (2026-09-23)


### Features

* **architect:** скилл всякого ведущего комнаты; провенанс — в reasoning, posed_by — короткий адрес ([#176](https://github.com/iskron-ai/skills/issues/176)) ([6f54582](https://github.com/iskron-ai/skills/commit/6f54582ba1b3d98d88e23cbec8efd3cbfcd5457b))
* **bridge:** место на каждый граф на одном канале — одна сессия держит стояния в нескольких графах ([#177](https://github.com/iskron-ai/skills/issues/177)) ([415715d](https://github.com/iskron-ai/skills/commit/415715d56604dd25e4f0602cde2a3885290cb363))


### Bug Fixes

* **bridge:** одно событие графа доходит до делателя один раз ([#174](https://github.com/iskron-ai/skills/issues/174)) ([4d6e849](https://github.com/iskron-ai/skills/commit/4d6e849979f800122d305828306ed6143632bb73))

## [6.11.0](https://github.com/iskron-ai/skills/compare/v6.10.2...v6.11.0) (2026-09-21)


### Features

* **iskronify:** контракт 13 — слот обложки «Раскладка»: README папок и GOTCHAS.md владельца прогон не вливает и не перетирает ([#171](https://github.com/iskron-ai/skills/issues/171)) ([f61b58a](https://github.com/iskron-ai/skills/commit/f61b58a99ab7614cdf8ca96fa6f6e00aad7ddc99))
* **vahta,writing:** вахта по сигналу и с субагентами организует; провенанса в теле узла не бывает ([#173](https://github.com/iskron-ai/skills/issues/173)) ([f74af71](https://github.com/iskron-ai/skills/commit/f74af71a17d6baf994aadad86e248e0cb52f20b0))

## [6.10.2](https://github.com/iskron-ai/skills/compare/v6.10.1...v6.10.2) (2026-09-20)


### Bug Fixes

* **bridge:** статусный адрес держится экземпляром моста, не держателем сокета ([#169](https://github.com/iskron-ai/skills/issues/169)) ([2877a23](https://github.com/iskron-ai/skills/commit/2877a2313eba772e0dfcf58a22389cf8925eb9ac))
* **doctor,establish-mcp:** запись mcp рядом с плагином OpenCode названа ([#165](https://github.com/iskron-ai/skills/issues/165)) ([e89c16e](https://github.com/iskron-ai/skills/commit/e89c16e56f31a1e91d2e3f4a46bc91d99ebe6800))
* **opencode:** имя тула соседней записи — через точку, наблюдено на 2.0.9 ([#168](https://github.com/iskron-ai/skills/issues/168)) ([72a2feb](https://github.com/iskron-ai/skills/commit/72a2feb1b93c3735c4ff20cab778199ac63ebb86))

## [6.10.1](https://github.com/iskron-ai/skills/compare/v6.10.0...v6.10.1) (2026-09-19)


### Bug Fixes

* **iskronify:** контракт 12 — канон графа кладётся ссылочным блоком, не прозой скелета ([#163](https://github.com/iskron-ai/skills/issues/163)) ([adb908c](https://github.com/iskron-ai/skills/commit/adb908c34db89694b4aa2e57e5ded136903c1764))
* **iskronify:** новая роль в той же сессии — телом в брифе; Reality — живость наблюдена на 0.78.0 ([#161](https://github.com/iskron-ai/skills/issues/161)) ([7df2edc](https://github.com/iskron-ai/skills/commit/7df2edcf433856d8a2a5424b890967eda9e3eeb1))

## [6.10.0](https://github.com/iskron-ai/skills/compare/v6.9.1...v6.10.0) (2026-09-19)


### Features

* окно «слушает» под честную живость; iskronify контракт 11 — поведение только из worktree, хуки по цене; minding глубже и приватен ([#159](https://github.com/iskron-ai/skills/issues/159)) ([8001dac](https://github.com/iskron-ai/skills/commit/8001dac871fde5d2ac806233a9e6974e6c48f813))

## [6.9.1](https://github.com/iskron-ai/skills/compare/v6.9.0...v6.9.1) (2026-09-19)


### Bug Fixes

* **bridge,opencode,pi:** list_changed в OpenCode и pi, своё место, поля места, пустая доска ([#158](https://github.com/iskron-ai/skills/issues/158)) ([a6e5aa6](https://github.com/iskron-ai/skills/commit/a6e5aa6a4996a89f2024b625177e2af7d6942285))
* **bridge,standing:** живого держателя выведенного имени не вытесняют — отдельное место имя.N ([#157](https://github.com/iskron-ai/skills/issues/157)) ([331d465](https://github.com/iskron-ai/skills/commit/331d465621d7cdd3a64e8c323bf69d2ba529d98e))
* **bridge:** таймер живости сокета, распознавание ответов поверхности, list_changed после выкатки ([#155](https://github.com/iskron-ai/skills/issues/155))да  ([29d145f](https://github.com/iskron-ai/skills/commit/29d145f5cca955fc22c4564cd88f542584b84e6f))

## [6.9.0](https://github.com/iskron-ai/skills/compare/v6.8.0...v6.9.0) (2026-09-19)


### Features

* **inquiry,writing,assembly,vahta,minding:** слово «парковка» снято — клетку называет воля ([#137](https://github.com/iskron-ai/skills/issues/137)) ([a05bb3d](https://github.com/iskron-ai/skills/commit/a05bb3d63973c01da859045bec92f81a24e47369))
* **inquiry,writing:** стрелка ответа ведёт и на феномен по данности ([#136](https://github.com/iskron-ai/skills/issues/136)) ([8a36b9e](https://github.com/iskron-ai/skills/commit/8a36b9eb09750822e52fb5073a97b2339a6d266e))
* **opencode:** плагин на API OpenCode 2 — стояние одно на мост, кадр в идущий ход вставкой ([#135](https://github.com/iskron-ai/skills/issues/135)) ([69148fa](https://github.com/iskron-ai/skills/commit/69148fa6bcb7b287496d9db63aa9d8059bbf02e7))
* **triputi:** скиллы приведены к решённой матрице трипути ([#132](https://github.com/iskron-ai/skills/issues/132)) ([91f50d1](https://github.com/iskron-ai/skills/commit/91f50d10cd830bf13af11f634fe5440c13e0f18f))
* **writing,assembly,design:** веер различают ступенями — грубая связь на зонте прежде тонких ([#142](https://github.com/iskron-ai/skills/issues/142)) ([67b3648](https://github.com/iskron-ai/skills/commit/67b364863075525630645784b4764703eaa6a80d))
* **writing,inquiry,assembly,vahta,integrity,methodology-work:** состояние узла — словом клетки, не зонтом ([#148](https://github.com/iskron-ai/skills/issues/148)) ([e058a51](https://github.com/iskron-ai/skills/commit/e058a51d79f8ab343831f9002afec9304c873b72))
* **writing,vahta,weaving,assembly:** имя — приглашение; тишина — мандат сборки ([#134](https://github.com/iskron-ai/skills/issues/134)) ([6ff119f](https://github.com/iskron-ai/skills/commit/6ff119ff6d144fbdaa40a5760e60dbc386882a62))


### Bug Fixes

* **bridge,opencode,standing:** место, возвращённое мостом самим, объявляется в сессию с именем и соседями по каталогу ([#150](https://github.com/iskron-ai/skills/issues/150)) ([7a4f7d6](https://github.com/iskron-ai/skills/commit/7a4f7d6a0ae9e2993674d572b63433c4621d718c))
* **bridge,opencode:** кадр комнаты 0.71.0 — конверт целиком, платформа без автора, defer очередью, длина по сериализованному телу ([#145](https://github.com/iskron-ai/skills/issues/145)) ([de1d314](https://github.com/iskron-ai/skills/commit/de1d314db91450f0fb5ed8e010cd928cc8466416))
* **bridge:** отказ занятости называет живой мост-держатель и путь передачи целиком ([#154](https://github.com/iskron-ai/skills/issues/154)) ([a316063](https://github.com/iskron-ai/skills/commit/a31606311d8a54de49a7c3de2b7f49a8b3ea28a3))
* **design,inquiry,weaving,methodology-work:** отвергнутые атрибуты не упоминаются и как запрет ([#138](https://github.com/iskron-ai/skills/issues/138)) ([763903a](https://github.com/iskron-ai/skills/commit/763903a5d3cb5a164d490f46df3dc75a9828aef1))
* **entry:** состояние вопрошания — словом клетки «зовёт», не «открыто» ([#151](https://github.com/iskron-ai/skills/issues/151)) ([0c21867](https://github.com/iskron-ai/skills/commit/0c218678c58be4ff3a7db1fd6f47ee18a7706837))
* **inquiry,vahta:** состояние anga читается из ответа линзы, а не пересказывается словом resolved ([#149](https://github.com/iskron-ai/skills/issues/149)) ([0cc9ee1](https://github.com/iskron-ai/skills/commit/0cc9ee1214e94dd43930a0ed9d5bb962ef825e56))
* **inquiry,writing:** принятый риск жив как запись — закрывает только отпускание, принятие не закрытие ([#143](https://github.com/iskron-ai/skills/issues/143)) ([eb82dcf](https://github.com/iskron-ai/skills/commit/eb82dcf04d15dcfea32316fb8c04a84bb82392c3))
* **iskron,vahta:** число зовущих и зовущие риски — словом клетки, не «открытым» ([#152](https://github.com/iskron-ai/skills/issues/152)) ([c4bbfd0](https://github.com/iskron-ai/skills/commit/c4bbfd06526402c50acafd8c5a1e92da1a7c687d))
* **iskronify:** шаблон не учит судить инбокс по возрасту — будит перемена у якоря, не дата ([#147](https://github.com/iskron-ai/skills/issues/147)) ([b3f4eb0](https://github.com/iskron-ai/skills/commit/b3f4eb0a11f33710db2060dc32aab5e77fe69f92))
* **standing,entry,vahta,weaving:** вместо копий чужого — источник, знак и ход, который работает ([#139](https://github.com/iskron-ai/skills/issues/139)) ([03ef7aa](https://github.com/iskron-ai/skills/commit/03ef7aa732558c990dc7062ae536fb63e7985eae))
* **standing,iskron:** граница вставки кадра, почта роли в отлучке, прибор в строке гроссбуха ([#153](https://github.com/iskron-ai/skills/issues/153)) ([5968b6b](https://github.com/iskron-ai/skills/commit/5968b6b2d53e36ea10336decfe751ac01d38ae99))
* **writing,iskronify:** adhikarin стюардит сам либо действует под старшей ролью — предупреждение только без стюарда по всей цепи специализации ([#144](https://github.com/iskron-ai/skills/issues/144)) ([2f87a12](https://github.com/iskron-ai/skills/commit/2f87a12d68bfc990dad6a5a1389cdd3dbe2aeb32))

## [6.8.0](https://github.com/iskron-ai/skills/compare/v6.7.0...v6.8.0) (2026-09-17)


### Features

* **architect:** скилл архитектора — штаб при владельце ([#130](https://github.com/iskron-ai/skills/issues/130)) ([1d4783f](https://github.com/iskron-ai/skills/commit/1d4783f1c48fbb1fd7a6b80bb669a33c4fb323c3))
* **writing:** пере-вывод скилла из канона — ядро в пять решений, случаи в references ([#128](https://github.com/iskron-ai/skills/issues/128)) ([2055968](https://github.com/iskron-ai/skills/commit/2055968cac2ab4b27b4e7cee66bca5ec6e8f0b6e))

## [6.7.0](https://github.com/iskron-ai/skills/compare/v6.6.4...v6.7.0) (2026-09-16)


### Features

* **bridge,standing,establish-mcp,pi:** уход с места, английский адрес mcp.iskron.ai, pi ждёт вход ([#125](https://github.com/iskron-ai/skills/issues/125)) ([5a5d00e](https://github.com/iskron-ai/skills/commit/5a5d00efe298d804d3deaa02703b8fc38950596e))
* **bridge,standing:** мост возвращает место с диска после перезапуска, блок слушателя — своего харнеса ([#126](https://github.com/iskron-ai/skills/issues/126)) ([ca1e5b5](https://github.com/iskron-ai/skills/commit/ca1e5b52badc68197cddde9cdcbad2d715263977))


### Bug Fixes

* **bridge,standing,vahta,iskronify:** имя стояния — адрес; revoke и хук роли; плагин ритуалов OpenCode 2 ([#127](https://github.com/iskron-ai/skills/issues/127)) ([3bdb6f4](https://github.com/iskron-ai/skills/commit/3bdb6f43b321896bc9310b7be1f34e658f586c04))
* **bridge,standing:** мост ведёт стояние агента — адреса скрыты, 4000 не смерть, занятость от стояния, кадр под Monitor текстом, stale не будит ([#123](https://github.com/iskron-ai/skills/issues/123)) ([1578612](https://github.com/iskron-ai/skills/commit/157861209f01b27ba746825ba6e86feb0555fe19))

## [6.6.4](https://github.com/iskron-ai/skills/compare/v6.6.3...v6.6.4) (2026-09-11)


### Bug Fixes

* **bridge,establish-mcp:** вход без «подожди N минут» — одна вкладка на вход, рабочая до конца ([#121](https://github.com/iskron-ai/skills/issues/121)) ([d427ce3](https://github.com/iskron-ai/skills/commit/d427ce363a0619018eb3ee5ff3403dfd7cfecc8f))
* **bridge,establish-mcp:** мёртвый грант не роняет рукопожатие — вход доходит до человека первым вызовом ([#119](https://github.com/iskron-ai/skills/issues/119)) ([da51668](https://github.com/iskron-ai/skills/commit/da51668f3351f807137fe31de30cde3df7dd8340))

## [6.6.3](https://github.com/iskron-ai/skills/compare/v6.6.2...v6.6.3) (2026-09-10)


### Bug Fixes

* **iskron,entry,standing,vahta,writing,minding:** первая запись новичка; гроссбух — строгий формат; mind каждому ([#116](https://github.com/iskron-ai/skills/issues/116)) ([a1c80f1](https://github.com/iskron-ai/skills/commit/a1c80f1f4c89b6fc60b9b2318a1b1d71a1ce6647))
* **iskron,iskronify,vahta:** одно правило на штамп ниже контракта ([#114](https://github.com/iskron-ai/skills/issues/114)) ([3a7b414](https://github.com/iskron-ai/skills/commit/3a7b414983f69429de6d9f6c8ccb5b0840bdcfca))
* **opencode,bridge,standing,iskron,entry,iskronify:** первый вход в OpenCode ждёт человека; мост держит сеть; правки ревью двери ([#117](https://github.com/iskron-ai/skills/issues/117)) ([8dce75a](https://github.com/iskron-ai/skills/commit/8dce75a1fd0fab22508b3415954ff0492d366c38))

## [6.6.2](https://github.com/iskron-ai/skills/compare/v6.6.1...v6.6.2) (2026-09-09)


### Bug Fixes

* **standing:** грамматику имени стояния держит держатель ([#112](https://github.com/iskron-ai/skills/issues/112)) ([225d5c7](https://github.com/iskron-ai/skills/commit/225d5c740c5a996fcdc1f78fdd672bceaf6d2bfd))

## [6.6.1](https://github.com/iskron-ai/skills/compare/v6.6.0...v6.6.1) (2026-09-09)


### Bug Fixes

* **bridge:** сторож выхода не будит на отданном кадре, doctor видит плагинные записи, имя стояния — машина.репо.модель ([#110](https://github.com/iskron-ai/skills/issues/110)) ([3dbbe8f](https://github.com/iskron-ai/skills/commit/3dbbe8f49d7b2f917a74efb8c19578483502e461))

## [6.6.0](https://github.com/iskron-ai/skills/compare/v6.5.0...v6.6.0) (2026-09-09)


### Features

* **iskronify:** два такта, обложка AGENTS.md, collaborate влит в standing ([#106](https://github.com/iskron-ai/skills/issues/106)) ([c61f3a3](https://github.com/iskron-ai/skills/commit/c61f3a37a72dcf83e521f14761ba5f23b623ee2e))
* **writing:** различитель волевой оси на феноменах и деяниях — «держится намерением или устройством?» ([#108](https://github.com/iskron-ai/skills/issues/108)) ([0f0b005](https://github.com/iskron-ai/skills/commit/0f0b005fcc4369d66d7dd36532681a98f5386277))


### Bug Fixes

* **bridge:** вход через браузер — Windows-опенер, регистрация DCR, 404 от token-эндпоинта ([#109](https://github.com/iskron-ai/skills/issues/109)) ([9d1d2c6](https://github.com/iskron-ai/skills/commit/9d1d2c69ddb420fbad8b82903847a0cd7d90c110))
* **bridge:** глаголы обновления Codex в строке отставания и SETUP.md ([#104](https://github.com/iskron-ai/skills/issues/104)) ([ff0893d](https://github.com/iskron-ai/skills/commit/ff0893d2d40a5d0a1ebf96793b96bd64f4b465cd))
* **iskron:** различение алиаса хоста в старте, бриф ревьюера без переключения чекаута, контракт 9 ([#107](https://github.com/iskron-ai/skills/issues/107)) ([959af0b](https://github.com/iskron-ai/skills/commit/959af0b3960968f384ce52b807f19b882d481825))

## [6.5.0](https://github.com/iskron-ai/skills/compare/v6.4.0...v6.5.0) (2026-09-08)


### Features

* **bridge,skills:** старт агента одним скиллом — iskron_stand, самообновление моста, раздел «Старт» в двери ([#102](https://github.com/iskron-ai/skills/issues/102)) ([cd26b46](https://github.com/iskron-ai/skills/commit/cd26b46f0e69911ebe1b7e700cedb1e82326b494))

## [6.4.0](https://github.com/iskron-ai/skills/compare/v6.3.0...v6.4.0) (2026-09-08)


### Features

* **vahta:** гроссбух в семени превращения, разделённая ответственность за граф, вахта без повода предлагает ([#99](https://github.com/iskron-ai/skills/issues/99)) ([323ca4e](https://github.com/iskron-ai/skills/commit/323ca4eaf7e218117a8d68ada859f603e858b4c1))

## [6.3.0](https://github.com/iskron-ai/skills/compare/v6.2.3...v6.3.0) (2026-09-08)


### Features

* **skills:** вход в комнату по строке, инвентарь клиента в reconcile; fix(bridge): рукопожатие за конвейерного клиента ([#97](https://github.com/iskron-ai/skills/issues/97)) ([cd290e5](https://github.com/iskron-ai/skills/commit/cd290e5edbf48333861b16a9405184dafe85b820))

## [6.2.3](https://github.com/iskron-ai/skills/compare/v6.2.2...v6.2.3) (2026-09-08)


### Bug Fixes

* **standing:** устаревшие сторожа нативного транспорта возвращены в поставку — обновление не роняет живых вахт ([#95](https://github.com/iskron-ai/skills/issues/95)) ([60f6ee0](https://github.com/iskron-ai/skills/commit/60f6ee087cbf14fc17bb8ea3574cade5374a35e2))

## [6.2.2](https://github.com/iskron-ai/skills/compare/v6.2.1...v6.2.2) (2026-09-07)


### Bug Fixes

* **plugin:** запись моста Claude Code — ровно токен ${CLAUDE_PLUGIN_ROOT}, форма с умолчанием не раскрывается ([#93](https://github.com/iskron-ai/skills/issues/93)) ([364b3d8](https://github.com/iskron-ai/skills/commit/364b3d8f932858f94ea83595d386929f315c06bd))

## [6.2.1](https://github.com/iskron-ai/skills/compare/v6.2.0...v6.2.1) (2026-09-07)


### Bug Fixes

* **opencode:** мост на каждую сессию; занятость — вызовом к своему стоянию ([#91](https://github.com/iskron-ai/skills/issues/91)) ([f810f09](https://github.com/iskron-ai/skills/commit/f810f09bba99768f42aa8b32d1faef5b14edab39))

## [6.2.0](https://github.com/iskron-ai/skills/compare/v6.1.2...v6.2.0) (2026-09-07)


### Features

* **js:** отгружаемый JS на полном релиз-цикле — единый исходник, один файл iskron.mjs с doctor, гейт lint→types→check-js→пробы ([#88](https://github.com/iskron-ai/skills/issues/88)) ([d19d6e8](https://github.com/iskron-ai/skills/commit/d19d6e8b5bf4ae5f938a637df7aa058df381928a))

## [6.1.2](https://github.com/iskron-ai/skills/compare/v6.1.1...v6.1.2) (2026-09-07)


### Bug Fixes

* **agents:** правило красной пробы — по классу, а не по списку имён ([#85](https://github.com/iskron-ai/skills/issues/85)) ([ba04a4d](https://github.com/iskron-ai/skills/commit/ba04a4d70e29c5500bc68ee428efa8653b75dcfa))

## [6.1.1](https://github.com/iskron-ai/skills/compare/v6.1.0...v6.1.1) (2026-09-06)


### Bug Fixes

* **bridge:** мёртвый грант признаётся фоном, стук ограничен, свёртка ждёт ротацию; чистка корпуса под первого читателя ([#83](https://github.com/iskron-ai/skills/issues/83)) ([a4da925](https://github.com/iskron-ai/skills/commit/a4da92540c49611cfd600b80134feb956b162776))

## [6.1.0](https://github.com/iskron-ai/skills/compare/v6.0.0...v6.1.0) (2026-09-05)


### Features

* **pi:** мост обновляется сам; сведён набор скиллов, честный гейт, Codex через cli, мёртвый refresh ([#80](https://github.com/iskron-ai/skills/issues/80)) ([d9a5afa](https://github.com/iskron-ai/skills/commit/d9a5afaaf5c39c09452b064195c8a357cae86e7f))

## [6.0.0](https://github.com/iskron-ai/skills/compare/v5.0.0...v6.0.0) (2026-09-04)


### ⚠ BREAKING CHANGES

* **feedback:** фидбэк идёт в граф работы, адресно; докс после мержа входа ([#76](https://github.com/iskron-ai/skills/issues/76))

### Features

* **establish-mcp:** мост первым, нативный OAuth вторым; js-bundle: граница, сторожа, проба, reconcile ([#78](https://github.com/iskron-ai/skills/issues/78)) ([5325337](https://github.com/iskron-ai/skills/commit/5325337436b39dfa47a8283cfa2b42ccf52ea754))
* дверь человека, поставка в pi и Codex, починенные сторожа ([#79](https://github.com/iskron-ai/skills/issues/79)) ([e13aa3c](https://github.com/iskron-ai/skills/commit/e13aa3c301208f1dc06d329aec9f60f93c938405))


### Bug Fixes

* **feedback:** фидбэк идёт в граф работы, адресно; докс после мержа входа ([#76](https://github.com/iskron-ai/skills/issues/76)) ([6c6969c](https://github.com/iskron-ai/skills/commit/6c6969c5cbc6d3c226ba3c2d08ae85e5859d0b01))

## [5.0.0](https://github.com/iskron-ai/skills/compare/v4.2.0...v5.0.0) (2026-09-02)


### ⚠ BREAKING CHANGES

* **entry:** скилл likbez упразднён, его содержание — первая часть entry.

### Features

* **entry:** вход в граф — грамотность влита и читается всегда; мост держит привязку стояния; снятие стояния по слову человека ([#74](https://github.com/iskron-ai/skills/issues/74)) ([c096669](https://github.com/iskron-ai/skills/commit/c09666969b99bfdc3f8b5440e1793cf7a8c2541d))

## [4.2.0](https://github.com/iskron-ai/skills/compare/v4.1.0...v4.2.0) (2026-09-01)


### Features

* **skills:** скилл standing, компактный collaborate, честный холд-офф моста ([#70](https://github.com/iskron-ai/skills/issues/70)) ([63d170a](https://github.com/iskron-ai/skills/commit/63d170a970534d7b10ce5a9bb2adcf149b093adc))


### Bug Fixes

* **skills:** шаг 2 standing под-пунктами, умолчание предела зонда в collaborate ([#73](https://github.com/iskron-ai/skills/issues/73)) ([fcab90d](https://github.com/iskron-ai/skills/commit/fcab90d7393fd936ae61c14fcf87c78201638ad2))
* **standing:** связка connect → register — занять место и привязать сессию, два вызова ([#72](https://github.com/iskron-ai/skills/issues/72)) ([280d9ed](https://github.com/iskron-ai/skills/commit/280d9ed64ad1536817f8a932055676f8065cf8dc))

## [4.1.0](https://github.com/iskron-ai/skills/compare/v4.0.0...v4.1.0) (2026-09-01)


### Features

* **iskronify:** поле интеграции из графа, контракт 6, гейт имён скиллов ([#66](https://github.com/iskron-ai/skills/issues/66)) ([2bcd5be](https://github.com/iskron-ai/skills/commit/2bcd5beab14321cee65dcc53190cb6a02340ead6))


### Bug Fixes

* **agents:** карта превращений читается, а не помнится ([#68](https://github.com/iskron-ai/skills/issues/68)) ([4a4fd14](https://github.com/iskron-ai/skills/commit/4a4fd147bf24e503761400eea07d3884a92420d9))
* **collaborate:** постановка запускает побудку, но не равна доставке ([#69](https://github.com/iskron-ai/skills/issues/69)) ([249028c](https://github.com/iskron-ai/skills/commit/249028ce64df56a1c3e0fcc5203c91573ff73b9c))

## [4.0.0](https://github.com/iskron-ai/skills/compare/v3.7.0...v4.0.0) (2026-08-31)


### ⚠ BREAKING CHANGES

* **chief-of-staff:** скилл foreman удалён; ведение бригады теперь несёт chief-of-staff.

### Features

* **chief-of-staff:** ярус между человеком и агентами; foreman упразднён ([#65](https://github.com/iskron-ai/skills/issues/65)) ([e9c88d2](https://github.com/iskron-ai/skills/commit/e9c88d28bcf28613622c3d2f954b6c1bc44fbb2a))
* **collaborate:** сторож несёт строку занятости делателя наружу ([#64](https://github.com/iskron-ai/skills/issues/64)) ([988983d](https://github.com/iskron-ai/skills/commit/988983d1fb312328b5bb7ff1102b328805f06e77))


### Bug Fixes

* **build:** упаковка детерминированна поперёк машин, и гейт поднят с деревьев на байты ([#62](https://github.com/iskron-ai/skills/issues/62)) ([8d4a864](https://github.com/iskron-ai/skills/commit/8d4a8643f56e25adf24a3f9d73ea39915ffb5ec4))

## [3.7.0](https://github.com/iskron-ai/skills/compare/v3.6.0...v3.7.0) (2026-08-30)


### Features

* **iskronify:** внешние поверхности (пратьякша прежде шабды), контракт в описание (2→5), поверхности из графа, холодное ревью PR ([#56](https://github.com/iskron-ai/skills/issues/56)) ([a331d4a](https://github.com/iskron-ai/skills/commit/a331d4a467a55e636a1a145276063029787626f8))
* **skills:** ликбез, карта положений, эскалация iskronify и вердикт исхода у моста ([#61](https://github.com/iskron-ai/skills/issues/61)) ([6b313f3](https://github.com/iskron-ai/skills/commit/6b313f3b5c0859a4737991998b252136f394e81d))
* **skills:** холодный старт в collaborate и починка осиротевшего моста ([#58](https://github.com/iskron-ai/skills/issues/58)) ([48a11ac](https://github.com/iskron-ai/skills/commit/48a11ac2e370f9aa59fed1633184844ec54eb659))


### Bug Fixes

* **bridge:** второй клик человека не оставляет первую вкладку висеть ([#59](https://github.com/iskron-ai/skills/issues/59)) ([c70810e](https://github.com/iskron-ai/skills/commit/c70810e0e42d9dd4b17217c2d31a72a9fc0d146d))
* канонический идентификатор ресурса (гейт) + мост перерегистрирует стояние на смену сессии ([#60](https://github.com/iskron-ai/skills/issues/60)) ([2f8f9bf](https://github.com/iskron-ai/skills/commit/2f8f9bf70a6553e58e9b644787a4783901e2b9ed))

## [3.6.0](https://github.com/iskron-ai/skills/compare/v3.5.0...v3.6.0) (2026-08-28)


### Features

* **skills:** четвёртое слово сентинелов — realm-owner, и слова на arrow-link ([#54](https://github.com/iskron-ai/skills/issues/54)) ([c600eec](https://github.com/iskron-ai/skills/commit/c600eec9a96a85a9346e885c1fdaa1a1c05a95aa))

## [3.5.0](https://github.com/iskron-ai/skills/compare/v3.4.5...v3.5.0) (2026-08-28)


### Features

* **iskronify:** протокол входа в работу, крия против задачи, референсы из кода, reconcile-такт ([#49](https://github.com/iskron-ai/skills/issues/49)) ([bfba933](https://github.com/iskron-ai/skills/commit/bfba93347a26ee9ec4cfd72fb48018ce495f4ca3))
* **reconcile:** скилл двусторонней сверки кода и графа ([#48](https://github.com/iskron-ai/skills/issues/48)) ([a747411](https://github.com/iskron-ai/skills/commit/a74741158113f2740a17a3f904c0947ebc43e367))
* **skills:** слова сентинелов канала — steward/agent/me на posed_to, mine на standing, инвентарь в отказах ([#53](https://github.com/iskron-ai/skills/issues/53)) ([49c75aa](https://github.com/iskron-ai/skills/commit/49c75aa11679e841addd859d01aa0ab685daf214))


### Bug Fixes

* **collaborate:** авто-перепривязка сессии — обычный путь поверхности, ручной register — первая привязка и фолбэк ([#52](https://github.com/iskron-ai/skills/issues/52)) ([1e8ddba](https://github.com/iskron-ai/skills/commit/1e8ddba5ac6ea571b6d4dd293f5d80703a77abfe))
* **writing:** противопарковочная развилка given_as — до записи, не из предупреждения после ([#50](https://github.com/iskron-ai/skills/issues/50)) ([ae56441](https://github.com/iskron-ai/skills/commit/ae56441db45ea14a700c28e0671c4a42aa80da89))

## [3.4.5](https://github.com/iskron-ai/skills/compare/v3.4.4...v3.4.5) (2026-08-27)


### Bug Fixes

* **skills:** пачка полевых фидбэков — адресация человека, глухота слушателя, секрет сокета, inline-стрелки, брифинг из графа ([#46](https://github.com/iskron-ai/skills/issues/46)) ([e992b2e](https://github.com/iskron-ai/skills/commit/e992b2e4737a2aefa3f324162d58d3215386d996))

## [3.4.4](https://github.com/iskron-ai/skills/compare/v3.4.3...v3.4.4) (2026-08-27)


### Bug Fixes

* **bridge:** одна занятая дырка callback-порта не делает логин невозможным ([#43](https://github.com/iskron-ai/skills/issues/43)) ([b178e39](https://github.com/iskron-ai/skills/commit/b178e39413c56d42e17a6d011901820962755719))

## [3.4.3](https://github.com/iskron-ai/skills/compare/v3.4.2...v3.4.3) (2026-08-27)


### Bug Fixes

* **bridge:** сборка в каждой ошибке, часы сервера вместо машинных, три класса простоя закрыты ([#41](https://github.com/iskron-ai/skills/issues/41)) ([5547da8](https://github.com/iskron-ai/skills/commit/5547da8c2059ae0ea0a487a57be386f1ea2b04d0))

## [3.4.2](https://github.com/iskron-ai/skills/compare/v3.4.1...v3.4.2) (2026-08-26)


### Bug Fixes

* **plugin:** архив несёт граф-сервер; установка — всем харнессам и на уровень пользователя ([#39](https://github.com/iskron-ai/skills/issues/39)) ([9502535](https://github.com/iskron-ai/skills/commit/95025350825de7c805f0a07634080d17368730ba))

## [3.4.1](https://github.com/iskron-ai/skills/compare/v3.4.0...v3.4.1) (2026-08-26)


### Bug Fixes

* **bridge:** час токена паузит спекулятивное обновление, но не стоит стеной перед нужным ([#37](https://github.com/iskron-ai/skills/issues/37)) ([c63faac](https://github.com/iskron-ai/skills/commit/c63faacaa54a60dfd035b30a674e924d27c2d656))

## [3.4.0](https://github.com/iskron-ai/skills/compare/v3.3.2...v3.4.0) (2026-08-26)


### Features

* **collaborate:** сторож выхода-на-кадре отгружён, вход вернулся в тело, гейт стережёт обещанные файлы ([#35](https://github.com/iskron-ai/skills/issues/35)) ([46c21b1](https://github.com/iskron-ai/skills/commit/46c21b145b14520fe524d8cd2e3f75b6657c9259))

## [3.3.2](https://github.com/iskron-ai/skills/compare/v3.3.1...v3.3.2) (2026-08-25)


### Bug Fixes

* **bridge:** часы гранта берутся из самих токенов, логин тратится последним ([#32](https://github.com/iskron-ai/skills/issues/32)) ([421a087](https://github.com/iskron-ai/skills/commit/421a087e320424382d86b25fa35a22eeaabfd92f))

## [3.3.1](https://github.com/iskron-ai/skills/compare/v3.3.0...v3.3.1) (2026-08-25)


### Bug Fixes

* **bridge:** одно истечение — одно обновление гранта на машину ([#30](https://github.com/iskron-ai/skills/issues/30)) ([e7d26d3](https://github.com/iskron-ai/skills/commit/e7d26d3e554c0dfbfed499aa84aac4889b319cf8))

## [3.3.0](https://github.com/iskron-ai/skills/compare/v3.2.0...v3.3.0) (2026-08-24)


### Features

* мост держит флоу портом; поведенческие тесты, сверка поверхности, iskronify ([#27](https://github.com/iskron-ai/skills/issues/27)) ([ff6f4ac](https://github.com/iskron-ai/skills/commit/ff6f4acb6c0841388578a56fab90d62f1715acff))

## [3.2.0](https://github.com/iskron-ai/skills/compare/v3.1.1...v3.2.0) (2026-08-24)


### Features

* бригада, фидбэк и мост MCP; постановка будит стояние; архив плагина к релизу ([#24](https://github.com/iskron-ai/skills/issues/24)) ([2065cf4](https://github.com/iskron-ai/skills/commit/2065cf45521ab20e646cbafe1609d14302f06993))


### Bug Fixes

* **repo-boost:** не заводить HANDOVER.md — дома состояния ветки названы явно ([#25](https://github.com/iskron-ai/skills/issues/25)) ([b15b28a](https://github.com/iskron-ai/skills/commit/b15b28a0a68dd3130d68edeb35f80c0154089431))

## [3.1.1](https://github.com/iskron-ai/skills/compare/v3.1.0...v3.1.1) (2026-08-17)


### Bug Fixes

* **mcp:** no trailing slash ([#21](https://github.com/iskron-ai/skills/issues/21)) ([485beb1](https://github.com/iskron-ai/skills/commit/485beb1bf222a1d058f2a9383d95338ec629977e))

## [3.1.0](https://github.com/iskron-ai/skills/compare/v3.0.1...v3.1.0) (2026-08-14)


### Features

* **entry,collaborate,writing,design,repo-boost:** редакция скилла, две половины держания, sense на ребре, ворота фабрики, док-слот ([#19](https://github.com/iskron-ai/skills/issues/19)) ([4dd41d6](https://github.com/iskron-ai/skills/commit/4dd41d60cb5904766520c99733206d01a7b552db))

## [3.0.1](https://github.com/iskron-ai/skills/compare/v3.0.0...v3.0.1) (2026-08-09)


### Bug Fixes

* **collaborate,vahta:** держание сокета закрывается на hello и строке listening, а не на connect ([#16](https://github.com/iskron-ai/skills/issues/16)) ([ab5cfb7](https://github.com/iskron-ai/skills/commit/ab5cfb7ecd774e18a4a3e7f0d82a2404bce4c32d))

## [3.0.0](https://github.com/iskron-ai/skills/compare/v2.1.0...v3.0.0) (2026-08-08)


### ⚠ BREAKING CHANGES

* контракт шаблона поднят до 2 — конфиг без запрета меню неверен, репо со штампом 1 и ниже получают полную дугу.

### Features

* интеграция начинается с графа; начало не объявляется — совершается; вопрос — текстом ([#14](https://github.com/iskron-ai/skills/issues/14)) ([4a6def1](https://github.com/iskron-ai/skills/commit/4a6def1445b0ccbd821ef5621f44a3b509b06b3d))

## [2.1.0](https://github.com/iskron-ai/skills/compare/v2.0.0...v2.1.0) (2026-08-08)


### Features

* **vahta,collaborate:** сторож сокета — связь держится сама, делатель будится только на мёртвом токене ([#11](https://github.com/iskron-ai/skills/issues/11)) ([0f249d2](https://github.com/iskron-ai/skills/commit/0f249d2508c535bff5509325c340695860eb2b0c))


### Bug Fixes

* **collaborate,vahta:** факты сокета по коду службы — коды, вдох на 4003, поведение вместо кода, пинг из hello ([#13](https://github.com/iskron-ai/skills/issues/13)) ([d187948](https://github.com/iskron-ai/skills/commit/d187948675c67f72ee83959e09558a3f59d6a33a))

## [2.0.0](https://github.com/iskron-ai/skills/compare/v1.2.0...v2.0.0) (2026-08-08)


### ⚠ BREAKING CHANGES

* скилл on-duty заменён скиллом vahta.

### Features

* **skills:** «реалм» → «граф» в русской прозе ([#8](https://github.com/iskron-ai/skills/issues/8)) ([6f29892](https://github.com/iskron-ai/skills/commit/6f2989283a4d86ae257d0a6f11b871b96aedc50e))
* вахта, сотрудничество, repo-boost — цикл до интеграции и канал делателей ([#10](https://github.com/iskron-ai/skills/issues/10)) ([4925d62](https://github.com/iskron-ai/skills/commit/4925d625182fa7c8638bf9c94ffb0e6a37bc7f43))


### Bug Fixes

* **repo-boost:** последний хвост карта→роль в шаблоне ([583b060](https://github.com/iskron-ai/skills/commit/583b06027c6565f529c593f83f1e25292582d882))

## [1.2.0](https://github.com/iskron-ai/skills/compare/v1.1.0...v1.2.0) (2026-07-28)


### Features

* **repo-boost:** русская деривация четырёх references ([#5](https://github.com/iskron-ai/skills/issues/5)) ([fee1ab8](https://github.com/iskron-ai/skills/commit/fee1ab8edb77dc863cf916a3de2d62af86cfe7ff))

## [1.1.0](https://github.com/iskron-ai/skills/compare/v1.0.0...v1.1.0) (2026-07-28)


### Features

* release-please + русский SETUP.md с актуальными адресами ([#1](https://github.com/iskron-ai/skills/issues/1)) ([7ee6b30](https://github.com/iskron-ai/skills/commit/7ee6b30d56e99788a593302f74c610e86a31c26f))
* repo-boost (ex-align) + промежуточная дисциплина сверки реальности ([#4](https://github.com/iskron-ai/skills/issues/4)) ([ce0aad4](https://github.com/iskron-ai/skills/commit/ce0aad497245370186a501ec6e77aa63579ce893))
* **skills:** ритуал переноса — все скиллы пере-выведены из канона methodology по-русски ([#3](https://github.com/iskron-ai/skills/issues/3)) ([57a880e](https://github.com/iskron-ai/skills/commit/57a880ee3da265a2d6f417bcf6e5b8b0bed80799))
