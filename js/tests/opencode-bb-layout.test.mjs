// In a BB thread the OpenCode plugin lays its frames out in sections, as the BB plugin does for a
// harness without its own hearing (graph @nks/nks-dev, #14555); outside BB the text is as before.
// Fake bridge, stand-in context (opencode-kit.mjs).
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { FRAME_MARK } from "../delivery/index.ts";
import { quiet } from "../shared/quietframe.ts";
import { marked } from "../shared/turnend.ts";
import { delay, plugin, SANDBOX, until } from "./opencode-kit.mjs";
import { ME, ME_ID, PLATFORM, progress, roomFrame } from "./room-frames.mjs";

const FAKE_BRIDGE = join(dirname(fileURLToPath(import.meta.url)), "fake-bridge.mjs");
const seat = { realm: "@nks/nks-dev", karta_seq: 931 };
const cards = { my_open_cards: { count: 0, oldest_at: null, items: [] } };
const word = (entry_id) => ({
  ...roomFrame("said", {
    entry_id,
    stack: "defer",
    fields: { to: { id: ME_ID, standing: ME } },
    envelope: { addressee: ME },
    body: `слово ${entry_id}`,
  }),
  ...seat,
  ...cards,
});
const taken = {
  ...roomFrame("taken", { entry_id: 20, author: PLATFORM, envelope: { in_reply_to: 9 } }),
  in_reply_to_from: { id: ME_ID, standing: ME },
  ...seat,
  ...cards,
};

async function seated(name, env) {
  const [log, events, reply] = ["log", "events", "reply"].map((x) => join(SANDBOX, `${name}.${x}`));
  for (const f of [log, events, reply]) writeFileSync(f, "");
  const rec = await plugin(
    { ISKRON_BRIDGE_PATH: FAKE_BRIDGE, FB_LOG: log, FB_REPLY: reply, FB_EVENTS: events, ...env },
    { sessions: [{ id: name, location: { directory: "/work/bb" } }] },
  );
  await until(() => rec.tools().size === 3, "the server's tools", 8000);
  await rec.call("iskron_channel", { action: "connect" }, name);
  const pid = Number(readFileSync(log, "utf8").trim().split("\n")[0].split(/\s+/)[1]);
  const lay = (...frames) =>
    appendFileSync(
      `${events}.${pid}`,
      frames
        .map((frame) => JSON.stringify({ kind: "frame", frame, raw: JSON.stringify(frame) }) + "\n")
        .join(""),
    );
  return { rec, lay };
}

test("in a BB thread: a taken call prompts nothing, the words after it come as one laid-out frame", async (t) => {
  const { rec, lay } = await seated("bbsect", { BB_THREAD_ID: "thr_probe" });
  t.after(() => rec.stop());
  lay(taken);
  await delay(600);
  assert.deepEqual(rec.prompts, [], "a launch's step opened a turn");
  lay(word(21), progress(22), word(23));
  await until(() => rec.prompts.length > 0, "the wake");
  const { text } = rec.prompts[0];
  assert.ok(text.startsWith(`[iskron · @nks/nks-dev · ${ME} (#931)]\n\n📬 Тебе в делах\n`), text);
  assert.match(text, /№7 «Стенд» \[20\.\.23\]\n\[21\][^]*\n\[23\]/, text);
  assert.match(text, /🔇 фоном \(тебе 0\): №7 \+2 \(since 19\)/, text);
  assert.ok(!text.includes("карточек") && !text.includes("iskron_case("), text);
  assert.ok(marked(text) && !quiet(text), "the turn's end knows it for a frame");
});

test("outside BB the frame keeps its text", async (t) => {
  const { rec, lay } = await seated("bbplain", {});
  t.after(() => rec.stop());
  lay(word(31));
  await until(() => rec.prompts.length > 0, "the wake");
  assert.ok(rec.prompts[0].marked, `under ${FRAME_MARK}`);
  assert.match(rec.prompts[0].text, /^№7 .*: записей 1, тебе 1; целиком/);
});
