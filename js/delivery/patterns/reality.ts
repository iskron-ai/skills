// Проза сервера для охраны узлов `slice:reality` (граф @nks/nks-dev, узлы #12886, #12889):
// строка отсутствующего узла в `look` и строки шапки автора/сессии в `history(action="delta")`.
export const REALITY_NOT_FOUND_RE = /not found|не найден/i;
export const REALITY_DELTA_HEADER_RE = /^\s*(?:автор|author|сессия|session)\s*:/i;
