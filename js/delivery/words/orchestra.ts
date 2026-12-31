// Подкоманда orchestra: ведение агентов оркестратором моста (граф @nks/nks-dev, узлы #7513,
// #7514, #8202): флаг, граница графов и один такт — локальным входом демона машины. Демон —
// владелец запусков; флаг лежит рядом с грантом и переживает перезапуск демона.
import type { Lang } from "../lang.ts";
import { PRODUCT } from "../product.ts";
import { tool } from "../protocol.ts";

export type NarrowBriefMode = "oracle_collab" | "oracle_case" | "graph_collab";

export interface OrchestraWords {
  usage: () => string;
  /** Демона нет — операция отказана с причиной, не молча. */
  noDaemon: () => string;
  /** Дверь молчит: демон слушает, но не ответил вовремя. */
  doorSilent: () => string;
  /** Строка не является известным действием двери. */
  unknownOp: (op: string) => string;
  /** Служба двери отказала ошибкой — ответ адресату, не молчание. */
  doorError: (message: string) => string;
  /** Согласия машины нет: ни on из терминала, ни окружения демона. */
  notAdmitted: () => string;
  /** realms — названный перечень границы через запятую (может быть пуст). */
  on: (realms: string) => string;
  /** Краткая форма rN не ходит в REST — граница не принята, названо полным адресом. */
  onShortRealm: (realms: string) => string;
  off: () => string;
  /** tact — строки курсоров и последних исходов такта через «; » (может быть пуст). */
  status: (on: boolean, realms: string, found: string, tact?: string) => string;
  /** Такт пуст: выключен или названная граница пуста — читать нечего. */
  stepEmpty: () => string;
  /** parts — строки графов такта, уже соединённые через «; ». */
  step: (parts: string) => string;
  /** Один граф такта: приглашения, сигналы и их поводы (api-слова поводов). */
  tactRealm: (realm: string, invites: number, signals: number, causes: string) => string;
  /** Граф такта не разрешён, не прочитан или не ведён: его курсор не двинут, его остановов нет; прочие ведутся. */
  stepReadError: (realm: string, why: string) => string;
  /** Короткая форма живого места не разрешается списком графов — граница неполна, такт отказан. */
  stepUnresolvedRealm: (realm: string, why: string) => string;
  /** Адрес api неизвестен: нет живого канала и записей мест — адрес несёт канал, не сервер MCP. */
  stepNoApi: () => string;
  /** Клиент ушёл до конца такта: его отказ уже прозвучал — курсоры не двинуты. */
  stepGone: () => string;
  /** Строка status о последнем такте графа: исход, курсор и когда. */
  tactOut: (realm: string, invites: number, signals: number, cursor: string, at: string) => string;
  /** Строка status о графе, который последний такт не прочитал или не вёл: код и время такта. */
  tactFailed: (realm: string, code: string, at: string) => string;
  /** Слово роли --notify: failed — графы с кодами через «, »; пусто — все графы снова читаются. */
  notice: (failed: string) => string;
  /** on --notify: роль названа не номером и не @owner/slug#номер — флаг не двинут. */
  onNotifyInvalid: (value: string) => string;
  /** Строка status о слове роли --notify, которое не ушло. */
  noticeUnsent: (target: string, why: string) => string;
  /** Строка status о клоне репозитория: cloning (идёт в фоне демона), cloned или failed с причиной, и с какого времени. */
  cloneOut: (repository: string, state: string, why: string, at: string) => string;
  /** lines — исходы ведения такта (подъём и погашение) через «; ». */
  lead: (lines: string) => string;
  /** Исход по одному зову: граф, дело (id), номер зова в деле и код исхода (коды — слова api и моста). */
  leadRow: (realm: string, room: string, invite: number, code: string) => string;
  /** Запуск прежней сборки, чьё дело не доказано, и зов, который мог быть его зовом (#15497). */
  legacyRun: (karta: number, state: string, at: string, tree: string) => string;
  legacyHeld: () => string;
  /** Отказ подъёма назван в деле зова сейчас (#12929). */
  caseRefused: (code: string) => string;
  /** bb_project_missing: команда, которой человек сам добавит проект копии в bb (#13826). */
  bbProjectHint: (name: string, root: string) => string;
  /** bb_host_unknown: file — где bb хранит id своей машины. */
  bbHostHint: (file: string) => string;
  /** Отказ тем же кодом этой учёткой уже стоит в деле: ни взятия, ни повторного отказа. */
  caseRefusedAlready: (code: string) => string;
  seatEnded: () => string;
  dormant: (cursor: string) => string;
  /** Флаг лежит, а согласия машины в среде демона нет — ни подъёма, ни погашения. */
  leadNotAdmitted: () => string;
  /** Снимок требований неполон — по нему ничего не поднимается и не гасится. */
  leadIncomplete: (errors: string) => string;
  /** Описания запускателей в mind не прочитаны — подъёма нет. */
  leadNoLaunchers: (why: string) => string;
  /** Описание запускателя в mind не годится — по нему ничего не поднимается; nodes — узлы mind отказа строкой «#76, #79». */
  leadDescription: (what: string, code: string, nodes?: string) => string;
  /** Час последнего чтения описаний под строками status о карточках и висящих зовах: они на этот
   * час; починка доходит до висящего зова с задержкой до minutes. */
  leadRead: (at: string, minutes: number) => string;
  /** Приказы учётки не прочитаны — останов по требованию не замечен в этом такте. */
  leadOrdersUnread: (why: string) => string;
  /** Бриф поднимаемого агента после строки spawned_for. */
  brief: (
    realm: string,
    karta: number,
    room: string,
    invite: number,
    narrowMode?: NarrowBriefMode,
  ) => string;
  /** Бриф агента dsh (#10777): строка запуска с ролью — место модель занимает сама. */
  dshBrief: (realm: string, karta: number, room: string, narrowMode?: NarrowBriefMode) => string;
  /** К брифу поднятого в bb (#14523): родительский тред — место в списке, не адресат. */
  bbParentBrief: () => string;
  /** К брифу поднятого в bb вне OpenCode (#14982): явные cwd и spawned_for для iskron_stand. */
  bbStandBrief: (worktree: string, spawnedFor: string) => string;
  /** Бриф продолжения дремоты (#10995): слово в деле поднимает ту же сессию dsh. */
  dshContinue: (room: string, n: number, narrowMode?: NarrowBriefMode) => string;
  /** Бриф продолжения по слову месту (#13573): words — слов, пришедших запаркованному месту. */
  dshContinueSeat: (room: string, words: number, narrowMode?: NarrowBriefMode) => string;
  /** Бриф продолжения треда bb, чью фоновую работу оборвала выгрузка рантайма (#14753). */
  bbContinueCut: (room: string, narrowMode?: NarrowBriefMode) => string;
  /** child — дело, которое запуск сам открыл под делом зова (#14776); n — номер записи в нём. */
  childContinue: (room: string, child: string, n: number, narrowMode?: NarrowBriefMode) => string;
  /** Сухой такт: rows — строки по зовам через перевод строки (может быть пуст). */
  plan: (rows: string) => string;
  /** Сухой такт: зов был бы поднят этой командой. */
  planLaunch: (argv: string) => string;
  /** Сухой такт: зов был бы отказан этим кодом. */
  planRefuse: (code: string) => string;
  /** Сухой такт: зов уже в реестре в этом состоянии. */
  planAlready: (state: string) => string;
  /** Сухой такт: копию назвала бы Orca при запуске — сейчас её не спрашивают. */
  planCheckout: (repository: string) => string;
  /** Сухой такт: не будь у Orca копии, склонировал бы этот адрес в этот каталог. */
  planClone: (url: string, destination: string) => string;
  /** Сухой такт: не будь у Orca копии, клон отказан этим кодом. */
  planNoClone: (code: string) => string;
  /** Сухой такт: место брифа в argv. */
  planBrief: () => string;
  /** on --launcher: описание записано в mind (seq — номер узла, может быть пуст; holon — холон работы с агентами, пусто — корень). */
  describeWritten: (launcher: string, seq: string, holon: string) => string;
  /** on --launcher: имя запускателя длиннее, чем примет чтение описаний, — флаг не двинут. */
  describeTooLong: (launcher: string, max: number) => string;
  /** on --launcher: описание этого запускателя уже лежит — взято как есть. */
  describeTaken: (launcher: string, seq: string) => string;
  /** on --launcher: нового описания без моделей не пишут — флаг не двинут. */
  describeNoModel: (launcher: string) => string;
  /** on --launcher: описание не прочитано или не записано — флаг не двинут. */
  describeFailed: (launcher: string, why: string) => string;
  /** Имя узла описания в mind. */
  describeName: (launcher: string) => string;
  /** reasoning записи описания. */
  describeReason: () => string;
  /** reasoning описания, записанного тактом самим (#14646). */
  registerReason: () => string;
  /** Такт сам записал описание запускателя (seq может быть пуст). */
  registered: (launcher: string, seq: string, harnesses: string) => string;
  registerFailed: (launcher: string, why: string) => string;
  /** Строка status: чьим словом включён и как выключить. */
  statusBy: (by: "terminal" | "default" | "variable", off: string) => string;
  statusLaunchers: (names: string) => string;
  /** Харнесы, которых нет в описании по умолчанию: осторожный режим им не задать. */
  statusLeftOut: (harnesses: string) => string;
  /** Одна строка ответа стояния, раз на машину. */
  defaultNotice: (off: string) => string;
}

const ORACLE_TOPOLOGY_RU = `В ${tool("oracle")} держи первый закон «связи раньше текста»: делай не более одного последовательного вызова ${tool("oracle")} за ход модели (без параллельного веера), запрашивай узел #N вместе с его задетыми связями, эстафетами и соседями (передавая связанные #M там, где они обосновывают ребро) и раскладывай новые переходы в собственные узлы и стрелки, не раздувая прозу одной карточки #N.`;
const ORACLE_TOPOLOGY_EN = `In ${tool("oracle")} hold the first law "connections before text": make at most one sequential ${tool("oracle")} call per model turn (no parallel fan-out), ask for #N together with its affected links, relays, and neighbors (passing related #M references that ground links), and decompose new transitions into proper nodes and arrows rather than bloating a single #N card's prose.`;
export const HEADLESS_CONTINUITY_RU =
  "Не запускай сторож watchdog-exit (сессию будит демон оркестратора), не взводи многоминутные таймеры schedule (и не опрашивай субагентов серией schedule без TimerCondition) и не завершай ход промежуточной текстовой сводкой при незаблокированной работе: после строки partial сразу вызывай следующий инструмент вплоть до финального исхода ok или блокирующей карточки ask.";
export const HEADLESS_CONTINUITY_EN =
  "Do not start watchdog-exit (the orchestrator daemon wakes the session), do not arm multi-minute schedule timers (or poll subagents with repeated schedule timers without TimerCondition), and do not end the turn with an intermediate text summary while unblocked work remains: right after a partial line immediately call the next tool until the final ok outcome or a blocking ask card.";
// A question kept in the turn's text reaches nobody once the turn ends, and a person's channel
// reply cannot wake a sleeping run — a person never writes into cases, the card's answer lands in
// the case and wakes it (graph @nks/nks-dev, #13573; case №6685, the owner's word): every brief of
// a bridge-raised agent and its continuation carries it.
export const SENT_RU = (brief: string): string =>
  `${brief} К человеку, чей ответ нужен, обращайся только карточкой ask в своём деле (karta и standing человека, с рекомендацией), никогда словом в канал: человек не пишет в дела и ответ каналом не будит спящий зов, а ответ карточки ложится в дело и будит его. Не кончай ход на вопросе человеку или роли, не отправив его так.`;
export const SENT_EN = (brief: string): string =>
  `${brief} Address a person whose answer you need only by an ask card in your case (the person's karta and standing, with a recommendation), never by a direct channel message: a person never writes into cases and a channel reply cannot wake a sleeping run, while the card's answer lands in the case and wakes it. Never end a turn on a question to a person or a role without having sent it that way.`;

/** Слово команды, которое человек скопирует в терминал: с пробелом или знаком — в кавычках. */
const shellWord = (s: string): string =>
  /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`;

export const ORCHESTRA: Readonly<Record<Lang, OrchestraWords>> = {
  ru: {
    usage: () =>
      "использование: orchestra <on|off|status|step [--dry-run] [--only дело/зов]|demands> [--realm <граф>]… [--auth-dir <dir>] [--lang en|ru]\nДля --only нужен ровно один --realm и положительные целые номера дела и записи приглашения.\n" +
      "              orchestra on --launcher <имя> [--model <id>]… [--limit N] [--host <машина>] — описание запускателя в mind, если его нет\n" +
      "              orchestra on --notify <карта|@владелец/граф#карта> — роль, которой одно слово на каждую перемену неполного такта\n" +
      "              orchestra auto <on|off> — поднятые агенты работают без подтверждений либо осторожно; on набирает сам человек в терминале\n",
    noDaemon: () =>
      "демона машины нет — оркестратор живёт демоном и его локальным входом; поднимите мост (любая сессия харнеса поднимает демона) и повторите",
    doorSilent: () =>
      "вход демона не ответил вовремя — демон жив, но занят или сборка старше orchestra; повторите позже",
    unknownOp: (op) => `оркестратор: неизвестное действие ${op}`,
    doorError: (message) => `вход демона ответил ошибкой: ${message}`,
    notAdmitted: () =>
      "машина не допустила оркестратора: согласие даёт человек — та же команда orchestra on, набранная им в терминале, либо ISKRON_ORCHESTRA=1 в среде демона; из оболочки агента (без терминала) согласия нет, флаг не двинут",
    on: (realms) =>
      `оркестратор включён${realms ? `, названная граница: ${realms}` : " (граница — графы живых на машине агентов)"}; флаг лежит рядом с грантом`,
    onShortRealm: (realms) =>
      `граница не принята: ${realms} — краткая форма rN не ходит в двери REST api (живая проба: 404 «Realm not found»); назовите граф полным адресом — хэндл владельца/slug из листинга графов`,
    off: () =>
      "оркестратор выключен; поднятые агенты доживают свой путь — их не гасит сам факт выключения",
    status: (on, realms, found, tact) =>
      on
        ? `включён; названная граница: ${realms || "—"}${found ? `; графы живых на машине: ${found}` : " (плюс графы живых на машине агентов)"}${tact ? `; такт: ${tact}` : ""}`
        : `выключен${tact ? `; такт: ${tact}` : ""}`,
    stepEmpty: () =>
      "такт пуст: оркестратор выключен или граница пуста — названных графов нет и живых мест на машине нет",
    step: (parts) => `такт прошёл: ${parts}`,
    tactRealm: (realm, invites, signals, causes) =>
      `${realm}: приглашений ${invites}, сигналов ${signals}${causes ? ` (${causes})` : ""}`,
    stepReadError: (realm, why) =>
      `граф ${realm} не прочитан (${why}) — его курсор не двинут, его остановов нет; прочие графы такт ведёт как обычно`,
    stepUnresolvedRealm: (realm, why) =>
      `такт отказан: ${realm} — граф живого места назван короткой формой и не разрешается списком графов (${why}); граница неполна, курсоры не двинуты`,
    stepNoApi: () =>
      "такт отказан: адрес api неизвестен — у демона нет живого канала и записей мест; адрес api несёт канал (ответ connect), не сервер MCP",
    stepGone: () =>
      "такт не коммитится: спрашивавший ушёл до конца такта — его отказ уже прозвучал, курсоры не двинуты",
    tactOut: (realm, invites, signals, cursor, at) =>
      `${realm}: приглашений ${invites}, сигналов ${signals}, курсор ${cursor || "—"} (${at})`,
    tactFailed: (realm, code, at) => `граф ${realm} не прочитан: ${code} (${at})`,
    notice: (failed) =>
      failed
        ? `оркестратор машины: такт неполон — не прочитаны ${failed}; их курсоры стоят, их остановов нет, прочие графы ведутся (orchestra status)`
        : "оркестратор машины: такт снова полон — все графы границы прочитаны",
    onNotifyInvalid: (value) =>
      `--notify ${value} не принят: назовите роль номером карты или @владелец/граф#номер; флаг не двинут`,
    noticeUnsent: (target, why) =>
      `слово роли ${target} не ушло (${why}) — повтор следующим тактом`,
    cloneOut: (repository, state, why, at) =>
      `клон ${repository}: ${state}${why ? ` (${why})` : ""} (${at})`,
    lead: (lines) => `ведение: ${lines}`,
    leadRow: (realm, room, invite, code) => `${realm} дело ${room} зов ${invite}: ${code}`,
    legacyRun: (karta, state, at, tree) =>
      `запуск прежней сборки (роль #${karta}, ${state}, ${at}) не связан со своим делом — мост его не ведёт и дерево ${tree} не убирает, закончи этого агента сам`,
    legacyHeld: () => "задержан: им мог быть поднят запуск прежней сборки — позови новым зовом",
    caseRefused: (code) => `${code} (отказ назван в деле)`,
    caseRefusedAlready: (code) => `${code} (отказ уже в деле)`,
    bbProjectHint: (name, root) =>
      `в bb нет проекта этой копии, добавь его сам: bb project create --name ${shellWord(name)} --root ${shellWord(root)}`,
    bbHostHint: (file) =>
      `мост не узнал, какая из машин bb — эта: файла ${file} нет, а bb machine list --json не называет ровно одну; запусти на этой машине приложение bb`,
    seatEnded: () => "seat_ended",
    dormant: (cursor) => `dormant, ждёт после ${cursor || "начала журнала"}`,
    leadNotAdmitted: () =>
      "флаг лежит, но машина не допустила оркестратора (orchestra on, набранная в терминале, или ISKRON_ORCHESTRA=1 в среде демона) — агенты не поднимаются и не гасятся",
    leadIncomplete: (errors) =>
      `снимок требований неполон (${errors}) — по нему ничего не поднято и не погашено`,
    leadNoLaunchers: (why) => `описания запускателей в mind не прочитаны (${why}) — подъёма нет`,
    leadDescription: (what, code, nodes) =>
      `описание запускателя ${what} в mind: ${code}${nodes ? ` (${nodes})` : ""} — по нему подъёма нет`,
    leadRead: (at, minutes) =>
      `описания запускателей прочитаны в последний раз ${at}, строки о карточках и висящих зовах — на этот час; свежий зов рассматривается на ближайшем такте, мост вернётся к висящему зову в пределах ${minutes} мин, к карточке без зовов — при следующем чтении`,
    leadOrdersUnread: (why) =>
      `приказы учётки не прочитаны (${why}) — останов поднятых по требованию увидит следующий такт`,
    // Short: a long line reaches the terminal as a paste that is never sent (#9966, #13185).
    brief: (realm, _karta, room, _invite, narrowMode) =>
      narrowMode === "oracle_collab"
        ? `Скиллы oracle,work,collab: ${tool("stand")}, затем ${tool("collab")} в ${room}.`
        : narrowMode === "oracle_case"
          ? `Скиллы oracle,work: ${tool("stand")}, затем join ${room} в ${tool("case")}.`
          : narrowMode === "graph_collab"
            ? `Скилл collab: ${tool("stand")}, затем ${tool("collab")} в ${room}.`
            : `oracle, work, collab. ${tool("collab")}: войди в ${room} (${realm}).`,
    dshBrief: (realm, karta, room, narrowMode) =>
      SENT_RU(
        narrowMode === "oracle_collab"
          ? `start ${realm} #${karta} дело ${room}. Узкий режим: сразу загрузи скиллы oracle, work и collab (дверь ${PRODUCT} не грузи). Если плагин харнеса уже занял место на старте (системный промпт уже называет занятое место), повторно вызывать ${tool("stand")} для посадки не нужно; иначе один раз вызови ${tool("stand")}(realm="${realm}", karta="#${karta}") и никогда не передавай пустые заглушки вроде spawned_for={invite:0,room:""}. Вход в дело ${room} — в два отдельных вызова ${tool("collab")}: (1) первым вызовом войди (join) в дело ${room} и прочитай сводку гроссбуха и свою открытую карточку-поручение с её именованной темой/ключом предмета (не отвечай на карточку в том же вызове и не вызывай оракула); (2) убедившись, что твоё место числится в участниках дела (если первый вызов оборвался до join — повтори join), вторым вызовом ${tool("collab")} прими поручение (take — «беру») по реальному имени темы/ключа предмета из сводки гроссбуха, пересказав взятый объём и способ проверки своими словами (никогда не передавай числовой номер сообщения [N] строкой ключа, не повторяй join, не перечитывай всю историю журнала и не дублируй take строкой partial). ${ORACLE_TOPOLOGY_RU} ${HEADLESS_CONTINUITY_RU}`
          : narrowMode === "oracle_case"
            ? `start ${realm} #${karta} дело ${room}. Узкий режим: сразу загрузи скиллы oracle и work (дверь ${PRODUCT} не грузи). Если плагин харнеса уже занял место на старте (системный промпт уже называет занятое место), повторно вызывать ${tool("stand")} для посадки не нужно; иначе один раз вызови ${tool("stand")}(realm="${realm}", karta="#${karta}"), никогда не передавая пустые заглушки вроде spawned_for={invite:0,room:""}, и войди в дело ${tool("case")}(action="join", realm="${realm}", room="${room}"). ${ORACLE_TOPOLOGY_RU} ${HEADLESS_CONTINUITY_RU}`
            : narrowMode === "graph_collab"
              ? `start ${realm} #${karta} дело ${room}. Сначала займи своё место по «Старту» (${tool("stand")}), загрузи скилл collab и войди в дело ${room} через ${tool("collab")}. ${HEADLESS_CONTINUITY_RU}`
              : `start ${realm} #${karta} дело ${room}. Загрузи oracle, work и collab. Займи своё место по «Старту», затем через ${tool("collab")} войди в дело и прочти поручение.`,
      ),
    bbParentBrief: () =>
      "Связь с родительским тредом в BB нужна только для дерева в интерфейсе: отчёты и вопросы веди через своё дело Искрона, никогда через `bb thread tell`.",
    bbStandBrief: (worktree, spawnedFor) =>
      `При вызове ${tool("stand")} обязательно передай cwd=${JSON.stringify(worktree)} и spawned_for=${spawnedFor}.`,
    dshContinue: (room, n, narrowMode) =>
      SENT_RU(
        narrowMode === "oracle_collab"
          ? `Продолжение зова (узкий режим — скиллы oracle, work, collab): в деле ${room} новая запись [${n}] для тебя — проверь место через ${tool("stand")}, сверь сводку гроссбуха и запиши исход своей доли по точному имени ключа через ${tool("collab")}. ${ORACLE_TOPOLOGY_RU} ${HEADLESS_CONTINUITY_RU}`
          : narrowMode === "oracle_case"
            ? `Продолжение зова (узкий режим — скиллы oracle, work): в деле ${room} новая запись [${n}] для тебя — проверь место через ${tool("stand")}, прочти дело через ${tool("case")} и доведи свою долю до исхода строки. ${ORACLE_TOPOLOGY_RU} ${HEADLESS_CONTINUITY_RU}`
            : narrowMode === "graph_collab"
              ? `Продолжение зова (скилл collab): в деле ${room} новая запись [${n}] для тебя — проверь место через ${tool("stand")}, сверь сводку гроссбуха и доведи свою долю до исхода через ${tool("collab")}. ${HEADLESS_CONTINUITY_RU}`
              : `Продолжение зова: в деле ${room} новая запись [${n}] для тебя — встань на место, прочти дело и доведи свою долю до исхода строки.`,
      ),
    dshContinueSeat: (room, words, narrowMode) =>
      SENT_RU(
        `Продолжение зова: пока ты спал, твоему месту пришло слов: ${words} — они придут тебе с места${narrowMode ? ` (узкий режим: скиллы ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Встань на прежнее место, ответь на них и доведи свою долю в деле ${room} до исхода строки.`,
      ),
    bbContinueCut: (room, narrowMode) =>
      SENT_RU(
        `Продолжение зова: bb выгрузил рантайм треда, пока работали твои субагенты или фоновые команды, — их работа оборвана, итог сам не придёт${narrowMode ? ` (узкий режим: скиллы ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Встань на прежнее место, проверь, что они успели, и доведи свою долю в деле ${room} до исхода строки; долгое жди в рамках хода.`,
      ),
    childContinue: (room, child, n, narrowMode) =>
      SENT_RU(
        `Продолжение зова: в деле ${child}, которое ты открыл под делом ${room}, легла запись №${n}${narrowMode ? ` (узкий режим: скиллы ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Встань на прежнее место, прочти её и новое в том деле, прими исход или ответь и доведи свою долю в деле ${room}.`,
      ),
    plan: (rows) =>
      `сухой такт — ничего не поднято, не приказано и не сдвинуто (Orca не спрошена):${rows ? `\n${rows}` : " зовов нет"}`,
    planLaunch: (argv) => `поднял бы: ${argv}`,
    planRefuse: (code) => `отказал бы: ${code}`,
    planAlready: (state) => `уже в реестре: ${state}`,
    planCheckout: (repository) => `<копия Orca для ${repository}>`,
    planClone: (url, destination) =>
      `если у Orca нет копии — склонировал бы ${url} в ${destination}`,
    planNoClone: (code) => `если у Orca нет копии — ${code}`,
    planBrief: () => "<бриф>",
    describeWritten: (launcher, seq, holon) =>
      `описание запускателя ${launcher} записано в mind${seq ? ` (#${seq})` : ""}` +
      (holon
        ? ` под холоном работы с агентами ${holon}`
        : " в корень: холон работы с агентами (с карточками slice:agents) не найден однозначно — перенесите под него, когда он будет"),
    describeTooLong: (launcher, max) =>
      `имя запускателя ${launcher} длиннее ${max} знаков — такое описание мост не примет; назовите короче, флаг не двинут`,
    describeTaken: (launcher, seq) =>
      `запускатель ${launcher}: взято существующее описание в mind (${seq}), не тронуто — правится там же`,
    describeNoModel: (launcher) =>
      `описания запускателя ${launcher} в mind нет, а без --model его не записать — назовите модели (--model <id>, можно несколько); флаг не двинут`,
    describeFailed: (launcher, why) =>
      `описание запускателя ${launcher} не прочитано или не записано (${why}) — флаг не двинут`,
    describeName: (launcher) => `🚀 Запускатель агентов ${launcher}`,
    describeReason: () => "человек включил автоподъём командой orchestra on --launcher",
    registerReason: () =>
      "мост записал запускатель этой машины со значениями по умолчанию: своего описания у неё не было",
    registered: (launcher, seq, harnesses) =>
      `запускатель ${launcher} записан в личную память${seq ? ` (#${seq})` : ""} со значениями по умолчанию: ${harnesses}`,
    registerFailed: (launcher, why) =>
      `запускатель ${launcher || "этой машины"} в личную память не записан (${why}) — повтор позже`,
    statusBy: (by, off) =>
      `${
        by === "default"
          ? "включён по умолчанию, человек его сам не включал"
          : by === "terminal"
            ? "включён человеком из терминала"
            : "включён командой, согласие даёт переменная ISKRON_ORCHESTRA"
      }; выключить: ${off}`,
    statusLaunchers: (names) => `запускатели этой машины: ${names}`,
    statusLeftOut: (harnesses) =>
      `в запускатель по умолчанию не вошли: ${harnesses} — осторожный режим разрешений им здесь не задать, поднимает их только разрешение работать без подтверждений; Orca сверх него нужна своя карточка запускателя`,
    defaultNotice: (off) =>
      `Скажи человеку: на этой машине по умолчанию включён оркестратор — агенты могут сами поднимать здесь других агентов зовом роли. Выключить: ${off}`,
  },
  en: {
    usage: () =>
      "usage: orchestra <on|off|status|step [--dry-run] [--only case/invite]|demands> [--realm <graph>]… [--auth-dir <dir>] [--lang en|ru]\n--only requires exactly one --realm and positive case and invitation entry numbers.\n" +
      "       orchestra on --launcher <name> [--model <id>]… [--limit N] [--host <machine>] — describes the launcher in mind unless one lies there\n" +
      "       orchestra on --notify <karta|@owner/graph#karta> — the role told once per change of an incomplete tact\n" +
      "       orchestra auto <on|off> — raised agents work without confirmations, or carefully; on is typed by the person at a terminal\n",
    noDaemon: () =>
      "the machine daemon is not running — the orchestrator lives by the daemon and its local entrance; raise a bridge (any harness session raises the daemon) and retry",
    doorSilent: () =>
      "the daemon's entrance did not answer in time — the daemon is alive but busy or older than orchestra; retry later",
    unknownOp: (op) => `orchestra: unknown op ${op}`,
    doorError: (message) => `the daemon's entrance answered with an error: ${message}`,
    notAdmitted: () =>
      "the machine has not admitted the orchestrator: consent is the human's — this same orchestra on typed at a terminal, or ISKRON_ORCHESTRA=1 in the daemon's environment; an agent's shell (no terminal) gives none, and the flag is not moved",
    on: (realms) =>
      `the orchestrator is on${realms ? `, named boundary: ${realms}` : " (the boundary is the graphs of the machine's live agents)"}; the flag lies next to the grant`,
    onShortRealm: (realms) =>
      `the boundary is not taken: ${realms} — the short rN form does not ride the REST doors of the api (live probe: 404 "Realm not found"); name the graph by its full address — the owner's handle/slug from the list of graphs`,
    off: () =>
      "the orchestrator is off; raised agents live out their own path — the switching off itself extinguishes none",
    status: (on, realms, found, tact) =>
      on
        ? `on; named boundary: ${realms || "—"}${found ? `; graphs of the machine's live agents: ${found}` : " (plus the graphs of the machine's live agents)"}${tact ? `; tact: ${tact}` : ""}`
        : `off${tact ? `; tact: ${tact}` : ""}`,
    stepEmpty: () =>
      "the tact is empty: the orchestrator is off or the boundary is empty — no named graphs and no live places on the machine",
    step: (parts) => `the tact passed: ${parts}`,
    tactRealm: (realm, invites, signals, causes) =>
      `${realm}: invites ${invites}, signals ${signals}${causes ? ` (${causes})` : ""}`,
    stepReadError: (realm, why) =>
      `graph ${realm} did not read (${why}) — its cursor did not move, no stop of it went out; the other graphs are led as usual`,
    stepUnresolvedRealm: (realm, why) =>
      `the tact is refused: ${realm} — a live place's graph is named by its short form and the realm list does not resolve it (${why}); the boundary is incomplete, no cursor moved`,
    stepNoApi: () =>
      "the tact is refused: the api address is unknown — the daemon holds no live channel and no hold records; the channel (the connect answer) carries the api address, not the mcp server",
    stepGone: () =>
      "the tact commits nothing: the caller left before its end — the refusal has already been spoken, no cursor moved",
    tactOut: (realm, invites, signals, cursor, at) =>
      `${realm}: invites ${invites}, signals ${signals}, cursor ${cursor || "—"} (${at})`,
    tactFailed: (realm, code, at) => `graph ${realm} not read: ${code} (${at})`,
    notice: (failed) =>
      failed
        ? `the machine's orchestrator: the tact is incomplete — not read: ${failed}; their cursors hold, no stop of them goes out, the other graphs are led (orchestra status)`
        : "the machine's orchestrator: the tact is whole again — every graph of the boundary reads",
    onNotifyInvalid: (value) =>
      `--notify ${value} is not taken: name the role by its karta number or @owner/graph#number; the flag is not moved`,
    noticeUnsent: (target, why) =>
      `the word to role ${target} did not go out (${why}) — tried again next tact`,
    cloneOut: (repository, state, why, at) =>
      `clone ${repository}: ${state}${why ? ` (${why})` : ""} (${at})`,
    lead: (lines) => `leading: ${lines}`,
    leadRow: (realm, room, invite, code) => `${realm} case ${room} invite ${invite}: ${code}`,
    legacyRun: (karta, state, at, tree) =>
      `a launch of an earlier build (role #${karta}, ${state}, ${at}) is not linked to its case — the bridge neither leads it nor clears its tree ${tree}, end that agent yourself`,
    legacyHeld: () => "held: an earlier build may have raised by it — call by a new invite",
    caseRefused: (code) => `${code} (refused in the case)`,
    caseRefusedAlready: (code) => `${code} (refused in the case already)`,
    bbProjectHint: (name, root) =>
      `bb has no project for this checkout, add it yourself: bb project create --name ${shellWord(name)} --root ${shellWord(root)}`,
    bbHostHint: (file) =>
      `the bridge does not know which of bb's machines is this one: no file ${file}, and bb machine list --json does not name exactly one; start the bb app on this machine`,
    seatEnded: () => "seat_ended",
    dormant: (cursor) => `dormant, waiting after ${cursor || "journal start"}`,
    leadNotAdmitted: () =>
      "the flag lies, but the machine has not admitted the orchestrator (orchestra on typed at a terminal, or ISKRON_ORCHESTRA=1 in the daemon's environment) — no agent is raised or extinguished",
    leadIncomplete: (errors) =>
      `the demands snapshot is incomplete (${errors}) — nothing raised or extinguished by it`,
    leadNoLaunchers: (why) =>
      `the launcher descriptions in mind did not read (${why}) — nothing is raised`,
    leadDescription: (what, code, nodes) =>
      `the launcher description ${what} in mind: ${code}${nodes ? ` (${nodes})` : ""} — nothing is raised by it`,
    leadRead: (at, minutes) =>
      `the launcher descriptions were last read ${at}, the rows of cards and hanging calls are of that hour; fresh calls are judged on the next tact, the bridge returns to a hanging call within ${minutes} min, to a card with no call at its next reading`,
    leadOrdersUnread: (why) =>
      `the account's orders did not read (${why}) — a stop on demand of a raised seat is seen by the next tact`,
    // Short: a long line reaches the terminal as a paste that is never sent (#9966, #13185).
    brief: (realm, _karta, room, _invite, narrowMode) =>
      narrowMode === "oracle_collab"
        ? `Skills oracle,work,collab: ${tool("stand")}, then ${tool("collab")} in ${room}.`
        : narrowMode === "oracle_case"
          ? `Skills oracle,work: ${tool("stand")}, then join ${room} via ${tool("case")}.`
          : narrowMode === "graph_collab"
            ? `Skill collab: ${tool("stand")}, then ${tool("collab")} in ${room}.`
            : `oracle, work, collab. ${tool("collab")}: join ${room} (${realm}).`,
    dshBrief: (realm, karta, room, narrowMode) =>
      SENT_EN(
        narrowMode === "oracle_collab"
          ? `start ${realm} #${karta} case ${room}. Narrow mode: immediately load skills oracle, work, and collab (do not load the ${PRODUCT} door). If the harness plugin already took your seat at startup (the system prompt already names the taken seat), do not call ${tool("stand")} again for seating; otherwise call ${tool("stand")}(realm="${realm}", karta="#${karta}") once and never pass empty placeholders like spawned_for={invite:0,room:""}. Enter case ${room} in two separate ${tool("collab")} calls: (1) first call — enter (join) case ${room} and read the ledger summary and your open assignment card with its named subject theme/key (do not answer the card in the same call and do not call the oracle); (2) after confirming your seat is listed in the case members (if the first call timed out before join, join first), in a second ${tool("collab")} call accept (take) the assignment on its actual named subject theme/key from the ledger summary, restating the accepted scope and verification in your own words (never pass a numeric message ID [N] as a key string, do not repeat join, do not re-read full case history, and do not add a duplicate partial line). ${ORACLE_TOPOLOGY_EN} ${HEADLESS_CONTINUITY_EN}`
          : narrowMode === "oracle_case"
            ? `start ${realm} #${karta} case ${room}. Narrow mode: immediately load skills oracle and work (do not load the ${PRODUCT} door). If the harness plugin already took your seat at startup (the system prompt already names the taken seat), do not call ${tool("stand")} again for seating; otherwise call ${tool("stand")}(realm="${realm}", karta="#${karta}") once (never pass empty placeholders like spawned_for={invite:0,room:""}), and join via ${tool("case")}(action="join", realm="${realm}", room="${room}"). ${ORACLE_TOPOLOGY_EN} ${HEADLESS_CONTINUITY_EN}`
            : narrowMode === "graph_collab"
              ? `start ${realm} #${karta} case ${room}. First take your seat by the Start (${tool("stand")}), load skill collab, and enter case ${room} via ${tool("collab")}. ${HEADLESS_CONTINUITY_EN}`
              : `start ${realm} #${karta} case ${room}. Load oracle, work and collab. Take your seat per Start, then join the case and read the assignment via ${tool("collab")}.`,
      ),
    bbParentBrief: () =>
      "The parent thread link in BB is only for the tree in its interface: reports and questions go through your Iskron case, never through `bb thread tell`.",
    bbStandBrief: (worktree, spawnedFor) =>
      `When calling ${tool("stand")}, pass cwd=${JSON.stringify(worktree)} and spawned_for=${spawnedFor}.`,
    dshContinue: (room, n, narrowMode) =>
      SENT_EN(
        narrowMode === "oracle_collab"
          ? `Call continuation (narrow mode — skills oracle, work, collab): case ${room} has a new entry [${n}] for you — ensure your seat via ${tool("stand")}, read the ledger summary, and record your share's outcome on the exact named key via ${tool("collab")}. ${ORACLE_TOPOLOGY_EN} ${HEADLESS_CONTINUITY_EN}`
          : narrowMode === "oracle_case"
            ? `Call continuation (narrow mode — skills oracle, work): case ${room} has a new entry [${n}] for you — ensure your seat via ${tool("stand")}, read the case via ${tool("case")}, and bring your share of the row to its outcome. ${ORACLE_TOPOLOGY_EN} ${HEADLESS_CONTINUITY_EN}`
            : narrowMode === "graph_collab"
              ? `Call continuation (skill collab): case ${room} has a new entry [${n}] for you — ensure your seat via ${tool("stand")}, read the ledger summary, and bring your share to its outcome via ${tool("collab")}. ${HEADLESS_CONTINUITY_EN}`
              : `Call continuation: case ${room} has a new entry [${n}] for you — take your seat, read the case and bring your share of the row to its outcome.`,
      ),
    dshContinueSeat: (room, words, narrowMode) =>
      SENT_EN(
        `Call continuation: while you slept, your seat got ${words} word(s) — they come to you from the seat${narrowMode ? ` (narrow mode: skills ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Take your same seat, answer them and bring your share in case ${room} to its outcome.`,
      ),
    bbContinueCut: (room, narrowMode) =>
      SENT_EN(
        `Call continuation: bb unloaded this thread's runtime while your subagents or background commands ran — their work was cut and no result will come by itself${narrowMode ? ` (narrow mode: skills ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Take your same seat, check what they finished and bring your share in case ${room} to its outcome; wait for long work inside the turn.`,
      ),
    childContinue: (room, child, n, narrowMode) =>
      SENT_EN(
        `Call continuation: entry №${n} landed in case ${child}, which you opened under case ${room}${narrowMode ? ` (narrow mode: skills ${narrowMode === "graph_collab" ? "collab" : narrowMode === "oracle_case" ? "oracle, work" : "oracle, work, collab"})` : ""}. Take your same seat, read it and what is new in that case, accept the outcome or answer, and bring your share in case ${room} on.`,
      ),
    plan: (rows) =>
      `dry run — nothing launched, ordered or moved (Orca not asked):${rows ? `\n${rows}` : " no invites"}`,
    planLaunch: (argv) => `would launch: ${argv}`,
    planRefuse: (code) => `would refuse: ${code}`,
    planAlready: (state) => `already in the registry: ${state}`,
    planCheckout: (repository) => `<orca checkout of ${repository}>`,
    planClone: (url, destination) =>
      `if Orca has no checkout — would clone ${url} into ${destination}`,
    planNoClone: (code) => `if Orca has no checkout — ${code}`,
    planBrief: () => "<brief>",
    describeWritten: (launcher, seq, holon) =>
      `the description of launcher ${launcher} written in mind${seq ? ` (#${seq})` : ""}` +
      (holon
        ? ` under the holon of the work with agents ${holon}`
        : " at the root: no single holon of the work with agents (holding slice:agents cards) was found — move it under one when there is"),
    describeTooLong: (launcher, max) =>
      `launcher name ${launcher} is longer than ${max} characters — the bridge would not take such a description; name it shorter, the flag is not moved`,
    describeTaken: (launcher, seq) =>
      `launcher ${launcher}: the existing description is taken from mind (${seq}), untouched — edit it there`,
    describeNoModel: (launcher) =>
      `no description of launcher ${launcher} in mind, and none is written without --model — name the models (--model <id>, any number); the flag is not moved`,
    describeFailed: (launcher, why) =>
      `the description of launcher ${launcher} did not read or write (${why}) — the flag is not moved`,
    describeName: (launcher) => `🚀 Agent launcher ${launcher}`,
    describeReason: () => "the human switched raising on with orchestra on --launcher",
    registerReason: () =>
      "the bridge wrote this machine's launcher with default values: it had no description of its own",
    registered: (launcher, seq, harnesses) =>
      `launcher ${launcher} written in mind${seq ? ` (#${seq})` : ""} with default values: ${harnesses}`,
    registerFailed: (launcher, why) =>
      `launcher ${launcher || "of this machine"} not written in mind (${why}) — tried again later`,
    statusBy: (by, off) =>
      `${
        by === "default"
          ? "on by default, the person did not switch it on themselves"
          : by === "terminal"
            ? "switched on by the person at a terminal"
            : "switched on by command, admitted by the variable ISKRON_ORCHESTRA"
      }; to switch off: ${off}`,
    statusLaunchers: (names) => `launchers of this machine: ${names}`,
    statusLeftOut: (harnesses) =>
      `not in the default launcher: ${harnesses} — no careful permission mode can be set for them here, only the permission to work without confirmations raises them; Orca also needs a launcher's card of its own`,
    defaultNotice: (off) =>
      `Tell the person: the orchestrator is on by default on this machine — agents can raise other agents here by calling a role. To switch it off: ${off}`,
  },
};
