// Probes for the text of the bridge's own BB tell (graph @nks/nks-dev, #14772, #13681): BB shows
// it as the human's message, so records of one case go as one line with the call that reads them —
// only where this session has that call; what no call reads back goes whole.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { tellText } from "../bridge/bbtext.ts";
import { readArgs, setConfig } from "../bridge/config.ts";
import { tool } from "../delivery/index.ts";
import { setLang } from "../shared/lang.ts";
import { newScope, runIn } from "../shared/scope.ts";
import { wakePartsText } from "../shared/wakeparts.ts";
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

const ONE_CASE = [[parts(word(48))], [parts(word(50)), parts(word(48))]];

test("records of one case in a full session: one line with the case and the call that reads all of them", () => {
  for (const [given, since] of [
    [ONE_CASE[0], 47],
    [ONE_CASE[1], 47],
  ]) {
    const text = tellText(given);
    assert.ok(!text.includes("\n"), text);
    assert.ok(text.includes("№7") && !text.includes("слово 48"), text);
    assert.ok(text.includes(`realm="${MY_REALM}"`) && text.includes('room="7"'), text);
    assert.match(text, new RegExp(`since="${since}"`), text);
  }
});

/**
 * What a session launched with `argv` is told for `given`, beside the whole text of the same
 * records. The session's configuration is read from its argv as the bridge reads its own, and
 * lives in a scope of its own (as a daemon's session does): nothing of it stays in this process.
 */
function toldIn(argv, given) {
  const scope = newScope(
    "bb-text",
    { env: {}, cwd: process.cwd(), pid: process.pid, path: "" },
    () => true,
  );
  return runIn(scope, () => {
    setConfig(
      readArgs([
        "http://127.0.0.1:9/mcp",
        "--no-browser",
        "--auth-dir",
        join(tmpdir(), "bb-text-no-grant"),
        ...argv,
      ]),
    );
    setLang("ru");
    return { text: tellText(given), whole: wakePartsText(given) };
  });
}

// The line names a call: a session that cannot make it gets the records whole (#14772).
for (const [session, argv] of [
  ["a profile with the mediators only", ["--capabilities", "oracle,collab"]],
  ["a tool set without the case tool", ["--tools", "iskron_orient,iskron_look"]],
])
  test(`records of one case in ${session}: told whole, with the bodies, no call it cannot make`, () => {
    for (const given of ONE_CASE) {
      const { text, whole } = toldIn(argv, given);
      assert.equal(text, whole, "the whole text, not the line");
      assert.ok(
        text.includes("слово 48") && text.includes("вторая строка"),
        `with the body: ${text}`,
      );
      assert.ok(!text.includes(tool("case")), `no call to the case tool: ${text}`);
    }
  });

test("after those sessions a full one is still told the one line with the call", () => {
  const line = (text) =>
    assert.ok(
      !text.includes("\n") &&
        text.includes(tool("case")) &&
        text.includes('room="7"') &&
        !text.includes("слово 48"),
      text,
    );
  line(tellText(ONE_CASE[0])); // this process, where no session left its configuration
  line(toldIn([], ONE_CASE[0]).text); // launched with no narrowing at all
});

test("what no call reads back goes whole: a word outside a case, a bare line, two cases", () => {
  const direct = directWord();
  assert.ok(tellText([parts(direct)]).includes(direct.body), "a channel word");
  assert.ok(tellText([parts(word(48), direct)]).includes("вторая строка"), "beside a record");
  assert.ok(tellText([{ frames: [word(48)], raw: ["bare"] }]).includes("bare"), "a bare line");
  const two = tellText([parts(word(48), word(5, 8))]);
  assert.ok(two.includes("слово 48") && two.includes("слово 5"), two);
});
