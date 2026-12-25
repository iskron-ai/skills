// A word to the parked seat wakes the sleeping run; a case frame it merely sits for does not
// (graph @nks/nks-dev, node #14861): to_standing_id names the seat the frame is DELIVERED to,
// so a foreign progress, a joined, a left or a closing of the case counted as a word too. Now a
// case frame counts only by the shared addressing rule (addressed.ts, #6574) — a said, an ask,
// an answer or an errand's end addressed to the seat wakes it; the case's own closing the tact
// judges by the journal, and a word in flight wakes by its body alone, exactly once. The frame
// is spooled either way; only the count changes. ISKRON_BRIDGE_PATH points the probes at
// another build.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { invite, leadingDsh, REALM, ROOM } from "./dsh-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const NAME = "dsh-park-words";
/** The initial room entries' seat — replaced by the real standing id once the seat stands. */
const SEAT_PLACEHOLDER = "11111111-1111-4111-8111-111111111111";

const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: LEAD,
  author: "@tester:lead",
  payload: {},
  ...extra,
});
const share = (n, seat) =>
  entry(n - 1, "progress", {
    author_standing_id: seat,
    line: {
      key: "probe-share",
      verdict: "partial",
      due: new Date(Date.now() + 60 * 60_000).toISOString(),
    },
    payload: { verdict: "partial" },
  });
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const lines = (f) =>
  existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const pause = (ms) => new Promise((d) => setTimeout(d, ms));

/** A dsh run that stood a real seat through the daemon, ended its turn and sleeps parked. */
async function asleepSeated(t, n) {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-park-words-")));
  const log = join(box, "dsh.log");
  const o = await leadingDsh(t, {
    env: {
      FAKE_DSH_HOLD_MS: "1500",
      FAKE_DSH_SEAT: "1",
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_SEAT_NAME: NAME,
      FAKE_HEADLESS_LOG: log,
      ISKRON_BRIDGE_DEATH_MS: "300",
    },
    caseRoom: { status: "open", entries: [share(n, SEAT_PLACEHOLDER), inviteEntry(n)] },
    processes: () => lines(`${log}.procs`),
  });
  t.after(() => removeDir(box));
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  let standing;
  for (const end = Date.now() + 20_000; !standing && Date.now() < end;) {
    standing = lines(`${log}.seats`)[0]?.standing;
    if (!standing) await pause(100);
  }
  assert.ok(standing, `no seat stood: ${JSON.stringify(lines(`${log}.seats`))}`);
  await o.room("open", [share(n, standing), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === standing, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await pause(1500);
  const held = () =>
    [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === NAME).length;
  return {
    o,
    seat: { id: standing, address: lines(`${log}.seats`)[0]?.seatName ?? NAME },
    held,
  };
}

/** A case frame in the wire form (#5893), delivered to the parked seat. */
const frame = (n, kind, seat, { fields = {}, line = {}, envelope = {}, body = "" } = {}) => ({
  type: "message",
  id: `pw-${n}`,
  room: { id: ROOM, seq: 7, realm: REALM, zachin: "probe", status: "open" },
  entry_id: n,
  event_kind: `room.${kind}`,
  to_standing_id: seat.id,
  to_standing: seat.address,
  line: {
    entry_id: n,
    at: "2026-12-24T12:00:00Z",
    kind,
    key: kind,
    author: { kind: "standing", standing: "@tester:lead", name: "lead", karta: { seq: 931 } },
    fields,
    ...line,
  },
  body,
  provenance: { from_standing: "@tester:lead", from_karta_seq: 931, auth: "pat", via: "room" },
  ...envelope,
});
/** The frames the seat merely sits for: another seat's rows and the case's own closing. */
const foreignRows = (n, seat) => [
  frame(n, "progress", seat, { line: { key: "probe-share", verdict: "ok", done: "done" } }),
  frame(n + 1, "joined", seat, { fields: { standing: { id: OTHER } } }),
  frame(n + 2, "left", seat, { fields: { standing: { id: OTHER }, reason: "leave" } }),
  frame(n + 3, "closing", seat, {
    line: { key: "closing" },
    fields: {
      evidence: [n],
      ends_at: "2026-12-24T12:05:00Z",
      may_object: [{ id: seat.id, standing: seat.address, name: NAME }],
    },
  }),
];

/** Steps until a tact says `re`; the whole said on a miss. */
async function said(o, re, ms = 30_000) {
  let out = "";
  for (const end = Date.now() + ms; Date.now() < end;) {
    out += (await o.step()).out;
    if (re.test(out)) return out;
    await pause(300);
  }
  assert.match(out, re);
}

test("park words: another seat's rows and the case's own closing do not raise the continuation", async (t) => {
  const n = 411;
  const { o, seat, held } = await asleepSeated(t, n);
  assert.equal(held(), 1, "the daemon holds the parked seat's socket");
  for (const f of foreignRows(n, seat))
    await o.fake.control({ ws_send_name: { name: NAME, text: JSON.stringify(f) } });
  let out = "";
  for (let i = 0; i < 3; i++) out += (await o.step()).out;
  assert.doesNotMatch(out, /dormant_woken/, out);
  assert.equal(o.run(n).state, "dormant", JSON.stringify(o.run(n)));
  assert.equal(o.dshCalls().length, 1, "no continuation for rows not addressed to the seat");
});

test("park words: a said addressed to the seat wakes it, and so does the end of its errand", async (t) => {
  const n = 421;
  const { o, seat } = await asleepSeated(t, n);
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n, "said", seat, {
          line: { key: "said", fields: { to: { id: seat.id, standing: seat.address } } },
          body: "a word to the seat",
        }),
      ),
    },
  });
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 2, "the said wakes the continuation");
  await o.until(n, (r) => r.state === "dormant", 40_000);
  // The end of the work the seat gave out (errand.ts): a progress of ok on its card.
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n + 1, "progress", seat, {
          line: { key: "probe-share", verdict: "ok", done: "the errand is done" },
          envelope: { errand: { asker: { id: seat.id, standing: seat.address }, ask: "42" } },
        }),
      ),
    },
  });
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 3, "the errand's end wakes it again");
});

test("park words: an ask to the seat wakes it, and so does an answer to it", async (t) => {
  const n = 431;
  const { o, seat } = await asleepSeated(t, n);
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n, "ask", seat, {
          line: {
            key: "ask-1",
            done: "the question",
            fields: {
              to: {
                karta: { seq: 931, name: "Прораб" },
                standing: { id: seat.id, standing: seat.address },
              },
            },
          },
        }),
      ),
    },
  });
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 2, "the ask wakes the continuation");
  await o.until(n, (r) => r.state === "dormant", 40_000);
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n + 1, "answer", seat, {
          line: {
            key: "ask-1",
            refers_to: n,
            done: "the answer",
            fields: { to: { id: seat.id, standing: seat.address }, choice: "yes" },
          },
          envelope: { in_reply_to: n },
        }),
      ),
    },
  });
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 3, "the answer wakes it again");
});

test("park words: a word in flight wakes by its body alone, exactly once", async (t) => {
  const n = 441;
  const { o, seat } = await asleepSeated(t, n);
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n, "said", seat, {
          line: {
            key: "said",
            fields: { to: { id: seat.id, standing: seat.address }, kind: "text" },
          },
          envelope: { body_pending: true },
        }),
      ),
    },
  });
  let out = "";
  for (let i = 0; i < 2; i++) out += (await o.step()).out;
  assert.doesNotMatch(out, /dormant_woken/, out);
  assert.equal(o.run(n).state, "dormant", "a said without its body is not a word yet");
  assert.equal(o.dshCalls().length, 1);
  await o.fake.control({
    ws_send_name: {
      name: NAME,
      text: JSON.stringify(
        frame(n + 1, "body", seat, {
          line: { refers_to: n, fields: {}, done: "the text of the word" },
          envelope: {
            in_reply_to: n,
            in_reply_to_from: { standing: "@tester:lead", name: "lead" },
            word: {
              entry_id: n,
              line: {
                entry_id: n,
                kind: "said",
                fields: { kind: "text" },
                done: "the text of the word",
              },
            },
          },
          body: "the text of the word",
        }),
      ),
    },
  });
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 2, "the body wakes once");
});
