// Проза сервера о канале, которую разбирает мост (граф @nks/nks-dev, узел #6809):
// двуязычна при любом языке сессии.

/**
 * Перечень action в описании схемы канала сервера: «одно из: a | b | c» (или «one of:»);
 * группа 1 — голова, группа 2 — перечень.
 */
export const ACTION_LIST_RE = /((?:одно из|one of):\s*)([a-z_]+(?:\s*\|\s*[a-z_]+)*)/i;
/** Проза отказа register «места больше нет» (без rule в _meta): занять заново — connect. */
export const SEAT_GONE_RE = /no such standing|take it with connect|такого стояния|занять.*connect/i;
/** Проза отказа канала «сессия не держит стояния» (без rule в _meta). */
export const UNATTRIBUTED_RE =
  /не зарегистрирован[аоы]? ни за каким стоянием|hold no registered standing/i;

/**
 * Допустим ли адресат одностороннего channel(action="send") из секретаря дел (#13142, #12981):
 * только точный приёмник собственного человека сессии (`@<handle>`) или его Спутник
 * (`@<handle>:companion`, `@<handle>:companion-...`, `@<handle>:спутник`, `@<handle>:спутник-...`).
 */
export function isOwnHumanOrCompanionStanding(standing: string, ownHandle: string): boolean {
  const handle = ownHandle.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(handle)) return false;
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `^@${escaped}(?::(?:companion|спутник)(?:[-._][a-zа-яё0-9._-]+)?)?$`,
    "iu",
  ).test(standing.trim());
}
