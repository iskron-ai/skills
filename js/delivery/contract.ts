// Граница поддержки старых обложек (граф @nks/nks-dev, узлы #9786, #12885, #12949). Привязка
// папки живёт в .iskron.yaml: старый блок и одноцелевые локальные хуки переводят и снимают
// `prepare --ensure` и мост сами, без отдельного скилла выравнивания.
import { COVER } from "./patterns/cover.ts";

export const CONTRACT_SUPPORT = { minimum: 39, target: 44 } as const;

export const CONTRACT_WORDS = {
  ru: {
    unsupported: (n: number): string =>
      `Папка несёт старую обложку (контракт ${n}); старые хуки не удалены. Привязка папки — ${COVER.bindingFile}: старый блок и локальные хуки снимает \`prepare --ensure\``,
  },
  en: {
    unsupported: (n: number): string =>
      `The folder carries an old cover (contract ${n}); old hooks have not been removed. The folder's binding is ${COVER.bindingFile}: \`prepare --ensure\` translates the old block and removes old local hooks`,
  },
};
