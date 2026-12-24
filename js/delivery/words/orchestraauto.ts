// Слова о режиме поднятых агентов: осторожно или без подтверждений (граф @nks/nks-dev, узлы
// #14850, #14852, #14853). Строка режима одна на все поверхности, команда в ней — для человека.
import type { Lang } from "../lang.ts";

export interface OrchestraAutoWords {
  /** Осторожный режим; on — команда, которую человек набирает сам. */
  careful: (on: string) => string;
  /** by — чьё слово сняло подтверждения; off — команда возврата. */
  auto: (by: "terminal" | "variable" | "inherited" | "command", off: string) => string;
  /** Строка status: харнесы описаний, которые без разрешения не поднимаются. */
  needs: (harnesses: string) => string;
  /** Строка status: режимы описаний, которых машина без разрешения не даёт. */
  held: (modes: string) => string;
  /** Строка status: сколько запусков родилось в другом режиме. */
  other: (runs: number) => string;
  /** Цена шага — до записи. */
  price: () => string;
  notAdmitted: (on: string) => string;
  fromNext: () => string;
  /** Разрешение записано, а подъём выключен. */
  whileOff: (on: string) => string;
  /** reasoning дополнения своей карточки харнесами без осторожного режима. */
  widenReason: () => string;
  widened: (launcher: string, seq: string, harnesses: string) => string;
}

export const ORCHESTRA_AUTO: Readonly<Record<Lang, OrchestraAutoWords>> = {
  ru: {
    careful: (on) =>
      `Поднятые агенты на этой машине работают осторожно и могут встать в ожидании подтверждения человека. Разрешить им работать без подтверждений может только сам человек, набрав в терминале: ${on}`,
    auto: (by, off) =>
      `Поднятые агенты на этой машине работают без подтверждений (${
        {
          terminal: "разрешил человек из терминала",
          variable: "разрешает переменная ISKRON_ORCHESTRA_AUTO у демона",
          inherited: "унаследовано: так они поднимались и до этой настройки",
          command: "разрешено командой",
        }[by]
      }). Вернуть осторожный режим: ${off}`,
    needs: (harnesses) =>
      `без этого разрешения не поднимаются — осторожный режим им не задать: ${harnesses}`,
    held: (modes) =>
      `карточка запускателя называет режим шире разрешённого, агенты идут осторожно: ${modes}`,
    other: (runs) => `запусков, идущих в прежнем режиме: ${runs} — режим сменится только у новых`,
    price: () =>
      "Цена шага: зов роли с твоей учётки будет исполняться на этой машине без подтверждений — агенты сами правят файлы и запускают команды.",
    notAdmitted: (on) =>
      `не разрешено, ничего не записано: снять подтверждения может только человек, сам набрав в терминале: ${on} (либо ISKRON_ORCHESTRA_AUTO=1 в среде демона). Агент этого шага не делает — передай человеку эту команду`,
    fromNext: () =>
      "действует со следующего запуска; уже поднятые агенты дорабатывают в прежнем режиме",
    whileOff: (on) => `сам оркестратор сейчас выключен, агенты не поднимаются; включить: ${on}`,
    widenReason: () =>
      "человек разрешил поднятым агентам этой машины работать без подтверждений: карточка моста дополнена харнесами, которым осторожный режим не задать",
    widened: (launcher, seq, harnesses) =>
      `запускатель ${launcher} (${seq}) дополнен по разрешению человека: ${harnesses}`,
  },
  en: {
    careful: (on) =>
      `Raised agents on this machine work carefully and may stop to wait for a person's confirmation. Only the person can let them work without confirmations, by typing at a terminal: ${on}`,
    auto: (by, off) =>
      `Raised agents on this machine work without confirmations (${
        {
          terminal: "permitted by the person at a terminal",
          variable: "permitted by the variable ISKRON_ORCHESTRA_AUTO of the daemon",
          inherited: "inherited: they were raised so before this setting existed",
          command: "permitted by command",
        }[by]
      }). To return to the careful mode: ${off}`,
    needs: (harnesses) =>
      `not raised without this permission — no careful mode can be set for them: ${harnesses}`,
    held: (modes) =>
      `the launcher's card names a wider mode than permitted, the agents go carefully: ${modes}`,
    other: (runs) =>
      `runs going on in the other mode: ${runs} — only new ones are born in this one`,
    price: () =>
      "The price: a call of a role from your account will be carried out on this machine without confirmations — the agents edit files and run commands by themselves.",
    notAdmitted: (on) =>
      `not permitted, nothing is written: only the person can take the confirmations away, by typing at a terminal: ${on} (or ISKRON_ORCHESTRA_AUTO=1 in the daemon's environment). An agent does not take this step — hand the person this command`,
    fromNext: () =>
      "in force from the next launch; agents already raised finish in the mode they have",
    whileOff: (on) =>
      `the orchestrator itself is off now, no agent is raised; to switch it on: ${on}`,
    widenReason: () =>
      "the person let the raised agents of this machine work without confirmations: the bridge's card got the harnesses that have no careful mode",
    widened: (launcher, seq, harnesses) =>
      `launcher ${launcher} (${seq}) widened by the person's permission: ${harnesses}`,
  },
};
