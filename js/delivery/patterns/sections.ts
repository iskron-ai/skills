// Разделы AGENTS.md репо, на которые ссылаются слова ритуалов (ядро shared/sections.ts, граф
// @nks/nks-dev, узел #9351): заголовок узнаётся по роду и цитируется как стоит — шаблонных
// заголовков слово не выдумывает. Первый совпавший заголовок рода.
// check: самопроверка этапа — слово пуша.
// lifecycle: жизненный цикл сессии — слово мержа, рядом с разделом мержа.
// merge: акты после мержа — слово мержа.
// trunk: пуш в ствол — слово мержа на пуше в main/master, прежде заголовка мержа (№2720).
// persist: правила персистентности — отказ memory-guard (в nks-mcp — «Where meaning lives», #9913).

export const SECTIONS = {
  check: (h: string): boolean => /самопровер|self-check|self-review/i.test(h),
  lifecycle: (h: string): boolean => /жизненн\S* цикл|lifecycle/i.test(h),
  merge: (h: string): boolean =>
    (/мерж|merge/i.test(h) && /граф|graph/i.test(h)) || /every merge/i.test(h),
  trunk: (h: string): boolean => /пуш|push/i.test(h) && /main|master|ствол/i.test(h),
  persist: (h: string): boolean =>
    /персистент|persistence|where meaning lives|где живёт смысл/i.test(h),
} as const;

/**
 * Подпись раскладки репо — дом ловушек, на который ссылается отказ memory-guard (#9913): пункт
 * «**Раскладка**» или заголовок; как стоит в файле. Нет — null.
 */
export const LAYOUT_LABEL = (text: string): string | null =>
  /\*\*(Раскладка|Layout)\*\*|^#{1,6}\s+(Раскладка|Layout)\s*$/m
    .exec(text)
    ?.slice(1)
    .find(Boolean) ?? null;
