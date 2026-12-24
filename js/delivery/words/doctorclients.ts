// Слова сводки doctor по клиентам машины (граф @nks/nks-dev, узел #14823). Идентификаторы, состояния,
// части и роды — договор и живут в js/cli/doctorclients.ts; здесь только то, что читает человек.
import type { Lang } from "../lang.ts";

type State = "absent" | "found" | "partial" | "connected" | "duplicate" | "unread";
type Part = "bridge" | "hooks" | "skills";

export interface DoctorClientsWords {
  header: (clients: string) => string;
  state: (s: State) => string;
  part: (p: Part) => string;
  missing: (parts: string) => string;
  /** why — `format`, `sqlite` или код ошибки чтения. */
  unread: (path: string, why: string) => string;
  live: (live: boolean | null) => string;
  desktopSkills: () => string;
  section: (id: string) => string;
}

const RU_STATE: Record<State, string> = {
  absent: "программы нет",
  found: "программа есть, моста Искрона у неё нет",
  partial: "подключён не целиком",
  connected: "подключение записано целиком",
  duplicate: "мостов больше одного, оставьте один",
  unread: "настройки не прочитаны",
};
const EN_STATE: Record<State, string> = {
  absent: "no program",
  found: "the program is here, it has no Iskron bridge",
  partial: "connected in part",
  connected: "the connection is recorded whole",
  duplicate: "more than one bridge, keep one",
  unread: "the settings were not read",
};
const RU_PART: Record<Part, string> = { bridge: "мост", hooks: "хуки", skills: "скиллы" };
const EN_PART: Record<Part, string> = { bridge: "bridge", hooks: "hooks", skills: "skills" };

export const DOCTOR_CLIENTS: Readonly<Record<Lang, DoctorClientsWords>> = {
  ru: {
    header: (clients) =>
      `клиенты машины, по их файлам (${clients}; других этот список не проверяет):`,
    state: (s) => RU_STATE[s],
    part: (p) => RU_PART[p],
    missing: (parts) => `не хватает: ${parts}`,
    unread: (path, why) =>
      why === "format"
        ? `${path}: незнакомый формат`
        : why === "sqlite"
          ? `${path}: база не прочиталась`
          : `${path}: не читается (${why})`,
    live: (live) =>
      live === null
        ? "живая сессия: неизвестно"
        : live
          ? "живая сессия: есть"
          : "живой сессии сейчас нет",
    desktopSkills: () => "скиллы загружает человек, по файлам их не видно",
    section: (id) => `что делать — SETUP.md, «Сверка всех клиентов», строка ${id}`,
  },
  en: {
    header: (clients) =>
      `clients of this machine, by their files (${clients}; no other is checked by this list):`,
    state: (s) => EN_STATE[s],
    part: (p) => EN_PART[p],
    missing: (parts) => `missing: ${parts}`,
    unread: (path, why) =>
      why === "format"
        ? `${path}: an unknown format`
        : why === "sqlite"
          ? `${path}: the database did not read`
          : `${path}: unreadable (${why})`,
    live: (live) =>
      live === null
        ? "a live session: unknown"
        : live
          ? "a live session: yes"
          : "no live session now",
    desktopSkills: () => "the person uploads its skills, files do not show them",
    section: (id) => `what to do — SETUP.md, the check of all clients, row ${id}`,
  },
};
