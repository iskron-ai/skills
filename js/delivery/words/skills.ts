// Слова подкоманды skills и шага скиллов в update (граф @nks/nks-dev, узел #14570).
import type { Lang } from "../lang.ts";

export interface SkillsWords {
  usage: () => string;
  laid: (root: string, version: string, written: string[]) => string;
  current: (root: string, version: string) => string;
  /** Стоит набор новее выпуска, который просили положить. */
  newer: (root: string, installed: string, version: string) => string;
  removed: (names: string[]) => string;
  nothingOurs: (root: string) => string;
  adopted: (n: number) => string;
  edited: (names: string[]) => string;
  foreign: (names: string[]) => string;
  failed: (error: string) => string;
  /** update: плоского набора поставки нет — ставить не просили. */
  notInstalled: (command: string) => string;
  newSession: () => string;
  status: (root: string, version: string, commit: string, n: number) => string;
  unfinished: () => string;
  missing: (names: string[]) => string;
  links: (paths: string[]) => string;
  /** Набор прежнего установщика, ещё не взятый в учёт. */
  legacy: (n: number, command: string) => string;
}

export const SKILLS: Readonly<Record<Lang, SkillsWords>> = {
  ru: {
    usage: () => "skills <install|status|remove> [--json] [--lang en|ru]",
    laid: (root, version, written) =>
      `скиллы: положен выпуск v${version} в ${root} — ${written.join(", ")}`,
    current: (root, version) => `скиллы: ${root} — выпуск v${version} уже стоит, менять нечего`,
    newer: (root, installed, version) =>
      `скиллы: ${root} — стоит v${installed}, новее выпуска v${version}; не тронуто`,
    removed: (names) => `скиллы: сняты — ${names.join(", ")}`,
    nothingOurs: (root) => `скиллы: в ${root} нет скиллов, положенных этой поставкой`,
    adopted: (n) => `скиллы: взято в свой учёт от прежнего установщика — ${n}`,
    edited: (names) =>
      `скиллы: изменены на этой машине, оставлены как есть — ${names.join(", ")}. Вернуть выпускной текст: убери каталог скилла и повтори команду`,
    foreign: (names) =>
      `скиллы: не поставлены, ничего не записано — имена заняты каталогами, которых эта поставка не клала: ${names.join(", ")}. Переименуй или убери их и повтори`,
    failed: (error) =>
      `скиллы: не вышло — ${error}. Каждый скилл на диске цел; повтори ту же команду`,
    notInstalled: (command) =>
      `скиллы: плоского набора поставки на машине нет; нужен (OpenCode, Antigravity, dsh, Cursor) — ${command}`,
    newSession: () => "Новые скиллы видит новая сессия харнеса.",
    status: (root, version, commit, n) =>
      `скиллы: ${root} — v${version || "?"} (${commit.slice(0, 12) || "?"}), положено ${n}`,
    unfinished: () => "скиллы: прошлая укладка оборвалась — повтори skills install",
    missing: (names) => `скиллы: каталогов нет на месте — ${names.join(", ")}`,
    links: (paths) => `скиллы: каталоги харнесов со ссылками или копиями — ${paths.join(", ")}`,
    legacy: (n, command) =>
      `скиллы: ${n} стоят от прежнего установщика; ${command} возьмёт их в свой учёт`,
  },
  en: {
    usage: () => "skills <install|status|remove> [--json] [--lang en|ru]",
    laid: (root, version, written) =>
      `skills: release v${version} laid into ${root} — ${written.join(", ")}`,
    current: (root, version) =>
      `skills: ${root} — release v${version} already stands, nothing to change`,
    newer: (root, installed, version) =>
      `skills: ${root} — v${installed} stands, newer than the release v${version}; left alone`,
    removed: (names) => `skills: removed — ${names.join(", ")}`,
    nothingOurs: (root) => `skills: ${root} holds no skills laid by this delivery`,
    adopted: (n) => `skills: taken over from the earlier installer — ${n}`,
    edited: (names) =>
      `skills: changed on this machine, left as they are — ${names.join(", ")}. To return to the release's text, remove the skill's directory and repeat the command`,
    foreign: (names) =>
      `skills: not installed, nothing was written — directories this delivery did not lay hold the names: ${names.join(", ")}. Rename or remove them and repeat`,
    failed: (error) =>
      `skills: failed — ${error}. Every skill on the disk is whole; repeat the same command`,
    notInstalled: (command) =>
      `skills: no flat set of this delivery on the machine; if one is needed (OpenCode, Antigravity, dsh, Cursor) — ${command}`,
    newSession: () => "A new harness session sees the new skills.",
    status: (root, version, commit, n) =>
      `skills: ${root} — v${version || "?"} (${commit.slice(0, 12) || "?"}), ${n} laid`,
    unfinished: () => "skills: the last laying broke off — repeat skills install",
    missing: (names) => `skills: directories not in place — ${names.join(", ")}`,
    links: (paths) => `skills: harness directories with links or copies — ${paths.join(", ")}`,
    legacy: (n, command) =>
      `skills: ${n} stand from the earlier installer; ${command} takes them over`,
  },
};
