// Слова блока моста в ответе connect и iskron_stand: строка слушания своего
// харнеса (граф @nks/nks-dev, узел #5047).
import type { Lang } from "../lang.ts";

export interface ListenWords {
  /** listen — строка слушания (line ниже). */
  block: (listen: string) => string;
  unheard: (listen: string) => string;
  /** where — флаги сторожа (--auth-dir, --lang), уже строкой с ведущим пробелом. */
  monitor: (self: string, key: string, where: string) => string;
  exit: (self: string, key: string, where: string) => string;
  codex: (self: string, key: string, where: string) => string;
  /** Харнес слушает сам: pi — расширение, иначе плагин OpenCode. */
  self: (pi: boolean) => string;
  /** Автономный запуск по зову оркестратора (#13209): пробуждение ведёт сам демон моста. */
  orchestra: () => string;
  /** Внутри BB мост сам будит тред через bb thread tell: блокирующий watchdog-exit не нужен. */
  bbWake: () => string;
  /** Тред BB, открытый человеком, спал выгруженным, а его месту `seat` пришло слово (#14829). */
  bbAsleep: (seat: string) => string;
  /** Внутри BB без bb CLI в сессии: тред будит плагин BB, привязанный к месту `key` (#14391). */
  bbPlugin: (key: string) => string;
  claude: (monitor: string, exit: string) => string;
  codexLine: (codex: string, exit: string) => string;
  /**
   * Antigravity CLI (agy): его уведомления MCP спящую сессию не будят — будит фоновый
   * run_command с watchdog-exit (граф @nks/nks-dev, узел #11439).
   */
  agy: (self: string, key: string, where: string) => string;
  agyLine: (agy: string) => string;
  any: (monitor: string, exit: string, codex: string, agy: string) => string;
}

export const LISTEN: Readonly<Record<Lang, ListenWords>> = {
  ru: {
    block: (listen) =>
      `[iskron-bridge] Сокет этого стояния держит мост — вручать его никому не нужно` +
      ` (строка выше о том, что никто не слушает, описывает миг до этого держания).` +
      `\n${listen}` +
      `\nЗанятость: iskron_stand(realm, status) на этом месте — пустой status снимает.` +
      `\nКадры приходят и уведомлениями MCP (logger iskron-channel).`,
    unheard: (listen) =>
      `[iskron-bridge] Сторож к этому месту не прицеплен — кадры копятся. ${listen}`,
    monitor: (self, key, where) =>
      `под Monitor — node "${self}" watchdog ${key}${where} с наибольшим timeout_ms, перевзводить по истечении (Claude Code)`,
    exit: (self, key, where) =>
      `фоновой задачей — node "${self}" watchdog-exit ${key}${where} (выходит нулём на первом сообщении)`,
    codex: (self, key, where) =>
      `в Codex внутри одной длинной команды своей оболочки — node "${self}" watchdog-codex ${key}${where} & …; kill %1 (кадр входит в идущий тред через app-server; отдельной командой с nohup сторож умирает вместе с ней)`,
    self: (pi) =>
      `Слушает ${pi ? "расширение pi" : "плагин OpenCode"} само — сторож не нужен, кадры входят в ход.`,
    orchestra: () =>
      "Слушает и будит сессию по id демон оркестратора моста — отдельный сторож watchdog-exit в автономном прогоне не запускай.",
    bbWake: () =>
      "Слушает и будит этот тред сам мост через bb thread tell: кадр встаёт в очередь треда, хода не прерывая, — просто кончай ход. Сторожа (watchdog-exit) не запускай: его фоновая команда держала бы тред BB занятым и заперла ввод человека.",
    bbAsleep: (seat) =>
      `[iskron · ${seat}] Пока BB держал этот тред выгруженным, твоему месту пришло слово. Оно входит в ход само, следом за этой строкой: прочти его и ответь туда, откуда оно пришло.`,
    bbPlugin: (key) =>
      `Ты в треде BB: сторожа (watchdog-exit) не запускай — его фоновая команда держала бы тред занятым и заперла ввод человека. Кадры в очередь треда кладёт плагин BB iskron: привяжи место — bb iskron attach ${key} (или тул iskron_bb_watch с этим ключом) — и кончай ход. Плагина нет — кадры ждут у моста до твоего следующего хода: скажи это человеку.`,
    claude: (monitor, exit) => `Слушать: ${monitor}; без Monitor — ${exit}.`,
    codexLine: (codex, exit) => `Слушать: ${codex}; без двери app-server — ${exit}.`,
    agy: (self, key, where) =>
      `в Antigravity CLI (agy) уведомления MCP спящую сессию не будят — держи фоновой run_command (WaitMsBeforeAsync=500, IsDaemon=false, NotificationTimeoutSeconds большой или пустой): node "${self}" watchdog-exit ${key}${where} (выходит нулём при сообщениях, его концом agy и просыпается); перевзводи сразу после каждого выхода, пока команда действительно не уйдёт в фон; один выход может содержать несколько кадров — прочти их все`,
    agyLine: (agy) => `Слушать: ${agy}.`,
    any: (monitor, exit, codex, agy) => `Слушать: ${monitor}; ${exit}; ${codex}; ${agy}.`,
  },
  en: {
    block: (listen) =>
      `[iskron-bridge] The bridge holds this standing's socket — there is no one to hand it to` +
      ` (a line above saying no one listens describes the moment before this holding).` +
      `\n${listen}` +
      `\nBusy line: iskron_stand(realm, status) on this seat — an empty status clears it.` +
      `\nFrames also come as MCP notifications (logger iskron-channel).`,
    unheard: (listen) =>
      `[iskron-bridge] No watchdog is attached to this seat — frames pile up. ${listen}`,
    monitor: (self, key, where) =>
      `under Monitor — node "${self}" watchdog ${key}${where} with the largest timeout_ms, re-armed when it runs out (Claude Code)`,
    exit: (self, key, where) =>
      `as a background task — node "${self}" watchdog-exit ${key}${where} (exits zero on the first message)`,
    codex: (self, key, where) =>
      `in Codex inside one long command of your shell — node "${self}" watchdog-codex ${key}${where} & …; kill %1 (a frame enters the running thread through app-server; as a separate nohup command the watchdog dies with it)`,
    self: (pi) =>
      `The ${pi ? "pi extension" : "OpenCode plugin"} listens itself — no watchdog needed, frames enter the turn.`,
    orchestra: () =>
      "The bridge orchestrator daemon listens and wakes the session by id — do not start a separate watchdog-exit in an autonomous run.",
    bbWake: () =>
      "The bridge listens and wakes this BB thread itself through bb thread tell: a frame waits in the thread's queue and interrupts no turn — just end your turn. Do not start a watchdog (watchdog-exit): its background command would keep the BB thread busy and lock the human's input.",
    bbAsleep: (seat) =>
      `[iskron · ${seat}] While BB kept this thread unloaded, a word came to your seat. It enters the turn by itself, right after this line: read it and answer where it came from.`,
    bbPlugin: (key) =>
      `You are in a BB thread: do not start a watchdog (watchdog-exit) — its background command would keep the thread busy and lock the human's input. The BB plugin iskron puts frames into the thread's queue: attach the seat — bb iskron attach ${key} (or the iskron_bb_watch tool with this key) — and end your turn. No plugin — frames wait at the bridge until your next turn: tell the human so.`,
    claude: (monitor, exit) => `Listen: ${monitor}; without Monitor — ${exit}.`,
    codexLine: (codex, exit) => `Listen: ${codex}; without the app-server door — ${exit}.`,
    agy: (self, key, where) =>
      `in Antigravity CLI (agy) MCP notifications do not wake a sleeping session — keep a background run_command (WaitMsBeforeAsync=500, IsDaemon=false, NotificationTimeoutSeconds large or empty): node "${self}" watchdog-exit ${key}${where} (it exits zero on messages, and by that exit agy wakes); re-arm immediately after every exit until the command actually goes into the background; one exit may carry several frames — read them all`,
    agyLine: (agy) => `Listen: ${agy}.`,
    any: (monitor, exit, codex, agy) => `Listen: ${monitor}; ${exit}; ${codex}; ${agy}.`,
  },
};
