// Слова установки и снятия (граф @nks/nks-dev, узел #14570). Каждый отказ отвечает на три вопроса:
// что не вышло, что при этом цело, что сделать. Коды — договор с дверями (js/cli/README.md):
// слово можно менять, код — нет.
import type { Lang } from "../lang.ts";
import { COMMAND } from "../product.ts";

/** Шаг установки и его исход; `path` — где, `why` — причина или перечень. */
export type StepCode =
  | `bridge.${"laid" | "same"}`
  | `command.${"laid" | "same" | "foreign" | "failed"}`
  | `path.${"written" | "same" | "present" | "skipped" | "unknown" | "torn" | "edited" | "failed"}`
  | `opencode.${"laid" | "same" | "absent" | "package" | "link" | "edited" | "failed"}`
  | `setup.${"laid" | "same" | "link" | "edited" | "failed"}`
  | `roles.${"laid" | "same" | "edited" | "failed"}`
  | `skills.${"laid" | "same" | "edited" | "foreign" | "failed"}`
  | `orchestra.${"off" | "same" | "failed"}`
  | `auto.${"on" | "refused" | "failed"}`;

/** Отказ до первой записи или сбой укладки моста. */
export type RefusalCode =
  | "usage"
  | "node"
  | "dev_build"
  | "not_published"
  | "other_bytes"
  | "manifest"
  | "network"
  | "home_link"
  | "home_foreign"
  | "record"
  | "busy"
  | "write";

export interface Said {
  path: string;
  why: string;
}
export interface InstallWords {
  usage: () => string;
  uninstallUsage: () => string;
  title: (version: string) => string;
  /** --plan: places — пути построчно. */
  planned: (version: string, places: string) => string;
  step: (code: StepCode, said: Said) => string;
  refused: (code: RefusalCode, said: Said) => string;
  installed: (version: string) => string;
  /** Новое окно нужно: этот терминал команды ещё не видит; command — путь к ней. */
  newTerminal: (command: string) => string;
  partial: () => string;
  /** Снятие: что снято, что не наше или изменено человеком и оставлено, что не вышло. */
  removed: (path: string) => string;
  edited: (path: string) => string;
  notRemoved: (path: string, why: string) => string;
  daemonStopped: (pid: number) => string;
  /** left — что-то оставлено человеку и названо выше. */
  uninstalled: (purged: boolean, home: string, left: boolean) => string;
  /** again — команда повтора; null — моста уже нет. */
  uninstallPartial: (again: string | null) => string;
  /** Записи, которых поставка не клала и не снимает. */
  notOurs: () => string;
}

const again = { ru: "Повторите ту же команду.", en: "Repeat the same command." };
const whole = {
  ru: "На машине ничего не изменилось.",
  en: "Nothing on the machine has changed.",
};
const rest = { ru: "Остальное установлено.", en: "The rest is installed." };

const STEP: Readonly<Record<Lang, Readonly<Record<StepCode, (s: Said) => string>>>> = {
  ru: {
    "bridge.laid": (s) => `✓ мост: ${s.path}`,
    "bridge.same": (s) => `= мост уже стоит: ${s.path}`,
    "command.laid": (s) => `✓ команда ${COMMAND}: ${s.path}`,
    "command.same": (s) => `= команда ${COMMAND} уже стоит: ${s.path}`,
    "command.foreign": (s) =>
      `! команда ${COMMAND} не поставлена: по пути ${s.path} лежит файл, которого Искрон не клал или который вы изменили, — он не тронут. ${rest.ru} Уберите или переименуйте его и повторите ту же команду.`,
    "command.failed": (s) =>
      `! команда ${COMMAND} не поставлена: ${s.path} — ${s.why}. ${rest.ru} Проверьте права на каталог и повторите ту же команду.`,
    "path.written": (s) => `✓ PATH: каталог команды добавлен — ${s.path}`,
    "path.same": (s) => `= PATH: каталог команды уже добавлен — ${s.path}`,
    "path.present": (s) => `= PATH: ${s.path} уже виден`,
    "path.skipped": (s) => `– PATH не изменён, как просили. Строка для своей оболочки: ${s.why}`,
    "path.unknown": (s) =>
      `! PATH не изменён: оболочка не узнана (${s.path || "SHELL пуст"}). ${rest.ru} Добавьте в её файл сами: ${s.why}`,
    "path.torn": (s) =>
      `! PATH не изменён: в ${s.path} есть начало блока Искрона без конца — файл не тронут. ${rest.ru} Уберите остаток блока и повторите ту же команду.`,
    "path.edited": (s) =>
      `! PATH не изменён: блок Искрона в ${s.path} изменён вами и не тронут. ${rest.ru} Проверьте, что новое окно видит команду; строка для PATH: ${s.why}`,
    "opencode.edited": (s) => `– плагин OpenCode изменён вами и оставлен как есть: ${s.path}`,
    "setup.edited": (s) => `– инструкция для агента изменена вами и оставлена как есть: ${s.path}`,
    "roles.edited": (s) => `– роль изменена вами и оставлена как есть: ${s.path}`,
    "path.failed": (s) =>
      `! PATH не изменён: ${s.path} — ${s.why}. ${rest.ru} Добавьте каталог команды в PATH сами или исправьте причину и повторите ту же команду.`,
    "opencode.laid": (s) => `✓ плагин OpenCode: ${s.path}`,
    "opencode.same": (s) => `= плагин OpenCode уже стоит: ${s.path}`,
    "opencode.absent": () => "– OpenCode на машине не найден: плагин не нужен",
    "opencode.package": (s) =>
      `– плагин OpenCode подключён пакетом (${s.path}): второй рядом не кладётся`,
    "opencode.link": (s) =>
      `– плагин OpenCode ${s.path} — ссылка на другую копию, поставленная вами: не тронут`,
    "opencode.failed": (s) =>
      `! плагин OpenCode не поставлен: ${s.why}. ${rest.ru} ${again.ru} (${s.path})`,
    "setup.laid": (s) => `✓ инструкция для агента: ${s.path}`,
    "setup.same": (s) => `= инструкция для агента уже стоит: ${s.path}`,
    "setup.link": (s) => `– ${s.path} — ссылка, поставленная вами: не тронута`,
    "setup.failed": (s) =>
      `! инструкция для агента не положена: ${s.why}. ${rest.ru} ${again.ru} (${s.path})`,
    "roles.laid": (s) => `✓ роли субагентов: ${s.path}`,
    "roles.same": (s) => `= роли субагентов уже стоят: ${s.path}`,
    "roles.failed": (s) =>
      `! роли субагентов не положены: ${s.why}. ${rest.ru} ${again.ru} (${s.path})`,
    "skills.laid": (s) => `✓ скиллы: ${s.path}`,
    "skills.same": (s) => `= скиллы уже стоят: ${s.path}`,
    "skills.edited": (s) =>
      `– скиллы, изменённые на этой машине, оставлены как есть: ${s.why} (${s.path})`,
    "skills.foreign": (s) =>
      `! скиллы не поставлены: имена заняты каталогами, которых Искрон не клал, — ${s.why}; они не тронуты. ${rest.ru} Уберите или переименуйте их в ${s.path} и повторите ту же команду.`,
    "skills.failed": (s) =>
      `! скиллы не поставлены: ${s.why}. Каждый скилл на диске цел. ${rest.ru} ${again.ru} (${s.path})`,
    "orchestra.off": () => "✓ оркестратор выключен, как просили",
    "orchestra.same": () => "= оркестратор уже выключен",
    "orchestra.failed": (s) =>
      `! отказ от оркестратора не записан: ${s.path} — ${s.why}. ${rest.ru} Выключите сами: ${COMMAND} orchestra off`,
    "auto.on": () => "✓ поднятые агенты работают без подтверждений, как просили",
    "auto.refused": (s) =>
      `– работа поднятых агентов без подтверждений не разрешена: это слово человека, а команда запущена не из терминала. ${rest.ru} Человек набирает сам: ${s.why}`,
    "auto.failed": (s) =>
      `! разрешение поднятым агентам не записано: ${s.path} — ${s.why}. ${rest.ru} Наберите сами: ${COMMAND} orchestra auto on`,
  },
  en: {
    "bridge.laid": (s) => `✓ bridge: ${s.path}`,
    "bridge.same": (s) => `= the bridge already stands: ${s.path}`,
    "command.laid": (s) => `✓ the ${COMMAND} command: ${s.path}`,
    "command.same": (s) => `= the ${COMMAND} command already stands: ${s.path}`,
    "command.foreign": (s) =>
      `! the ${COMMAND} command is not installed: ${s.path} is a file Iskron did not put there or you changed, it is left alone. ${rest.en} Remove or rename it and repeat the same command.`,
    "command.failed": (s) =>
      `! the ${COMMAND} command is not installed: ${s.path} — ${s.why}. ${rest.en} Check the rights to the directory and repeat the same command.`,
    "path.written": (s) => `✓ PATH: the command's directory is added — ${s.path}`,
    "path.same": (s) => `= PATH: the command's directory was added before — ${s.path}`,
    "path.present": (s) => `= PATH: ${s.path} is already seen`,
    "path.skipped": (s) => `– PATH is not changed, as asked. The line for your shell: ${s.why}`,
    "path.unknown": (s) =>
      `! PATH is not changed: the shell is not known (${s.path || "SHELL is empty"}). ${rest.en} Add this to its file yourself: ${s.why}`,
    "path.torn": (s) =>
      `! PATH is not changed: ${s.path} holds the beginning of Iskron's block without its end, the file is left alone. ${rest.en} Remove what is left of the block and repeat the same command.`,
    "path.edited": (s) =>
      `! PATH is not changed: you changed Iskron's block in ${s.path}, it is left alone. ${rest.en} Check that a new window sees the command; the line for PATH: ${s.why}`,
    "opencode.edited": (s) => `– you changed the OpenCode plugin, it is left as it is: ${s.path}`,
    "setup.edited": (s) =>
      `– you changed the instructions for the agent, they are left as they are: ${s.path}`,
    "roles.edited": (s) => `– you changed the role, it is left as it is: ${s.path}`,
    "path.failed": (s) =>
      `! PATH is not changed: ${s.path} — ${s.why}. ${rest.en} Add the command's directory to PATH yourself, or fix the cause and repeat the same command.`,
    "opencode.laid": (s) => `✓ OpenCode plugin: ${s.path}`,
    "opencode.same": (s) => `= the OpenCode plugin already stands: ${s.path}`,
    "opencode.absent": () => "– no OpenCode on this machine: its plugin is not needed",
    "opencode.package": (s) =>
      `– the OpenCode plugin is connected as a package (${s.path}): no second one is put beside it`,
    "opencode.link": (s) =>
      `– the OpenCode plugin ${s.path} is a link you made to another copy: left alone`,
    "opencode.failed": (s) =>
      `! the OpenCode plugin is not installed: ${s.why}. ${rest.en} ${again.en} (${s.path})`,
    "setup.laid": (s) => `✓ instructions for the agent: ${s.path}`,
    "setup.same": (s) => `= the instructions for the agent already stand: ${s.path}`,
    "setup.link": (s) => `– ${s.path} is a link you made: left alone`,
    "setup.failed": (s) =>
      `! the instructions for the agent are not installed: ${s.why}. ${rest.en} ${again.en} (${s.path})`,
    "roles.laid": (s) => `✓ subagent roles: ${s.path}`,
    "roles.same": (s) => `= the subagent roles already stand: ${s.path}`,
    "roles.failed": (s) =>
      `! the subagent roles are not installed: ${s.why}. ${rest.en} ${again.en} (${s.path})`,
    "skills.laid": (s) => `✓ skills: ${s.path}`,
    "skills.same": (s) => `= the skills already stand: ${s.path}`,
    "skills.edited": (s) =>
      `– skills changed on this machine are left as they are: ${s.why} (${s.path})`,
    "skills.foreign": (s) =>
      `! the skills are not installed: directories Iskron did not put there hold the names ${s.why}; they are left alone. ${rest.en} Remove or rename them in ${s.path} and repeat the same command.`,
    "skills.failed": (s) =>
      `! the skills are not installed: ${s.why}. Every skill on the disk is whole. ${rest.en} ${again.en} (${s.path})`,
    "orchestra.off": () => "✓ the orchestrator is off, as asked",
    "orchestra.same": () => "= the orchestrator is already off",
    "orchestra.failed": (s) =>
      `! the refusal of the orchestrator is not written: ${s.path} — ${s.why}. ${rest.en} Turn it off yourself: ${COMMAND} orchestra off`,
    "auto.on": () => "✓ raised agents work without confirmations, as asked",
    "auto.refused": (s) =>
      `– raised agents are not permitted to work without confirmations: that is the person's word, and this was not run at a terminal. ${rest.en} The person types it themselves: ${s.why}`,
    "auto.failed": (s) =>
      `! the permission of raised agents is not written: ${s.path} — ${s.why}. ${rest.en} Type it yourself: ${COMMAND} orchestra auto on`,
  },
};

const REFUSED: Readonly<Record<Lang, Readonly<Record<RefusalCode, (s: Said) => string>>>> = {
  ru: {
    usage: (s) => `Не понял «${s.why}». ${whole.ru}`,
    node: (s) =>
      `Искрону нужен Node 22 или новее, а запущен ${s.why}. ${whole.ru} Поставьте свежий Node (nodejs.org) и повторите ту же команду.`,
    dev_build: (s) =>
      `Этот файл — сборка из рабочей копии, а в дом ставится только опубликованный выпуск. ${whole.ru} Возьмите файл моста из выпуска на GitHub: ${s.path}`,
    not_published: (s) =>
      `Выпуска ${s.why} нет среди опубликованных: этот файл — кандидат, в дом он не ставится. ${whole.ru} Возьмите файл моста из выпуска на GitHub: ${s.path}`,
    other_bytes: (s) =>
      `Файл не прошёл сверку: его содержимое не то, что опубликовано в выпуске ${s.why}. ${whole.ru} Скачайте его заново: ${s.path}. Если повторится, напишите нам.`,
    manifest: (s) =>
      `Список файлов выпуска не читается (${s.why}), сверить мост не с чем. ${whole.ru} Повторите позже; если повторится, напишите нам.`,
    network: (s) =>
      `Не удалось сверить файл с выпуском: GitHub не ответил (${s.why}). ${whole.ru} Проверьте сеть или прокси и повторите ту же команду.`,
    home_link: (s) =>
      `${s.path} — ссылка или каталог, который поставили вы: Искрон его не трогает и рядом не ставится. ${whole.ru} Уберите её и повторите ту же команду.`,
    home_foreign: (s) =>
      `По пути ${s.path} лежит файл, в котором Искрон не узнаёт свой мост. ${whole.ru} Уберите его и повторите ту же команду.`,
    record: (s) =>
      `Учёт установленного не читается: ${s.path}. ${whole.ru} Без него не отличить своё от вашего; уберите этот файл и повторите ту же команду.`,
    busy: (s) =>
      `Дом Искрона сейчас меняет другой процесс (${s.why}). Эта команда ничего не записала. Подождите минуту и повторите её.`,
    write: (s) =>
      `Мост не записан: ${s.path} — ${s.why}. Прежний мост, если он был, цел. Проверьте место на диске и права на каталог и повторите ту же команду.`,
  },
  en: {
    usage: (s) => `"${s.why}" is not understood. ${whole.en}`,
    node: (s) =>
      `Iskron needs Node 22 or newer, this is ${s.why}. ${whole.en} Install a fresh Node (nodejs.org) and repeat the same command.`,
    dev_build: (s) =>
      `This file is a build of a working copy, and only a published release goes home. ${whole.en} Take the bridge file from a release on GitHub: ${s.path}`,
    not_published: (s) =>
      `${s.why} is not among the published releases: this file is a candidate and does not go home. ${whole.en} Take the bridge file from a release on GitHub: ${s.path}`,
    other_bytes: (s) =>
      `The file did not pass the check: its content is not what the release ${s.why} published. ${whole.en} Download it again: ${s.path}. If it repeats, write to us.`,
    manifest: (s) =>
      `The release's list of files is unreadable (${s.why}), there is nothing to check the bridge against. ${whole.en} Try later; if it repeats, write to us.`,
    network: (s) =>
      `The file could not be checked against its release: GitHub did not answer (${s.why}). ${whole.en} Check the network or the proxy and repeat the same command.`,
    home_link: (s) =>
      `${s.path} is a link or a directory you made: Iskron does not touch it and does not install beside it. ${whole.en} Remove it and repeat the same command.`,
    home_foreign: (s) =>
      `${s.path} is a file in which Iskron does not recognise its bridge. ${whole.en} Remove it and repeat the same command.`,
    record: (s) =>
      `The record of what is installed is unreadable: ${s.path}. ${whole.en} Without it ours cannot be told from yours; remove this file and repeat the same command.`,
    busy: (s) =>
      `Another process is changing Iskron's home now (${s.why}). This command wrote nothing. Wait a minute and repeat it.`,
    write: (s) =>
      `The bridge is not written: ${s.path} — ${s.why}. The previous bridge, if there was one, is whole. Check the disk space and the rights to the directory and repeat the same command.`,
  },
};

export const INSTALL: Readonly<Record<Lang, InstallWords>> = {
  ru: {
    usage: () =>
      "использование: install [--plan] [--json] [--door <хост>@<версия>] [--no-modify-path] [--no-orchestra | --auto] [--lang en|ru]",
    uninstallUsage: () => "использование: uninstall [--purge] [--json] [--lang en|ru]",
    title: (version) => `Искрон ${version} — установка`,
    planned: (version, places) =>
      `Искрон ${version} ляжет сюда:\n${places}\nНичего не записано. Чужие файлы по этим путям не заменяются. Поставить — та же команда без --plan; снять потом — ${COMMAND} uninstall.`,
    step: (code, said) => STEP.ru[code]?.(said) ?? code,
    refused: (code, said) => REFUSED.ru[code]?.(said) ?? code,
    installed: (version) =>
      `Готово: Искрон ${version} установлен. Перезапустите открытые сессии агентов.`,
    newTerminal: (command) =>
      `Это окно ещё не видит команду: откройте новое окно терминала. Прямо сейчас — ${command}`,
    partial: () =>
      "Установлено не всё: строки с «!» выше говорят, что именно и что сделать. Остальное работает.",
    removed: (path) => `✓ снято: ${path}`,
    edited: (path) => `– оставлено, содержимое не то, что клал Искрон: ${path}`,
    notRemoved: (path, why) => `! не снято: ${path} — ${why}`,
    daemonStopped: (pid) => `✓ демон остановлен (pid ${pid})`,
    uninstalled: (purged, home, left) =>
      (purged
        ? "Готово: снято всё, что ставил Искрон, вместе со входом и состоянием."
        : `Готово: снято всё, что ставил Искрон. Вход и состояние остались в ${home}; убрать и их — uninstall --purge.`) +
      (left ? " Не наше осталось на месте и названо выше: уберите сами, если не нужно." : ""),
    uninstallPartial: (again) =>
      "Снято не всё: строки с «!» выше говорят, что осталось. " +
      (again
        ? `Исправьте причину и повторите: ${again}`
        : "Моста на машине уже нет: названное уберите сами."),
    notOurs: () =>
      "Плагины харнесов (Claude Code, Codex, pi, BB) и записи MCP, внесённые вами, снимаются в самих харнесах: плагин с мостом внутри при следующем запуске вернёт мост в дом.",
  },
  en: {
    usage: () =>
      "usage: install [--plan] [--json] [--door <host>@<version>] [--no-modify-path] [--no-orchestra | --auto] [--lang en|ru]",
    uninstallUsage: () => "usage: uninstall [--purge] [--json] [--lang en|ru]",
    title: (version) => `Iskron ${version} — installation`,
    planned: (version, places) =>
      `Iskron ${version} would go here:\n${places}\nNothing is written. Files of others at these paths are not replaced. To install, repeat the command without --plan; to remove later — ${COMMAND} uninstall.`,
    step: (code, said) => STEP.en[code]?.(said) ?? code,
    refused: (code, said) => REFUSED.en[code]?.(said) ?? code,
    installed: (version) =>
      `Done: Iskron ${version} is installed. Restart the open agent sessions.`,
    newTerminal: (command) =>
      `This window does not see the command yet: open a new terminal window. Right now — ${command}`,
    partial: () =>
      'Not everything is installed: the lines with "!" above say what and what to do. The rest works.',
    removed: (path) => `✓ removed: ${path}`,
    edited: (path) => `– left, its content is not what Iskron put there: ${path}`,
    notRemoved: (path, why) => `! not removed: ${path} — ${why}`,
    daemonStopped: (pid) => `✓ the daemon is stopped (pid ${pid})`,
    uninstalled: (purged, home, left) =>
      (purged
        ? "Done: everything Iskron installed is removed, with the sign-in and the state."
        : `Done: everything Iskron installed is removed. The sign-in and the state stay in ${home}; to remove them too — uninstall --purge.`) +
      (left
        ? " And what is not ours stays, named above: remove it yourself if you do not need it."
        : ""),
    uninstallPartial: (again) =>
      'Not everything is removed: the lines with "!" above say what is left. ' +
      (again
        ? `Fix the cause and repeat: ${again}`
        : "The bridge is gone already: remove what is named yourself."),
    notOurs: () =>
      "Harness plugins (Claude Code, Codex, pi, BB) and the MCP entries you made are removed in the harnesses themselves: a plugin that carries the bridge puts it home again at its next start.",
  },
};
