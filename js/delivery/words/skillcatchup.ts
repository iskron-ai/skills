// Первое слово об отставшем установленном наборе (#10122, #14570, @nks/nks-dev).
import type { Lang } from "../lang.ts";

type Reason = "plugin" | "ownership" | "manual";
interface Updated {
  root: string;
  installed: string;
  target: string;
  sha: string;
  stamp: string;
  removed: string[];
  /** Изменены человеком — оставлены. */
  edited: string[];
  /** Сменился хоть один текст, который читает агент. */
  reread: boolean;
}
interface SkillCatchupWords {
  notice: (
    root: string,
    source: string,
    installed: string,
    target: string,
    reason: Reason,
    command: string,
  ) => string;
  failed: (
    root: string,
    installed: string,
    target: string,
    error: string,
    command: string,
  ) => string;
  /** Нужные имена заняты скиллами другого набора; ничего не записано. */
  foreign: (root: string, installed: string, target: string, names: string[]) => string;
  updated: (u: Updated) => string;
}

export const SKILL_CATCHUP: Readonly<Record<Lang, SkillCatchupWords>> = {
  en: {
    failed: (root, installed, target, error, command) =>
      `SKILLS BEHIND: ${JSON.stringify(root)} v${installed} < bridge v${target}; ${JSON.stringify(error)}; not updated. Every skill on the disk is whole; the bridge tries again at the next stand. Next command: ${command}.`,
    foreign: (root, installed, target, names) =>
      `SKILLS BEHIND: ${JSON.stringify(root)} v${installed} < bridge v${target}; not updated, nothing was written: directories this delivery did not lay hold the names ${JSON.stringify(names)}. Tell the person: whether to rename or remove them is theirs to decide; the bridge tries again at the next stand.`,
    updated: (u) =>
      `SKILLS UPDATED: ${JSON.stringify(u.root)} v${u.installed} → v${u.target}, source SHA ${u.sha}, stamp ${u.stamp}; ` +
      `${u.reread ? "reread the entry and role skills now: disk installation is not loaded context." : "their texts did not change, no rereading is needed."}` +
      `${u.removed.length ? ` Retired names removed: ${JSON.stringify(u.removed)}.` : ""}` +
      `${u.edited.length ? ` Changed on this machine and left as they are: ${JSON.stringify(u.edited)}.` : ""}`,
    notice: (root, source, installed, target, reason, command) =>
      `SKILLS BEHIND: ${JSON.stringify(root)} (${JSON.stringify(source)}) v${installed} < bridge v${target}; ` +
      `${
        {
          plugin: "the harness owns plugin delivery",
          ownership: "source ownership is not proven",
          manual: "this bridge does not update this set by itself",
        }[reason]
      }; ` +
      `not updated. Next command: ${command}. After updating, reread the entry and role skills; disk installation is not loaded context.`,
  },
  ru: {
    failed: (root, installed, target, error, command) =>
      `СКИЛЛЫ ОТСТАЛИ: ${JSON.stringify(root)} v${installed} < мост v${target}; ${JSON.stringify(error)}; не обновлено. Каждый скилл на диске цел; мост попробует снова при следующем занятии места. Следующая команда: ${command}.`,
    foreign: (root, installed, target, names) =>
      `СКИЛЛЫ ОТСТАЛИ: ${JSON.stringify(root)} v${installed} < мост v${target}; не обновлено, ничего не записано: имена ${JSON.stringify(names)} заняты каталогами, которых эта поставка не клала. Скажи человеку: переименовать или убрать их решает он; мост попробует снова при следующем занятии места.`,
    updated: (u) =>
      `СКИЛЛЫ ОБНОВЛЕНЫ: ${JSON.stringify(u.root)} v${u.installed} → v${u.target}, SHA источника ${u.sha}, штамп ${u.stamp}; ` +
      `${u.reread ? "перечитай дверь и скилл роли сейчас: установка на диске не означает загрузку в контекст." : "тексты прежние, перечитывать не нужно."}` +
      `${u.removed.length ? ` Снятые из набора убраны: ${JSON.stringify(u.removed)}.` : ""}` +
      `${u.edited.length ? ` Изменены на этой машине и оставлены как есть: ${JSON.stringify(u.edited)}.` : ""}`,
    notice: (root, source, installed, target, reason, command) =>
      `СКИЛЛЫ ОТСТАЛИ: ${JSON.stringify(root)} (${JSON.stringify(source)}) v${installed} < мост v${target}; ` +
      `${
        {
          plugin: "плагин доставляет сам харнес",
          ownership: "владение источником не доказано",
          manual: "этот мост сам этот набор не обновляет",
        }[reason]
      }; ` +
      `не обновлено. Следующая команда: ${command}. После обновления перечитай дверь и скилл роли; установка на диске не означает загрузку в контекст.`,
  },
};
