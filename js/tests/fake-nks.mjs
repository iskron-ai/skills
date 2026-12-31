// A local stand-in for an OAuth-protected streamable-HTTP MCP server.
//
// It exists so the bridge's whole authorization leg — discovery, dynamic client
// registration, PKCE, the loopback redirect, token exchange, refresh rotation —
// can be watched end to end without a browser and without the product instance.
// The one leg it cannot stand in for is a human deciding to consent; here the
// test plays that part by fetching the authorize URL itself.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";

import {
  admit,
  createAddresses,
  legacyIn,
  positive,
  PUBLIC,
  PUBLIC_HEADER,
} from "./fake-addresses.mjs";
import { answerRefusal } from "./fake-asks.mjs";
import { capsFilter, capsOpen, capsState, capsUnknown, capsVisible } from "./fake-caps.mjs";
import {
  DEVICE_GRANT,
  deviceAuthorize,
  deviceControl,
  deviceMeta,
  devicePoll,
  deviceState,
} from "./fake-device.mjs";
import { ordersControl, ordersRoute, ordersState } from "./fake-orders.mjs";
import { realmListFields, realmListText } from "./realm-list-text.mjs";

// Аргументы, которые объявляет схема каждого тула в снимке поверхности
// (fixtures/surface.json, `make surface`). Наблюдено у iskron_channel (r5 #6102):
// сервер собирает тело /channels* из фиксированного списка и МОЛЧА роняет прочее —
// без отказа; фейк делает так же для всех тулов, иначе проба зеленеет на
// поверхности, которой нет. Предел модели: фильтр — по схеме тула, не по действию
// (у register сервер берёт уже, чем объявляет схема). Тул, которого в снимке нет,
// идёт как пришёл: о нём фейку судить нечем.
const DECLARED_ARGS =
  JSON.parse(readFileSync(new URL("../../fixtures/surface.json", import.meta.url), "utf8")).args ??
  {};

// Имя моста в каждом его запросе (#9972): имя поставки и версия сборки (пробы
// обновления штампуют копиям свою).
const BRIDGE_AGENT = /^iskron-bridge\/\d+\.\d+\.\d+$/;

/**
 * Сцена перехода (#6702): выпуск до имени моста шлёт user-agent рантайма — тот же, что
 * голый fetch ветки. Копия прошлого выпуска в `to` метит каждый свой запрос и апгрейд
 * past-release/<версия> (преамбула после шебанга; её демон — та же копия), фейк отсеивает
 * ровно их, запросы моста ветки остаются под проверкой. Возвращает путь копии.
 */
export function pastRelease(fake, file, to) {
  const text = readFileSync(file, "utf8");
  const version = /^(?:const|let|var)\s+VERSION\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? "?";
  fake.state.pastRelease = version;
  const ua = JSON.stringify(`past-release/${version}`);
  const preamble = [
    `globalThis.fetch = ((bare) => (input, init = {}) => {`,
    `  const headers = new Headers(init.headers);`,
    `  headers.set("user-agent", ${ua});`,
    `  return bare(input, { ...init, headers });`,
    `})(globalThis.fetch);`,
    `globalThis.WebSocket = class extends globalThis.WebSocket {`,
    `  constructor(url, init) {`,
    `    const o = typeof init === "string" || Array.isArray(init) ? { protocols: init } : init;`,
    `    super(url, { ...o, headers: { ...o?.headers, "user-agent": ${ua} } });`,
    `  }`,
    `};`,
  ].join("\n");
  const [first, ...rest] = text.split("\n");
  const body = first.startsWith("#!")
    ? [first, preamble, ...rest].join("\n")
    : [preamble, text].join("\n");
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, body);
  return to;
}

const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256 = (s) => createHash("sha256").update(s).digest();
const token = (p) => `${p}-${b64url(randomBytes(9))}`;
// Tokens that carry their own hours, the way a real server's JWTs do.
const jwt = (claims) => [b64url('{"alg":"none"}'), b64url(JSON.stringify(claims)), "sig"].join(".");
const secs = (ms) => Math.floor(ms / 1000); // a JWT keeps whole seconds, so the test does too

// A refresh token the server holds back until the access token is nearly spent:
// carried as a JWT `nbf`, refused in the words of a dead grant if used early.
function mintRefresh(st) {
  if (!st.refreshNotBeforeMs) {
    st.refreshValidFrom = 0;
    return token("refresh");
  }
  const nbf = secs(st.snow() + st.refreshNotBeforeMs);
  st.refreshValidFrom = nbf * 1000; // the server keeps exactly the hour it stamped
  return jwt({ nbf, exp: nbf + 172_800 });
}
// An access token whose own `exp` is the authority; accessExpSkewSec lets a test
// make the claim disagree with the advertised expires_in, as a server may.
function mintAccess(st) {
  if (!st.accessExpSkewSec) return token("access");
  return jwt({ exp: secs(st.snow()) + st.accessTtl - st.accessExpSkewSec });
}

// Ответ iskron_channel(action="register") — дословная форма живого сервера 0.74.0;
// без id (registerNoId) строки id нет вовсе. id — публичный номер места (fake-addresses.mjs).
const registeredText = (name, id) =>
  `Эта сессия теперь говорит от стояния @tester:${name ?? "(unnamed)"}. Ничего не выпущено и никто не вытеснен — слушающий на этом стоянии слушать не перестал.\n` +
  (id
    ? `  🪪 id этого места — им сужают строку занятости до него одного, и его же берёт отзыв:\n     ${id}\n`
    : "") +
  "\n  Приписывание держится на сессии; …";
// Та же форма по-английски — предположена, на .ai не наблюдена (#6632 п.2).
const registeredTextEn = (name, id) =>
  `This session now speaks from the standing @tester:${name ?? "(unnamed)"}. Nothing released and nobody displaced — whoever listens on this standing keeps listening.\n` +
  (id
    ? `  🪪 id of this seat — it narrows the busy line to this seat alone, and revoke takes it too:\n     ${id}\n`
    : "") +
  "\n  Attribution holds on the session; …";

// Один ws-кадр сервера клиенту (без маски): FIN + opcode, длина в одной из трёх форм.
/** Обрезка прозы по слову до max знаков с «…» — как api 0.108.0 (#6729). */
// Своя запись правила, не код моста: слова набираются, пока влезают в max-1 знаков.
function trimToWord(text, max) {
  let kept = "";
  for (const w of text.split(" ")) {
    const next = kept ? `${kept} ${w}` : w;
    if ([...next].length > max - 1) break;
    kept = next;
  }
  return (kept || [...text].slice(0, max - 1).join("")) + "…";
}

export function wsFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, "utf8");
  let head;
  if (data.length < 126) head = Buffer.from([0x80 | opcode, data.length]);
  else if (data.length < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(data.length, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([head, data]);
}

/** Whole client frames from the head of `buf` (masked, as a client sends); each carries the rest. */
export function* clientFrames(buf) {
  let rest = buf;
  while (rest.length >= 2) {
    const masked = (rest[1] & 0x80) !== 0;
    let len = rest[1] & 0x7f;
    let at = 2;
    if (len === 126) {
      if (rest.length < 4) return;
      len = rest.readUInt16BE(2);
      at = 4;
    } else if (len === 127) {
      if (rest.length < 10) return;
      len = Number(rest.readBigUInt64BE(2));
      at = 10;
    }
    const mask = masked ? rest.subarray(at, at + 4) : null;
    if (masked) at += 4;
    if (rest.length < at + len) return;
    const payload = Buffer.from(rest.subarray(at, at + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    const opcode = rest[0] & 0x0f;
    rest = rest.subarray(at + len);
    yield { opcode, payload, rest };
  }
}

export async function startFakeNks(opts = {}) {
  const st = {
    openAsks: new Map(), // "room|key" → entry of the key's open ask (fake-asks.mjs)
    accessTtl: opts.accessTtl ?? 3600,
    clients: new Map(),
    codes: new Map(),
    access: null,
    refresh: null,
    // A personal access token the server also honours (the bridge's second
    // entrance, no OAuth at all): /mcp takes it as a bearer like any access token.
    pat: opts.pat ?? null,
    sessions: new Set(),
    dead: new Set(),
    // Смена каталога посреди сессии, как у mcp 0.111.0 (#6819): /control {list_changed:true}
    // помечает живые сессии; ответ на запрос с id, кроме initialize, идёт SSE с
    // notifications/tools/list_changed впереди, пока сессия не спросит tools/list.
    // listChangedOn: "tools/list" — уведомление едет только в tools/list (смена легла прямо перед ним).
    listMarked: new Set(),
    listChangedOn: null,
    listChangedSent: [], // метод каждого запроса, в чьём ответе ушло уведомление
    initSids: [], // Mcp-Session-Id каждого рукопожатия, как пришло (null — без заголовка)
    initAt: [], // мгновение каждого рукопожатия
    initReleasedAt: null, // мгновение снятия init_hold, в тех же часах, что initAt
    registerAt: [], // мгновение каждого register места
    initDelayMs: 0,
    initRefuse: null,
    initError: false, // рукопожатие отвечает ошибкой JSON-RPC
    // Закрытие сессии клиентом (спека MCP, DELETE с её id; #9174): каждый DELETE как пришёл.
    deletes: [],
    // Кто спрашивал (#9972): метод, путь и user-agent каждого запроса и апгрейда, кроме
    // /control пробы и /authorize — его открывает «человек», не мост.
    agents: [],
    deleteStatus: null, // ответ на DELETE этим кодом, сессия не закрывается
    deleteHangMs: 0, // DELETE держится открытым столько — ответ позже срока клиента
    // faults the test switches on through /control
    refreshStatus: null, // e.g. 503 (transient) or 400 (definitive)
    refreshError: null,
    refreshMessage: null,
    mcpStatus: null, // force an HTTP status on /mcp
    mcpMarkedStatusOnce: 0,
    mcpHangMs: 0, // hold /mcp open past the caller's deadline: the request left, the answer never came
    revokeReplyDelayMs: 0, // revoke: the 4001 close goes out first, the HTTP answer this much later
    closeCodeDelayMs: 0, // close: the HTTP answer goes out first, the 4001 close this much later
    endedFrame: false, // revoke/close: a standing_ended frame per seat instead of the 4001 close (api 0.121.0); close: "beside-first"
    statusDelayMs: 0,
    statusDrop: 0, // this many next status POSTs: the request is read, the connection closed without an answer
    mcpDrop: 0, // the same for this many next MCP POSTs
    mcpDropAction: null, // …only those of this "<tool>:<action>"
    listDelayMs: 0,
    realmDelayMs: 0, // hold the realm list (iskron_realm list) answer open this long
    realmResult: null, // Override the list result to probe unreadable/structured answers.
    registerToolDelayMs: 0, // hold the iskron_channel register tool open this long
    orchestraReadDelayMs: 0, // hold each invites/raised answer open this long (№1317 [19])
    raisedHeld: 0, // raised reads put on hold by raised_holds
    raisedRelease: [], // their release, by /control {raised_release}
    refreshDelayMs: opts.refreshDelayMs ?? 0, // widen the window several bridges race in
    codeDelayMs: opts.codeDelayMs ?? 0, // hold the code exchange open, as a slow server does
    registerDelayMs: opts.registerDelayMs ?? 0, // hold dynamic registration open: the window two bridges race in
    refreshNotBeforeMs: opts.refreshNotBeforeMs ?? 0, // hold the refresh token back this long
    keepRefresh: opts.keepRefresh ?? false, // keep the refresh token across a refresh, issuing only a new access token
    accessExpSkewSec: opts.accessExpSkewSec ?? 0, // make the access token's own exp disagree with expires_in
    padBytes: opts.padBytes ?? 0, // make answers bigger than one pipe buffer
    // The server's clock runs this far ahead of the machine's (a customer's
    // clock running behind is the same fact seen from the other side). Every
    // stamped hour and every judgement the fake makes uses this clock, and the
    // Date header on each answer says so out loud, as a real server's does.
    clockSkewMs: opts.clockSkewMs ?? 0,
    tokenPath: opts.tokenPath ?? "/token", // where the token endpoint lives today
    // The posture RFC 9700 recommends for rotating grants: a refresh token
    // presented after it was rotated away is treated as a stolen one, and the
    // whole family dies with it. Off by default — a test asks for it when the
    // point IS what replay costs.
    reuseDetection: opts.reuseDetection ?? false,
    // Версия сервера в serverInfo — /control {serverVersion:"9"} поднимает её между
    // рукопожатиями, чтобы проба видела, какое рукопожатие какую версию застало.
    serverVersion: opts.serverVersion ?? "0",
    // Единственный вход будущей поверхности: { тул: [имена аргументов] }, которые
    // фейк примет СВЕРХ снимка. Проба, которая им пользуется, моделирует сервер,
    // которого ещё нет, и обязана сказать в комментарии, какой перемены ждёт.
    futureArgs: opts.futureArgs ?? {},
    // Обратное: { тул: [имена] }, которые фейк уронит, хотя снимок их объявляет, — сервер
    // прошлой версии, без поля (проба называет, какой сервер моделирует).
    pastArgs: opts.pastArgs ?? {},
    kartaTypes: {}, // роль → тип в шапке iskron_look (主 — роль владельца)
    searchRefuse: false, // iskron_search отвечает отказом
    // Личный граф: { missing: true } — признак missing; { rules: [{ seq, name, text }] } — present
    // и срез agents,ways в iskron_search(realm="mind"); { refuse: "проза" } — отказ этого поиска;
    // null — readiness без признака.
    mind: opts.mind ?? null,
    // Ответ iskron_me(action="whoami") — форма живого сервера 09.11.2026; строка — подмена.
    whoami:
      opts.whoami ?? "Вызывающая идентичность: @tester · handle @tester (tester@probe.example)",
    // Каждый tools/call как пришёл, ДО отсева по схеме: что мост ПОСЛАЛ,
    // судят здесь, а не по тому, что фейк принял.
    calls: [],
    mcpRequests: [],
    counts: {
      register: 0,
      authorize: 0,
      code_exchange: 0,
      refresh: 0,
      stale_refresh: 0,
      early_refresh: 0,
      mcp: 0,
      register_standing: 0,
      connect: 0,
      list: 0,
      stops: 0, // POST /api/places/v1/channel/ws/{token}/stop, answered or not
      webhooks_added: 0,
      webhooks_listed: 0,
      status_posts: 0,
      status_requests: 0, // every status POST that reached the server, answered or not
      orchestra_reads: 0, // every invites/raised read that reached the server
      ws_upgrades: 0,
      attributed_send: 0,
      unattributed: 0,
      header_binds: 0,
    },
    // Привязка, как у настоящей поверхности (#5838): сессия MCP → канал, канал →
    // места по графам. register на том же канале в другом графе ДОБАВЛЯЕТ место,
    // а запись подписывается местом канала в графе самой записи.
    standings: new Map(), // сессия MCP → id канала; убивается вместе с сессией
    channels: new Map(), // id канала → { places: Map(слаг графа → { karta, name }) }
    wsChannel: new Map(), // адрес сокета → id канала
    wsChans: new Map(), // открытый сокет → id канала
    writes: [], // { tool, realm, author } — чем подписана каждая запись фабрики
    placeStatus: new Map(), // standing_id места → строка занятости: она держится у места (#5838)
    // standing_id места → его модель, как хранит api (#4032): register без model оставляет
    // прежнюю; снимает только PATCH /api/places/v1/standings/{id} {"model": null} (api 0.123.0).
    seatModels: new Map(),
    seatPatches: [], // { id, body, auth, realm } — PATCH места, как дошли
    seatPatchRefuse: 0, // код отказа следующих PATCH места; 0 — принимает
    seatPatchDelays: [], // мс задержки следующих PATCH места по порядку прихода — до применения и ответа
    resolverRefs: false, // /control {resolverRefs:true}: прямой вызов api с «rN» — 404, как после выпуска
    apiShortRefused: [], // { method, path, realm } — прямые вызовы, отвергнутые за «rN»
    // Графы учётки: iskron_realm list печатает оба имени — rN и @owner/slug.
    realms: [
      { short: "r5", canon: "@nks/nks-dev", ownerKind: "organization" },
      { short: "r7", canon: "@nks/drugoy", ownerKind: "organization" },
      { short: "r2", canon: "@nks/methodology", ownerKind: "organization" },
      { short: "r57", canon: "@nks/mind", ownerKind: "organization" },
      { short: "r204", canon: "@tester/mind", ownerKind: "user" },
      { short: "r35", canon: "@other/mind", ownerKind: "user" },
    ],
    // Доска: занятые места по ролям (connect кладёт), комнаты — стояния человека,
    // которые тест объявляет через /control {rooms:[{karta,address}]}.
    places: new Map(), // "karta:name" → { karta, name, incoming }
    hung: new Set(), // сокеты, в которые служба перестала писать (/control {ws_hang})
    pulses: [], // { at, place, frame } — кадры pulse, присланные мостом по сокету (#7529)
    lives: [], // { at, place, frame } — answers {type:"life"} to the server's life_check (#11362)
    placeAttrs: new Map(), // "karta:name" → attrs места, последние принятые; переживают revoke (#6401)
    closedPlaces: new Set(), // "karta:name" снятых revoke: register по ним — 404
    placeArgs: [], // поля места, которые фейк ПРИНЯЛ у connect/mint/register (#5174) — после отсева по схеме; посланное — в calls
    acceptLanguage: new Set(), // значения Accept-Language запросов к /mcp ("" — заголовка не было)
    rooms: [],
    caseRooms: {}, // /control {caseRooms: {id: {status, entries}}}; separate from board rooms
    takes: [], // POST /api/cases/v1/realms/{realm}/invites/take as they came: {realm, body, bearer, session}
    takeAnswer: null, // {status, body?}: the take door answers so; null — 201 {room, entry_id}
    onTake: null, // (body) => void: the probe looks at the world when a take comes
    refuses: [], // POST /api/cases/v1/realms/{realm}/invites/refuse as they came: {realm, body, bearer, session}
    refuseAnswer: null, // {status, body?}: the refuse door answers so; null — 201/200 {room, entry_id}
    // Такт-чтение оркестратора (№1225 [23], двери #4951/#6010): /control кладёт целиком
    // { realms: { "<canon>": { invites: [], signals: [], refuse?: код } } }.
    orchestra: null,
    webhookCalls: [], // { action, node_id, realm } — ходы iskron_admin к хукам роли
    sends: [], // { karta, standing, text, bound }
    // Сокет стояния: connect выдаёт адрес ws на этом же сервере, апгрейд принимается,
    // hello уходит первым кадром; /control {ws_send, ws_close} гонит кадры и закрытия.
    ws: new Set(),
    wsWaiting: new Map(), // сокет до hello → кадры, ждущие согласования
    subscribes: [], // согласования одиночных сокетов, как пришли: { place, frame, refuse }
    leaked: [], // внутренние номера мест, ушедшие в ответе, — ошибка границы фейка
    past: false, // сервер до переключения на публичные адреса: говорит с прежним выпуском его языком
    legacyRefused: [], // { path, field } — запросы моста в прежнем формате, отвергнутые границей
    messages: new Map(), // id → полный текст: то, что history view=message отдаёт мосту при дочитывании
    status: null, // последняя принятая строка занятости
    wsToken: "tok",
    turned404: false, // апгрейд по адресу, который повернул connect того же места, — HTTP 404, как у контура
    latestToken: new Map(), // имя места → адрес сокета последнего connect
    stopAbsent: opts.stopAbsent ?? 0, // 404 | 405: api без снятия по ws-токену (№675)
    // The end event by the ws token (#11362): POST /api/places/v1/channel/ws/{token}/event {event,
    // session_id?}. endEvent: true — the route answers 200 {ended:[ids], event} (a token not
    // current — 404 ws_token_not_current, nothing ended; the default: api 0.212.0 is on both
    // battles); 404 (no rule) | 405 — an api without it; {status, rule} — that refusal, nothing
    // ended (403 human_seat_needs_front, 422 event_unknown | session_id_invalid); "drop" — the
    // connection cut with no answer. stopKeeps applies: a seat another channel holds is not ended.
    endEvent: opts.endEvent ?? true,
    // The vest (#12759, #12730): {event: session_ended, harness_session_id?, reason} — the seats
    // of that harness session end at once only under reason harness_session_deleted, the others
    // wait: 200 {ended, waiting}. By default — an api before it (production 0.218.1): 422
    // event_unknown for session_ended, today's events as ever; endVest: true — LAB's api.
    endVest: opts.endVest ?? false,
    vestsRefused: [], // the vests an api without it refused (endVest: false) — out of endEvents
    endEvents: [], // every end event's body as it came, answered or not
    // One order of arrival across doors, where a probe asks which came first: "event:<reason|event>",
    // "call:<tool>:<action>", "ack:<state>" (fake-orders.mjs), "take" (the orchestrator's take).
    trail: [],
    // The harness session the dispatcher subscription named, by channel (nks-api, №6388 [24]): an
    // end event with session_id ends only the channel's seats of exactly that session; a channel
    // subscribed without one (or held by its own per-seat socket) has none — nothing is selected.
    channelHarness: new Map(),
    // Seats of another harness session on a channel, "karta:name" → session: the probe places a
    // neighbour's seat on a channel to see that the end spares it.
    seatHarness: new Map(),
    takeInWindow: null, // "karta:name": чужой connect сразу после последней сверки моста (№677)
    takeBeforeRevoke: null, // "karta:name": чужое взятие имени прямо перед снятием (дело №6388)
    stopKeeps: new Set(), // "karta:name": места, которые держит другой живой канал, — снятие по токену их не снимает
    beforeStopReply: null, // () => void: проба вклинивается в снятие по токену до ответа
    stopRefuseNext: [], // [{ status, delayMs? }]: следующие снятия по токену отвечают отказом, ничего не тронув
    stopReplyDelayMs: 0, // снятие по токену: места сняты сразу, ответ 200 — на столько позже (мост узнаёт о снятии после доски)
    wsTokens: new Map(), // адрес сокета → имя места; wsNames: открытый сокет → имя места (несколько мостов на одном фейке)
    wsNames: new Map(),
    wsAddress: new Map(), // открытый сокет → путь его адреса: новое подключение тем же путём вытесняет прежнее
    evicted: new Set(), // вытесненные сокеты, ещё не закрытые: служба в них не пишет, но сервер они держат
    richTools: false, // /control {richTools:true}: tools/list с пишущими тулами — для проверки того, что мост приписывает и чего нет
    structured: false, // /control {structured:true}: доска, register и connect несут structuredContent (#6637)
    garble: false, // /control {garble:true}: их проза — формой, которой мост не знает (секреты connect остаются в тексте)
    lastStructured: null, // последний отданный structuredContent — может быть перезаписан фоновым вызовом
    structuredReplies: [], // снимки ответов по id запроса, до передачи мосту
    structuredGate: false, // /control {structuredGate:true}: поля — только сессии, объявившей iskron/structured (#6731)
    initAsked: false, // последнее initialize объявило iskron/structured
    initCaps: [], // capabilities каждого initialize, как пришли
    lookMeta: [], // /control {look_meta: [..]}: _meta ближайших ответов iskron_look по одному (подсказки и done, #7131)
    // Сессии, объявившие iskron/hints (#7131): им подсказки — полем _meta, тело без побуждения;
    // прочим — текст подсказки в теле, полей нет. Незнакомые ключи experimental не замечаются.
    hintSessions: new Set(),
    realmStructuredSessions: new Set(), // list data requires this session's declared capability (#466).
    ...capsState(), // группы тулов сессии по X-Capabilities (fake-caps.mjs)
    tools: opts.tools ?? null, // список тулов целиком, как его отдал бы сервер: схема, которую API отвергнет, — у doctor
    // Сессия открыта credential'ом и умирает вместе с ним (#188 в nks-dev):
    // сменился bearer — старая сессия закрыта. Как сервер отвечает на мёртвый
    // или чужой id — двумя способами, и оба наблюдены в поле: 404 (клиент
    // переинициализируется) либо молча открытая новая сессия, чей id едет в
    // ответе на тот же вызов. Второй способ и есть тот, где запись ложится
    // безавторной до того, как клиент узнал о смене.
    sessionTokens: new Map(),
    sessionFollowsToken: opts.sessionFollowsToken ?? false,
    silentNewSession: opts.silentNewSession ?? false,
    ignoreStandingHeader: opts.ignoreStandingHeader ?? false, // поверхность старше автопривязки: заголовок молча пропускается
    // Знак автопривязки в ответе рукопожатия (nks-mcp 0.160.0): сервер, принявший заголовок,
    // говорит под «<продукт>/standing» { bound, opened?, … }. null — сервер старше знака: ключа нет.
    standingSign: opts.standingSign ?? null,
    standingRefuseNext: 0, // столько ближайших register отказать проходящим отказом
    standingRefuseDelayMs: 0, // и так долго держать ответ этого отказа
    standingSeatGoneNext: 0, // столько ближайших register отказать словами «места нет» — сиденье истекло
    // The resource indicator each leg carried. A real server turns this into
    // the token's audience, so it is the only place a test can see what the
    // bridge actually asked to be issued for.
    resources: { authorize: null, code_exchange: null, refresh: null },
    // Sign-in from another device (RFC 8628, fake-device.mjs): off unless asked
    // for — a server without it is what every other probe stands on.
    device: deviceState(opts.device),
    orders: ordersState(), // stop orders, api 0.122.0 (fake-orders.mjs)
  };

  const body = (req) =>
    new Promise((res, rej) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => res(b));
      req.on("error", rej);
    });
  st.snow = () => Date.now() + st.clockSkewMs;

  // ── каналы и места (#5838) ──
  // Граф — в канонической форме @owner/slug, как его печатают кадры и hello; rN и
  // голый слаг разрешаются по списку графов (iskron_realm list отдаёт оба имени).
  const slug = (r) => {
    const t = String(r ?? "").trim();
    if (t.startsWith("@")) return t;
    const known = st.realms.find(
      (x) => x.short === t || x.short === `r${t}` || x.canon.replace(/^@[^/]+\//, "") === t,
    );
    return known ? known.canon : t;
  };
  // Граница адресов: внутри — прежние имена, наружу и внутрь — публичные (fake-addresses.mjs).
  const book = (st.addresses = createAddresses(st, slug));
  /**
   * Кадр сервера в сокет места — публичными адресами канала. До hello сервер данных не
   * отдаёт (#15413): кадр ждёт согласования; подвисший сокет не получает ничего.
   */
  const push = (sock, frame) => {
    if (st.hung.has(sock)) return;
    if (st.past)
      return void sock.write(
        wsFrame(0x1, typeof frame === "string" ? frame : JSON.stringify(frame)),
      );
    const wait = st.wsWaiting.get(sock);
    if (wait) return void wait.push(frame);
    sock.write(wsFrame(0x1, book.frame(frame, st.wsChans.get(sock))));
  };
  st.push = push;
  /**
   * Переключение на публичные адреса (#15408): до него сервер говорит с прежними выпусками их
   * языком — внутренними номерами, hello без согласования. Состояние остаётся, взятия получают
   * номера дел, все сокеты рвутся, как при перезапуске службы.
   */
  const switchOver = () => {
    st.past = false;
    for (const h of st.holders.values())
      if (typeof h.spawned_for?.room === "string")
        h.spawned_for = { ...h.spawned_for, room: book.room(h.spawned_for.room) };
    for (const sock of [...st.ws]) sock.destroy();
  };
  const cleanName = (n) => String(n ?? "").trim() || "(unnamed)";
  // Адрес места мостовых мест: «@tester:имя»; /control {seatHandle: ""} — учётка без
  // хэндла, место печатается голым именем (решение #11011).
  const seatAddr = (name) =>
    st.seatHandle === "" ? name : `${st.seatHandle ?? "@tester"}:${name}`;
  let chanSeq = 0;
  const place = (karta, name) => ({ karta, name, standing_id: randomUUID() });
  const newChannel = (realm, karta, name) => {
    const id = `ch-${++chanSeq}`;
    // primary — граф места, ради которого канал открыт: его снять нельзя, пока стоят другие (#5186).
    st.channels.set(id, {
      primary: slug(realm),
      places: new Map([[slug(realm), place(karta, name)]]),
    });
    return id;
  };
  /**
   * takeInWindow "karta:name": чужой connect того же места ложится один раз сразу после последней
   * сверки моста — чтения доски или снятия по токену (№677): токен места перевыдан, место слушают.
   */
  const takeInWindow = () => {
    const pl = st.takeInWindow && st.places.get(st.takeInWindow);
    st.takeInWindow = null;
    if (!pl) return;
    const tok = token("ws");
    st.wsChannel.set(tok, st.wsChannel.get(st.latestToken.get(pl.name)));
    st.wsTokens.set(tok, pl.name);
    st.latestToken.set(pl.name, tok);
    pl.listening = true;
  };
  /** Канал, который держит место (граф, имя), — или undefined. */
  const channelOfPlace = (realm, name) =>
    [...st.channels].find(([, c]) => c.places.get(slug(realm))?.name === name)?.[0];
  /** register: своё место — привязка к его каналу; новое место в другом графе — рядом на канале сессии. */
  const registerPlace = (sid, realm, rawKarta, rawName) => {
    const karta = String(rawKarta ?? "")
      .trim()
      .replace(/^#/, "");
    const name = cleanName(rawName);
    const seat = channelOfPlace(realm, name);
    if (seat) return (st.standings.set(sid, seat), { added: false });
    const mine = st.channels.get(st.standings.get(sid));
    if (mine && !mine.places.has(slug(realm))) {
      mine.places.set(slug(realm), place(karta, name));
      return { added: true, channel: st.standings.get(sid), karta, name };
    }
    st.standings.set(sid, newChannel(realm, karta, name));
    return { added: false };
  };
  /** Автор записи: место канала сессии в графе записи; граф не назван — первое место канала. */
  const authorOf = (sid, realm) => {
    const c = st.channels.get(st.standings.get(sid));
    if (!c) return undefined;
    if (realm == null || realm === "") return [...c.places.values()][0]?.name;
    return c.places.get(slug(realm))?.name;
  };
  const json = (res, code, raw, headers = {}) => {
    // Данные отказа называют места так же, как прочие ответы, — номерами.
    const refusal = raw.result?._meta?.["iskron/refusal"];
    const obj =
      refusal?.data && !st.past
        ? {
            ...raw,
            result: {
              ...raw.result,
              _meta: {
                ...raw.result._meta,
                "iskron/refusal": { ...refusal, data: book.out(refusal.data, "r5") },
              },
            },
          }
        : raw;
    if (obj.result?.structuredContent)
      st.structuredReplies.push({
        id: obj.id,
        fields: structuredClone(obj.result.structuredContent),
      });
    res.writeHead(code, {
      "content-type": "application/json",
      date: new Date(st.snow()).toUTCString(),
      ...headers,
    });
    const text = JSON.stringify(obj);
    // Внутренний номер места в ответе — дыра самой границы, не моста: остановка фейка о ней скажет.
    if (!st.past) st.leaked.push(...book.leaks(text));
    res.end(text);
  };
  // Fixture replies can exercise the streaming decoder across a UTF-8 byte boundary.
  const fixtureReply = async (res, obj, headers) => {
    if (!opts.sse) return json(res, 200, obj, headers);
    const body = Buffer.from(`event: message\ndata: ${JSON.stringify(obj)}\n\n`, "utf8");
    const first = body.findIndex((byte) => byte >= 0xc2);
    if (first < 0) throw new Error("SSE fixture must contain a multibyte character");
    res.writeHead(200, { ...headers, "content-type": "text/event-stream" });
    res.write(body.subarray(0, first + 1));
    // Give fetch a chance to read the incomplete character before its trailing bytes.
    await new Promise((resolve) => setTimeout(resolve, 30));
    res.end(body.subarray(first + 1));
  };
  // structuredContent рядом с прозой (#6637) — {action, …} ключами api, как их шлёт
  // nks-mcp (PR #408). Под garble проза заменена формой, которой мост не знает: поле
  // должно её перевесить.
  // Неполные данные nks-mcp 0.104.1: "dropped" — первый ряд seats[] выброшен
  // и dropped: 1; "incomplete" — остался {action, incomplete: true}.
  const damaged = (fields) => {
    if (st.fieldsDamage === "incomplete") return { action: fields.action, incomplete: true };
    if (st.fieldsDamage !== "dropped") return fields;
    if (!Array.isArray(fields.seats) || !fields.seats.length) return fields;
    return { ...fields, seats: fields.seats.slice(1), dropped: 1 };
  };
  // Адрес места из connect и register — обязательная часть ответа (#15404, #6732): он едет
  // полями и тогда, когда проба полей доски не просит (structured) — номеров в прозе мало.
  const fielded = (result, inner, garbled, realm, said = false) => {
    const seated = inner?.action !== "list" && !st.past;
    if ((!st.structured && !seated) || (st.structuredGate && !st.initAsked)) return result;
    const whole = st.past ? inner : book.fields(inner, realm, said);
    // structured: "null" — поле есть и равно null, как ответ LAB 0.159.0 учётке без хэндла.
    if (st.structured === "null") return { ...result, structuredContent: null };
    const fields = damaged(whole);
    st.lastStructured = structuredClone(fields);
    return {
      ...result,
      structuredContent: fields,
      ...(st.structured && st.garble ? { content: [{ type: "text", text: garbled }] } : {}),
    };
  };
  // Отказ api как данные — _meta["iskron/refusal"] = {rule, status, data}; только под structured.
  const refused = (text, garbled, refusal) => ({
    isError: true,
    content: [{ type: "text", text: st.structured && st.garble ? garbled : text }],
    ...(st.structured ? { _meta: { "iskron/refusal": refusal } } : {}),
  });
  /** id места: место канала, иначе свой постоянный (место, объявленное пробой). */
  const idOfPlace = (p) => {
    for (const [, c] of st.channels) {
      const pl = c.places.get(slug(p.realm));
      if (pl && pl.name === p.name) return pl.standing_id;
    }
    return (p.id ??= randomUUID());
  };
  const seatField = (p) => ({
    seat_id: idOfPlace(p),
    karta_seq: Number(p.karta),
    karta_name: "Роль",
    standing: seatAddr(p.name),
    state: p.state ?? "active",
    listening: !!p.listening,
    pending: p.pending ?? 0,
    ...("incoming" in p ? { inbound: p.incoming } : {}),
    ...(p.realm ? { realm: slug(p.realm) } : {}),
  });

  /** Зов очереди подъёма наружу: дело — номером, автор-учётка — номером, контур — без id. */
  const callOut = (item, realm) => book.out(item, realm);
  /**
   * Сигнал ленты поднятых (#6010): место с каналом и поколением, взятие и дела — номерами.
   * Место вне каналов фейка (сигнал проб без моста) стоит на канале, названном его id.
   */
  const signalOut = (s, realm) => {
    const { id: _id, standing: at_, ...rest } = s;
    if (!at_) return book.out(rest, realm);
    // Место одной строкой — его id; дело сигнала, не названное пробой, — дело её пары.
    const standing = typeof at_ === "string" ? { id: at_, standing: "@tester:raised" } : at_;
    if (typeof at_ === "string" && !rest.room && rest.spawned_for)
      rest.room = { id: rest.spawned_for.room };
    const { id, holder_gen, ...named } = standing;
    const at = [...st.channels].find(([, c]) =>
      [...c.places.values()].some((p) => p.standing_id === id),
    );
    return {
      ...book.out(rest, realm),
      standing: {
        ...named,
        ...(id === undefined
          ? {}
          : {
              ...book.seat(id, realm),
              channel_seq: book.channel(at?.[0] ?? `of-${id}`),
              holder_gen: holder_gen ?? book.holder(id).gen,
            }),
      },
    };
  };

  let base = null;
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, base);
    const p = u.pathname;
    if (p !== "/control" && p !== "/authorize")
      st.agents.push({ method: req.method, path: p, ua: req.headers["user-agent"] ?? "" });
    if (st.requestHook?.(req, res, u)) return; // диспетчер каналов без апгрейда (fake-mux.mjs)

    // Службу спрашивают о версии дважды: перед сессией — о формате адресов, без кеша (#15413),
    // и когда сокет рвут — отвечает, значит жива. На второй вопрос молчит по умолчанию (404),
    // как на выкатке; /control {versionUp:true} её поднимает. Заголовка версии дверь не требует.
    if (p === "/api/version") {
      const asked = req.headers["cache-control"] === "no-cache, no-store";
      if (!asked && !st.versionUp) return json(res, 404, {});
      if (st.past) return json(res, 200, { version: "fake-8" });
      return json(res, 200, { version: "fake-9", public_addresses: st.addressVersion ?? PUBLIC });
    }
    // Двери api и адреса канала — только по согласованной версии (#15413): иначе 400 до эффекта,
    // без эха. Вход слова (/api/channel/in/…) — чужая дверь, мост в неё не ходит.
    const door =
      !st.past &&
      ((p.startsWith("/api/") && !p.startsWith("/api/channel/in/")) ||
        p.startsWith("/channel/status/"));
    if (door && req.headers[PUBLIC_HEADER] !== PUBLIC) {
      st.legacyRefused.push({ path: p, field: PUBLIC_HEADER });
      return json(res, 400, {
        title: "Bad Request",
        errors: [{ rule: "public_addresses_required", data: { required: PUBLIC } }],
      });
    }
    // Прежний адрес в пути — внутренний номер базы: 400, как несуществующая форма.
    if (door && legacyIn(decodeURIComponent(p).split("/"))) {
      st.legacyRefused.push({ path: p, field: "path" });
      return json(res, 400, { title: "Bad Request", errors: [{ rule: "legacy_address" }] });
    }
    /** Тело двери; прежние поля и внутренние номера в нём — 422 до эффекта: null, ответ ушёл. */
    const asked = async () => {
      const b = JSON.parse((await body(req)) || "{}");
      const field = legacyIn({ ...b, session_id: undefined, harness_session_id: undefined });
      if (!field || st.past) return b;
      st.legacyRefused.push({ path: p, field });
      json(res, 422, { title: "Unprocessable", errors: [{ rule: "legacy_address" }] });
      return null;
    };
    if (p === "/api/people/v1/whoami" && req.method === "GET") {
      if (req.headers.authorization !== `Bearer ${st.pat}` || req.headers["x-nks-realm"])
        return json(res, 401, {});
      const id = st.peopleId ?? opts.peopleId;
      if (id && st.past) return json(res, 200, { id });
      return id ? json(res, 200, { user_seq: book.user(id) }) : json(res, 404, {});
    }

    // Резолвер api после выпуска (дело №1571 [82]–[89]): прямой вызов читает @owner/slug, UUID и
    // числовой short_id; «rN» в пути или в X-NKS-Realm — 404. Тулы MCP переводит сервер сам.
    const rN = /^r\d+$/i;
    if (
      st.resolverRefs &&
      p.startsWith("/api/") &&
      (rN.test(String(req.headers["x-nks-realm"] ?? "").trim()) ||
        rN.test(decodeURIComponent(/^\/api\/[a-z]+\/v1\/realms\/([^/]+)/.exec(p)?.[1] ?? "")))
    ) {
      st.apiShortRefused.push({ method: req.method, path: p, realm: req.headers["x-nks-realm"] });
      return json(res, 404, { error: "Realm not found" });
    }
    if (await ordersRoute(st, req, res, p, { json, asked, wsFrame })) return;

    // The orchestrator's take of a call (#12742; the door — #48 in case №6432): every body as it
    // came, with the realm, the bearer and the session header; takeAnswer {status, body?} — that
    // answer (a body without `code` is a route's own refusal), otherwise 201 {realm, room,
    // entry_id}; onTake — the probe's eye at the moment the take arrives.
    const takeRoute = /^\/api\/cases\/v1\/realms\/([^/]+)\/invites\/take$/.exec(p);
    const callOf = (b) => positive(b?.room) && positive(b?.invite);
    if (takeRoute && req.method === "POST") {
      const call = await asked();
      if (!call) return;
      if (!callOf(call)) return json(res, 422, { errors: [{ rule: "launch_address_invalid" }] });
      st.takes.push({
        realm: decodeURIComponent(takeRoute[1]),
        body: call,
        bearer: (req.headers.authorization || "").replace(/^Bearer /, ""),
        session: req.headers["x-nks-session-id"] ?? null,
      });
      st.trail.push("take");
      st.onTake?.(call);
      const a = st.takeAnswer;
      if (a) return json(res, a.status, a.body ?? { title: "Not Found" });
      return json(res, 201, {
        realm: book.realm(decodeURIComponent(takeRoute[1])),
        room: call.room,
        entry_id: 100 + st.takes.length,
      });
    }
    // The orchestrator's refusal of a call (#12929; the door — #48): every body as it came;
    // refuseAnswer {status, body?} — that answer; otherwise the queue's item of the call carries
    // the refusal as the last of the account (by_user — the whoami's id, else its handle): the
    // same code again — 200 with the same entry, a new one — 201; no such open call — 404.
    const refuseRoute = /^\/api\/cases\/v1\/realms\/([^/]+)\/invites\/refuse$/.exec(p);
    if (refuseRoute && req.method === "POST") {
      const call = await asked();
      if (!call) return;
      if (!callOf(call)) return json(res, 422, { errors: [{ rule: "launch_address_invalid" }] });
      const realm = decodeURIComponent(refuseRoute[1]);
      const receipt = { realm: book.realm(realm), room: call.room };
      st.refuses.push({
        realm,
        body: call,
        bearer: (req.headers.authorization || "").replace(/^Bearer /, ""),
        session: req.headers["x-nks-session-id"] ?? null,
      });
      const a = st.refuseAnswer;
      if (a)
        return json(
          res,
          a.status,
          a.body ??
            (a.status < 300
              ? { ...receipt, entry_id: 500 + st.refuses.length }
              : { title: "Not Found" }),
        );
      const item = (st.orchestra?.realms?.[slug(book.canon(realm))]?.invites ?? []).find(
        (i) => i.entry_id === call.invite && book.room(i.room_id) === call.room,
      );
      if (!item) return json(res, 404, { code: "call_unknown" });
      const by =
        opts.refusalBy ??
        /\b(?:id\s+([0-9a-f-]{36})|user_seq: (\d+))\b/i.exec(st.whoami)?.slice(1).find(Boolean) ??
        "tester";
      const had = (item.refusals ?? []).find((r) => r.by_user === by);
      if (had?.reason === call.reason)
        return json(res, 200, { ...receipt, entry_id: had.entry_id });
      const entry_id = 500 + st.refuses.length;
      item.refusals = [
        ...(item.refusals ?? []).filter((r) => r.by_user !== by),
        { reason: call.reason, by_user: by, at: new Date().toISOString(), entry_id },
      ];
      return json(res, 201, { ...receipt, entry_id });
    }
    // The api's doors at their area addresses only (the address table, #12640): /<area>/v1/….
    const caseRoute = /^\/api\/cases\/v1\/rooms\/([^/]+)(\/history)?$/.exec(p);
    // The open cases under one, by the api's word in case №6982 [46]: the filter's own name back.
    // A case's number means nothing without its graph (#15405): the header names it.
    const caseRealm = req.headers["x-nks-realm"];
    if (p.startsWith("/api/cases/v1/rooms") && !/^r[1-9]\d*$/.test(caseRealm ?? ""))
      return json(res, 400, { errors: [{ rule: "realm_required" }] });
    if (p === "/api/cases/v1/rooms" && u.searchParams.has("parent") && req.method === "GET") {
      const seq = Number(u.searchParams.get("parent"));
      const parent = book.roomIn(seq);
      const items = Object.entries(st.caseRooms)
        .filter(([, c]) => c.parent === parent && c.status === "open")
        .map(([id, c]) => ({
          realm: caseRealm,
          seq: book.room(id),
          opened_by_standing: c.by ? book.seat(c.by, caseRealm) : null,
          last_entry_id: c.entries.length,
        }));
      return json(res, 200, { items, parent: { realm: caseRealm, seq } });
    }
    if (caseRoute && req.method === "GET") {
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      if ((!st.pat || bearer !== st.pat) && (!st.access || bearer !== st.access))
        return json(res, 401, { error: "unauthorized" });
      const seq = Number(decodeURIComponent(caseRoute[1]));
      const room = positive(seq) ? st.caseRooms[book.roomIn(seq)] : null;
      if (!room) return json(res, 404, { error: "not found" });
      if (!caseRoute[2]) return json(res, 200, { realm: caseRealm, seq, status: room.status });
      // The holder's page form (#48): {items, cursor, numbering:"case"}; cursor — the last
      // covered entry's number, or the former one when nothing new; entries carry the case's
      // own numbers as `id` (#10995).
      const since = Number(u.searchParams.get("since") ?? 0) || 0;
      // st.fullHistoryRefuse — разовый сбой чтения истории у ворот: n-е по счёту полное чтение
      // (since=0) отвечает 503 и гасит счётчик (probe: orchestra-dsh-wake-reads, #14860).
      if (!since && st.fullHistoryRefuse > 0) {
        st.fullHistoryRefuse--;
        if (st.fullHistoryRefuse === 0) {
          st.fullHistoryRefuse = -1;
          return json(res, 503, { error: "unavailable" });
        }
      }
      const limit = Math.min(Number(u.searchParams.get("limit")) || 200, 200);
      const items = room.entries.filter((entry) => Number(entry.id) > since).slice(0, limit);
      const cursor = items.length ? Number(items[items.length - 1].id) : since;
      return json(res, 200, {
        realm: caseRealm,
        room_seq: seq,
        items: book.out(items, caseRealm, "", true),
        cursor,
        numbering: "case",
      });
    }

    // Flat NodeView from API 0.185.4 (case 4603 [214]), no node/data fallback envelope.
    const roleNode = /^\/api\/graph\/v1\/nodes\/(\d+)$/.exec(p);
    if (roleNode && req.method === "GET") {
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      if ((!st.pat || bearer !== st.pat) && (!st.access || bearer !== st.access))
        return json(res, 401, {});
      if (!req.headers["x-nks-realm"]) return json(res, 400, {});
      st.roleReads = (st.roleReads ?? 0) + 1;
      if (st.roleStatus)
        return json(res, st.roleStatus, {
          type: "about:blank",
          title: "Not found",
          status: st.roleStatus,
          detail: "unavailable",
        });
      return json(
        res,
        200,
        st.roleNode ?? {
          seq: Number(roleNode[1]),
          node_type: "karta",
          is_active: true,
          manifested_as: "adhikarin",
          edges: [],
          neighbors: [],
        },
      );
    }

    // Такт-чтение оркестратора (№1225 [23]): invites — стоячая очередь подъёма (#4951),
    // raised — лента сигналов состава от непрозрачного курсора (#6010). Живут под /api,
    // как их выводит apiBase из адреса канала (shared/channel.ts; живая проба 0.130.12:
    // app.iskron.ru/api), — не на сервере MCP. Носитель тот же, что у /mcp (PAT или
    // access); состояние кладёт /control {orchestra} целиком.
    const orchestraRoute = /^\/api\/cases\/v1\/realms\/([^/]+)\/(invites|raised)$/.exec(p);
    if (orchestraRoute && req.method === "GET") {
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      const byPat = !!st.pat && bearer === st.pat;
      if (!byPat && (!st.access || bearer !== st.access))
        return json(res, 401, { error: "unauthorized" });
      st.counts.orchestra_reads++;
      if (st.orchestraReadDelayMs) await new Promise((r) => setTimeout(r, st.orchestraReadDelayMs));
      const realm = slug(decodeURIComponent(orchestraRoute[1]));
      const short = book.realm(realm);
      const state = st.orchestra?.realms?.[realm] ?? null;
      if (state?.refuse) return json(res, state.refuse, { error: "refused" });
      if (orchestraRoute[2] === "invites")
        return json(res, 200, {
          items: (state?.invites ?? []).map((i) => ({ realm: short, ...callOut(i, short) })),
        });
      // raised_holds: держать ли каждое следующее чтение ленты по очереди — до /control
      // {raised_release}; медленная перепроверка при быстром первом чтении без часов (#8202,
      // №4050). raisedHeld — сколько чтений встало на удержание.
      // raised_hold_from: "<cursor>" — удержать один раз именно чтение от этого курсора, кто бы ни
      // читал ленту до него (наблюдатель выхода читает её своим курсором на своём таймере).
      const since = u.searchParams.get("since");
      const from = since !== null && state?.raised_hold_from === since;
      if (from) delete state.raised_hold_from;
      if (state?.raised_holds?.shift() || from) {
        st.raisedHeld++;
        await new Promise((r) => st.raisedRelease.push(r));
      }
      const signals = state?.signals ?? [];
      const at = since ? signals.findIndex((s) => s.cursor === since) : -1;
      const start = since && at >= 0 ? at + 1 : 0; // за пройденным курсором ничего не появляется
      const limit = Math.min(Number(u.searchParams.get("limit")) || 200, 200);
      const items = signals.slice(start, start + limit);
      const cursor = items.length ? items[items.length - 1].cursor : (since ?? "0.0");
      // late: сигналы, что лягут на ленту сразу после этого чтения — гонка перепроверки (#8203).
      if (state?.late) {
        state.signals = [...signals, ...state.late];
        delete state.late;
      }
      return json(res, 200, {
        items: items.map((s) => signalOut(s, short)),
        cursor,
        numbering: "case",
      });
    }

    // Штатное разрешение локатора (№1260 [27]): список графов под тем же api — короткая
    // rN разрешается по short_id в @owner/slug до дверей invites/raised; форма зеркалит
    // живую (app.iskron.ru/api/realms, 2026-10-21).
    if (p === "/api/graph/v1/realms" && req.method === "GET") {
      // The bridge's graph list (bridge/realmapi.ts, #12113) — no orchestra session header:
      // counted, slowed and filtered as the realm tool's list is.
      const own = !req.headers["x-nks-session-id"];
      if (own) st.counts.realm_list = (st.counts.realm_list ?? 0) + 1;
      if (own && st.realmDelayMs) await new Promise((r) => setTimeout(r, st.realmDelayMs));
      if (st.apiRealmsDown) return json(res, 503, { error: "unavailable" });
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      const byPat = !!st.pat && bearer === st.pat;
      if (!byPat && (!st.access || bearer !== st.access))
        return json(res, 401, { error: "unauthorized" });
      st.counts.orchestra_reads++;
      // Pages (/control {realmsPageSize: n}): next_cursor while more; realmsPageDown — a later page 503.
      const from = Number(u.searchParams.get("cursor") ?? 0) || 0;
      if (from && st.realmsPageDown) return json(res, 503, { error: "unavailable" });
      if (st.realmsPageDelayMs) await new Promise((r) => setTimeout(r, st.realmsPageDelayMs));
      const limit = Math.min(Number(u.searchParams.get("limit")) || 200, st.realmsPageSize || 200);
      const listed = st.mind?.missing
        ? st.realms.filter((r) => r.canon !== "@tester/mind")
        : st.realms;
      const more = from + limit < listed.length ? { next_cursor: String(from + limit) } : {};
      const items = listed.slice(from, from + limit).map((r) => {
        const [owner, slug] = r.canon.replace(/^@/, "").split("/");
        return {
          id: `realm-${r.short}`,
          short_id: Number(r.short.slice(1)),
          name: r.handleless ? r.slug : slug,
          attrs: {},
          is_active: true,
          ...(r.handleless ? { slug: r.slug, reference: r.slug } : { slug, owner_handle: owner }),
        };
      });
      return json(res, 200, { items, ...more });
    }

    const patched = /^\/api\/places\/v1\/standings\/([^/]+)$/.exec(p);
    if (patched && req.method === "PATCH") {
      const b = await asked();
      if (!b) return;
      const realm = req.headers["x-nks-realm"] ?? null;
      const id = realm ? book.seatRef(realm, decodeURIComponent(patched[1])) : null;
      st.seatPatches.push({ id, body: b, auth: req.headers.authorization ?? null, realm });
      // Как api (#99): без X-NKS-Realm — 400; место ищется в графе заголовка, иначе 404.
      if (!realm) return json(res, 400, { error: "X-NKS-Realm header is required" });
      const inRealm = [...st.channels.values()].some(
        (c) => c.places.get(slug(realm))?.standing_id === id,
      );
      if (!inRealm) return json(res, 404, { error: "no such standing" });
      if (st.seatPatchRefuse) return json(res, st.seatPatchRefuse, { error: "refused" });
      const delay = st.seatPatchDelays.shift();
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (b.model === null) st.seatModels.delete(id);
      else if (typeof b.model === "string") st.seatModels.set(id, b.model);
      // The contract's StandingView: the seat as it now stands.
      return json(res, 200, {
        ...book.seat(id, realm),
        status: "active",
        model: st.seatModels.get(id) ?? null,
      });
    }

    // api 0.124.0 (дело №675 [49], узел #7621): снятие по ws-токену снимает КАНАЛ — все его места,
    // кроме тех, что держит другой живой канал (stopKeeps "karta:name"), только пока {token}
    // текущий, проверка и снятие разом; 200 перечисляет лишь реально снятые; иначе 404 с правилом
    // ws_token_not_current, ничего не тронуто. stopAbsent: 404 | 405 — api без этой ручки (404 без
    // правила, как незнакомый маршрут). beforeStopReply — проба вклинивается до ответа.
    const WS_DOOR = "/api/places/v1/channel/ws/";
    // Полный кадр по номеру доставки (#15406): граф назван и в запросе, и в заголовке, секрет —
    // текущий сокет канала, адресат — место этого канала. Чего нет — 404, ничего не названо.
    const cutRoute = /^\/api\/places\/v1\/channel\/msg\/([^/]+)\/([1-9]\d*)$/.exec(p);
    if (cutRoute && req.method === "GET") {
      const realm = u.searchParams.get("realm");
      const chan = st.wsChannel.get(decodeURIComponent(cutRoute[1]));
      const cut = realm === req.headers["x-nks-realm"] && book.sent(realm, Number(cutRoute[2]));
      const ours = cut && cut.wire.channel_seq === undefined && st.messages.has(cut.id);
      st.counts.full_reads = (st.counts.full_reads ?? 0) + 1;
      if (!chan || !ours) return json(res, 404, { errors: [{ rule: "frame_not_found" }] });
      const { truncated: _t, incomplete: _i, ...whole } = cut.wire;
      return json(res, 200, {
        ...whole,
        channel_seq: book.channel(chan),
        body: st.messages.get(cut.id),
      });
    }
    const endRoute = p.startsWith(WS_DOOR) && p.endsWith("/event");
    if (endRoute && req.method === "POST") {
      const event = await asked();
      if (!event) return;
      st.endEvents.push(event);
      st.trail.push(`event:${st.endEvents.at(-1).reason ?? st.endEvents.at(-1).event}`);
      const e = st.endEvent;
      if (e === "drop") return req.socket.destroy(); // a network error: no answer at all
      if (st.endEvents.at(-1)?.event === "session_ended" && !st.endVest) {
        st.vestsRefused.push(st.endEvents.pop());
        return json(res, 422, {
          title: "Validation Failed",
          errors: [{ rule: "event_unknown", message: "" }],
        });
      }
      // e.delayMs — a probe holds the park's ending open to see the seat answer meanwhile.
      if (typeof e === "object" && e) {
        if (e.delayMs) await new Promise((r) => setTimeout(r, e.delayMs));
        return json(res, e.status, { title: "Refused", errors: [{ rule: e.rule, message: "" }] });
      }
      if (e !== true) return json(res, e, { title: "Not Found" });
    }
    if (((p.startsWith(WS_DOOR) && p.endsWith("/stop")) || endRoute) && req.method === "POST") {
      if (!endRoute) st.counts.stops++;
      if (st.stopAbsent && !endRoute) return json(res, st.stopAbsent, { title: "Not Found" });
      const refuse = st.stopRefuseNext.shift();
      if (refuse) {
        if (refuse.delayMs) await new Promise((r) => setTimeout(r, refuse.delayMs));
        return json(res, refuse.status, { title: "Refused" });
      }
      takeInWindow();
      st.beforeStopReply?.();
      const tok = p.slice(WS_DOOR.length, endRoute ? -"/event".length : -"/stop".length);
      const name = st.wsTokens.get(tok);
      const chan = st.channels.get(st.wsChannel.get(tok));
      if (name === undefined || st.latestToken.get(name) !== tok || !chan?.places.size)
        return json(res, 404, {
          title: "Not Found",
          errors: [{ rule: "ws_token_not_current", message: "токен не текущий" }],
        });
      const ended = [];
      const waiting = [];
      const asked = endRoute ? st.endEvents.at(-1) : {};
      const vest = asked?.event === "session_ended";
      const chanId = st.wsChannel.get(tok);
      const harnessOf = (pl) =>
        st.seatHarness.get(`${pl.karta}:${pl.name}`) ?? st.channelHarness.get(chanId) ?? null;
      const named = vest ? asked.harness_session_id : asked?.session_id;
      for (const [realm, pl] of [...chan.places]) {
        if (st.stopKeeps.has(`${pl.karta}:${pl.name}`)) continue;
        if (named !== undefined && harnessOf(pl) !== named) continue;
        if (vest && asked.reason !== "harness_session_deleted") {
          waiting.push(pl.standing_id);
          (st.holderGone ??= new Set()).add(pl.standing_id); // its holder's return clears it
          continue;
        }
        chan.places.delete(realm);
        st.places.delete(`${pl.karta}:${pl.name}`);
        st.closedPlaces.add(`${pl.karta}:${pl.name}`);
        ended.push({ standing_id: pl.standing_id, ended_at: new Date().toISOString() });
      }
      if (st.stopReplyDelayMs) await new Promise((r) => setTimeout(r, st.stopReplyDelayMs));
      if (endRoute)
        return json(res, 200, {
          ended: ended.map((e) => book.seat(e.standing_id)),
          ...(vest ? { waiting: waiting.map((id) => book.seat(id)) } : {}),
          event: st.endEvents.at(-1)?.event,
        });
      return json(res, 200, {
        channel_seq: book.channel(chanId),
        ended_by: "self",
        ended: ended.map((e) => ({ ...book.seat(e.standing_id), ended_at: e.ended_at })),
      });
    }

    if (p.startsWith("/channel/status/") && req.method === "POST") {
      const said = await asked();
      if (!said) return;
      const { text, realm: ofRealm, standing_seq } = said;
      const standing_id = st.past
        ? said.standing_id
        : standing_seq === undefined
          ? undefined
          : book.seatIn(ofRealm, standing_seq);
      if (standing_seq !== undefined && !standing_id)
        return json(res, 404, { errors: [{ rule: "standing_not_found" }] });
      st.counts.status_requests++;
      if (st.statusDelayMs) {
        // A slow status surface, whose write lands with its answer: a client
        // killed before the answer has published nothing — this is what the
        // harness's stop grace is measured against (r5 #5140, D1).
        await new Promise((r) => setTimeout(r, st.statusDelayMs));
        if (req.socket.destroyed) return;
      }
      // A keep-alive connection the server already closed: the client meets it as a
      // socket shut under the request, with no HTTP answer (bridge 7.2.1, live).
      if (st.statusDrop > 0) {
        st.statusDrop--;
        return req.socket.destroy();
      }
      if (st.statusGone) return json(res, 404, { error: "no such standing" }); // адрес повернул чужой connect
      // Канал жив, живого места на нём нет (api: правило no_live_standing, ProblemDetail) — столько
      // ближайших POST статуса; потом поверхность принимает строку.
      if (st.noLiveStanding > 0) {
        st.noLiveStanding--;
        return json(res, 404, {
          title: "Not Found",
          errors: [{ rule: "no_live_standing", message: "the channel has no live standing" }],
        });
      }
      // opts.statusRotates: статусный адрес прежнего сокета места после чужого connect — 404, как его адрес сокета.
      const statusToken = p.slice("/channel/status/".length);
      st.lastStatusToken = statusToken; // какой адрес получил последний POST статуса — читают пробы
      const statusName = st.wsTokens.get(statusToken);
      if (
        opts.statusRotates &&
        statusName !== undefined &&
        st.latestToken.get(statusName) !== statusToken
      )
        return json(res, 404, { error: "no such standing" });
      // api 0.108.0 (#6729, дело №234): длиннее 64 — режется по слову с «…», 200 с warnings[];
      // statusTrim: false — прежний сервер, отказ 422.
      const trim = st.statusTrim && typeof text === "string" && [...text].length > 64;
      if (!trim && (typeof text !== "string" || [...text].length > 70)) {
        return json(res, 422, { error: "busy line too long" });
      }
      // statusNormalize: сервер кладёт строку со сжатыми пробелами, без предупреждения.
      const line = st.statusNormalize ? text.replace(/\s+/g, " ").trim() : text;
      const kept = trim ? trimToWord(line, 64) : line;
      st.status = kept;
      st.counts.status_posts++;
      // Строка держится у места: со standing_id — у одного места канала, без него — у всех (#5838).
      const chan = st.channels.get(st.wsChannel.get(p.slice("/channel/status/".length)));
      for (const pl of chan?.places.values() ?? [])
        if (!standing_id || pl.standing_id === standing_id)
          st.placeStatus.set(pl.standing_id, kept);
      // Форма ответа api 0.108.0 (дело №234 [139]): 200 {doing, doing_at, warnings?};
      // принятая строка — doing верхнего уровня, элемент warnings — {code, message}.
      // statusTrim "old" — сервер без doing в ответе; "stray" — в элементе предупреждения
      // лишние doing и max, которых сервер не шлёт: мост их не читает.
      const old = st.statusTrim === "old";
      const warning = { code: "trimmed_to_limit", message: "переназови: обрезано до 64" };
      return json(res, 200, {
        ...(old ? { ok: true } : { doing: kept || null, doing_at: new Date().toISOString() }),
        ...(trim
          ? {
              warnings: [
                st.statusTrim === "stray"
                  ? { ...warning, doing: "не эта строка", max: 10 }
                  : warning,
              ],
            }
          : {}),
      });
    }

    if (p === "/control") {
      const patch = JSON.parse((await body(req)) || "{}");
      if (patch.past === true) st.past = true;
      if (patch.past === false && st.past) switchOver();
      ordersControl(st, patch);
      if (patch.caseRooms !== undefined) st.caseRooms = patch.caseRooms;
      if (typeof patch.ws_send === "string") for (const sock of st.ws) push(sock, patch.ws_send);
      // Очередь разом (повтор платформы после переподключения): кадры по порядку, одним запросом.
      if (Array.isArray(patch.ws_send_many)) {
        for (const text of patch.ws_send_many) for (const sock of st.ws) push(sock, text);
      }
      // Подвисшее соединение (#5380): сокет открыт, но служба больше ничего в него не пишет — ни пинга, ни кадра, ни закрытия.
      if (patch.ws_hang) for (const sock of st.ws) st.hung.add(sock);
      if (patch.case_leave_hang) st.caseLeaveHang = true;
      // Такт-чтение оркестратора: состояние дверей invites/raised кладётся целиком;
      // orchestraReadDelayMs держит каждый ответ двери открытым эту долготу — различающий
      // случай ухода клиента до конца такта (№1317 [19]).
      if (patch.orchestra !== undefined) st.orchestra = patch.orchestra;
      if (patch.orchestraReadDelayMs !== undefined)
        st.orchestraReadDelayMs = patch.orchestraReadDelayMs;
      // Отпущенное чтение отвечает раньше ответа этого /control: ответ виден до следующей правки.
      if (patch.raised_release) for (const r of st.raisedRelease.splice(0)) r();
      if (Number.isInteger(patch.ws_refuse)) st.wsRefuse = patch.ws_refuse; // один раз: следующий апгрейд закрывается этим кодом, дальнейшие принимаются
      if ("turned_404" in patch) st.turned404 = !!patch.turned_404;
      // Столько следующих апгрейдов (true — один) принято, но hello не идёт — служба медлит.
      if (patch.ws_mute) st.wsMute = Number.isInteger(patch.ws_mute) ? patch.ws_mute : 1;
      if (Number.isInteger(patch.ws_close)) {
        // ws_close_reason: причина закрытия (#7492 — «revoked:person», «revoked:self»).
        const why = Buffer.from(String(patch.ws_close_reason ?? ""));
        for (const sock of st.ws) {
          const code = Buffer.from([patch.ws_close >> 8, patch.ws_close & 0xff]);
          sock.write(wsFrame(0x8, Buffer.concat([code, why])));
          setTimeout(() => sock.end(), 200).unref();
        }
      }
      // Гашение одного места (дело №1046): закрытие с кодом и причиной — только сокетам этого места.
      if (patch.ws_close_name) {
        const { name, code, reason } = patch.ws_close_name;
        const why = Buffer.from(String(reason ?? ""));
        for (const sock of [...st.ws].filter((s) => st.wsNames.get(s) === name)) {
          sock.write(wsFrame(0x8, Buffer.concat([Buffer.from([code >> 8, code & 0xff]), why])));
          setTimeout(() => sock.end(), 200).unref();
        }
      }
      // Кадр как есть — только сокетам одного места.
      if (patch.ws_send_name) {
        const { name, text } = patch.ws_send_name;
        for (const sock of st.ws) if (st.wsNames.get(sock) === name) push(sock, text);
      }
      // Отъём места новым держателем (#6706): кодом закрываются прежние сокеты места, новейший цел.
      if (patch.ws_close_old) {
        const { name, code } = patch.ws_close_old;
        const of = [...st.ws].filter((s) => st.wsNames.get(s) === name);
        for (const sock of of.slice(0, -1)) {
          sock.write(wsFrame(0x8, Buffer.from([code >> 8, code & 0xff])));
          setTimeout(() => sock.end(), 200).unref();
        }
      }
      if (patch.kill_session) {
        for (const s of st.sessions) st.dead.add(s);
        st.sessions.clear();
      }
      if (patch.list_changed) for (const s of st.sessions) st.listMarked.add(s);
      for (const k of [
        "richTools",
        "listLook", // /control {listLook:true}: iskron_look в списке — клиент зовёт его своим тулом (#7131)
        "structured",
        "structuredGate",
        "garble",
        "fieldsDamage", // "dropped" | "incomplete" | null — неполные поля (под structured)
        "versionUp",
        "addressVersion", // формат адресов, который называет GET /version; иной — мост не начинает сессии (#15413)
        "serverVersion",
        "refreshStatus",
        "refreshError",
        "refreshMessage",
        "discoveryStatus", // e.g. 503: discovery не отвечает (сеть машины рвётся), token endpoint — как был
        "refreshGraceMs", // окно, в котором прежний refresh после ротации предъявляется снова (Rauthy REFRESH_TOKEN_GRACE_TIME)
        "refreshDropNext", // столько ближайших refresh: ротация сделана, соединение рвётся до ответа
        "tokenDownMs", // после такого разрыва token endpoint столько мс рвёт каждый запрос (связь ушла)
        "refreshCutNext", // столько ближайших refresh: ротация сделана, 200 с заголовками ушёл, тело оборвано
        "mcpStatus",
        "mcpMarkedStatusOnce",
        "mcpHangMs",
        "deleteStatus",
        "deleteHangMs",
        "revokeReplyDelayMs",
        "revokeRefuseNext",
        "revokeGone", // 404 | 410: revoke of a seat not there — the rule of api 0.124.0 (#7599)
        "registerRefuseNext", // [{ text, status, rule, data, realm? }]: the next registers refused as the api would (realm — only there)
        "personSaidRefuse", // true: every register carrying person_said_at refused 422 person_said_at_in_future (api 0.218.0); a string — that rule
        "closeCodeDelayMs",
        "endedFrame",
        "accessTtl",
        "refreshDelayMs",
        "reuseDetection",
        "tokenPath",
        "sessionFollowsToken",
        "silentNewSession",
        "standingRefuseNext",
        "standingSeatGoneNext",
        "registerConcurrentNext", // столько ближайших register отказать гонкой открытия (409 без rule)
        "registerConcurrentOnce", // ["karta:name"]: первый register каждого из этих мест — гонка открытия, один раз
        "registerNoId", // ответ register без standing_id — id места мосту не известен
        "helloNoIds", // hello без standing_id мест — с registerNoId мост своего id не узнаёт вовсе
        "registerStandsInRealmNext", // столько ближайших register отказать 409 channel_already_stands_in_realm (английский текст api)
        "oneSeatPerRealm", // register в граф, где канал сессии уже стоит другим местом, — 409 channel_already_stands_in_realm, как у api
        "bareOwnOnly", // iskron_channel с голым слагом не своего графа — 404 (резолвер после выпуска, #8677)
        "resolverRefs", // прямой вызов api с «rN» в пути или X-NKS-Realm — 404 (№1571 [82]–[89])
        "apiRealmsDown", // GET /api/graph/v1/realms — 503: список графов api не отвечает
        "connectThrottleNext", // столько ближайших connect отказать 429 socket_reissue_throttled
        "connectThrottleRetryS", // «retry in N s» этого отказа
        "rooms",
        "seatHandle", // "" — мостовые места печатаются голым именем (учётка без хэндла)
        "boardText",
        "boardByKarta", // { "931": text } — доска list с karta: только она печатает строку «id» места
        "english", // доска английской формой — предположенной, на .ai не наблюдённой (#6632 п.2)
        "helloPending", // what the next hello says was waiting in the queue
        "statusDelayMs", // hold the status POST open this long before answering
        "statusDrop", // close the connection under this many next status POSTs
        "noLiveStanding", // this many next status POSTs answer 404 no_live_standing (ProblemDetail)
        "statusTrim", // a line over 64 is trimmed by word and answered 200 with warnings[] (api 0.108.0)
        "statusNormalize", // the server squeezes whitespace and names the line in doing, without a warning
        "mcpDrop", // close the connection under this many next MCP POSTs (with mcpDropAction — only of that action)
        "mcpDropAction",
        "kartaTypes",
        "searchRefuse",
        "mind", // личный граф учётки: null — readiness не знает его, иначе { missing } или { rules }
        "listDelayMs", // hold every board read (iskron_channel list) open this long
        "realmDelayMs", // hold the realm list (iskron_realm list) answer open this long
        "registerToolDelayMs", // hold the iskron_channel register tool open this long (возврат места при переподхвате)
        "registerOverlapRefused", // a register of a seat with another of it in flight — 409 without a rule, as the api
        "listChangedOn",
        "listError", // tools/list отвечает ошибкой JSON-RPC (сервер снимает пометку и так, #6817)
        "initDelayMs", // каждое рукопожатие отвечает на столько позже: видно, сколько их в полёте
        "standingRegisterDelayMs", // каждый register места ложится на столько позже
        "initError",
        "initRefuse", // { status, retryAfter } — рукопожатие отвечает этим (502/503/504 — сервер лёг)
        "capsRefuse", // "rpc" | "http": рукопожатие с X-Capabilities отказано (fake-caps.mjs)
        "realmsPageSize", // GET /api/graph/v1/realms страницами по n, next_cursor — пока есть ещё
        "realmsPageDown", // страница GET /api/graph/v1/realms с cursor — 503
        "realmsPageDelayMs", // каждая страница GET /api/graph/v1/realms отвечает на столько позже
      ]) {
        if (k in patch) st[k] = patch[k];
      }
      if (patch.message_full) st.messages.set(patch.message_full.id, patch.message_full.text);
      // Слово одному месту по имени — в сокеты, открытые по его адресу (у разных мостов разные места).
      if (patch.ws_say) {
        const { name, text, id, stale } = patch.ws_say;
        for (const [, c] of st.channels) {
          const found = [...c.places].find(([, p]) => p.name === name);
          if (!found) continue;
          const [realm, pl] = found;
          const frame = {
            type: "message",
            id: id ?? token("say"),
            received_at: new Date().toISOString(),
            stale: stale === true,
            content_type: "text/plain",
            body_chars: text.length,
            to_standing_id: pl.standing_id,
            to_standing: seatAddr(pl.name),
            realm,
            karta_seq: Number(pl.karta),
            body: text,
          };
          for (const sock of st.ws) if (st.wsNames.get(sock) === name) push(sock, frame);
        }
      }
      // Чужое живое место на доске — как если бы его держал мост другой сессии.
      if (Array.isArray(patch.places)) {
        for (const pl of patch.places) {
          st.places.set(`${pl.karta}:${pl.name}`, {
            karta: String(pl.karta),
            name: pl.name,
            ...(pl.standing_id ? { standing_id: pl.standing_id } : {}),
            incoming: `${base}/api/channel/in/mailbox-${pl.name}`,
            listening: pl.listening !== false,
            pending: pl.pending ?? 0, // «не доставлено N» on the board
            ...(pl.state ? { state: pl.state } : {}), // status места в api — только в полях
          });
        }
      }
      // Места, ушедшие с доски (окно простоя канала истекло): ключи `<karta>:<name>`.
      if (Array.isArray(patch.dropPlaces)) for (const k of patch.dropPlaces) st.places.delete(k);
      if ("connect_refuse_ttl" in patch) st.connectRefuseTtl = patch.connect_refuse_ttl || null; // отказ окну простоя на connect
      if ("connect_refuse_rule" in patch) st.connectRefuseRule = patch.connect_refuse_rule; // правило этого отказа в _meta (под structured)
      if ("unattributed_rule" in patch) st.unattributedRule = patch.unattributed_rule; // правило отказа безавторному send (под structured)
      if (Array.isArray(patch.look_meta)) st.lookMeta.push(...patch.look_meta);
      if (patch.unbind) st.standings.clear(); // привязки сессий к каналам потеряны, каналы и места целы
      // Every handshake waits until the probe lets go (init_hold: false): which ones meet each other
      // at the bridge's return gate is the probe's choice, not the machine's speed.
      if ("init_hold" in patch && !patch.init_hold) {
        if (st.initHold) st.initReleasedAt = Date.now(); // a repeat with nothing held keeps the moment
        st.initRelease?.();
        st.initHold = null;
      } else if (patch.init_hold) st.initHold ??= new Promise((r) => (st.initRelease = r));
      if ("connect_delay_ms" in patch) st.connectDelayMs = Number(patch.connect_delay_ms) || 0;
      // Адрес повёрнут и прежний сокет места закрыт 4000 сразу, а ответ connect — позже (#6706).
      if ("connect_reply_delay_ms" in patch)
        st.connectReplyDelayMs = Number(patch.connect_reply_delay_ms) || 0;
      if ("case_join_delay_ms" in patch) st.caseJoinDelayMs = Number(patch.case_join_delay_ms) || 0; // медленный вход в дело
      if ("send_conflict" in patch) st.sendConflict = patch.send_conflict || null; // текст отказа 409 не о безавторности
      if ("statusGone" in patch) st.statusGone = !!patch.statusGone; // статусный адрес повернули
      if ("noLiveStanding" in patch)
        st.noLiveStanding = Math.max(0, Number(patch.noLiveStanding) | 0); // канал жив, живого места нет
      if (patch.revoke_access) st.access = null;
      if (patch.rotate_access) st.access = mintAccess(st); // сосед провернул грант: старый bearer больше не принимается
      if (patch.drop_standings) st.standings.clear(); // платформа потеряла привязки при живых сессиях mcp
      if (patch.forget_clients) st.clients.clear(); // as if the server expired the dynamic registration
      deviceControl(st.device, patch);
      return json(res, 200, { counts: st.counts });
    }

    if (st.discoveryStatus && p.startsWith("/.well-known/")) {
      return json(res, st.discoveryStatus, { error: "discovery down by /control" });
    }
    if (p === "/.well-known/oauth-protected-resource/mcp") {
      return json(res, 200, {
        resource: `${base}/mcp`,
        authorization_servers: [base],
        scopes_supported: ["nks"],
      });
    }
    if (p === "/.well-known/oauth-authorization-server") {
      return json(res, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}${st.tokenPath}`,
        registration_endpoint: `${base}/register`,
        code_challenge_methods_supported: ["S256"],
        ...deviceMeta(st.device, base),
      });
    }
    if (p === "/device" && req.method === "POST" && st.device) {
      return deviceAuthorize(st.device, st, new URLSearchParams(await body(req)), base, json, res);
    }

    if (p === "/register" && req.method === "POST") {
      st.counts.register++;
      if (st.registerDelayMs) await new Promise((r) => setTimeout(r, st.registerDelayMs));
      const reg = JSON.parse(await body(req));
      const id = token("client");
      st.clients.set(id, reg);
      return json(res, 201, { client_id: id, redirect_uris: reg.redirect_uris });
    }

    // The consent screen a human would click through — answered straight away.
    if (p === "/authorize") {
      st.counts.authorize++;
      const q = u.searchParams;
      st.resources.authorize = q.get("resource");
      if (!st.clients.has(q.get("client_id"))) return json(res, 400, { error: "unknown client" });
      const code = token("code");
      st.codes.set(code, {
        challenge: q.get("code_challenge"),
        redirect_uri: q.get("redirect_uri"),
        client_id: q.get("client_id"),
      });
      const back = new URL(q.get("redirect_uri"));
      back.searchParams.set("code", code);
      back.searchParams.set("state", q.get("state"));
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }

    if (p === st.tokenPath && req.method === "POST") {
      const f = new URLSearchParams(await body(req));
      if (st.tokenDownUntil && Date.now() < st.tokenDownUntil) {
        st.counts.token_down = (st.counts.token_down ?? 0) + 1;
        return req.socket.destroy(); // ушло и пропало: ответа нет
      }
      if (f.get("grant_type") === "authorization_code") {
        st.counts.code_exchange++;
        if (!st.clients.has(f.get("client_id"))) return json(res, 401, { error: "invalid_client" });
        if (st.codeDelayMs) await new Promise((r) => setTimeout(r, st.codeDelayMs));
        st.resources.code_exchange = f.get("resource");
        const c = st.codes.get(f.get("code"));
        if (!c)
          return json(res, 400, { error: "invalid_grant", error_description: "unknown code" });
        st.codes.delete(f.get("code"));
        if (b64url(sha256(f.get("code_verifier") || "")) !== c.challenge) {
          return json(res, 400, { error: "invalid_grant", error_description: "PKCE mismatch" });
        }
        if (f.get("redirect_uri") !== c.redirect_uri) {
          return json(res, 400, {
            error: "invalid_grant",
            error_description: "redirect_uri mismatch",
          });
        }
        // A code is bound to the client it was issued to (RFC 6749 §4.1.3).
        if (f.get("client_id") !== c.client_id) {
          return json(res, 400, {
            error: "invalid_grant",
            error_description: "client_id mismatch",
          });
        }
        st.access = mintAccess(st);
        st.refresh = mintRefresh(st);
        return json(res, 200, {
          access_token: st.access,
          refresh_token: st.refresh,
          expires_in: st.accessTtl,
          token_type: "Bearer",
        });
      }
      if (f.get("grant_type") === "refresh_token") {
        st.counts.refresh++;
        st.resources.refresh = f.get("resource");
        st.refreshClientId = f.get("client_id");
        if (st.refreshValidFrom && st.snow() < st.refreshValidFrom) {
          st.counts.early_refresh++;
          return json(res, 400, {
            error: "invalid_grant",
            error_description: "token not yet valid",
          });
        }
        if (st.refreshStatus) {
          return json(res, st.refreshStatus, {
            error: st.refreshError || "server_error",
            ...(st.refreshMessage ? { message: st.refreshMessage } : {}),
          });
        }
        // Прежний refresh после ротации: внутри окна — новая пара, за окном — отказ
        // словами Rauthy, наблюдёнными в поле (#11291, #11292).
        if (st.refreshGraceMs && st.prevRefresh && f.get("refresh_token") === st.prevRefresh) {
          if (Date.now() - st.rotatedAt > st.refreshGraceMs) {
            st.counts.grace_refused = (st.counts.grace_refused ?? 0) + 1;
            return json(res, 404, { error: "NotFound", message: "Refresh Token not found" });
          }
          st.counts.grace_reuse = (st.counts.grace_reuse ?? 0) + 1;
          st.prevRefresh = null;
          st.access = mintAccess(st);
          st.refresh = mintRefresh(st);
          return json(res, 200, {
            access_token: st.access,
            refresh_token: st.refresh,
            expires_in: st.accessTtl,
            token_type: "Bearer",
          });
        }
        if (st.refreshDropNext > 0 && f.get("refresh_token") === st.refresh) {
          st.refreshDropNext--;
          st.counts.refresh_dropped = (st.counts.refresh_dropped ?? 0) + 1;
          st.prevRefresh = st.refresh;
          st.rotatedAt = Date.now();
          st.access = mintAccess(st);
          st.refresh = mintRefresh(st);
          st.tokenDownUntil = Date.now() + (st.tokenDownMs || 0);
          return req.socket.destroy(); // ротация сделана, ответ потерян
        }
        if (st.refreshCutNext > 0 && f.get("refresh_token") === st.refresh) {
          st.refreshCutNext--;
          st.counts.refresh_cut = (st.counts.refresh_cut ?? 0) + 1;
          st.prevRefresh = st.refresh;
          st.rotatedAt = Date.now();
          st.access = mintAccess(st);
          st.refresh = mintRefresh(st);
          const whole = JSON.stringify({
            access_token: st.access,
            refresh_token: st.refresh,
            expires_in: st.accessTtl,
            token_type: "Bearer",
          });
          res.writeHead(200, {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(whole),
          });
          res.write(whole.slice(0, 24)); // заголовки и начало тела ушли
          return setTimeout(() => req.socket.destroy(), 50); // остальное тело — нет
        }
        if (f.get("refresh_token") !== st.refresh) {
          st.counts.stale_refresh++;
          if (st.reuseDetection) {
            st.access = null;
            st.refresh = null;
          }
          return json(res, 400, {
            error: "invalid_grant",
            error_description: "stale refresh token",
          });
        }
        if (st.refreshDelayMs) await new Promise((r) => setTimeout(r, st.refreshDelayMs));
        if (f.get("refresh_token") !== st.refresh) {
          // rotated while we were slow
          st.counts.stale_refresh++;
          if (st.reuseDetection) {
            st.access = null;
            st.refresh = null;
          }
          return json(res, 400, {
            error: "invalid_grant",
            error_description: "stale refresh token",
          });
        }
        st.access = mintAccess(st);
        if (!st.keepRefresh) st.refresh = mintRefresh(st); // rotation — unless this server keeps it
        return json(res, 200, {
          access_token: st.access,
          refresh_token: st.refresh,
          expires_in: st.accessTtl,
          token_type: "Bearer",
        });
      }
      if (f.get("grant_type") === DEVICE_GRANT && st.device) {
        return devicePoll(
          st.device,
          f,
          () => {
            st.resources.device = f.get("resource");
            st.access = mintAccess(st);
            st.refresh = mintRefresh(st);
            return {
              access_token: st.access,
              refresh_token: st.refresh,
              expires_in: st.accessTtl,
              token_type: "Bearer",
            };
          },
          json,
          res,
        );
      }
      return json(res, 400, { error: "unsupported_grant_type" });
    }

    if (p === "/mcp" && req.method === "DELETE") {
      const sid = req.headers["mcp-session-id"] ?? null;
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      st.deletes.push({ sid, bearer, protocol: req.headers["mcp-protocol-version"] ?? null });
      // DELETEs in flight and their peak (a probe resets it).
      st.deleteOut = (st.deleteOut ?? 0) + 1;
      st.deletePeak = Math.max(st.deletePeak ?? 0, st.deleteOut);
      res.once("close", () => st.deleteOut--);
      if (st.deleteHangMs) await new Promise((r) => setTimeout(r, st.deleteHangMs));
      if (st.deleteStatus) {
        res.writeHead(st.deleteStatus);
        return res.end("forced fault");
      }
      if (!sid || !st.sessions.has(sid)) {
        res.writeHead(404);
        return res.end("unknown session");
      }
      st.sessions.delete(sid);
      st.dead.add(sid);
      res.writeHead(204);
      return res.end();
    }

    if (p === "/mcp" && req.method === "POST") {
      st.counts.mcp++;
      const msg = JSON.parse(await body(req));
      let callRecord = null; // запись этого вызова в st.calls
      st.mcpRequests.push({
        msg,
        step: req.headers["x-agent-step"],
        stall: req.headers["x-agent-stall"],
        restored: req.headers["x-context-restored"] ?? null,
        sid: req.headers["mcp-session-id"] ?? null,
      });
      if (st.mcpHangMs) await new Promise((r) => setTimeout(r, st.mcpHangMs));
      if (req.headers["x-context-restored"] && st.mcpMarkedStatusOnce) {
        const status = st.mcpMarkedStatusOnce;
        st.mcpMarkedStatusOnce = 0;
        res.writeHead(status);
        return res.end("forced marked fault");
      }
      if (st.mcpStatus) {
        res.writeHead(st.mcpStatus);
        return res.end("forced fault");
      }
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      const byPat = !!st.pat && bearer === st.pat;
      if (!byPat && (!st.access || bearer !== st.access)) {
        return json(
          res,
          401,
          { error: "unauthorized" },
          {
            "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
          },
        );
      }
      let sid = req.headers["mcp-session-id"];
      if (sid && st.credentialMismatch) {
        st.credentialMismatch = false;
        return json(res, 401, { error: "credential_mismatch" });
      }
      st.acceptLanguage.add(String(req.headers["accept-language"] ?? "")); // язык, которым мост просил прозу (#6080)
      // A keep-alive connection the server already closed: the request is read and
      // never processed, the socket shut with no HTTP answer (ECONNRESET, 7.2.2 live).
      if (
        st.mcpDrop > 0 &&
        (!st.mcpDropAction ||
          `${msg.params?.name}:${msg.params?.arguments?.action}` === st.mcpDropAction)
      ) {
        st.mcpDrop--;
        return req.socket.destroy();
      }
      if (msg.method === "tools/call" && msg.params) {
        const { name, arguments: sent } = msg.params;
        callRecord = { name, arguments: structuredClone(sent ?? {}) };
        st.calls.push(callRecord);
        st.trail.push(`call:${name}:${sent?.action ?? ""}`);
        // Медленный api на выходе из дела (/control {case_leave_hang}): leave не отвечает вовсе.
        if (st.caseLeaveHang && name === "iskron_case" && sent?.action === "leave") return;
        if (st.caseJoinDelayMs && name === "iskron_case" && sent?.action === "join")
          await new Promise((r) => setTimeout(r, st.caseJoinDelayMs));
        const declared = DECLARED_ARGS[name];
        if (declared && sent && typeof sent === "object") {
          const ok = new Set([...declared, ...(st.futureArgs[name] ?? [])]);
          for (const k of st.pastArgs[name] ?? []) ok.delete(k);
          msg.params.arguments = Object.fromEntries(
            Object.entries(sent).filter(([k]) => ok.has(k)),
          );
        }
      }
      const extra = {};
      if (
        sid &&
        st.sessionFollowsToken &&
        st.sessionTokens.has(sid) &&
        st.sessionTokens.get(sid) !== bearer
      ) {
        st.dead.add(sid);
        st.sessions.delete(sid); // credential сменился — сессия закрыта
      }
      if (msg.method === "initialize") {
        st.initSids.push(sid ?? null); // с каким id пришло рукопожатие
        st.initAt.push(Date.now()); // когда: ворота возврата машины судятся по этим мгновениям
        if (st.initRefuse) {
          res.writeHead(st.initRefuse.status, {
            "content-type": "text/plain",
            "retry-after": String(st.initRefuse.retryAfter ?? 1),
          });
          return res.end("upstream down");
        }
        if (st.initDelayMs) await new Promise((r) => setTimeout(r, st.initDelayMs));
        if (st.initHold) await st.initHold;
        if (st.initError) {
          const error = { code: -32600, message: "initialize refused" };
          return json(res, 200, { jsonrpc: "2.0", id: msg.id, error });
        }
      }
      if (sid && st.dead.has(sid) && msg.method === "initialize") {
        // Как на бою: рукопожатие под закрытой сессией — 404 unknown_session, сколько
        // бы клиент его ни повторял; клиент обязан забыть id (спека MCP).
        st.counts.init_unknown_session = (st.counts.init_unknown_session ?? 0) + 1;
        return json(res, 404, { error: "unknown_session" });
      }
      if (sid && st.dead.has(sid) && msg.method !== "initialize") {
        if (!st.silentNewSession) {
          res.writeHead(404);
          return res.end("session expired");
        }
        // Молча открытая новая сессия: вызов исполняется в ней, её id едет в ответе.
        sid = `sess_${b64url(randomBytes(32))}`;
        st.sessions.add(sid);
        st.sessionTokens.set(sid, bearer);
        extra["mcp-session-id"] = sid;
      }

      if (!sid && msg.method !== "initialize") {
        // Как настоящая поверхность: вызов вне рукопожатия без сессии — 400.
        return json(res, 400, { error: "no Mcp-Session-Id on this request" });
      }
      if (
        st.listMarked.has(sid) &&
        msg.method !== "initialize" &&
        msg.id != null &&
        (!st.listChangedOn || st.listChangedOn === msg.method)
      ) {
        if (msg.method === "tools/list") st.listMarked.delete(sid);
        st.listChangedSent.push(msg.method);
        // Ответ JSON становится SSE: уведомление с relatedRequestId — до ответа.
        const head = res.writeHead.bind(res);
        const end = res.end.bind(res);
        let sse = false;
        res.writeHead = (code, headers = {}) => {
          sse = code === 200 && /json/.test(headers["content-type"] ?? "");
          return head(code, sse ? { ...headers, "content-type": "text/event-stream" } : headers);
        };
        res.end = (text) => {
          if (!sse) return end(text);
          const note = { jsonrpc: "2.0", method: "notifications/tools/list_changed" };
          return end(
            `event: message\ndata: ${JSON.stringify(note)}\n\nevent: message\ndata: ${text}\n\n`,
          );
        };
      }

      if (msg.method === "initialize") {
        // Поля ответа — только сессии, объявившей capability (#6731); structuredGate включает правило.
        st.initCaps.push(msg.params?.capabilities ?? null);
        st.initAsked = "iskron/structured" in (msg.params?.capabilities?.experimental ?? {});
        const caps = capsOpen(st, req, msg);
        if (caps.refuse) return json(res, caps.refuse.status, caps.refuse.body);
        const fresh = `sess_${b64url(randomBytes(32))}`;
        if (caps.groups) st.sessionCaps.set(fresh, caps.groups);
        if (st.initAsked) st.realmStructuredSessions.add(fresh);
        if ("iskron/hints" in (msg.params?.capabilities?.experimental ?? {}))
          st.hintSessions.add(fresh);
        st.sessions.add(fresh);
        st.sessionTokens.set(fresh, bearer);
        // Автопривязка стояния при открытии сессии (#3800 в nks-dev): заголовок
        // «граф карта имя» привязывает сессию прежде ответа на рукопожатие.
        const hdr = req.headers["x-nks-standing"];
        let byHeader = false; // заголовок принят: сессия привязана им
        if (hdr && !st.ignoreStandingHeader) {
          const parts = String(hdr).trim().split(/\s+/);
          if (parts.length === 3) {
            registerPlace(fresh, parts[0], parts[1], parts[2]);
            st.counts.header_binds++;
            byHeader = true;
          }
        }
        // Знак привязки — только от сервера, принявшего заголовок; без заголовка ключа нет.
        const sign = byHeader && st.standingSign ? st.standingSign : null;
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: sign ? { experimental: { "iskron/standing": sign } } : {},
              serverInfo: { name: "fake-nks", version: st.serverVersion },
            },
          },
          { "mcp-session-id": fresh },
        );
      }
      if (msg.id === undefined || msg.id === null) {
        res.writeHead(202, extra);
        return res.end();
      }
      if (msg.method === "tools/call" && !capsVisible(st, sid, msg.params?.name))
        return json(res, 200, capsUnknown(st, msg), extra);
      if (msg.method === "tools/call" && msg.params?.name === "hold_probe" && st.holdRead) {
        res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": sid });
        res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/probe" })}\n\n`);
        await st.holdRead;
        return res.end(
          `data: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "held read" }] } })}\n\n`,
        );
      }
      if (msg.method === "tools/list" && st.listError) {
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "list failed" } },
          extra,
        );
      }
      if (msg.method === "tools/list" && st.tools) {
        // listDelays: [ms…] — each next list answers that much later with the list as it was asked.
        const tools = capsFilter(st, sid, st.tools);
        const delay = st.listDelays?.shift();
        if (delay) await new Promise((r) => setTimeout(r, delay));
        return fixtureReply(res, { jsonrpc: "2.0", id: msg.id, result: { tools } }, extra);
      }
      if (msg.method === "tools/list") {
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              tools: st.richTools
                ? [
                    ...(st.listLook
                      ? [
                          {
                            name: "iskron_look",
                            description: "Открой узел.",
                            inputSchema: { type: "object" },
                          },
                        ]
                      : []),
                    {
                      name: "iskron_orient",
                      description: "Войдите в граф.",
                      inputSchema: { type: "object" },
                    },
                    {
                      name: "iskron_add_vimarsha",
                      description: "Создай вопрошание.",
                      inputSchema: { type: "object" },
                    },
                    {
                      name: "iskron_batch",
                      description: "Атомарная дельта.",
                      inputSchema: { type: "object" },
                    },
                    {
                      name: "iskron_channel",
                      description: "Живой канал роли.",
                      inputSchema: { type: "object" },
                    },
                  ].filter((t) => capsVisible(st, sid, t.name))
                : [{ name: "nks_orient" }],
            },
          },
          extra,
        );
      }
      // Карточка правила из st.mind.rules и st.standards.rules — той же формы, что у agentRecords.
      if (msg.method === "tools/call" && msg.params.name === "iskron_look") {
        const { realm, node_id } = msg.params.arguments ?? {};
        const own = ["mind", "@tester/mind"].includes(realm);
        const rules = (own ? st.mind?.rules : st.standards?.rules) ?? [];
        const r = rules.find((x) => `#${x.seq}` === node_id || String(x.seq) === node_id);
        if (r) {
          const text =
            `${own ? `📌 ${r.name}` : r.name} (#${r.seq}, phenomenon, v1)\n  ОПИСАНИЕ:\n⟦\n` +
            `${r.body ?? r.text ?? r.fragment ?? ""}\n⟧\n\n  АТРИБУТЫ:\n  slice: agents` +
            (r.stage ? `\n  stage: ${r.stage}` : "");
          const result = { content: [{ type: "text", text }] };
          return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
        }
      }
      // Записи для агентов (граф @nks/nks-dev, #14574): st.agentRecords = [{seq, v, type, holon,
      // slice, stage, body}] — поиск по признаку и карточка узла в форме живых iskron_search и
      // iskron_look (сняты 23.12.2026); agentRecordsRefuse — отказ всех этих чтений.
      if (msg.method === "tools/call" && st.agentRecords) {
        const a = msg.params.arguments ?? {};
        const asked = /^slice:(agents(?:,ways)?)$/.exec(a.attrs_filter ?? "")?.[1].split(",");
        const seq = String(a.node_id ?? "").replace(/^#/, "");
        const node = st.agentRecords.find((r) => String(r.seq) === seq);
        // Контур машины личного графа (#14832): {type: "holon", kind: "machine", host}; запись в нём
        // лежит в mind и несёт machine — номер контура.
        const machines = a.attrs_filter === "kind:machine";
        const search = msg.params.name === "iskron_search" && (asked || machines);
        if (search || (msg.params.name === "iskron_look" && node)) {
          const at = a.context_holon ? a.context_holon.slice(1) : "mind";
          const row = (r) =>
            `  📏 Запись ${r.seq} (#${r.seq}, ${r.type ?? "phenomenon"}, An/Va/Ad, v${r.v ?? 1}) · стрелки 1→ 0←`;
          const text = search
            ? st.agentRecords
                .filter((r) =>
                  machines
                    ? r.kind === "machine"
                    : [r.holon, r.machine].includes(at) && asked.includes(r.slice) && !a.offset,
                )
                .map(row)
                .join("\n") || "По этому фильтру узлы не найдены."
            : `📏 Запись ${seq} (#${seq}, ${node.type ?? "phenomenon"}, v${node.v ?? 1})\n  ОПИСАНИЕ:\n⟦\n` +
              `${node.body ?? `Тело ${seq}`}\n⟧\n\n  АТРИБУТЫ:\n  slice: ${node.slice}` +
              (node.stage ? `\n  stage: ${node.stage}` : "") +
              (node.kind ? `\n  kind: ${node.kind}` : "") +
              (node.host ? `\n  host: ${node.host}` : "");
          const result = st.agentRecordsRefuse
            ? { isError: true, content: [{ type: "text", text: "Ошибка: 503" }] }
            : { content: [{ type: "text", text }] };
          return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
        }
      }
      // A test-supplied reply for a named tool, transported by the same HTTP leg.
      if (msg.method === "tools/call" && opts.callResults?.[msg.params?.name]) {
        const handler = opts.callResults[msg.params.name];
        const result = typeof handler === "function" ? await handler(msg, st) : handler;
        return fixtureReply(res, { jsonrpc: "2.0", id: msg.id, result }, extra);
      }
      // The same reply set after the start (st.callReply(name) → result | null).
      const later = msg.method === "tools/call" ? st.callReply?.(msg.params?.name) : null;
      if (later) return fixtureReply(res, { jsonrpc: "2.0", id: msg.id, result: later }, extra);
      // A test-supplied JSON-RPC error for a named tool, by the same leg.
      if (msg.method === "tools/call" && opts.callErrors?.[msg.params?.name]) {
        return fixtureReply(
          res,
          { jsonrpc: "2.0", id: msg.id, error: opts.callErrors[msg.params.name] },
          extra,
        );
      }
      // Стояние делателя, смоделированное так, как его держит настоящая
      // поверхность: коррелятор писателя — идентификатор сессии MCP. Новая
      // сессия — другой писатель, и её память о регистрации собрана вместе со
      // старой. Ровно поэтому перерегистрация — забота моста: он один видит
      // смену id и один помнит выведенное имя.
      if (msg.method === "tools/call" && msg.params?.name === "iskron_channel") {
        const a = msg.params.arguments ?? {};
        // Внутренний номер в аргументах останавливает вызов до эффекта (#189, #15412); место
        // тул берёт именем или sN в поле standing, канал — только cN и только у close (#2363).
        // Тело слова и attrs — данные вызывающего, не адрес.
        const legacy = st.past
          ? null
          : (legacyIn({ ...a, text: undefined, attrs: undefined }) ??
            (a.channel !== undefined && !(a.action === "close" && /^c[1-9]\d*$/.test(a.channel))
              ? "channel"
              : null));
        if (legacy) {
          st.legacyRefused.push({ path: `iskron_channel:${a.action}`, field: legacy });
          const result = refused(
            `Отказано (422): ${legacy} — не публичный адрес`,
            "Abgelehnt (422).",
            { rule: "legacy_address", status: 422 },
          );
          return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
        }
        // Дальше — внутренние имена: sN — id места, satellite_of — id места запустившего.
        const seatRef = book.seatRef(a.realm, a.standing);
        if (seatRef !== undefined && a.action === "revoke") {
          a.channel = seatRef ?? "unknown";
          delete a.standing;
        }
        // Запустивший назван только sN в графе вызова; rN/sN и @хэндл:имя тул отвергает
        // (наблюдено на стенде, MCP 0.184.2).
        const parent = /^s([1-9]\d*)$/.exec(String(a.satellite_of ?? ""));
        if (a.satellite_of != null && !parent && !st.past) {
          const result = refused(
            "Ошибка: iskron_channel: неверный адрес standing. Укажи место sN, канал cN или положительный безопасный номер по назначению.",
            "Fehler: iskron_channel: ungültige Adresse.",
          );
          return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
        }
        if (parent) a.satellite_of = book.seatIn(a.realm, Number(parent[1]));
        // Резолвер после выпуска (решение #8200, вопрос #8677): имя без префикса — только свой
        // граф учётки (@tester/…); голый слаг чужого — 404, как у api.
        const bare = String(a.realm ?? "").trim();
        if (
          st.bareOwnOnly &&
          bare &&
          !bare.startsWith("@") &&
          !/^r\d+$/.test(bare) &&
          !st.realms.some((x) => x.canon === `@tester/${bare}`)
        ) {
          st.counts.bare_refused = (st.counts.bare_refused ?? 0) + 1;
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: refused(`Отказано (404): Realm not found: ${bare}`, "Abgelehnt (404).", {
                rule: "realm_not_found",
                status: 404,
              }),
            },
            extra,
          );
        }
        if (a.action === "register") {
          // Registers in flight, refused ones included, and their peak (a probe resets it).
          st.registerOut = (st.registerOut ?? 0) + 1;
          st.registerPeak = Math.max(st.registerPeak ?? 0, st.registerOut);
          res.once("close", () => st.registerOut--);
          // As the api on LAB (#12899): a second register of the same seat while one is in
          // flight — 409 without a rule, «raised concurrently».
          const seatOut = `${String(a.karta).trim().replace(/^#/, "")}:${String(a.name ?? "").trim()}`;
          const outBy = (st.registerOutBy ??= new Map());
          const overlap = (outBy.get(seatOut) ?? 0) > 0;
          outBy.set(seatOut, (outBy.get(seatOut) ?? 0) + 1);
          res.once("close", () => outBy.set(seatOut, outBy.get(seatOut) - 1));
          if (st.registerOverlapRefused && overlap) {
            st.counts.register_overlap = (st.counts.register_overlap ?? 0) + 1;
            const text =
              "Отказано (409): This seat ended or was raised concurrently; register again";
            const result = refused(text, "Abgelehnt (409).", { status: 409 });
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          if (st.registerToolGate) await st.registerToolGate;
          if (st.registerToolDelayMs)
            await new Promise((r) => setTimeout(r, st.registerToolDelayMs));
          if (st.standingSeatGoneNext > 0) {
            st.standingSeatGoneNext--;
            // Под structured — как api: 422, rule standing_not_held из errors[0] (дело №186 [22]).
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: refused(
                  `Отказано (404): no such standing «${a.name ?? ""}» — take it with connect`,
                  "Abgelehnt (422).",
                  {
                    rule: "standing_not_held",
                    status: 422,
                    data: { your_standings: [{ name: "andere" }] },
                  },
                ),
              },
              extra,
            );
          }
          // An entry with `realm` refuses only a register in that graph; the rest wait their turn.
          const regQueue = st.registerRefuseNext ?? [];
          const regAt = regQueue.findIndex((e) => !e.realm || slug(e.realm) === slug(a.realm));
          const refuseReg = regAt >= 0 ? regQueue.splice(regAt, 1)[0] : undefined;
          // api 0.218.0: a register carrying person_said_at ahead of the server's clock — 422;
          // a string — that rule (0.218.1: person_said_at_invalid).
          if (st.personSaidRefuse && a.person_said_at) {
            st.counts.register_refused = (st.counts.register_refused ?? 0) + 1;
            const rule =
              typeof st.personSaidRefuse === "string"
                ? st.personSaidRefuse
                : "person_said_at_in_future";
            const text = `Unprocessable Entity (422): ${rule}: person_said_at refused`;
            const result = {
              isError: true,
              content: [{ type: "text", text }],
              _meta: { "iskron/refusal": { rule, status: 422 } },
            };
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          // api (LAB 10.12, #12942): a seat stood for one launch pair refuses a register carrying
          // another — 409 spawned_for_held; opt-in (spawnHeld), names by seat.
          if (st.spawnHeld && a.spawned_for && typeof a.spawned_for === "object") {
            const pair = `${a.spawned_for.invite}|${a.spawned_for.room}`;
            const held = (st.spawnPairs ??= new Map()).get(cleanName(a.name));
            if (held && held !== pair) {
              st.counts.register_refused = (st.counts.register_refused ?? 0) + 1;
              const text = "Conflict (409): spawned_for_held: the seat is held for another launch";
              const meta = { "iskron/refusal": { rule: "spawned_for_held", status: 409 } };
              const result = { isError: true, content: [{ type: "text", text }], _meta: meta };
              return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
            }
            st.spawnPairs.set(cleanName(a.name), pair);
          }
          if (refuseReg) {
            st.counts.register_refused = (st.counts.register_refused ?? 0) + 1;
            const { text, status, rule, data } = refuseReg;
            const result = {
              isError: true,
              content: [{ type: "text", text }],
              _meta: { "iskron/refusal": { rule, status, data } },
            };
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          // Как api (oneSeatPerRealm): канал сессии уже стоит в этом графе другим живым местом.
          const standsThere = st.channels.get(st.standings.get(sid))?.places.get(slug(a.realm));
          const another =
            st.oneSeatPerRealm &&
            !!standsThere &&
            standsThere.name !== cleanName(a.name) &&
            !channelOfPlace(a.realm, cleanName(a.name));
          if (st.registerStandsInRealmNext > 0 || another) {
            if (!another) st.registerStandsInRealmNext--;
            st.counts.register_stands_in_realm = (st.counts.register_stands_in_realm ?? 0) + 1;
            // Как api: сокет-канал уже несёт живое стояние этого графа под другим именем (#4032);
            // api 0.124 называет его в data.your_standings (#7556).
            const data =
              standsThere && standsThere.name !== cleanName(a.name)
                ? { your_standings: [{ id: standsThere.standing_id, name: standsThere.name }] }
                : undefined;
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: refused(
                  "Conflict (409): channel_already_stands_in_realm: this channel already stands in the realm under another name",
                  "Abgelehnt (409).",
                  {
                    rule: "channel_already_stands_in_realm",
                    status: 409,
                    ...(data ? { data } : {}),
                  },
                ),
              },
              extra,
            );
          }
          // Once per named seat, whatever the order the registers come in (a probe without a race).
          const onceAt = (st.registerConcurrentOnce ?? []).indexOf(
            `${String(a.karta).trim().replace(/^#/, "")}:${String(a.name ?? "").trim()}`,
          );
          if (onceAt >= 0) st.registerConcurrentOnce.splice(onceAt, 1);
          if (onceAt >= 0 || st.registerConcurrentNext > 0) {
            if (onceAt < 0) st.registerConcurrentNext--;
            st.counts.register_concurrent = (st.counts.register_concurrent ?? 0) + 1;
            // Гонка открытия места у api: 409 без rule — «register again».
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: refused(
                  "Отказано (409): place opened concurrently; register again",
                  "Abgelehnt (409).",
                  { status: 409 },
                ),
              },
              extra,
            );
          }
          if (st.standingRefuseNext > 0) {
            st.standingRefuseNext--;
            if (st.standingRefuseDelayMs)
              await new Promise((r) => setTimeout(r, st.standingRefuseDelayMs));
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Отказано (503): контур временно недоступен, повтори позже",
                    },
                  ],
                },
              },
              extra,
            );
          }
          // Закрытое место (revoke) — 404, как запись attrs по закрытому месту у api (#6401).
          const regKey = `${String(a.karta).trim().replace(/^#/, "")}:${String(a.name ?? "").trim()}`;
          if (st.closedPlaces.has(regKey)) {
            st.counts.register_closed = (st.counts.register_closed ?? 0) + 1;
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [{ type: "text", text: `Отказано (404): место «${a.name}» закрыто` }],
                },
              },
              extra,
            );
          }
          if (st.standingRegisterDelayMs)
            await new Promise((r) => setTimeout(r, st.standingRegisterDelayMs));
          st.placeAttrs.set(regKey, a.attrs);
          st.counts.register_standing++;
          st.registerAt.push(Date.now()); // когда: перерегистрация машины судится по мгновениям
          st.placeArgs.push({
            action: "register",
            name: a.name,
            model: a.model,
            attrs: a.attrs,
            // Есть только под futureArgs: снимок этих полей не объявляет (#6064, #6080).
            ...("satellite_of" in a ? { satellite_of: a.satellite_of } : {}),
            ...("locale" in a ? { locale: a.locale } : {}),
          });
          const existed = !!channelOfPlace(a.realm, cleanName(a.name));
          const reg = registerPlace(sid, a.realm, a.karta, a.name);
          const seatId = st.registerNoId
            ? null
            : st.channels.get(st.standings.get(sid))?.places.get(slug(a.realm))?.standing_id;
          if (seatId && a.spawned_for) book.holder(seatId).spawned_for = a.spawned_for;
          // Место рядом встаёт к держателю канала: сессия и поколение — его (#15447).
          if (seatId && reg.added) {
            const first = [...st.channels.get(reg.channel).places.values()][0];
            book.holder(seatId).session = book.holder(first.standing_id).session;
          }
          if (seatId && typeof a.model === "string" && a.model) st.seatModels.set(seatId, a.model);
          // The MCP session the register bound the seat in (#12941): a revoke with it is the seat's own.
          if (seatId && sid) (st.seatSessions ??= new Map()).set(seatId, sid);
          if (seatId) st.holderGone?.delete(seatId); // the holder's return (#12731)
          if (reg.added) {
            // Место рядом на канале: на доске его графа, слушает — если сокет канала открыт.
            const listening = [...st.ws].some((s) => st.wsChans.get(s) === reg.channel);
            st.places.set(`${reg.karta}:${reg.name}`, {
              karta: reg.karta,
              name: reg.name,
              realm: a.realm,
              incoming: null, // своего входящего адреса у места другого графа нет — он у канала (#5838)
              listening,
            });
          }
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              // Ответ тула — проза, как на живом сервере 0.74.0: id места строкой после
              // «🪪 id этого места». Нового hello нет: сокет канала сам несёт кадры нового места.
              result: fielded(
                {
                  content: [
                    {
                      type: "text",
                      text: (st.english === true ? registeredTextEn : registeredText)(
                        a.name,
                        st.past ? seatId : seatId && `s${book.seat(seatId, a.realm).standing_seq}`,
                      ),
                    },
                  ],
                },
                typeof st.registerFields === "function"
                  ? st.registerFields(a, seatId)
                  : {
                      action: "register",
                      seats: [
                        {
                          ...(seatId ? { seat_id: seatId } : {}),
                          karta_seq: Number(String(a.karta).replace(/^#/, "")) || undefined,
                          standing: seatAddr(cleanName(a.name)),
                          opened: !existed,
                          locale: a.locale ?? "ru",
                          ...(a.spawned_for ? { spawned_for: a.spawned_for } : {}),
                        },
                      ],
                    },
                `Sitzung spricht jetzt für @tester:${a.name ?? "(unnamed)"}.`,
                a.realm,
                typeof st.registerFields === "function",
              ),
            },
            extra,
          );
        }
        if (a.action === "list") {
          st.counts.list++;
          // Board reads in flight and their peak (a probe resets it), with the instant of each.
          st.listOut = (st.listOut ?? 0) + 1;
          st.listPeak = Math.max(st.listPeak ?? 0, st.listOut);
          (st.listAt ??= []).push(Date.now());
          res.once("close", () => st.listOut--);
          // Медленная доска: окно, в котором несколько мостов читают её до чужого connect.
          if (st.listDelayMs) await new Promise((r) => setTimeout(r, st.listDelayMs));
          const byKarta =
            a.karta != null ? st.boardByKarta?.[String(a.karta).replace(/^#/, "")] : undefined;
          if (typeof byKarta === "string") {
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: { content: [{ type: "text", text: byKarta }] },
              },
              extra,
            );
          }
          if (typeof st.boardText === "string") {
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: { content: [{ type: "text", text: st.boardText }] },
              },
              extra,
            );
          }
          // Доска — графа из вызова: место без графа (объявленное пробой) видно на любой.
          const shown = [...st.places.values()].filter(
            (p) => p.realm == null || slug(p.realm) === slug(a.realm),
          );
          const en = st.english === true;
          const lines = [`${en ? "Channels" : "Каналы"} (${shown.length + st.rooms.length}):`];
          for (const p of shown) {
            // Форма живой доски (iskron_channel list, сервер 0.43): строка места,
            // строка занятости «💬 «…»» и строка входящего адреса «📥».
            lines.push(
              en
                ? `  #${p.karta} 👨‍💻 Role 能 · ${seatAddr(p.name)} — live · idle 6h · ${p.pending ? `undelivered ${p.pending} · ` : ""}${p.listening ? "listening" : "not listening"} · socket was 2026-09-08T16:43:28.211106Z · opened by @tester`
                : `  #${p.karta} 👨‍💻 Роль 能 · ${seatAddr(p.name)} — живой · простой 6h · ${p.pending ? `не доставлено ${p.pending} · ` : ""}${p.listening ? "слушает" : "не слушает"} · сокет был 2026-09-08T16:43:28.211106Z · открыл @tester`,
            );
            lines.push(`     💬 «${p.status ?? "на вахте"}» · 2026-09-08T16:08:56.121391Z`);
            if (p.incoming) lines.push(`     📥 ${p.incoming}`);
          }
          for (const r of st.rooms) {
            // r.line — строка места как есть (безымянное место без адреса, LAB 0.159.0).
            lines.push(
              r.line ??
                (en
                  ? `  #${r.karta} 👑 Human 主 · ${r.address} — live · idle 6h · listening · opened by @tester`
                  : `  #${r.karta} 👑 Человек 主 · ${r.address} — живой · простой 6h · слушает · открыл @tester`),
            );
            lines.push(`     📥 ${base}/api/channel/in/room-${r.karta}`);
          }
          const seats = [
            ...shown.map(seatField),
            ...st.rooms.map((r) => ({
              seat_id: (r.id ??= randomUUID()),
              karta_seq: Number(r.karta),
              karta_name: "Человек",
              ...(r.address === undefined ? {} : { standing: r.address }),
              state: "active",
              listening: true,
              pending: 0,
              inbound: `${base}/api/channel/in/room-${r.karta}`,
            })),
          ];
          takeInWindow(); // доска уже прочитана: чужой connect — между ней и revoke
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: fielded(
                { content: [{ type: "text", text: lines.join("\n") }] },
                { action: "list", seats },
                `Kanäle in unbekannter Form: ${seats.length}`,
                a.realm,
              ),
            },
            extra,
          );
        }
        // connect_asked — до задержки: проба видит, что connect ушёл, пока ответа ещё нет.
        if (a.action === "connect") st.counts.connect_asked = (st.counts.connect_asked ?? 0) + 1;
        // Медленный connect (/control {connect_delay_ms}): ответ позже потолка вызывающего, адрес всё равно повёрнут.
        if (a.action === "connect" && st.connectDelayMs)
          await new Promise((r) => setTimeout(r, st.connectDelayMs));
        // Переоткрытие сокета места чаще порога api: 429 с «retry in N s» (#7552).
        if (a.action === "connect" && st.connectThrottleNext > 0) {
          st.connectThrottleNext--;
          st.counts.connect_throttled = (st.counts.connect_throttled ?? 0) + 1;
          const s = st.connectThrottleRetryS ?? 9;
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: refused(
                `Too Many Requests (429): socket_reissue_throttled — retry in ${s}s`,
                "Abgelehnt (429).",
                { rule: "socket_reissue_throttled", status: 429 },
              ),
            },
            extra,
          );
        }
        if (
          (a.action === "connect" || a.action === "mint") &&
          st.connectRefuseTtl &&
          a.ttl_seconds != null
        ) {
          // Контур отвергает окно простоя своими словами — проба не знает, какими (/control {connect_refuse_ttl}).
          st.counts.ttl_refused = (st.counts.ttl_refused ?? 0) + 1;
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: refused(st.connectRefuseTtl, "Abgelehnt.", {
                ...(st.connectRefuseRule !== undefined
                  ? st.connectRefuseRule
                    ? { rule: st.connectRefuseRule }
                    : {}
                  : { rule: "ttl_out_of_range" }),
                status: 422,
                data: { ttl_min: 60, ttl_max: 86400 },
              }),
            },
            extra,
          );
        }
        if (a.action === "mint" && channelOfPlace(a.realm, cleanName(a.name))) {
          // Чеканка открывает только то, чего нет: на живом канале — 409, как у
          // настоящей поверхности (справка iskron_channel; граф nks-dev: #5189).
          st.counts.mint_refused = (st.counts.mint_refused ?? 0) + 1;
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                isError: true,
                content: [
                  { type: "text", text: "Отказано (409): канал уже есть — открывай его connect." },
                ],
              },
            },
            extra,
          );
        }
        if (a.action === "connect" || a.action === "mint") {
          // Всё, что прошло фильтр схемы снимка (и futureArgs), — как это дошло бы до /channels.
          const { realm: _r, karta: _k, ...kept } = a;
          st.placeArgs.push({
            action: a.action,
            name: a.name,
            model: a.model,
            attrs: a.attrs,
            ttl_seconds: a.ttl_seconds,
            ...kept,
          });
          st.counts.connect++;
          st.wsToken = token("ws"); // как у настоящей поверхности: сокет показан один раз и всякий раз новый
          // wsTokens: чьё место откроет этот адрес — доска и revoke судят по месту, не по мосту (ниже, именем без полей)
          // The real surface prints the role as a bare number whatever the caller wrote («#931» is lawful).
          const karta = String(a.karta).trim().replace(/^#/, "");
          const name = String(a.name ?? "").trim();
          // Канал места: тот же, если место уже есть (адрес сокета новый), иначе новый.
          const chan =
            channelOfPlace(a.realm, cleanName(a.name)) ??
            newChannel(a.realm, karta, cleanName(a.name));
          st.standings.set(sid, chan);
          st.wsChannel.set(st.wsToken, chan);
          st.wsTokens.set(st.wsToken, name);
          st.latestToken.set(name, st.wsToken);
          st.placeAttrs.set(`${karta}:${name}`, a.attrs);
          st.closedPlaces.delete(`${karta}:${name}`);
          st.places.set(`${karta}:${name}`, {
            karta,
            name,
            realm: a.realm,
            incoming: `${base}/api/channel/in/mailbox-${a.name ?? "unnamed"}`,
            listening: true,
          });
          if (st.connectReplyDelayMs) {
            for (const old of [...st.ws].filter((s) => st.wsNames.get(s) === name)) {
              old.write(wsFrame(0x8, Buffer.from([4000 >> 8, 4000 & 0xff])));
              setTimeout(() => old.end(), 200).unref();
            }
            await new Promise((r) => setTimeout(r, st.connectReplyDelayMs));
          }
          const wsUrl = `${base.replace(/^http:/, "ws:")}/channel/ws/${st.wsToken}`;
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: fielded(
                {
                  content: [
                    {
                      type: "text",
                      text:
                        `Место занято: ${a.name ?? "(unnamed)"}.\n` +
                        `📥 входящий: ${base}/api/channel/in/mailbox-${a.name ?? "unnamed"}\n` +
                        `сокет (показан один раз): ${wsUrl}\n` +
                        `статус: ${base}/channel/status/${st.wsToken}`,
                    },
                  ],
                },
                {
                  action: a.action,
                  seats: [
                    {
                      seat_id: st.channels.get(chan)?.places.get(slug(a.realm))?.standing_id,
                      channel_id: chan,
                      karta_seq: Number(karta),
                      standing: seatAddr(cleanName(a.name)),
                      inbound: `${base}/api/channel/in/mailbox-${a.name ?? "unnamed"}`,
                      locale: a.locale ?? "ru",
                    },
                  ],
                },
                // Секреты — только в тексте, и под garble тоже (слово держателя nks-mcp, дело №186).
                `Platz genommen.\nSocket: ${wsUrl}\nStatus: ${base}/channel/status/${st.wsToken}`,
                a.realm,
              ),
            },
            extra,
          );
        }
        if (a.action === "close") {
          // Канал места этой сессии — со всеми его местами; сокет закрывается 4001
          // раньше ответа по HTTP, как у revoke (справка iskron_channel, close).
          const chan = st.standings.get(sid);
          const c = st.channels.get(chan);
          if (!c)
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [{ type: "text", text: "Отказано: у этой сессии нет канала." }],
                },
              },
              extra,
            );
          for (const p of c.places.values()) {
            st.places.delete(`${p.karta}:${p.name}`);
            st.closedPlaces.add(`${p.karta}:${p.name}`);
          }
          for (const sock of st.ws) {
            if (st.wsChans.get(sock) !== chan) continue;
            if (st.endedFrame) {
              // endedFrame: each seat's end goes as a standing_ended frame, the socket stays;
              // "beside-first" — the seats beside before the main one.
              const seats = [...c.places.values()];
              if (st.endedFrame === "beside-first") seats.reverse();
              for (const p of seats)
                push(sock, { type: "standing_ended", standing_id: p.standing_id, by: "self" });
              continue;
            }
            const shut = () => {
              sock.write(wsFrame(0x8, Buffer.from([4001 >> 8, 4001 & 0xff])));
              setTimeout(() => sock.end(), 100).unref();
            };
            // closeCodeDelayMs: ответ по HTTP обгоняет закрытие 4001 — обратный порядок.
            if (st.closeCodeDelayMs) setTimeout(shut, st.closeCodeDelayMs).unref();
            else shut();
          }
          st.channels.delete(chan);
          for (const [sid2, bound] of st.standings) if (bound === chan) st.standings.delete(sid2);
          if (st.revokeReplyDelayMs) await new Promise((r) => setTimeout(r, st.revokeReplyDelayMs));
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                content: [{ type: "text", text: `Канал ${chan} закрыт вместе с местами.` }],
              },
            },
            extra,
          );
        }
        if (a.action === "revoke") {
          // takeBeforeRevoke "karta:name": another bridge takes the name right before this revoke
          // lands — a new seat with a new id (case №6388): a revoke by the old id must not end it.
          if (st.takeBeforeRevoke) {
            const [k, n] = st.takeBeforeRevoke.split(":");
            st.takeBeforeRevoke = null;
            const fresh = randomUUID();
            const row = st.places.get(`${k}:${n}`);
            if (row) Object.assign(row, { standing_id: fresh, listening: true });
            for (const c of st.channels.values())
              for (const p of c.places.values())
                if (p.name === n && String(p.karta) === k) p.standing_id = fresh;
          }
          const byId = a.channel
            ? [...st.channels.values()]
                .flatMap((c) => [...c.places.values()])
                .concat([...st.places.values()])
                .find((p) => p.standing_id === a.channel)
            : null;
          // Снятие по id: id не живого места (его имя взял новый держатель — это новое место с
          // новым id) — 404 standing_not_found, ничего не тронуто, как у api (дело №6388).
          if (a.channel && !byId) {
            const result = {
              isError: true,
              content: [{ type: "text", text: `Rejected: no standing ${a.channel}.` }],
              _meta: {
                "iskron/refusal": {
                  rule: "standing_not_found",
                  status: 404,
                  data: { standing_id: a.channel },
                },
              },
            };
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          // Записанный вызов называет и имя снятого по номеру: пробы считают снятия по имени места.
          if (byId && a.standing === undefined) {
            a.standing = byId.name;
            callRecord.arguments.standing = byId.name;
          }
          const name = byId?.name ?? String(a.standing ?? "").replace(/^.*:/, "");
          // Снятие — по id места; основное место канала не снимается, пока на
          // канале стоят места других графов (#5186) — как у настоящей поверхности.
          const target = st.channels.get(channelOfPlace(a.realm, name));
          if (target && target.primary === slug(a.realm) && target.places.size > 1) {
            st.counts.revoke_refused = (st.counts.revoke_refused ?? 0) + 1;
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: `Отказано (409): «${name}» — основное место канала, на нём стоят места других графов (${target.places.size - 1}); сначала сними их.`,
                    },
                  ],
                },
              },
              extra,
            );
          }
          // revokeRefuseNext: [{ text, status?, rule?, data?, realm? }] — the next revokes refused this
          // way, the place stays; with status — as an api refusal with data, without — bare prose; with
          // realm — only a revoke in that graph (№664); with delayMs — the refusal answers this much later.
          const at = (st.revokeRefuseNext ?? []).findIndex(
            (r) => !r.realm || slug(r.realm) === slug(a.realm),
          );
          const refuse = at < 0 ? null : st.revokeRefuseNext.splice(at, 1)[0];
          if (refuse) {
            const { text, status, rule, data, delayMs } = refuse;
            if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
            const result = {
              isError: true,
              content: [{ type: "text", text }],
              ...(status ? { _meta: { "iskron/refusal": { rule, status, data } } } : {}),
            };
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          const placeKey = `${String(a.karta).replace(/^#/, "")}:${name}`;
          // revokeGone (api 0.124.0, #7599): a seat that is not there is refused by rule — one revoked
          // before 410 standing_already_ended, any other 404 standing_not_found; 404 — both 404.
          if (st.revokeGone && !st.places.has(placeKey)) {
            const ended = st.revokeGone === 410 && st.closedPlaces.has(placeKey);
            const result = {
              isError: true,
              content: [{ type: "text", text: `Rejected: no standing named «${name}».` }],
              _meta: {
                "iskron/refusal": ended
                  ? {
                      rule: "standing_already_ended",
                      status: 410,
                      data: {
                        standing_id: name,
                        ended_by: "self",
                        ended_at: new Date().toISOString(),
                      },
                    }
                  : { rule: "standing_not_found", status: 404, data: { standing_id: name } },
              },
            };
            return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
          }
          const had = st.places.delete(placeKey);
          if (had) st.closedPlaces.add(placeKey);
          // Место снимается с канала; канал без мест закрыт, с местами других графов — жив (#5838).
          const chan =
            channelOfPlace(a.realm, name) ??
            [...st.channels].find(([, c]) =>
              [...c.places.values()].some((p) => p.name === name),
            )?.[0];
          const places = st.channels.get(chan)?.places;
          const endedIds = [];
          for (const [r, p] of places ?? [])
            if (p.name === name && (!places.has(slug(a.realm)) || r === slug(a.realm))) {
              endedIds.push(p.standing_id);
              places.delete(r);
            }
          const empty = !st.channels.get(chan)?.places.size;
          // endedFrame: the seat's end goes as a standing_ended frame before the answer, the socket stays.
          if (st.endedFrame) {
            for (const sock of st.ws)
              if (st.wsChans.get(sock) === chan)
                for (const id of endedIds)
                  push(sock, { type: "standing_ended", standing_id: id, by: "self" });
            if (st.revokeReplyDelayMs)
              await new Promise((r) => setTimeout(r, st.revokeReplyDelayMs));
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: { content: [{ type: "text", text: `Место «${name}» снято.` }] },
              },
              extra,
            );
          }
          // As the real surface: only the revoked place's socket is closed — the
          // socket of another place the same bridge holds stays up (#5154).
          // The close names who revoked: a revoke by a session of the seat's own account is
          // revoked:self (stop words, #7492); revokeReason — another (the owner's revoked:person).
          const why = Buffer.from(st.revokeReason ?? "revoked:self");
          for (const sock of st.ws) {
            if ((st.wsNames.get(sock) ?? name) !== name) continue;
            if (chan && st.wsChans.get(sock) === chan && !empty) continue;
            sock.write(wsFrame(0x8, Buffer.concat([Buffer.from([4001 >> 8, 4001 & 0xff]), why])));
            setTimeout(() => sock.end(), 100).unref();
          }
          if (chan && empty) {
            st.channels.delete(chan);
            for (const [sid2, bound] of st.standings) if (bound === chan) st.standings.delete(sid2);
          }
          // Как у настоящей поверхности: закрытие сокета уходит раньше ответа по HTTP.
          if (st.revokeReplyDelayMs) await new Promise((r) => setTimeout(r, st.revokeReplyDelayMs));
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: had
                ? {
                    content: [
                      {
                        type: "text",
                        text: `Канал #${a.karta} · @tester:${name} закрыт — место «${name}». Оба его адреса теперь отвечают 404.`,
                      },
                    ],
                  }
                : {
                    isError: true,
                    content: [
                      {
                        type: "text",
                        text: `Отказано: у #${a.karta} нет стояния с именем «${name}»`,
                      },
                    ],
                  },
            },
            extra,
          );
        }
        if (a.action === "history" && a.view === "message") {
          const full = st.messages.get(a.message);
          const text = full
            ? `СООБЩЕНИЕ ЦЕЛИКОМ (text/plain)\n${full}\nПровенанс, как платформа наблюдала его ТОГДА, — судят по нему, читают по именам выше:\n{"auth":"oidc"}`
            : "Отказано (404): такого слова нет";
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: { ...(full ? {} : { isError: true }), content: [{ type: "text", text }] },
            },
            extra,
          );
        }
        if (a.action === "send") {
          const bound = authorOf(sid, a.realm);
          // Отказ 409 иного рода (/control {send_conflict}): сессия привязана, отказ не о безавторности.
          if (bound && st.sendConflict) {
            st.counts.send_conflicts = (st.counts.send_conflicts ?? 0) + 1;
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: { isError: true, content: [{ type: "text", text: st.sendConflict }] },
              },
              extra,
            );
          }
          if (!bound) {
            st.counts.unattributed++;
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: refused(
                  "Ошибка: Отказано (409): Эта сессия не зарегистрирована ни за каким стоянием, поэтому слово пришло бы без автора и читалось бы как слова владельца учётки.",
                  "Abgelehnt (409).",
                  { rule: st.unattributedRule ?? "session_not_registered", status: 409 },
                ),
              },
              extra,
            );
          }
          st.counts.attributed_send++;
          st.sends.push({
            karta: String(a.karta),
            standing: a.standing ?? null,
            text: a.text ?? "",
            bound,
          });
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: { content: [{ type: "text", text: `принято стоянием ${bound}` }] },
            },
            extra,
          );
        }
      }
      // Личный граф (#9817) — формы живого сервера 07.11.2026: признак personal_mind readiness
      // и строки iskron_search с фрагментом описания.
      // Описания запускателей оркестратора в mind (дело №4050): st.mind.orchestra = [{seq, body}] —
      // поиск по attrs_filter slice:orchestra и сырое тело iskron_look(raw); refuseOrchestra — отказ поиска.
      const a0 = msg.params?.arguments ?? {};
      // Запись описания в mind (`orchestra on --launcher`): феномен с attrs slice:orchestra
      // ложится в st.mind.orchestra и виден следующему поиску.
      if (
        msg.method === "tools/call" &&
        msg.params.name === "iskron_add_phenomenon" &&
        a0.realm === "mind" &&
        a0.attrs?.slice === "orchestra"
      ) {
        st.mind ??= {};
        st.mind.orchestra ??= [];
        const seq = 900 + st.mind.orchestra.length;
        st.mind.orchestra.push({ seq, body: String(a0.description ?? "") });
        const text = `Создан феномен ${a0.name} (#${seq}, phenomenon, v1)`;
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      // История карточки mind строкой живого сервера (снята 24.12.2026): changed — время последней
      // правки «ГГГГ-ММ-ДД ЧЧ:ММ:ССZ», без него — давняя; null — истории без времени.
      if (
        msg.method === "tools/call" &&
        msg.params.name === "iskron_history" &&
        a0.action === "node" &&
        a0.realm === "mind" &&
        st.mind?.orchestra
      ) {
        const d = st.mind.orchestra.find((x) => `#${x.seq}` === a0.node_id);
        const when = d?.changed === undefined ? "2026-12-01 00:00:00Z" : d.changed;
        const text = `История узла (1):\n  версия графа 235${when ? ` (${when})` : ""} [s:fbb2] update_node — правка\n    event=147073`;
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      // Правка описания в mind: тело целиком, под оградой версии карточки (v, без него — 1).
      if (
        msg.method === "tools/call" &&
        msg.params.name === "iskron_update" &&
        a0.realm === "mind" &&
        st.mind?.orchestra
      ) {
        const d = st.mind.orchestra.find((x) => `#${x.seq}` === a0.node_id);
        const fits = d && Number(a0.basis_version) === (d.v ?? 1) && a0.reasoning;
        if (fits) Object.assign(d, { body: String(a0.description), v: (d.v ?? 1) + 1 });
        const text = fits ? `Обновлён (${a0.node_id})` : "Отказано (409): версия узла другая";
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result: { ...(fits ? {} : { isError: true }), content: [{ type: "text", text }] },
          },
          extra,
        );
      }
      if (
        msg.method === "tools/call" &&
        a0.realm === "mind" &&
        ((msg.params.name === "iskron_search" && a0.attrs_filter === "slice:orchestra") ||
          (msg.params.name === "iskron_look" && (a0.raw === true || st.mind?.fenced)))
      ) {
        // st.mind.fenced — сервер после снятия raw (MCP 0.150, #10962): raw отказывает, карточка
        // несёт тело побайтно между строкой ⟦ и строкой ⟧.
        const list = st.mind?.orchestra ?? [];
        const refuse =
          (msg.params.name === "iskron_search" && st.mind?.refuseOrchestra) ||
          (msg.params.name === "iskron_look" && a0.raw === true && st.mind?.fenced);
        const seq = String(a0.node_id ?? "").replace(/^#/, "");
        const body = list.find((d) => String(d.seq) === seq)?.body ?? "";
        const text =
          msg.params.name === "iskron_search"
            ? list.length
              ? `Найдено ${list.length} узлов:\n` +
                list.map((d) => `  🚀 Запускатель (#${d.seq}, phenomenon, Pt/Va/Ad, v1)`).join("\n")
              : "Ничего не найдено."
            : refuse
              ? "raw снят: тело — на карточке"
              : a0.raw === true
                ? body
                : `🚀 Запускатель (#${seq}, phenomenon, v${list.find((d) => String(d.seq) === seq)?.v ?? 1})\n  СТРЕЛКИ: —\n\n  ОПИСАНИЕ:\n⟦\n${body}\n⟧\n`;
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result: { ...(refuse ? { isError: true } : {}), content: [{ type: "text", text }] },
          },
          extra,
        );
      }
      // Холоны mind (st.mind.holons = [{seq, name, agents}]): поиск node_type=holon и карточки
      // slice:agents по context_holon — agents: true держит одну такую карточку.
      if (
        msg.method === "tools/call" &&
        msg.params.name === "iskron_search" &&
        a0.realm === "mind" &&
        (a0.node_type === "holon" || a0.context_holon)
      ) {
        const holons = st.mind?.holons ?? [];
        const rows =
          a0.node_type === "holon"
            ? holons.map((h) => `  🤝 ${h.name} (#${h.seq}, holon, Pt/Va/Ad, v1)`)
            : holons
                .filter((h) => `#${h.seq}` === a0.context_holon && h.agents)
                .map((h) => `  📣 Правило (#${h.seq + 100}, phenomenon, Pt/Va/Ad, v1)`);
        const text = rows.length
          ? `Найдено ${rows.length} узлов:\n${rows.join("\n")}`
          : "По этому фильтру узлы не найдены.";
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      const mindCall =
        msg.method === "tools/call" &&
        (msg.params?.name === "iskron_me" ||
          (msg.params?.name === "iskron_search" &&
            ["mind", "@tester/mind"].includes(msg.params.arguments?.realm) &&
            msg.params.arguments?.attrs_filter === "slice:agents,ways"));
      if (mindCall) {
        const m = st.mind;
        const rules = m?.rules ?? [];
        // { delayMs } — медленный сервер: поиск среза отвечает на столько позже.
        if (msg.params.name === "iskron_search" && m?.delayMs)
          await new Promise((r) => setTimeout(r, m.delayMs));
        // { whoamiDelayMs } — whoami отвечает на столько позже: медленна уже первая ступень чтения.
        if (msg.params.name === "iskron_me" && m?.whoamiDelayMs)
          await new Promise((r) => setTimeout(r, m.whoamiDelayMs));
        if (msg.params.name === "iskron_search" && m?.refuse)
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: { isError: true, content: [{ type: "text", text: m.refuse }] },
            },
            extra,
          );
        const text =
          msg.params.name === "iskron_me" && msg.params.arguments?.action === "whoami"
            ? st.whoami.replace(
                /\bid\s+([0-9a-f-]{36})\b/i,
                (_, id) => `user_seq: ${book.user(id)}`,
              )
            : msg.params.name === "iskron_me"
              ? "Готовность @tester (Tester)\nпризнаки (1):\n" +
                (m
                  ? `  personal_mind «Личная память» — ${m.missing ? "missing" : "present"} · scope: person · ready: ${m.missing ? "нет" : "да"}\n`
                  : "")
              : rules.length
                ? `Найдено ${rules.length} узлов:\n` +
                  rules
                    .map(
                      // Строка живого сервера (наблюдено 27.11.2026): за скобкой идёт счёт стрелок
                      // « · стрелки N→ M←», затем фрагмент описания через « — »; описания нет —
                      // фрагмента нет. Пометки (« · принято») и отпущенные строки — через r.row.
                      (r) =>
                        r.row ??
                        `  📌 ${r.name} (#${r.seq}, phenomenon, Pt/Va/Ad, v1) · стрелки 1→ 0←${
                          r.text ? ` — ${r.text}` : ""
                        }`,
                    )
                    .join("\n") +
                  `\n\n↳ Выбери один узел и иди по стрелкам: iskron_look(realm="mind", node_id="#${rules[0].seq}")`
                : "Ничего не найдено.";
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      if (
        msg.method === "tools/call" &&
        msg.params?.name === "iskron_search" &&
        (msg.params.arguments?.attrs_filter === "kind:standards" ||
          (st.standards?.holon &&
            msg.params.arguments?.context_holon === `#${st.standards.holon.seq}`))
      ) {
        const s = st.standards;
        const text =
          msg.params.arguments?.attrs_filter === "kind:standards"
            ? s?.holon
              ? `Найдено 1 узлов:\n  ${s.holon.name} (#${s.holon.seq}, holon, Pt/Va/Ad, v1)`
              : "По этому фильтру узлы не найдены."
            : (s?.rules ?? []).length
              ? `Найдено ${s.rules.length} узлов:\n` +
                s.rules
                  .map(
                    (r) =>
                      `  ${r.name} (#${r.seq}, phenomenon, Pt/Va/Ad, v1) · стрелки 1→ 0←${
                        r.fragment ? ` — ${r.fragment}` : ""
                      }`,
                  )
                  .join("\n")
              : "По этому фильтру узлы не найдены.";
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      if (
        msg.method === "tools/call" &&
        msg.params?.name === "iskron_search" &&
        ["slice:reality", "slice:agents;stage:verify"].includes(msg.params.arguments?.attrs_filter)
      ) {
        const filter = msg.params.arguments?.attrs_filter;
        const wantHolon = String(msg.params.arguments?.context_holon ?? "").replace(/^#/, "");
        // attrs: {slice, stage} узла; без них mark: "agents" — способ под нынешним признаком (#14574),
        // иначе — прежний slice:reality.
        const attrsOf = (r) =>
          r.attrs ??
          (r.mark === "agents" ? { slice: "agents", stage: "verify" } : { slice: "reality" });
        const rows = [...(st.realityNodes?.values() ?? [])].filter(
          (r) =>
            (!wantHolon || String(r.holon ?? "") === wantHolon) &&
            (filter === "slice:reality"
              ? attrsOf(r).slice === "reality"
              : attrsOf(r).slice === "agents" && attrsOf(r).stage === "verify"),
        );
        const text = rows.length
          ? `Найдено ${rows.length} узлов:\n` +
            rows
              .map(
                (r) =>
                  `  ${r.name} (#${r.seq}, kriya, ${r.modes ?? "Pt/Va/Ad"}, v1) · стрелки 2→ 0←`,
              )
              .join("\n")
          : "По этому фильтру узлы не найдены.";
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      // Чтение роли — шапка той формы, что печатает живой iskron_look: «(#N, karta <тип>, vK)»;
      // тип — st.kartaTypes[N], иначе 能 (adhikarin). 主 — svatantra, роль владельца.
      if (msg.method === "tools/call" && msg.params?.name === "iskron_look") {
        const n = String(msg.params.arguments?.node_id ?? "").replace(/^#/, "");
        st.counts.look = (st.counts.look ?? 0) + 1;
        const realityNode = st.realityNodes?.get?.(n);
        if (realityNode) {
          const text =
            `${realityNode.name} (#${realityNode.seq}, kriya, v1)\n` +
            `  FLOW:\n` +
            `    actor: 👤 Стюард (#${realityNode.steward}) [v1] — стюард контура (#${realityNode.holon ?? 1506})\n` +
            `    utpatti: ⚙️ Носитель (#${realityNode.phenomenon ?? 7702}) [v1]\n` +
            `  ТЕЛО:\n⟦\nДо: проба не запущена. После: поведение проверено.\n⟧\n\n` +
            `  АТРИБУТЫ:\n` +
            Object.entries(
              realityNode.attrs ??
                (realityNode.mark === "agents"
                  ? { slice: "agents", stage: "verify" }
                  : { slice: "reality" }),
            )
              .map(([k, v]) => `  ${k}: ${v}`)
              .join("\n");
          return json(
            res,
            200,
            { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
            extra,
          );
        }
        const phenHolon = st.phenomenonHolons?.get?.(n);
        if (phenHolon) {
          const text =
            `⚙️ Носитель #${n} (#${n}, phenomenon, v1)\n` +
            `  СТРЕЛКИ:\n` +
            `  → context: 📦 Контур (#${phenHolon}) [v1]\n` +
            `  ТЕЛО:\n⟦\nНоситель проверки.\n⟧`;
          return json(
            res,
            200,
            { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
            extra,
          );
        }
        const t = st.kartaTypes[n] ?? "能";
        const skills = st.kartaSkills?.[n];
        const stewards = st.kartaStewards?.[n];
        const stewardSense = st.kartaStewardSense?.[n] ?? "";
        const stewardBlock =
          Array.isArray(stewards) && stewards.length
            ? stewards.length >= 3
              ? `\n  СТРЕЛКИ:\n  → steward:\n${stewards.map((h) => `    📦 Контур (#${h}) [v1]${stewardSense}`).join("\n")}`
              : `\n  СТРЕЛКИ:\n  → steward: ${stewards.map((h) => `📦 Контур (#${h}) [v1]${stewardSense}`).join("; ")}`
            : "";
        const motivation = st.kartaMotivations?.[n]
          ? `\n  МОТИВАЦИЯ:\n⟦\n${st.kartaMotivations[n]}\n⟧`
          : "";
        const text =
          `👤 Роль #${n} (#${n}, karta ${t}, v1)\n  Проявлен как: ${t}` +
          stewardBlock +
          motivation +
          (typeof skills === "string" ? `\n\n  АТРИБУТЫ:\n  skills: ${skills}` : "");
        const meta = st.lookMeta.shift();
        // A session that declared iskron/hints gets the fields; any other — the nudge in the body.
        const nudges = (meta?.["iskron/hints"] ?? []).map((h) => h.text).join("\n");
        const fields = st.hintSessions.has(sid);
        const content = [{ type: "text", text: fields || !nudges ? text : `${text}\n\n${nudges}` }];
        const result = { content, ...(meta && fields ? { _meta: meta } : {}) };
        return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
      }
      // Поиск ролей по роду — фильтр manifested_as живого iskron_search (svatantra — 主),
      // строки той формы, что печатает живой поиск: «… (#N, karta 主, …)».
      if (msg.method === "tools/call" && msg.params?.name === "iskron_search") {
        const a = msg.params.arguments ?? {};
        st.counts.search = (st.counts.search ?? 0) + 1;
        if (st.searchRefuse) {
          const text = "Ошибка: поиск недоступен";
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: { isError: true, content: [{ type: "text", text }] },
            },
            extra,
          );
        }
        // Список родов через запятую — ИЛИ, как у живого фильтра (наблюдено 24.12.2026).
        const KINDS = { svatantra: "主", adhikarin: "能", agantuka: "客" };
        const kinds = a.manifested_as?.split(",").map((k) => KINDS[k]);
        const hits = Object.entries(st.kartaTypes).filter(([, t]) => !kinds || kinds.includes(t));
        const text = hits.length
          ? `Найдено ${hits.length} узлов:\n` +
            hits.map(([n, t]) => `  👑 Роль #${n} (#${n}, karta ${t}, An/Va/Ad, v1)`).join("\n")
          : "Ничего не найдено.";
        return json(
          res,
          200,
          { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
          extra,
        );
      }
      // Форма живого list из realm-list-live.txt: блоки владельцев и дословный хвост; имена тестовые.
      if (msg.method === "tools/call" && msg.params?.name === "iskron_realm") {
        st.counts.realm_list = (st.counts.realm_list ?? 0) + 1;
        // Медленный список: окно, в котором вызовы харнеса стоят до алиасов из него.
        if (st.realmDelayMs) await new Promise((r) => setTimeout(r, st.realmDelayMs));
        const realms = st.mind?.missing
          ? st.realms.filter((r) => r.canon !== "@tester/mind")
          : st.realms;
        const text = realmListText(realms);
        const result = structuredClone(
          st.realmResult ?? {
            content: [{ type: "text", text }],
            structuredContent: realmListFields(realms),
          },
        );
        if (!st.realmStructuredSessions.has(sid)) delete result.structuredContent;
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result,
          },
          extra,
        );
      }
      // Хуки роли мост не взводит и не читает (#6973): фейк только считает ходы
      // iskron_admin к ним — проба видит, что их не было. Список отвечает пустым
      // наблюдённой формой: мост, который хук взводит, дошёл бы до add_webhook.
      if (msg.method === "tools/call" && msg.params?.name === "iskron_admin") {
        const a = msg.params.arguments ?? {};
        if (a.action === "add_webhook" || a.action === "list_webhooks") {
          const add = a.action === "add_webhook";
          st.counts[add ? "webhooks_added" : "webhooks_listed"]++;
          st.webhookCalls.push({ action: a.action, node_id: a.node_id, realm: a.realm });
          const text = add
            ? `Вебхук #${100 + st.counts.webhooks_added} создан`
            : `Для #${a.node_id} вебхуки не зарегистрированы.`;
          return json(
            res,
            200,
            { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text }] } },
            extra,
          );
        }
      }
      // Пишущая фабрика графа: пишет и без привязки, но метит запись безавторной —
      // так ведёт себя настоящая поверхность (write_unattributed_several_standings).
      // Отказ записи: «result» — ответ тула с isError, «rpc» — ошибка JSON-RPC.
      if (
        msg.method === "tools/call" &&
        st.writeFails &&
        /^iskron_(add_|update)/.test(msg.params?.name ?? "")
      )
        return json(
          res,
          200,
          st.writeFails === "rpc"
            ? { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "write failed" } }
            : {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [{ type: "text", text: "Ошибка: запись отклонена" }],
                },
              },
          extra,
        );
      // As the API (#6876, #6867): in_reply_to is required, and names the key's open ask (fake-asks.mjs).
      const refusal =
        msg.method === "tools/call" && msg.params?.name === "iskron_case"
          ? answerRefusal(st, msg.params.arguments)
          : null;
      if (refusal) {
        const result = { isError: true, content: [{ type: "text", text: refusal }] };
        return json(res, 200, { jsonrpc: "2.0", id: msg.id, result }, extra);
      }
      if (msg.method === "tools/call" && msg.params?.name === "iskron_history") {
        const a = msg.params.arguments ?? {};
        const act = String(a.action ?? "");
        if (act === "delta") {
          const ev = String(a.event_id ?? "");
          const entry = st.historyEvents?.get?.(ev);
          if (!entry) {
            return json(
              res,
              200,
              {
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [{ type: "text", text: `Event ${ev} not found` }],
                },
              },
              extra,
            );
          }
          return json(
            res,
            200,
            { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: entry }] } },
            extra,
          );
        }
        if (act === "revert" || act === "restore_node" || act === "restore_edge") {
          st.writes.push({
            tool: `iskron_history:${act}`,
            realm: a.realm,
            author: authorOf(sid, a.realm) ?? null,
          });
          return json(
            res,
            200,
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: { content: [{ type: "text", text: `Applied history ${act}` }] },
            },
            extra,
          );
        }
      }
      if (
        msg.method === "tools/call" &&
        /^iskron_(add_|update|delete_node|arrow|batch)/.test(msg.params?.name ?? "")
      ) {
        const realm = msg.params.arguments?.realm;
        const bound = authorOf(sid, realm); // место канала в графе записи (#5838)
        st.writes.push({ tool: msg.params.name, realm, author: bound ?? null });
        if (!bound) st.counts.unattributed++;
        return json(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              content: [
                {
                  type: "text",
                  text: bound
                    ? `Создан узел #1 (автор: ${bound})`
                    : "Создан узел #1\n⚠ write_unattributed_several_standings: This write carried no author",
                },
              ],
            },
          },
          extra,
        );
      }
      return json(
        res,
        200,
        {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            ok: true,
            method: msg.method,
            ...(st.padBytes ? { pad: "x".repeat(st.padBytes) } : {}),
          },
        },
        extra,
      );
    }

    res.writeHead(404);
    res.end();
  });

  // Минимальный ws-сервер: апгрейд по адресу сокета стояния, первым говорит клиент —
  // subscribe с версией адресов, сессией и привязками возврата (#15413, #15447); hello
  // отвечает ему, отказ — кадр error и закрытие 1008; дальше кадры и закрытия по /control.
  server.on("upgrade", (req, socket) => {
    const u = new URL(req.url, base);
    st.agents.push({ method: "UPGRADE", path: u.pathname, ua: req.headers["user-agent"] ?? "" });
    if (st.upgradeHook?.(req, socket, u)) return; // диспетчер каналов (fake-mux.mjs)
    // Сервер без диспетчера отвечает на его адрес 404, как живой api (#8620): не рвёт апгрейд.
    if (u.pathname === "/api/places/v1/channel/mux") {
      socket.on("error", () => {}); // the bridge may reset it before reading the answer
      return socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
    }
    if (!u.pathname.startsWith("/channel/ws/")) return socket.destroy();
    const token = u.pathname.slice("/channel/ws/".length);
    const seat = st.wsTokens.get(token);
    if (st.turned404 && seat !== undefined && st.latestToken.get(seat) !== token) {
      socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    const accept = createHash("sha1")
      .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    if (st.wsRefuse) {
      // Платформа больше не знает токена (протухшая запись держания): апгрейд
      // принят, и первым кадром идёт закрытие кодом мёртвого токена.
      socket.end(wsFrame(0x8, Buffer.from([st.wsRefuse >> 8, st.wsRefuse & 0xff])));
      setTimeout(() => socket.destroy(), 200).unref(); // не держать сервер полуоткрытым сокетом
      st.wsRefuse = 0;
      return;
    }
    // opts.evictSameAddress: новое подключение тем же адресом вытесняет прежнее кодом
    // 4000, как контур; в вытесненный сокет служба больше не пишет (#6586). Без него
    // прежние сокеты остаются в st.ws — на этом считают переоткрытия пробы стояния.
    const address = u.pathname;
    for (const old of opts.evictSameAddress ? [...st.ws] : []) {
      if (st.wsAddress.get(old) !== address) continue;
      st.ws.delete(old);
      st.evicted.add(old);
      old.on("close", () => st.evicted.delete(old));
      old.write(wsFrame(0x8, Buffer.from([4000 >> 8, 4000 & 0xff])));
      setTimeout(() => old.end(), 200).unref();
    }
    st.wsAddress.set(socket, address);
    st.ws.add(socket);
    st.counts.ws_upgrades++;
    // Доска читает по сокету МЕСТА: открыт — его место слушает; адрес без места
    // (сокет из окружения) — по-старому, все места разом.
    const placeName = st.wsTokens.get(u.pathname.slice("/channel/ws/".length));
    const chan = st.wsChannel.get(u.pathname.slice("/channel/ws/".length));
    if (chan) st.wsChans.set(socket, chan);
    const ofPlace = (pl) => placeName === undefined || pl.name === placeName;
    if (placeName !== undefined) st.wsNames.set(socket, placeName);
    for (const pl of st.places.values()) if (ofPlace(pl)) pl.listening = true;
    // Сокет апгрейда читается: без чтения поток стоит на паузе, «end» не приходит и место
    // слушало бы и после смерти моста. Кадр закрытия клиента (opcode 8) — конец сокета;
    // текстовый кадр pulse (#7529) ложится в st.pulses с местом сокета и временем.
    let inbound = Buffer.alloc(0);
    let muted = false;
    if (!st.past) st.wsWaiting.set(socket, []);
    const agree = (first) => {
      const got = chan ? admit(st, chan, first) : { refuse: "secret_invalid" };
      st.subscribes.push({ place: placeName, frame: first, refuse: got.refuse ?? null });
      if (got.refuse) {
        const error = { type: "error", code: got.refuse, reason: got.refuse };
        socket.write(wsFrame(0x1, JSON.stringify(error)));
        const why = Buffer.from(got.refuse);
        socket.write(wsFrame(0x8, Buffer.concat([Buffer.from([1008 >> 8, 1008 & 0xff]), why])));
        return socket.end();
      }
      if (muted) return; // согласовано, но hello не идёт — служба медлит
      const hello = {
        type: "hello",
        ...got.hello,
        pending: st.helloPending ?? 0,
        standings: book.rows(chan, !!st.helloNoIds),
        ping_interval_seconds: opts.helloPingS ?? (opts.pingMs ? opts.pingMs / 1000 : 30),
      };
      socket.write(wsFrame(0x1, JSON.stringify(st.helloHook?.(hello) ?? hello)));
      const waited = st.wsWaiting.get(socket) ?? [];
      st.wsWaiting.delete(socket);
      for (const frame of waited) push(socket, frame);
    };
    // Прежний сервер согласования не ждёт: hello — первым кадром, места — внутренними номерами.
    const past = st.past;
    if (past && !(st.wsMute > 0))
      push(socket, {
        type: "hello",
        pending: st.helloPending ?? 0,
        standings: [...(st.channels.get(chan)?.places ?? [])].map(([realm, p]) => ({
          karta_seq: Number(p.karta),
          pending: 0,
          realm,
          standing: seatAddr(p.name),
          standing_id: p.standing_id,
        })),
        ping_interval_seconds: opts.helloPingS ?? (opts.pingMs ? opts.pingMs / 1000 : 30),
      });
    let agreed = past;
    socket.on("data", (buf) => {
      inbound = Buffer.concat([inbound, buf]);
      for (const f of clientFrames(inbound)) {
        inbound = f.rest;
        if (f.opcode === 0x8) return socket.end();
        if (f.opcode !== 0x1) continue;
        let frame = null;
        try {
          frame = JSON.parse(f.payload.toString("utf8"));
        } catch {}
        if (!agreed) {
          agreed = true;
          agree(frame);
          continue;
        }
        const legacy = past ? null : legacyIn(frame);
        if (legacy) {
          st.legacyRefused.push({ path: `ws:${frame?.type}`, field: legacy });
          continue;
        }
        if (!past) frame = book.heard(frame);
        if (frame?.type === "pulse") st.pulses.push({ at: Date.now(), place: placeName, frame });
        if (frame?.type === "life") st.lives.push({ at: Date.now(), place: placeName, frame });
      }
    });
    socket.on("end", () => socket.destroy()); // полуоткрытый сокет закрывается целиком
    socket.on("close", () => {
      st.ws.delete(socket);
      st.wsNames.delete(socket);
      st.wsChans.delete(socket);
      st.wsAddress.delete(socket);
      st.wsWaiting.delete(socket);
      // Последний сокет места закрыт — «не слушает» сразу (прежние серверы держали «слушает» ещё ~40 с;
      // такое окно проба ставит сама через /control {places: [{…, listening: true}]}.
      const stillHeld =
        placeName === undefined
          ? st.ws.size > 0
          : [...st.ws].some((s) => st.wsNames.get(s) === placeName);
      if (!stillHeld) for (const pl of st.places.values()) if (ofPlace(pl)) pl.listening = false;
    });
    socket.on("error", () => st.ws.delete(socket));
    // Сокет открыт, hello не будет — возврат с диска не дождётся доказательства слуха.
    if (st.wsMute > 0) {
      st.wsMute--;
      muted = true;
      return;
    }
    // Протокольный пинг, как у контура (opcode 9, пустая нагрузка): только когда проба его просит.
    if (opts.pingMs) {
      const t = setInterval(() => {
        if (socket.destroyed) return clearInterval(t);
        if (!st.hung.has(socket)) socket.write(wsFrame(0x9, Buffer.alloc(0)));
      }, opts.pingMs);
      t.unref();
    }
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    mcpUrl: `${base}/mcp`,
    state: st,
    control: (patch) =>
      fetch(`${base}/control`, { method: "POST", body: JSON.stringify(patch) }).then((r) =>
        r.json(),
      ),
    // Открытый ws держит сервер живым: сперва рвём захваченные сокеты, иначе
    // close() ждёт их вечно, а с ним и проба.
    // Остановка — и проба #9972 на каждом пути каждого набора: запрос без имени моста
    // роняет набор. Свои запросы проба метит user-agent "probe"; сцена со сборкой
    // прошлого выпуска отсеивает его запросы по версии (pastRelease). Бросок — мимо
    // цепочки stop: уборка пробы после stop (мосты, каталоги) идёт до конца, а не виснет.
    stop: async () => {
      for (const s of [...st.ws, ...st.evicted]) s.destroy();
      st.ws.clear();
      st.evicted.clear();
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      const past = st.pastRelease && `past-release/${st.pastRelease}`;
      const bare = st.agents.filter(
        (r) => !BRIDGE_AGENT.test(r.ua) && r.ua !== "probe" && r.ua !== past,
      );
      if (st.leaked.length)
        setImmediate(() => {
          throw new Error(`the fake let inner seat ids out: ${[...new Set(st.leaked)].join(", ")}`);
        });
      if (!bare.length) return;
      const err = new Error(
        `requests without user-agent ${BRIDGE_AGENT} (#9972): ` +
          bare.map((r) => `${r.method} ${r.path} [${r.ua}]`).join(", "),
      );
      setImmediate(() => {
        throw err;
      });
    },
  };
}
