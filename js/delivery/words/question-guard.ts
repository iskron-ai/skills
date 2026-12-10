// Короткое слово отказа блокирующим опросникам (выделено для лёгких хук-бандлов, #10397).
import type { Lang } from "../lang.ts";

export const QUESTION_GUARD: Readonly<Record<Lang, () => string>> = {
  ru: () => "Задай вопрос карточкой ask в деле, не блокирующим инструментом question.",
  en: () => "Use a case ask card, not the blocking question tool.",
};
