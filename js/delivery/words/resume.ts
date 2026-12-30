// Слова возврата места (граф @nks/nks-dev, узел #6080): возврат, проверка слуха и
// отказы — агенту. Списки ядро склеивает само и отдаёт строкой.
import type { Lang } from "../lang.ts";
import { TAKE } from "./take.ts";

export interface ResumeWords {
  failed: () => string;
  /** pending null — hello за 4 с не пришёл. */
  returnedParked: (pending: number | null) => string;
  legacy: (n: string) => string;
  /** Запись места, которое держали на другом сервере; host — его хост (#15408). */
  otherServer: (n: string, host: string) => string;
  /** connect возврата по записи прежней сборки отказан. */
  connectRefused: (text: string) => string;
  /** Место прежней сборки (запись без привязки, #15447) занято заново тем же именем. */
  fromEarlier: (pending: number) => string;
  noRecord: (key: string | undefined, cwd: string | undefined) => string;
  /** Запись ушла по сроку (простой дольше 6 ч): место могло истечь у платформы и выйти из дел (#6649). */
  rejoin: () => string;
  /** foreign — ключи через ", ". */
  foreignDir: (foreign: string) => string;
  /** Запись по ключу, на которой стояла другая сессия (#6706); keys — через ", ". */
  neighbourKey: (keys: string) => string;
  /** left — ключи через ", ". */
  left: (left: string) => string;
  /**
   * Спутник: место по ключу старее записи другого места той же сессии в той же роли и графе —
   * ключ не берётся (дело №954); stale — имя места по ключу, fresher — имя свежего места.
   */
  staleKey: (stale: string, fresher: string) => string;
  alreadyHolding: () => string;
  byRecord: () => string;
  otherSeat: (key: string, led: string) => string;
  liveBridge: (key: string) => string;
  /** Сосед: место беседы держит другой её живой процесс, этот к нему присоединился (#14878). */
  joined: (name: string) => string;
  /** Сокет держит прежний мост этой сессии, а взять место не вышло. */
  ownNotTaken: (key: string, why: string) => string;
  noHello: (key: string) => string;
  stale: (key: string) => string;
  registerRefused: (text: string) => string;
  /** register возврата переждал 429 rate_limited источника (#10801); seconds — сколько ждал. */
  registerWaited: (seconds: number) => string;
  /** others — ключи через ", ". */
  othersInDir: (others: string) => string;
  notYours: () => string;
  /** skipped — причины через "; ". */
  nothingToReturn: (skipped: string) => string;
  noKeyNoCwd: () => string;
  noSeatNoKeyNoCwd: () => string;
  leftByWord: (key: string) => string;
  watchdogReason: () => string;
  boardUnread: (text: string) => string;
  noSeatOnBoard: () => string;
  listening: () => string;
  gaveUp: (key: string, limit: number) => string;
  deafBoard: () => string;
  /** pending null — hello за 4 с не пришёл. */
  reopened: (pending: number | null) => string;
  busyRestored: (kept: string) => string;
  busyNotRestored: (body: string) => string;
  /** Строка занятости прежнего держателя не возвращается (#6017). */
  busyForeign: () => string;
  /** busy — хвост слова о занятости (busyRestored и т. п.) либо пусто. */
  fromDisk: (pending: number, busy: string) => string;
  /** ACP-прогон OpenCode без треда bb до первого хода: мест не берёт (дело №6388). */
  seatless: () => string;
}

const via = "iskron_stand";

export const RESUME: Readonly<Record<Lang, ResumeWords>> = {
  ru: {
    failed: () => "возврат на место не удался",
    returnedParked: (pending) =>
      pending === null
        ? "возврат на место, с которого мост уходил; hello за 4 с не пришёл"
        : `возврат на место, с которого мост уходил (ожидало кадров — ${pending})`,
    legacy: (n) => `есть место прежней сборки без сессии: ${n} — вернуть: ${via}(name="${n}")`,
    otherServer: (n, host) =>
      `Отказано (мост): место ${n} записано за другим сервером (${host}), мост подключён не к нему — ничего не отправлено. ` +
      `Вернуть то место — подключи мост к ${host}; встать здесь — ${via} с другим name либо с take=true, если имя нужно именно это.`,
    connectRefused: (text) => `connect отказал — ${text}`,
    fromEarlier: (pending) =>
      `место возвращено по записи прежней сборки: занято заново тем же именем, очередь и дела при нём (ожидало кадров — ${pending})`,
    noRecord: (key, cwd) =>
      `своей записи держания ${key ? `с ключом ${key}` : `для каталога ${cwd ?? "?"}`} нет`,
    rejoin: () =>
      `место могло истечь у платформы и выйти из своих дел — после ${via} войди заново в дела, где тебя ждут: iskron_case(action="join", room="№N")`,
    foreignDir: (foreign) =>
      `в каталоге лежат записи мест, на которых эта сессия не стояла (${foreign}); по одному каталогу они не берутся, место займёт ${via}`,
    neighbourKey: (keys) =>
      `на месте ${keys} стояла другая сессия — место соседа возврат не берёт; своё место займёт ${via}`,
    left: (left) =>
      `место отпущено словом держателя (leave): ${left} — само не вернётся, вернуть: ${via} тем же именем`,
    staleKey: (stale, fresher) =>
      `место ${stale} не взято возвратом: у этой сессии в той же роли есть запись свежее — ${fresher}; вернуть место: ${via}(name="${fresher}"), прежнее — ${via}(name="${stale}")`,
    alreadyHolding: () => "мост уже держит это место",
    byRecord: () => "возврат по записи",
    otherSeat: (key, led) => `${key}: мост ведёт другое место ${led}`,
    liveBridge: (key) => `${key}: держит живой мост`,
    joined: (name) =>
      `Место ${name} этой беседы держит другой её живой процесс: твои записи подписаны этим местом, кадры и занятость — у держателя. Кончится он — место перейдёт сюда само; другого места не занимай.`,
    ownNotTaken: (key, why) => `${key}: держит прежний мост этой сессии, взять не вышло — ${why}`,
    noHello: (key) =>
      `${key}: hello не пришёл — запись цела, сторож повторит возврат; не ждёшь — ${via}`,
    stale: (key) => `${key}: запись протухла — место займёт ${via}`,
    registerRefused: (text) => `register отказал — ${text}`,
    registerWaited: (seconds) =>
      `register переждал предел частоты источника (${seconds} с) и встал`,
    othersInDir: (others) => `в том же каталоге записи и других мест: ${others}`,
    notYours: () => 'место не твоё — iskron_channel(action="leave") отпустит его, канал цел',
    nothingToReturn: (skipped) => `возвращать нечего — ${skipped}`,
    noKeyNoCwd: () => "ни key, ни cwd не передан",
    noSeatNoKeyNoCwd: () => "места нет, ни key, ни cwd не передан",
    leftByWord: (key) =>
      `место ${key} отпущено словом держателя (leave) — сторож его не поднимает; вернуть: ${via} тем же именем`,
    watchdogReason: () => "сторож слуха",
    boardUnread: (text) => `доска не прочиталась — ${text}`,
    noSeatOnBoard: () => "своего места на доске нет",
    listening: () => "слушаю",
    gaveUp: (key, limit) =>
      `Искрон: доска читает место ${key} не слушающим и после ${limit} переоткрытий сокета — ` +
      `больше не рву; проверь доску и сервер, вернуть слух — ${via} тем же именем: другую сессию на месте он не тронет и встанет рядом; take=true: ${TAKE.ru.rule()}.`,
    deafBoard: () => "доска не читает слушающим",
    reopened: (pending) =>
      pending === null
        ? "сокет переоткрыт, hello за 4 с не пришёл"
        : `сокет переоткрыт: ожидало кадров — ${pending}`,
    busyRestored: (kept) => `; занятость возвращена: ${kept}`,
    busyNotRestored: (body) => `; занятость не возвращена: ${body}`,
    busyForeign: () => "; прежняя строка занятости не возвращена — скажи свою",
    fromDisk: (pending, busy) =>
      `возврат места с диска после перезапуска моста — сокет открыт заново тем же адресом (ожидало кадров — ${pending})${busy}`,
    seatless: () =>
      "прогон ACP без треда bb ещё не сделал хода — место не возвращается до первого хода",
  },
  en: {
    failed: () => "the return to the seat failed",
    returnedParked: (pending) =>
      pending === null
        ? "the return to the seat the bridge had left; hello did not come in 4 s"
        : `the return to the seat the bridge had left (frames waiting — ${pending})`,
    legacy: (n) =>
      `there is a seat of an earlier build without a session: ${n} — to bring it back: ${via}(name="${n}")`,
    otherServer: (n, host) =>
      `Refused (bridge): the seat ${n} is recorded for another server (${host}), this bridge is not connected to it — nothing was sent. ` +
      `To bring that seat back — connect the bridge to ${host}; to stand here — ${via} with another name, or with take=true if it must be this one.`,
    connectRefused: (text) => `connect refused — ${text}`,
    fromEarlier: (pending) =>
      `the seat is back by an earlier build's record: taken anew under the same name, its queue and cases with it (frames waiting — ${pending})`,
    noRecord: (key, cwd) =>
      `there is no own hold record ${key ? `with the key ${key}` : `for the directory ${cwd ?? "?"}`}`,
    rejoin: () =>
      `the seat may have expired at the platform and left its cases — after ${via} join again the cases that wait for you: iskron_case(action="join", room="№N")`,
    foreignDir: (foreign) =>
      `the directory holds records of seats this session did not stand on (${foreign}); they are not taken by directory alone, ${via} will take the seat`,
    neighbourKey: (keys) =>
      `another session stood on the seat ${keys} — a return does not take a neighbour's seat; ${via} will take your own`,
    left: (left) =>
      `the seat was released by the holder's word (leave): ${left} — it will not return by itself, to bring it back: ${via} with the same name`,
    staleKey: (stale, fresher) =>
      `the seat ${stale} is not taken by the return: this session has a fresher record in the same role — ${fresher}; to bring the seat back: ${via}(name="${fresher}"), the former one — ${via}(name="${stale}")`,
    alreadyHolding: () => "the bridge already holds this seat",
    byRecord: () => "return by record",
    otherSeat: (key, led) => `${key}: the bridge leads another seat ${led}`,
    liveBridge: (key) => `${key}: held by a live bridge`,
    joined: (name) =>
      `Another live process of this conversation holds the seat ${name}: your writes are signed by it, the frames and the busy line are the holder's. When that one ends, the seat passes here by itself; take no other seat.`,
    ownNotTaken: (key, why) =>
      `${key}: a former bridge of this session holds it, taking it failed — ${why}`,
    noHello: (key) =>
      `${key}: hello did not come — the record is intact, the watchdog will repeat the return; if you do not wait — ${via}`,
    stale: (key) => `${key}: the record went stale — ${via} will take the seat`,
    registerRefused: (text) => `register refused — ${text}`,
    registerWaited: (seconds) =>
      `register waited out the source's rate limit (${seconds} s) and stood`,
    othersInDir: (others) => `the same directory holds records of other seats too: ${others}`,
    notYours: () =>
      'the seat is not yours — iskron_channel(action="leave") will release it, the channel stays intact',
    nothingToReturn: (skipped) => `nothing to return — ${skipped}`,
    noKeyNoCwd: () => "neither key nor cwd was passed",
    noSeatNoKeyNoCwd: () => "no seat, and neither key nor cwd was passed",
    leftByWord: (key) =>
      `the seat ${key} was released by the holder's word (leave) — the watchdog does not raise it; to bring it back: ${via} with the same name`,
    watchdogReason: () => "the hearing watchdog",
    boardUnread: (text) => `the board could not be read — ${text}`,
    noSeatOnBoard: () => "the own seat is not on the board",
    listening: () => "listening",
    gaveUp: (key, limit) =>
      `Iskron: the board reads the seat ${key} as not listening and after ${limit} socket reopenings — ` +
      `I no longer tear it; check the board and the server, to restore hearing — ${via} with the same name: it leaves another session on the seat alone and stands beside; take=true: ${TAKE.en.rule()}.`,
    deafBoard: () => "the board does not read it as listening",
    reopened: (pending) =>
      pending === null
        ? "the socket is reopened, hello did not come in 4 s"
        : `the socket is reopened: frames waiting — ${pending}`,
    busyRestored: (kept) => `; busy line restored: ${kept}`,
    busyNotRestored: (body) => `; busy line not restored: ${body}`,
    busyForeign: () => "; the former busy line is not restored — say your own",
    fromDisk: (pending, busy) =>
      `the seat returned from disk after the bridge restarted — the socket reopened at the same address (frames waiting — ${pending})${busy}`,
    seatless: () =>
      "an ACP run without a bb thread has made no turn yet — no seat is returned until its first turn",
  },
};
