// Слова мест канала в других графах (граф @nks/nks-dev, узел #5838).
import type { Lang } from "../lang.ts";

export interface PlacesWords {
  anotherSeat: () => string;
  graph: () => string;
  /** Кадр не сопоставлен месту; several — подходят несколько, иначе ни одно. */
  unmatched: (
    frame: string,
    standingId: string,
    to: string,
    realm: string,
    several: boolean,
    key: string,
  ) => string;
  /** Сообщение месту канала, которого мост не держит (#15406): от кого, какое дело, сам кадр. */
  unheld: (from: string, room: string, to: string, raw: string) => string;
}

export const PLACES: Readonly<Record<Lang, PlacesWords>> = {
  ru: {
    anotherSeat: () => "другое место графа",
    graph: () => "граф",
    unmatched: (frame, standingId, to, realm, several, key) =>
      `ДЕЛАТЕЛЬ: кадр ${frame} (to_standing_id ${standingId}, ${to}, граф ${realm}) ` +
      `не сопоставлен ни одному месту моста (${several ? "подходят несколько" : "не подходит ни одно"}) — никому не отдан, основному месту ${key} он чужой; сверь адрес кадра.`,
    unheld: (from, room, to, raw) =>
      `ДЕЛАТЕЛЬ: кадр от ${from || "автора без имени"}${room ? ` по делу ${room}` : ""} месту ${to} ` +
      `не сопоставлен ни одному месту моста, ни одно место здесь его не взяло. Кадр: ${raw}`,
  },
  en: {
    anotherSeat: () => "another seat of the graph",
    graph: () => "graph",
    unmatched: (frame, standingId, to, realm, several, key) =>
      `DOER: frame ${frame} (to_standing_id ${standingId}, ${to}, graph ${realm}) ` +
      `matches no seat of the bridge (${several ? "several fit" : "none fits"}) — given to no one, it is not the main seat ${key}'s; check the frame's address.`,
    unheld: (from, room, to, raw) =>
      `DOER: a word from ${from || "an unnamed author"}${room ? ` in case ${room}` : ""} is addressed to the seat ${to} — ` +
      `it matches no seat of the bridge, no seat here took the word. Frame: ${raw}`,
  },
};
