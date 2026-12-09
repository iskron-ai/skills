// Слова охраны крий валидации реальности (slice:reality, граф @nks/nks-dev, узлы #12886, #12889):
// создавать, править и удалять способы проверки реальности контура вправе только место роли-стюарда.
import type { Lang } from "../lang.ts";

export interface RealityGuardWords {
  noSeat: (realm: string) => string;
  notSteward: (heldKarta: string, target: string, steward?: string) => string;
}

export const REALITY_GUARD: Readonly<Record<Lang, RealityGuardWords>> = {
  ru: {
    noSeat: (realm) =>
      `Отказ: запись узла slice:reality в ${realm} требует занятого места роли-стюарда контура (iskron_stand). Агенты без доступа к папке и её рантайму ставят вопрос стюарду через iskron_add_vimarsha.`,
    notSteward: (heldKarta, target, steward) =>
      `Отказ: твоя роль #${heldKarta} не является стюардом для ${target}${steward ? ` (стюард — #${steward})` : ""}. Узлы slice:reality создаёт и правит только стюард контура, имеющий доступ к папке и рантайму; поставь вопрос через iskron_add_vimarsha${steward ? ` с posed_to="#${steward}"` : ""}.`,
  },
  en: {
    noSeat: (realm) =>
      `Refused: writing a slice:reality node in ${realm} requires holding the seat of the holon's steward role (iskron_stand). Agents without folder and runtime access should pose a question via iskron_add_vimarsha.`,
    notSteward: (heldKarta, target, steward) =>
      `Refused: your role #${heldKarta} is not the steward for ${target}${steward ? ` (steward is #${steward})` : ""}. Only the holon's steward with folder and runtime access may create or edit slice:reality nodes; pose a question via iskron_add_vimarsha${steward ? ` with posed_to="#${steward}"` : ""}.`,
  },
};
