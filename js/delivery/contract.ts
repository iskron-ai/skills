// Граница поддержки выравнивания (граф @nks/nks-dev, узел #9786). Слово о старой обложке не
// предписывает прогон iskronify по номеру контракта: привязка папки — в файле привязки, старый
// блок переводят `prepare --ensure` и мост сами, iskronify — только по просьбе человека
// (#11662, #12885).
import { COVER } from "./patterns/cover.ts";

export const CONTRACT_SUPPORT = { minimum: 39, target: 44 } as const;

export const CONTRACT_WORDS = {
  ru: {
    unsupported: (n: number): string =>
      `Папка несёт старую обложку (контракт ${n}); старые хуки не удалены. Привязка папки — ${COVER.bindingFile}: старый блок переводят \`prepare --ensure\` и мост сами; iskronify — только по просьбе человека`,
  },
  en: {
    unsupported: (n: number): string =>
      `The folder carries an old cover (contract ${n}); old hooks have not been removed. The folder's binding is ${COVER.bindingFile}: \`prepare --ensure\` and the bridge translate the old block themselves; iskronify only at the human's request`,
  },
};
