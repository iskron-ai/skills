import design from "./design.mjs";
import outcome from "./outcome.mjs";
import question from "./question.mjs";
import seam from "./seam.mjs";

/** Весь набор; вариант сценария стоит рядом с ним своим именем «<сценарий>.<вариант>». */
export const SCENARIOS = [...design, ...seam, ...question, ...outcome].flatMap((s) => [
  s,
  ...(s.variants ?? []).map((v) => ({ ...s, id: `${s.id}.${v.id}`, turns: [{ say: v.say }], trouble: v.trouble ?? s.trouble, signs: v.signs, variants: undefined })),
]);
export const byId = (id) => SCENARIOS.find((s) => s.id === id);
