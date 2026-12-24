// Слова команды в PATH — человеку (граф @nks/nks-dev, узел #14570): справка, короткий статус,
// слова самих шимов. Агентам и конфигам MCP отвечает прежняя справка (words/cli.ts).
import type { Lang } from "../lang.ts";
import { COMMAND } from "../product.ts";

export interface PersonWords {
  usage: (build: string) => string;
  noCommand: (word: string) => string;
  /** Справка одной команды; такой нет — null. Форму аргументов держат слова самой команды. */
  about: (command: string) => string | null;
  title: (version: string, server: string) => string;
  /** sessions null — демон прежней сборки, числа не назвал. */
  daemon: (sessions: number | null) => string;
  noDaemon: () => string;
  skills: (version: string, n: number) => string;
  noSkills: () => string;
  next: (command: string, why: string) => string;
  whyUnfinished: () => string;
  whyBehind: (version: string) => string;
  whyDoctor: () => string;
  whyStatus: () => string;
  /** Слова sh-шима: без одинарных кавычек. */
  shimNoBridge: () => string;
  shimNoNode: (min: number) => string;
  /** Слова .cmd — ASCII на любом языке: кодовая страница консоли неизвестна. */
  cmdNoBridge: () => string;
  cmdNoNode: (min: number) => string;
}

const cmd = {
  cmdNoBridge: () =>
    `The Iskron bridge is not in your home directory. Nothing was changed. Install Iskron again.`,
  cmdNoNode: (min: number) =>
    `Iskron needs Node ${min} or newer and did not find it. Nothing was changed. Install Node from nodejs.org and repeat.`,
};

const about = (o: Record<string, string>): ReadonlyMap<string, string> =>
  new Map(Object.entries(o));
const ABOUT: Readonly<Record<Lang, ReadonlyMap<string, string>>> = {
  ru: about({
    login:
      "Вход: открывает ссылку в браузере, даёт код для другого устройства и ждёт конца. Уже вошли — скажет, кто.",
    status: `${COMMAND} status [--json] — демон машины, сессии агентов и их места. Ничего не меняет.`,
    doctor: `${COMMAND} doctor — какая сборка стоит, есть ли вход, что с харнесами и скиллами. Ничего не меняет.`,
    update: `${COMMAND} update — кладёт свежий выпуск: мост, плагин OpenCode и скиллы, если они стоят, сверяя каждый файл с выпуском.`,
    skills:
      "Скиллы в ~/.agents/skills: install ставит последний выпуск, status говорит, что стоит, remove снимает своё.",
    stop: "Останавливает агента на его месте; имена мест печатает status.",
    orchestra:
      "Подъём агентов по зову из дел: on включает, off выключает, status показывает; auto on — агенты работают без подтверждений, auto off — снова осторожно.",
    prepare: "Привязывает папку к графу: записывает граф, контур и роль агента.",
    use: `${COMMAND} use <en|ru|url> — какой сервер слушает мост: en — mcp.iskron.ai, ru — mcp.iskron.ru.`,
    install:
      "Кладёт мост, команду, плагин OpenCode, роли и скиллы этого выпуска. Повтор безопасен: что стоит, не переписывается.",
    uninstall:
      "Снимает положенное; изменённое вами оставляет и называет, и с --purge тоже. --purge убирает ещё вход и состояние.",
    version: `${COMMAND} version — версия моста и работающего демона.`,
  }),
  en: about({
    login:
      "Signs you in: opens a link in the browser, gives a code for another device and waits for the end. Already in — says who.",
    status: `${COMMAND} status [--json] — the machine daemon, the agents' sessions and their seats. Changes nothing.`,
    doctor: `${COMMAND} doctor — which build is installed, whether you are signed in, how the harnesses and the skills are. Changes nothing.`,
    update: `${COMMAND} update — puts the latest release in place: the bridge, the OpenCode plugin and the skills if they are installed, every file checked against the release.`,
    skills:
      "The skills in ~/.agents/skills: install puts the latest release, status tells what stands, remove takes ours away.",
    stop: "Stops an agent at its seat; status prints the names of the seats.",
    orchestra:
      "Raising agents on a call from a case: on turns it on, off turns it off, status shows it; auto on — agents work without confirmations, auto off — carefully again.",
    prepare: "Attaches a folder to a graph: writes down the graph, the holon and the agent's role.",
    use: `${COMMAND} use <en|ru|url> — which server the bridge talks to: en — mcp.iskron.ai, ru — mcp.iskron.ru.`,
    install:
      "Puts the bridge, the command, the OpenCode plugin, the roles and the skills of this release in place. Safe to repeat: what stands is not written again.",
    uninstall:
      "Removes what was installed; what you changed is left and named, with --purge as well. --purge also removes the sign-in and the state.",
    version: `${COMMAND} version — the version of the bridge and of the running daemon.`,
  }),
};

export const PERSON: Readonly<Record<Lang, PersonWords>> = {
  ru: {
    ...cmd,
    usage: (build) => `Искрон ${build}

  ${COMMAND}                 коротко: что работает и что делать дальше
  ${COMMAND} login           войти: ссылка в браузере или код для другого устройства
  ${COMMAND} status          демон, сессии агентов и их места
  ${COMMAND} doctor          проверка: что стоит, что сломано и чем чинить
  ${COMMAND} update          свежий выпуск: мост, плагин OpenCode, скиллы
  ${COMMAND} skills          скиллы: поставить, посмотреть, снять
  ${COMMAND} stop <место>    остановить агента на его месте
  ${COMMAND} orchestra       подъём агентов без вас: включить, выключить, посмотреть
  ${COMMAND} prepare         привязать эту папку к графу
  ${COMMAND} use <en|ru>     выбрать сервер
  ${COMMAND} install         поставить или починить установку
  ${COMMAND} uninstall       снять всё, что ставил Искрон
  ${COMMAND} version         версия моста и демона

Подробнее о команде: ${COMMAND} <команда> --help
`,
    noCommand: (word) => `Нет такой команды: ${word}`,
    about: (command) => ABOUT.ru.get(command) ?? null,
    title: (version, server) => `Искрон ${version} · ${server}`,
    daemon: (n) => `демон работает${n === null ? "" : `, сессий агентов: ${n}`}`,
    noDaemon: () => "демон не запущен — его поднимет первая сессия агента",
    skills: (version, n) => `скиллы: ${n}, выпуск ${version || "?"}`,
    noSkills: () => "скиллы мост здесь не ставил",
    next: (command, why) => `Дальше: ${command} — ${why}`,
    whyUnfinished: () => "прошлая установка не закончена",
    whyBehind: (version) => `вышел выпуск ${version}`,
    whyDoctor: () => "проверить, всё ли на месте",
    whyStatus: () => "кто работает и на каких местах",
    shimNoBridge: () =>
      "Моста Искрона нет в домашнем каталоге. Ничего не изменено. Установите Искрон заново.",
    shimNoNode: (min) =>
      `Искрону нужен Node ${min} или новее, а его не нашлось. Ничего не изменено. Поставьте Node (nodejs.org) и повторите ту же команду.`,
  },
  en: {
    ...cmd,
    usage: (build) => `Iskron ${build}

  ${COMMAND}                 in short: what works and what to do next
  ${COMMAND} login           sign in: a link in the browser or a code for another device
  ${COMMAND} status          the daemon, the agents' sessions and their seats
  ${COMMAND} doctor          a check: what is installed, what is broken and how to fix it
  ${COMMAND} update          the latest release: the bridge, the OpenCode plugin, the skills
  ${COMMAND} skills          the skills: install, look, remove
  ${COMMAND} stop <seat>     stop an agent at its seat
  ${COMMAND} orchestra       raising agents without you: turn on, turn off, look
  ${COMMAND} prepare         attach this folder to a graph
  ${COMMAND} use <en|ru>     choose the server
  ${COMMAND} install         install, or repair the installation
  ${COMMAND} uninstall       remove everything Iskron installed
  ${COMMAND} version         the version of the bridge and the daemon

More about a command: ${COMMAND} <command> --help
`,
    noCommand: (word) => `No such command: ${word}`,
    about: (command) => ABOUT.en.get(command) ?? null,
    title: (version, server) => `Iskron ${version} · ${server}`,
    daemon: (n) => `the daemon is running${n === null ? "" : `, agent sessions: ${n}`}`,
    noDaemon: () => "the daemon is not running — the first agent session raises it",
    skills: (version, n) => `skills: ${n}, release ${version || "?"}`,
    noSkills: () => "the bridge has installed no skills here",
    next: (command, why) => `Next: ${command} — ${why}`,
    whyUnfinished: () => "the last installation is not finished",
    whyBehind: (version) => `the release ${version} is out`,
    whyDoctor: () => "check that everything is in place",
    whyStatus: () => "who is working and at which seats",
    shimNoBridge: () =>
      "The Iskron bridge is not in the home directory. Nothing was changed. Install Iskron again.",
    shimNoNode: (min) =>
      `Iskron needs Node ${min} or newer and did not find it. Nothing was changed. Install Node (nodejs.org) and repeat the same command.`,
  },
};
