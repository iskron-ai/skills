// Слова doctor об Antigravity и о тонком мосте старше демона (граф @nks/nks-dev, узел #11593):
// запись моста в mcp_config.json, хуки плагина поставки, скиллы; строка отставания тонкого моста.
import type { Lang } from "../lang.ts";
import { BRIDGE_NAME } from "../product.ts";

export interface AgyWords {
  none: (dir: string) => string;
  entry: (name: string, file: string, cmd: string, args: string) => string;
  noEntry: (file: string) => string;
  noConfig: (file: string) => string;
  unreadable: (file: string) => string;
  hooks: (file: string, events: string, script: boolean) => string;
  noHooks: (dir: string) => string;
  skills: (dir: string, n: number) => string;
  noSkills: (dir: string) => string;
  /** Тонкий мост сессии старше демона: doctor. */
  thinBehind: (pid: number, build: string, daemon: string, harness: string) => string;
  /** То же — строкой в ответе тула этой сессии; несёт метку отставания поставки. */
  thinNotice: (build: string, daemon: string) => string;
}

export const AGY: Readonly<Record<Lang, AgyWords>> = {
  ru: {
    none: (dir) => `Antigravity: не установлен (${dir} нет)`,
    entry: (name, file, cmd, args) =>
      `Antigravity: запись моста «${name}» в ${file} → ${cmd} ${args}`,
    noEntry: (file) => `Antigravity: записи моста в ${file} нет — тулы графа агенту agy не придут`,
    noConfig: (file) => `Antigravity: ${file} нет — тулы графа агенту agy не придут`,
    unreadable: (file) => `Antigravity: ${file} не читается`,
    hooks: (file, events, script) =>
      `Antigravity: хуки плагина поставки ${file} — ${events}${script ? "" : "; hook.mjs рядом НЕТ — хук не запустится"}`,
    noHooks: (dir) =>
      `Antigravity: хуков плагина поставки под ${dir} нет — расход и подтверждение останова до демона не дойдут`,
    skills: (dir, n) => `Antigravity: скиллы ${dir} — ${n}`,
    noSkills: (dir) => `Antigravity: скиллов нет (${dir})`,
    thinBehind: (pid, build, daemon, harness) =>
      `  тонкий мост pid ${pid}${harness ? ` (${harness})` : ""}: сборка ${build} старше демона ${daemon} — сессия говорит старым кодом; перезапустите её в харнессе`,
    thinNotice: (build, daemon) =>
      `[${BRIDGE_NAME}] ПОСТАВКА ОТСТАЛА: мост этой сессии ${build} старше демона машины ${daemon} — сессия говорит старым кодом. СКАЖИ ЧЕЛОВЕКУ: перезапустить эту сессию харнесса.`,
  },
  en: {
    none: (dir) => `Antigravity: not installed (no ${dir})`,
    entry: (name, file, cmd, args) =>
      `Antigravity: bridge entry «${name}» in ${file} → ${cmd} ${args}`,
    noEntry: (file) =>
      `Antigravity: no bridge entry in ${file} — the agy agent gets no graph tools`,
    noConfig: (file) => `Antigravity: no ${file} — the agy agent gets no graph tools`,
    unreadable: (file) => `Antigravity: ${file} is unreadable`,
    hooks: (file, events, script) =>
      `Antigravity: delivery plugin hooks ${file} — ${events}${script ? "" : "; NO hook.mjs beside it — the hook will not run"}`,
    noHooks: (dir) =>
      `Antigravity: no delivery plugin hooks under ${dir} — usage and stop confirmation do not reach the daemon`,
    skills: (dir, n) => `Antigravity: skills ${dir} — ${n}`,
    noSkills: (dir) => `Antigravity: no skills (${dir})`,
    thinBehind: (pid, build, daemon, harness) =>
      `  thin bridge pid ${pid}${harness ? ` (${harness})` : ""}: build ${build} is older than the daemon ${daemon} — the session speaks old code; restart it in the harness`,
    thinNotice: (build, daemon) =>
      `[${BRIDGE_NAME}] DELIVERY BEHIND: this session's bridge ${build} is older than the machine's daemon ${daemon} — the session speaks old code. TELL THE HUMAN: restart this harness session.`,
  },
};
