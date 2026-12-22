// Слова встроенного тула (bridge/handshakeanswer.ts): Codex видит его вместо списка сервера, когда
// тот не получен — вход, сеть, отказ сервера, — а сохранённого списка нет.
import type { Lang } from "../lang.ts";

export interface SignInToolWords {
  description: () => string;
}

export const SIGN_IN_TOOL: Readonly<Record<Lang, SignInToolWords>> = {
  ru: {
    description: () =>
      "Искрон ещё не подключён. Вызови этот тул: ответ скажет, что делать, — обычно даст ссылку " +
      "для входа, передай её человеку. Если после этого остальные тулы не появились, открой новую сессию Codex.",
  },
  en: {
    description: () =>
      "Iskron is not connected yet. Call this tool: the answer says what to do — usually it carries a sign-in " +
      "link, hand it to the human. If the other tools do not appear after that, open a new Codex session.",
  },
};
