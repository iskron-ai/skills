// Слова охраны способов проверки контура (граф @nks/nks-dev, узлы #12886, #12889; признак —
// #14574): создавать, править и удалять способы проверки сделанного — крии `slice:agents` с этапом
// `verify` и прежние `slice:reality` — вправе только место роли-стюарда контура.
import type { Lang } from "../lang.ts";

export interface RealityGuardWords {
  noSeat: (realm: string) => string;
  notSteward: (heldKarta: string, target: string, steward?: string) => string;
}

export const REALITY_GUARD: Readonly<Record<Lang, RealityGuardWords>> = {
  ru: {
    noSeat: (realm) =>
      `Отказ: запись способа проверки (slice:agents с этапом verify или slice:reality) в ${realm} требует занятого места роли-стюарда контура (iskron_stand). Агенты без доступа к папке и её рантайму ставят вопрос стюарду через iskron_add_vimarsha.`,
    notSteward: (heldKarta, target, steward) =>
      `Отказ: твоя роль #${heldKarta} не является стюардом для ${target}${steward ? ` (стюард — #${steward})` : ""}. Способы проверки (slice:agents с этапом verify, slice:reality) создаёт и правит только стюард контура, имеющий доступ к папке и рантайму; поставь вопрос через iskron_add_vimarsha${steward ? ` с posed_to="#${steward}"` : ""}.`,
  },
  en: {
    noSeat: (realm) =>
      `Refused: writing a way of verification (slice:agents with stage verify, or slice:reality) in ${realm} requires holding the seat of the holon's steward role (iskron_stand). Agents without folder and runtime access should pose a question via iskron_add_vimarsha.`,
    notSteward: (heldKarta, target, steward) =>
      `Refused: your role #${heldKarta} is not the steward for ${target}${steward ? ` (steward is #${steward})` : ""}. Only the holon's steward with folder and runtime access may create or edit ways of verification (slice:agents with stage verify, slice:reality); pose a question via iskron_add_vimarsha${steward ? ` with posed_to="#${steward}"` : ""}.`,
  },
};
