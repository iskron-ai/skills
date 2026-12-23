// Слова подкоманды login (граф @nks/nks-dev, узел #14646): явный вход человеком.
import type { Lang } from "../lang.ts";

export interface LoginWords {
  usage: () => string;
  /** Вход открыт в браузере этой машины; адрес — на случай, если вкладка не открылась. */
  open: (url: string) => string;
  /** Тот же вход с другого устройства; until — до какого часа живёт код. */
  device: (link: string, code: string, until: string) => string;
  done: (account: string) => string;
  already: (account: string) => string;
  /** Запрос идёт не из терминала: спросить некого. */
  noTerminal: (command: string) => string;
  /** source — где лежит личный токен, которым ходит мост. */
  tokenRefused: (source: string) => string;
  declined: () => string;
  failed: (error: string) => string;
}

export const LOGIN: Readonly<Record<Lang, LoginWords>> = {
  ru: {
    usage: () => "login [--json] [--no-browser] [--auth-dir <dir>] [--lang en|ru]",
    open: (url) => `Вход открыт в браузере. Не открылся — перейди по ссылке:\n  ${url}`,
    device: (link, code, until) =>
      `С другого устройства: ${link}\n  код ${code}, действует до ${until}`,
    done: (account) => `Вход выполнен: ${account}`,
    already: (account) => `Вход уже выполнен: ${account}`,
    noTerminal: (command) =>
      `Входа нет, а команда запущена не в терминале. Выполни её в терминале сам: ${command}`,
    tokenRefused: (source) =>
      `Сервер не принял личный токен из ${source}. Замени его новым или убери — тогда вход пойдёт через браузер.`,
    declined: () => "Вход не завершён: в нём отказано или страница закрылась. Повтори команду.",
    failed: (error) => `Вход не получился: ${error}`,
  },
  en: {
    usage: () => "login [--json] [--no-browser] [--auth-dir <dir>] [--lang en|ru]",
    open: (url) => `The sign-in is open in the browser. If it is not, follow the link:\n  ${url}`,
    device: (link, code, until) =>
      `From another device: ${link}\n  code ${code}, valid until ${until}`,
    done: (account) => `Signed in: ${account}`,
    already: (account) => `Already signed in: ${account}`,
    noTerminal: (command) =>
      `Nobody is signed in, and this command runs outside a terminal. Run it in a terminal yourself: ${command}`,
    tokenRefused: (source) =>
      `The server refused the personal token from ${source}. Replace it, or remove it to sign in through the browser.`,
    declined: () => "The sign-in did not finish: it was declined or its page closed. Run it again.",
    failed: (error) => `The sign-in failed: ${error}`,
  },
};
