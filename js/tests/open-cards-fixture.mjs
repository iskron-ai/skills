// my_open_cards на проводе (граф @nks/nks-dev, узлы #10167, #11419, #2218): счёт, старшая и до
// пяти старших карточек, каждая с делом {realm, seq}, записью, ключом, временем вопроса и
// спросившим местом {realm, standing_seq, standing, karta_seq}.
export const card = (i, asker = {}) => ({
  room: { seq: 4330 + i, realm: "r5" },
  entry_id: 40 + i,
  key: `card-key-${i}`,
  asked_at: `2026-11-1${i}T12:00:00Z`,
  asker: {
    realm: "r5",
    standing_seq: 950 + i,
    standing: `@asker:seat-${i}`,
    karta_seq: 900 + i,
    ...asker,
  },
});

/** Five cards; the third asked by a role without a seat, the fifth with its role not read. */
export const FIVE = [
  card(1),
  card(2),
  card(3, { realm: null, standing_seq: null, standing: null }),
  card(4),
  card(5, { karta_seq: null }),
];

export const snapshot = (items = FIVE) => ({
  count: 7,
  oldest_at: "2026-11-11T12:00:00Z",
  items,
});
