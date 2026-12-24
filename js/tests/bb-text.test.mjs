// Probes for the text of the bridge's own BB tell (graph @nks/nks-dev, #14772, #13681): BB shows
// it as the human's message, so records of one case go as one line with the call that reads them;
// what no call reads back goes whole.
import assert from "node:assert/strict";
import { test } from "node:test";

import { tellText } from "../bridge/bbtext.ts";
import { setLang } from "../shared/lang.ts";
import { directWord, ME, ME_ID, MY_KARTA, MY_REALM, ROOM, roomFrame } from "./room-frames.mjs";

setLang("ru");
const word = (entry_id, seq = 7) => ({
  ...roomFrame("said", {
    entry_id,
    fields: { to: { id: ME_ID, standing: ME } },
    envelope: { addressee: ME },
    body: `слово ${entry_id}\nвторая строка`,
  }),
  realm: MY_REALM,
  karta_seq: MY_KARTA,
  id: `f-${seq}-${entry_id}`,
  room: { ...ROOM, id: `r-${seq}`, seq, realm: MY_REALM },
});
const parts = (...frames) => ({ frames, raw: [] });

test("records of one case: one line with the case and the call that reads all of them", () => {
  for (const [given, since] of [
    [[parts(word(48))], 47],
    [[parts(word(50)), parts(word(48))], 47],
  ]) {
    const text = tellText(given);
    assert.ok(!text.includes("\n"), text);
    assert.ok(text.includes("№7") && !text.includes("слово 48"), text);
    assert.ok(text.includes(`realm="${MY_REALM}"`) && text.includes('room="7"'), text);
    assert.match(text, new RegExp(`since="${since}"`), text);
  }
});

test("what no call reads back goes whole: a word outside a case, a bare line, two cases", () => {
  const direct = directWord();
  assert.ok(tellText([parts(direct)]).includes(direct.body), "a channel word");
  assert.ok(tellText([parts(word(48), direct)]).includes("вторая строка"), "beside a record");
  assert.ok(tellText([{ frames: [word(48)], raw: ["bare"] }]).includes("bare"), "a bare line");
  const two = tellText([parts(word(48), word(5, 8))]);
  assert.ok(two.includes("слово 48") && two.includes("слово 5"), two);
});
