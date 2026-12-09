# js/shared/api — модули областей api

Каждое обращение моста, плагинов и CLI к api nks идёт через эти модули, по одному на область (решение #12838, вопрос #12839); адрес двери написан только здесь. Остальной код зовёт функцию модуля и адресов api не знает; смена адреса двери правит один модуль. Носитель «дверь → область → крейт → вход и выход» — таблица адресов #12640; область — первый сегмент нового адреса (#12628).

- `door.ts` — общее ядро: `ask` (метод и тело JSON ставит дверь, заголовки, сигнал и `redirect` — вызывающий; сеть — `namedFetch` из `../http.ts`), тип ответа `Answer<T>` (`json()` отдаёт тип, объявленный дверью), `Init`, `Listed<T>`; `apiBase` — api рядом с каналом (origin сокета + `/api`, #7510).
- `places.ts` — места: `POST /standings/{id}/stop` (`stopStanding`), `DELETE /standings/{id}` (`revokeStanding`), `PATCH /standings/{id}` (`patchStanding`, модель места), `GET /me/standings?standing=` (`myStanding`).
- `channel.ts` — двери канала той же области мест: токен и секрет адреса сокета (`channelTokenOf`, `secretOf`), адрес строки занятости (`statusUrl`, `STATUS_RE`), диспетчер (`muxUrlOf`, `/channel/mux`), конец сессии `POST /channel/ws/{token}/event` (`postChannelEvent`).
- `cases.ts` — дела: `GET /rooms/{id}` (`caseOf`), `GET /rooms/{id}/history?since&limit&advance=false` (`caseHistory`), `POST /cases/v1/realms/{realm}/invites/take` (`takeInvite`, взятие зова учёткой машины до запуска, #12742).
- `orchestra.ts` — очереди оркестратора по графу: `GET /realms/{realm}/invites` (`realmInvites`), `GET /realms/{realm}/raised?limit&since` (`realmRaised`).
- `orders.ts` — приказы останова учётки: `GET /me/orders?[open=true&]limit&since` (`myOrders`), `POST /me/orders/{id}/ack` (`ackOrder`).
- `graph.ts` — граф: `GET /realms?limit&cursor` (`listRealms`), `GET /nodes/{seq}` (`readNode`).
- `service.ts` — дверь сборщика без области: `GET /version` (`serviceVersion`).

Вне модулей не области этого api: MCP-сервер и вход OAuth (`../../bridge/oauth/`, `../mcpsession.ts`), api сервера OpenCode (`/api/session`, `../../bridge/exec-prepare.ts`), релизы GitHub.

Ограда — `make check-api-paths` (`scripts/check-api-paths.mjs`, в `make check` и CI): путь двери api в `js/{bridge,shared,opencode,extension,watchdog,cli,dsh}` вне этого каталога роняет гейт. Новая дверь — функция в модуле своей области с типами входа и выхода; новая область — новый файл здесь и строка выше.
