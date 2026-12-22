# js/shared/api — модули областей api

Каждое обращение моста, плагинов и CLI к api nks идёт через эти модули, по одному на область (решение #12838, вопрос #12839); адрес двери написан только здесь. Остальной код зовёт функцию модуля и адресов api не знает; смена адреса двери правит один модуль. Носитель «дверь → область → крейт → вход и выход» — таблица адресов #12640; область — первый сегмент нового адреса (#12628). Все двери стоят на новых адресах `/<область>/v1/…` (api 0.219.0+ на всех домах); прежних адресов мост не зовёт.

- `door.ts` — общее ядро: `ask` (метод и тело JSON ставит дверь, заголовки, сигнал и `redirect` — вызывающий; сеть — `namedFetch` из `../http.ts`), тип ответа `Answer<T>` (`json()` отдаёт тип, объявленный дверью), `Init`, `Listed<T>`; `read` — дверь, чей ответ читает модуль: `json()` ответа 2xx — тело в объявленной форме, иначе `null` (не та форма, не JSON, отказ); статус, текст и правило отказа (`ruleOf`) — вызывающего; `Row`/`rowOf` — простой объект ответа; `areaRoot` — корень двери области `<api>/<область>/v1`; `apiBase` — api рядом с каналом (origin сокета + `/api`, #7510).

Типы ответов — в модуле двери, по контракту (документ `openapi.json`, связка по operationId из #12640), с теми полями, что мост читает; разбор — функцией `…Of` рядом (`realmsPageOf`, `caseViewOf`, `inviteQueueOf`, `raisedPageOf`, `standingViewOf`, `orderViewOf`). Вызывающий не разбирает сырой ответ: `null` он называет своим кодом.

Область `places` (`/places/v1`):

- `places.ts` — места: `POST /places/v1/standings/{id}/stop` (`stopStanding`), `DELETE /places/v1/standings/{id}` (`revokeStanding` → `null`, тела нет), `PATCH /places/v1/standings/{id}` (`patchStanding`, модель места → `StandingView`), `GET /places/v1/me/standings?standing=` (`myStanding`).
- `channel.ts` — двери канала: токен и секрет выданного адреса сокета (`channelTokenOf`, `secretOf`), адрес строки занятости (`statusUrl`, `STATUS_RE`) — читаются по хвосту `/channel/…`, какой бы корень адресу ни дал сервис; диспетчер `/places/v1/channel/mux` (`muxUrlOf`), конец сессии `POST /places/v1/channel/ws/{token}/event` (`postChannelEvent`).
- `orders.ts` — приказы останова учётки: `GET /places/v1/me/orders?[open=true&]limit&since` (`myOrders`), `POST /places/v1/me/orders/{id}/ack` (`ackOrder` → `OrderView`).

Область `cases` (`/cases/v1`):

- `cases.ts` — дела: `GET /cases/v1/rooms/{id}` (`caseOf` → `CaseView`), `GET /cases/v1/rooms/{id}/history?since&limit&advance=false` (`caseHistory`), `POST /cases/v1/realms/{realm}/invites/take` (`takeInvite`, взятие зова учёткой машины до запуска, #12742), `POST /cases/v1/realms/{realm}/invites/refuse` (`refuseInvite`, отказ подъёма в деле зова учёткой машины, #12929).
- `orchestra.ts` — очереди оркестратора по графу: `GET /cases/v1/realms/{realm}/invites` (`realmInvites` → `InviteQueue`; на зове — `refusals`, последний отказ каждой учётки, `refusalsOf`, #12929), `GET /cases/v1/realms/{realm}/raised?limit&since` (`realmRaised` → `RaisedPage`).

Область `graph` (`/graph/v1`):

- `graph.ts` — граф: `GET /graph/v1/realms?limit&cursor` (`listRealms` → `RealmsPage`), `GET /graph/v1/nodes/{seq}` (`readNode`).

Область `models` (`/models/v1`):

- `models.ts` — прокси моделей и рабочие настройки Спутника (#1772, #12953, #13171): `GET /models/v1/models` (`listModels` → `ModelsList`), `POST /models/v1/chat/completions` (`completeChat` → `ChatCompletion`), `GET /models/v1/me/companion` (`myCompanion` → `CompanionProfile`).

Область `money` (`/money/v1`):

- `money.ts` — расход и биллинг учётки (`nks-api 0.231.0`, #13163 v5, №6540 [34]): `GET /money/v1/me/usage?expand=service` (`myServiceUsage` → `ServiceUsage`, срез `by_service.items[]` по службам `oracle`, `secretary` и др. со встроенными и `byok_*` токенами).

Область `people` (`/people/v1`):

- `people.ts` — `GET /people/v1/whoami` (`whoami` → id учётки), без заголовка графа.

Без области:

- `service.ts` — дверь сборщика: `GET /version` (`serviceVersion`) — по таблице остаётся на своём адресе.

Вне модулей не области этого api: MCP-сервер и вход OAuth (`../../bridge/oauth/`, `../mcpsession.ts`), api сервера OpenCode (`/api/session`, `../../bridge/exec-prepare.ts`), релизы GitHub.

Ограда — `make check-api-paths` (`scripts/check-api-paths.mjs`, в `make check` и CI): путь двери api (сегмент двери, корень области `/<область>/v<N>`, база `/api`, вызов `areaRoot(`) в `js/{bridge,shared,opencode,extension,watchdog,cli,dsh}` вне этого каталога роняет гейт; внутри модулей роняет дверь, положенная прямо на базу api (`${base}/…`) мимо `areaRoot` — прежний адрес. Новая дверь — функция в модуле своей области с типами входа и выхода; новая область — новый файл здесь и строка выше.
