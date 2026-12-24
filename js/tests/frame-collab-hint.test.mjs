// The hints a frame's text carries (graph @nks/nks-dev, #14848): a session that shows the
// secretary in place of the case tools is told of iskron_collab with the same case and record;
// an ordinary session's hints stay as they were. The mark is the bridge's (bridge/complete.ts);
// its half against a live bridge and watchdog — collab-stage2.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";

import { setCompactCounts } from "../shared/frame-format.ts";
import { layoutText } from "../shared/frame-layout.ts";
import { batchHead, caseCountLines, frameToText } from "../shared/frame-text.ts";
import { setLang } from "../shared/lang.ts";
import { quiet } from "../shared/quietframe.ts";
import { staleBatch } from "../shared/stalebatch.ts";
import { closing, directWord, ME_ID, progress, ROOM } from "./room-frames.mjs";

const REALM = "@nks/nks-dev";
const narrow = (f) => ({ ...f, "iskron/collab": true });
const inCase = (f, seq = 7) => ({
  ...f,
  id: `${f.id}-${seq}`,
  room: { ...ROOM, id: `r-${seq}`, seq, realm: REALM },
});
const mayObject = () => {
  const f = inCase(closing());
  f.to_standing_id = ME_ID;
  f.line.fields.may_object = [{ id: ME_ID }];
  return f;
};
const word = () => ({
  ...directWord("w-1"),
  realm: REALM,
  provenance: { via: "karta", from_standing: "@boris:probe", from_karta_seq: 48 },
});
const noCursor = () => {
  const f = inCase(progress());
  delete f.entry_id;
  delete f.line.entry_id;
  return f;
};

/** Each hint: its text over a frame's marking, what an ordinary and a narrow session read. */
const HINTS = [
  [
    "reply to a direct word",
    (m) => frameToText(m(word()), ""),
    'iskron_channel(action="send", realm=@nks/nks-dev, karta=48, standing=@boris:probe, in_reply_to=w-1, text=…)',
    [`realm="${REALM}"`, "@boris:probe", "#48", "w-1"],
  ],
  [
    "one case's records",
    (m) => batchHead([m(inCase(progress(44)))]),
    `iskron_case(realm="${REALM}", action="history", room="7", since="43")`,
    [`realm="${REALM}"`, 'room="7"', "[43]"],
  ],
  [
    "several cases' records",
    (m) => batchHead([m(inCase(progress(44))), m(inCase(progress(45), 8))]),
    'iskron_case(realm=R, action="history", room="N", since="S")',
    ["realm=R", 'room="N"', "[S]"],
  ],
  ["my cases", (m) => batchHead([m(noCursor())]), 'iskron_case(action="mine")', []],
  [
    "my cases under a cut batch",
    (m) => caseCountLines([m(inCase(progress(44)))], true).join("\n"),
    'iskron_case(action="mine")',
    [],
  ],
  [
    "objecting to a closing",
    (m) => frameToText(m(mayObject()), ""),
    `iskron_case(action="object", in_reply_to=${closing().entry_id ?? closing().line.entry_id})`,
    [`realm="${REALM}"`, 'room="7"', `[${closing().entry_id ?? closing().line.entry_id}]`],
  ],
  [
    "the background line of the sections layout",
    (m) => layoutText([m(inCase(progress(44)))]),
    'iskron_case(action="history", room, since)',
    ["since 43"],
  ],
];

for (const lang of ["ru", "en"])
  for (const [name, text, raw, address] of HINTS)
    test(`${lang}: ${name} — by the tools the session shows`, () => {
      setLang(lang);
      const usual = text((f) => f);
      assert.ok(usual.includes(raw), usual);
      assert.doesNotMatch(usual, /iskron_collab/);
      const told = text(narrow);
      assert.match(told, /iskron_collab\(/);
      assert.doesNotMatch(told, /iskron_(case|channel)/);
      for (const part of address) assert.ok(told.includes(part), `${part} in: ${told}`);
    });

test("counts pointing to the secretary are still no address to the seat", () => {
  for (const lang of ["ru", "en"])
    for (const compact of [true, false]) {
      setLang(lang);
      setCompactCounts(compact);
      const one = [narrow(inCase(progress(44)))];
      const two = [...one, narrow(inCase(progress(45), 8))];
      for (const text of [
        batchHead(one),
        batchHead(two),
        batchHead([narrow(noCursor())]),
        caseCountLines(two, true).join("\n"),
        staleBatch(two, () => false).text,
      ])
        assert.ok(quiet(text), `${lang} compact=${compact}: ${text}`);
      assert.ok(!quiet(frameToText(narrow(word()), "")));
    }
  setCompactCounts(true);
});
