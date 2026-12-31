// Место без хэндла (граф @nks/nks-dev, #11011, #7917): место человека без хэндла и места
// его агентов печатаются и принимаются голым именем — без «@», хэндла и двоеточия; мост
// принимает оба вида. Сквозные пробы стояния — в stand.test.mjs («bare seat»).
import assert from "node:assert/strict";
import { test } from "node:test";

import { listens, nameOf, parseBoard, readBoard } from "../bridge/board.ts";
import { revokeTarget } from "../bridge/leftseats.ts";
import { frameToText } from "../shared/frame-text.ts";
import { parseLaunch } from "../shared/launch.ts";
import { addresseeOf, seatIs } from "../shared/room-fields.ts";

const BARE = "16-m3.skills";

test("a board line with a bare seat is read beside @-seats", () => {
  const text = [
    "Каналы (2):",
    "  #1 👑 Человек 主 · @alari:16-m3.skills — живой · слушает",
    `  #931 👨‍💻 Роль 能 · ${BARE}.opus — живой · слушает`,
  ].join("\n");
  assert.deepEqual(
    parseBoard(text).map((e) => [e.karta, e.address]),
    [
      ["1", "@alari:16-m3.skills"],
      ["931", `${BARE}.opus`],
    ],
  );
});

// The unnamed seat of a human without a handle (LAB, MCP 0.159.0): no address at all.
test("a seat line without an address is an entry with address null; 📥 and id hang on it; headers are no seats", () => {
  const text = [
    "Каналы #1 (3):",
    "  #1 👤 Человек 主 — живой · приёмник",
    "     📥 https://lab.example/api/channel/in/cap1",
    "     id 9499a342-4b74-486f-848c-b7236b36384d",
    "  #1 👑 Человек 主 · @alari:16-m3.skills — живой · слушает",
    `  #3 👨‍💻 Роль 能 · ${BARE}.opus — живой · слушает`,
  ].join("\n");
  assert.deepEqual(
    parseBoard(text).map((e) => [e.karta, e.address, e.rest, e.incoming, e.id]),
    [
      [
        "1",
        null,
        "живой · приёмник",
        "https://lab.example/api/channel/in/cap1",
        "9499a342-4b74-486f-848c-b7236b36384d",
      ],
      ["1", "@alari:16-m3.skills", "живой · слушает", null, null],
      ["3", `${BARE}.opus`, "живой · слушает", null, null],
    ],
  );
});

test("board fields: a seat without the standing key (or with an empty one) is an entry with address null", () => {
  let n = 0;
  const seat = (over) => ({
    realm: "r5",
    standing_seq: ++n,
    karta_seq: 1,
    listening: true,
    state: "active",
    ...over,
  });
  const board = readBoard({
    text: "",
    structured: {
      action: "list",
      seats: [seat({}), seat({ standing: "" }), seat({ karta_seq: 3, standing: `${BARE}.opus` })],
    },
  });
  assert.equal(board.recognized, true);
  assert.deepEqual(
    board.entries.map((e) => e.address),
    [null, null, `${BARE}.opus`],
  );
  assert.equal(nameOf(null), null);
});

// The receiver row as LAB gave it (MCP 0.184.2, api 0.254.0): it hears by no socket and names no
// `listening`; the seats beside it on the board keep their fields and numbers.
test("board fields: a person's receiver without `listening` does not turn the board to prose", () => {
  const row = { realm: "r2663", pending: 0, state: "active", satellite_of: null };
  const receiver = { ...row, standing_seq: 3867, karta_seq: 2, delivery: "receiver" };
  const socket = { ...row, standing_seq: 3869, karta_seq: 4, delivery: "socket", listening: true };
  const read = (...seats) => readBoard({ text: "", structured: { action: "list", seats } });
  const board = read({ ...receiver, standing: "@a" }, { ...socket, standing: "@a:probe" });
  assert.deepEqual(
    board.entries.map((e) => [e.id, listens(e)]),
    [
      ["r2663/s3867", false],
      ["r2663/s3869", true],
    ],
  );
  const { listening: _, ...mute } = socket;
  assert.deepEqual(read(mute).entries, [], "a socket seat must say whether it listens");
});

test("the launch line's «from» tail takes a bare seat as well as @handle:name", () => {
  assert.equal(parseLaunch(`start @nks/nks-dev #931 дело №5 от ${BARE}`)?.of, BARE);
  assert.equal(parseLaunch("start @nks/nks-dev #931 case #5 from @alari:x")?.of, "@alari:x");
});

test("a seat object without a handle is addressed by its bare name", () => {
  const at = (standing_seq) => ({ realm: "r5", standing_seq });
  assert.deepEqual(addresseeOf({ ...at(1), name: BARE }), { addr: [BARE, "r5/s1"], label: BARE });
  assert.equal(addresseeOf({ ...at(2), handle: "boris", name: "probe" }).label, "@boris:probe");
});

test("a revoke names the seat by its number in its graph; no number known — by its name", () => {
  const s = { realm: "@nks/nks-dev", karta: "931", name: `${BARE}.sub-1` };
  assert.deepEqual(revokeTarget(s, new Map([[s, "r5/s12"]])), { realm: "r5", standing: "s12" });
  assert.deepEqual(revokeTarget(s, new Map([[s, null]])), { standing: `${BARE}.sub-1` });
});

// A frame names the seat it is for by its number (`to`, #15404): a seat object with a number is
// compared by it alone, a bare name — with the address.
test("seatIs compares a bare address with mine; only the object's id is not an address", () => {
  const at = (standing_seq) => ({ realm: "r5", standing_seq });
  const frame = { to: at(9), to_standing: BARE };
  assert.equal(seatIs(frame, BARE), true);
  assert.equal(seatIs(frame, "other"), false);
  assert.equal(seatIs(frame, { name: BARE }), true);
  assert.equal(seatIs(frame, { name: "other" }), false);
  assert.equal(seatIs(frame, { ...at(9), name: BARE }), true);
  assert.equal(seatIs(frame, { ...at(8), name: BARE }), false, "a namesake under another number");
  assert.equal(seatIs({ to: at(1), to_standing: "@a:x" }, at(9)), false);
});

test("a human's account: «@» only before a handle", () => {
  const said = (user) =>
    frameToText(
      {
        type: "message",
        id: "m-1",
        body: "слово",
        provenance: { auth: "oidc", user, from_person: true },
      },
      "",
      false,
    );
  assert.match(said("alari"), /человек @alari/, said("alari"));
  assert.match(said("@alari"), /человек @alari/, said("@alari"));
  const id = "9499a342-4b74-486f-848c-b7236b36384d";
  assert.match(said(id), new RegExp(`человек ${id}`), said(id));
  assert.doesNotMatch(said(id), /@/, said(id));
});

// LAB, live run 8.15.0: «человек @x (@x)» — the unnamed seat of a human repeats the account;
// each fact once (REALITY.md). A seat with a name is printed beside as before.
test("a human's word: the seat in brackets only when it says more than the account", () => {
  const said = (user, from_standing) =>
    frameToText(
      {
        type: "message",
        id: "m-2",
        body: "слово",
        provenance: { auth: "oidc", user, from_standing, from_person: true },
      },
      "",
      false,
    ).split("\n")[0];
  assert.equal(said("x", "@x"), "человек @x");
  assert.equal(said("@x", "@x"), "человек @x");
  assert.equal(said("x", "@x:window"), "человек @x (@x:window)");
  assert.equal(said("x", "window"), "человек @x (window)");
});
