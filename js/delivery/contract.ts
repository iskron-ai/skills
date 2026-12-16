// Граница поддержки старых обложек (граф @nks/nks-dev, узлы #9786, #12885, #12949). Привязка
// папки живёт в .iskron.yaml: старый блок и одноцелевые локальные хуки переводят и снимают
// `prepare --ensure` и мост сами, без отдельного скилла выравнивания.
import { COVER } from "./patterns/cover.ts";

export const CONTRACT_SUPPORT = { minimum: 39, target: 44 } as const;

export const AGENTS_BUDGET = {
  targetBytes: 20_480,
  warnBytes: 24_000,
  maxBytes: 32_768,
} as const;

export const CONTRACT_WORDS = {
  ru: {
    unsupported: (n: number): string =>
      `Папка несёт старую обложку (контракт ${n}); старые хуки не удалены. Привязка папки — ${COVER.bindingFile}: старый блок и локальные хуки снимает \`prepare --ensure\``,
    agentsOversize: (
      bytes: number,
      maxBytes: number = AGENTS_BUDGET.maxBytes,
      warnBytes: number = AGENTS_BUDGET.warnBytes,
    ): string =>
      `Предупреждение: ${COVER.file} весит ${bytes} байт (потолок без срезки ${warnBytes} байт / 24 КБ в Antigravity agy и бюджет ${maxBytes} байт / 32 КБ project_doc_max_bytes в Codex — хвост молча обрезается); по запросу владельца сократите дублирующую прозу методологии в ${COVER.file} (автоматически файл не изменяется).`,
  },
  en: {
    unsupported: (n: number): string =>
      `The folder carries an old cover (contract ${n}); old hooks have not been removed. The folder's binding is ${COVER.bindingFile}: \`prepare --ensure\` translates the old block and removes old local hooks`,
    agentsOversize: (
      bytes: number,
      maxBytes: number = AGENTS_BUDGET.maxBytes,
      warnBytes: number = AGENTS_BUDGET.warnBytes,
    ): string =>
      `Warning: ${COVER.file} is ${bytes} bytes (above the ${warnBytes}-byte / 24 KB Antigravity agy rule ceiling and ${maxBytes}-byte / 32 KiB Codex project_doc_max_bytes budget — harnesses silently truncate larger files); on the owner's request, trim duplicated methodology prose out of ${COVER.file} (never auto-modified).`,
  },
};
