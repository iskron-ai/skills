// A transient read failure at the wake gates does not end a sleeping run (graph @nks/nks-dev,
// node #14860): before waking, the tact checks the role node and the seat revoke's full history
// read — a one-off 503 of either answers role_unreadable / seat_history_unreadable, and the row
// sleeps on with the code named, its cursor, its parked seat and its word whole, the next
// successful tact waking it by the same word. A definitive refusal still ends the sleep.
// ISKRON_BRIDGE_PATH points the probes at another build.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const NAME = "dsh-wake-reads";
const SEAT = "11111111-1111-4111-8111-111111111111";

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
    line: { key: "probe-share", verdict: "partial" },
    payload: { verdict: "partial" },
  });
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const lines = (f) =>
  existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];
const pause = (ms) => new Promise((d) => setTimeout(d, ms));

/** A dsh run that stood a real seat through the daemon, ended its turn and sleeps parked. */
async function asleepSeated(t, n) {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-wake-reads-")));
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
    caseRoom: { status: "open", entries: [share(n, SEAT), inviteEntry(n)] },
    processes: () => lines(`${log}.procs`),
  });
  t.after(() => removeDir(box));
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  let seat;
  for (const end = Date.now() + 20_000; !seat && Date.now() < end;) {
    seat = lines(`${log}.seats`)[0]?.standing;
    if (!seat) await pause(100);
  }
  assert.ok(seat, `no seat stood: ${JSON.stringify(lines(`${log}.seats`))}`);
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  // Past the death window: a seat the window would close is closed by now.
  await pause(1500);
  const held = () =>
    [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === NAME).length;
  return { o, seat, held };
}

/** A dsh run whose turn ended without a real seat: the row sleeps, the wake gates run the same. */
async function asleep(t, n) {
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    caseRoom: { status: "open", entries: [share(n, SEAT), inviteEntry(n)] },
  });
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 30_000);
  return o;
}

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

test("wake gates: a one-off 503 of the role read keeps the sleep, the parked seat and its word", async (t) => {
  const n = 511;
  const { o, held } = await asleepSeated(t, n);
  const cursor = o.run(n).dormant.cursor;
  o.fake.state.roleStatus = 503;
  await o.fake.control({ ws_say: { name: NAME, text: "the owner's answer", id: "w-511" } });
  const out = await o.step();
  assert.match(out.out, new RegExp(`invite ${n}: role_unreadable`), out.out);
  assert.equal(o.run(n).state, "dormant", JSON.stringify(o.run(n)));
  assert.equal(o.run(n).why, "role_unreadable");
  assert.equal(o.run(n).dormant.cursor, cursor, "the cursor is untouched");
  assert.equal(o.run(n).dormant.seat_words ?? 0, 0, "the parked word is not taken off the park");
  assert.equal(held(), 1, "the park still holds the seat's socket");
  o.fake.state.roleStatus = 0;
  await said(o, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`));
  assert.equal(o.dshCalls().length, 2, "the same word wakes it on the next tact");
  assert.ok(o.dshCalls()[1].argv.includes("--session-id"), "the same dsh session continues");
});

test("wake gates: a one-off 503 of the seat history read keeps the sleep, the same word wakes it", async (t) => {
  const n = 521;
  const o = await asleep(t, n);
  await o.room("open", [
    share(n, SEAT),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: SEAT }),
  ]);
  // The first full history read (the pair check) passes; the role gate's own read 503s once.
  o.fake.state.fullHistoryRefuse = 2;
  const out = await o.step();
  assert.match(out.out, new RegExp(`invite ${n}: seat_history_unreadable`), out.out);
  assert.equal(o.run(n).state, "dormant", JSON.stringify(o.run(n)));
  assert.equal(o.run(n).why, "seat_history_unreadable");
  const said = await o.step();
  assert.match(said.out, new RegExp(`invite ${n}: dormant_woken_${n + 1}, launched`), said.out);
  assert.equal(o.run(n).why, undefined, "a successful wake leaves no old why behind");
  assert.equal(o.dshCalls().length, 2, "no continuation before the read answers");
});

test("wake gates: a definitive refusal still ends the sleep without a continuation", async (t) => {
  const n = 531;
  const o = await asleep(t, n);
  await o.room("open", [
    share(n, SEAT),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: SEAT }),
  ]);
  o.fake.state.roleNode = {
    seq: 931,
    node_type: "karta",
    is_active: false,
    manifested_as: "adhikarin",
    edges: [],
    neighbors: [],
  };
  const out = await o.step();
  assert.match(out.out, new RegExp(`invite ${n}: role_inactive`), out.out);
  assert.equal(o.run(n).state, "ended");
  assert.equal(o.run(n).why, "role_inactive");
  assert.equal(o.dshCalls().length, 1, "no continuation past a definitive refusal");
});
