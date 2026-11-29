// Слова моста о впитанных ответах канала (граф @nks/nks-dev: #4233, #5033):
// вырезанные адреса сокета и статуса.
import type { Lang } from "../lang.ts";

export interface AbsorbWords {
  /** На месте вырезанного адреса сокета. */
  socketHidden: () => string;
  /** На месте вырезанного статусного адреса. */
  statusHidden: () => string;
}

export const ABSORB: Readonly<Record<Lang, AbsorbWords>> = {
  ru: {
    socketHidden: () => "(адрес сокета держит мост — агенту не показывается)",
    statusHidden: () => "(статусный адрес держит мост)",
  },
  en: {
    socketHidden: () => "(the bridge holds the socket address — it is not shown to the agent)",
    statusHidden: () => "(the bridge holds the status address)",
  },
};
