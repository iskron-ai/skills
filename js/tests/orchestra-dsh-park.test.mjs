// A sleeping dsh run hears its seat (graph @nks/nks-dev, #13573, #13572, #10995; case №6685,
// 20.12): the run ended its turn on a question to its owner, its seat left with the process, and
// the owner's channel word went to a seat nobody heard. Now the daemon parks the seat of its own
// dsh run at the session's end (dshpark.ts): the seat stays held — no end notice, no revoke — a
// word to it wakes the continuation on the same seat, and the word reaches it from the spool.
// And a seat gone with its ownerless invite withdrawn ends the sleep: no wake into a spent pair.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BUILT_BRIDGE } from "./built.mjs";
import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";
import { innerSeat } from "./fake-seat.mjs";
import { removeDir } from "./teardown-kit.mjs";

const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const KARTA = "r5#931";
const LEAD = "r5/s804";
const NAME = "dsh-probe";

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

/** A dsh run that stood a real seat through the daemon, ended its turn and sleeps. */
async function asleepSeated(t, n) {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-dsh-park-")));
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
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
    processes: () => lines(`${log}.procs`),
  });
  t.after(() => removeDir(box));
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  // As LAB's api: the dead session's notice keeps the seat waiting for its holder.
  o.fake.state.endVest = true;
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  let seat;
  for (const end = Date.now() + 20_000; !seat && Date.now() < end;) {
    seat = lines(`${log}.seats`)[0]?.standing;
    if (!seat) await new Promise((d) => setTimeout(d, 100));
  }
  assert.ok(seat, `no seat stood: ${JSON.stringify(lines(`${log}.seats`))}`);
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  // Past the death window: a seat the window would close is closed by now.
  await new Promise((d) => setTimeout(d, 1500));
  return { o, seat, seats: () => lines(`${log}.seats`) };
}

const heldSockets = (o) =>
  [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === NAME).length;
const notices = (o) => o.fake.state.endEvents.filter((e) => e.event === "session_ended");

async function wokenOnSeat(o, n, seat, seats, send) {
  await send();
  let out = "";
  for (const end = Date.now() + 20_000; Date.now() < end;) {
    out = (await o.step()).out;
    if (new RegExp(`invite ${n}: dormant_woken_seat_1, launched`).test(out)) break;
    await new Promise((d) => setTimeout(d, 300));
  }
  assert.match(out, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`), out);
  const calls = o.dshCalls();
  assert.equal(calls.length, 2);
  assert.ok(calls[1].argv.includes("--session-id"), "the same dsh session continues");
  // The continuation stands on the same seat, and the parked word comes to it from the spool.
  for (const end = Date.now() + 20_000; seats().length < 2 && Date.now() < end;)
    await new Promise((d) => setTimeout(d, 100));
  assert.equal(seats()[1]?.standing, seat, JSON.stringify(seats()));
  for (const end = Date.now() + 10_000; Date.now() < end;) {
    if (/handover spool: 1 frame\(s\)/.test(o.daemonLog())) break;
    await new Promise((d) => setTimeout(d, 100));
  }
  assert.match(o.daemonLog(), /handover spool: 1 frame\(s\)/, "the word reached the continuation");
}

test("dsh park: the sleeping run's seat stays held — no end notice, no revoke from our side", async (t) => {
  const n = 401;
  const { o, seat } = await asleepSeated(t, n);
  assert.equal(heldSockets(o), 1, "the daemon still holds the seat's socket");
  assert.deepEqual(notices(o), [], "no end notice for the seat");
  assert.deepEqual(
    o.fake.state.orders.human.filter(
      (h) => h.method === "DELETE" && h.id === innerSeat(o.fake, seat),
    ),
    [],
    "no revoke",
  );
  assert.equal(o.run(n).state, "dormant");
});

test("dsh park: a channel word to the sleeping seat raises the continuation on the same seat", async (t) => {
  const n = 411;
  const { o, seat, seats } = await asleepSeated(t, n);
  await wokenOnSeat(o, n, seat, seats, () =>
    o.fake.control({ ws_say: { name: NAME, text: "the owner's answer", id: "w-411" } }),
  );
});

test("dsh park: a platform wake frame of the case addressed to the seat wakes it the same way", async (t) => {
  const n = 421;
  const { o, seat, seats } = await asleepSeated(t, n);
  const frame = {
    type: "message",
    id: "wake-421",
    room: ROOM,
    entry_id: n + 1,
    received_at: new Date().toISOString(),
    content_type: "text/plain",
    to_standing_id: seat,
    body: "wake-up: a word in the case for you",
    provenance: { via: "room" },
  };
  await wokenOnSeat(o, n, seat, seats, () =>
    o.fake.control({ ws_send_name: { name: NAME, text: JSON.stringify(frame) } }),
  );
});

test("dsh park: a revoked seat ends the sleep — nothing wakes into it", async (t) => {
  const n = 431;
  const { o } = await asleepSeated(t, n);
  await o.fake.control({ ws_close_name: { name: NAME, code: 4001, reason: "revoked:person" } });
  for (const end = Date.now() + 20_000; o.run(n).state !== "ended" && Date.now() < end;) {
    await new Promise((d) => setTimeout(d, 300));
    await o.step();
  }
  const ended = o.run(n);
  assert.equal(ended.why, "dormant_seat_stopped", JSON.stringify(ended));
  await o.fake.control({ ws_say: { name: NAME, text: "too late", id: "w-431" } });
  await o.step();
  assert.equal(o.dshCalls().length, 1, "no continuation");
});

// PR #1096 review: a run that ends with no own revoke due (here its seat never bound to the row)
// dropped its park by closing the socket alone — the seat stayed on the server with no holder.
// Now the dropped park ends the seat by its own token.
test("dsh park: a run over with no revoke due ends its parked seat on the server, never leaves it hanging", async (t) => {
  const n = 471;
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-dsh-park-")));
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
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
    processes: () => lines(`${log}.procs`),
  });
  t.after(() => removeDir(box));
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];
  o.fake.state.endVest = true;
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  // No raised signal is folded: the row never learns its seat, and ends at the exit.
  await o.until(n, (r) => r.state === "ended", 30_000);
  for (const end = Date.now() + 20_000; Date.now() < end;) {
    if (notices(o).some((e) => e.reason === "harness_session_deleted") && !heldSockets(o)) break;
    await new Promise((d) => setTimeout(d, 200));
  }
  assert.ok(
    notices(o).some((e) => e.reason === "harness_session_deleted"),
    `the seat ended by its token: ${JSON.stringify(o.fake.state.endEvents)}`,
  );
  assert.equal(heldSockets(o), 0, "nobody holds a seat that is left on the server");
});

// PR #1096 review: at most one continuation in flight per run — words arriving together, or
// while the continuation runs, reach that one continuation and never raise a second.
test("dsh park: two wake frames in quick succession raise one continuation", async (t) => {
  const n = 481;
  const { o, seat, seats } = await asleepSeated(t, n);
  await o.fake.control({ ws_say: { name: NAME, text: "first", id: "w-481a" } });
  await o.fake.control({ ws_say: { name: NAME, text: "second", id: "w-481b" } });
  let out = "";
  for (const end = Date.now() + 20_000; Date.now() < end;) {
    out += (await o.step()).out;
    if (/dormant_woken_seat_/.test(out)) break;
    await new Promise((d) => setTimeout(d, 300));
  }
  assert.match(out, new RegExp(`invite ${n}: dormant_woken_seat_2, launched`), out);
  // Steps while the continuation runs and after it sleeps again raise nothing more.
  for (let i = 0; i < 4; i++) {
    await o.step();
    await new Promise((d) => setTimeout(d, 600));
  }
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await o.step();
  assert.equal(o.dshCalls().length, 2, "one continuation for both words");
  assert.equal(seats()[1]?.standing, seat);
});

/** The answers the api took for an order, in order of arrival. */
const acksOf = (o, id) => o.fake.state.orders.acks.filter((a) => a.id === id && !a.dropped);
const seatLive = (o, seat) =>
  [...o.fake.state.channels.values()].some((c) =>
    [...c.places.values()].some((p) => p.standing_id === innerSeat(o.fake, seat)),
  );
async function settled(o, ok, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (ok()) return true;
    await new Promise((d) => setTimeout(d, 200));
  }
  return ok();
}

// LAB 8.38.1, T8-live3: an order on a parked seat was laid 201, the park only let its socket go,
// the order stayed issued and the seat live. The park is the holder: it carries the order as a
// live bridge does (#7519) — accepted, the vest by the seat's token, stopped; the seat ends.
test("dsh park: a stop order on the parked seat is carried — confirmed stopped, the seat ended, the run ended", async (t) => {
  const n = 491;
  const { o, seat } = await asleepSeated(t, n);
  await o.fake.control({
    stop_order: { id: "ord-park", standing_id: seat, realm: "@nks/nks-dev", karta_seq: 931 },
  });
  const done = await settled(o, () => acksOf(o, "ord-park").some((a) => a.state === "stopped"));
  assert.ok(done, `the order answered: ${JSON.stringify(o.fake.state.orders.acks)}`);
  assert.deepEqual(
    acksOf(o, "ord-park").map((a) => a.state),
    ["accepted", "stopped"],
  );
  assert.equal(o.fake.state.orders.list.get("ord-park").state, "stopped");
  assert.equal(seatLive(o, seat), false, "the seat is off the board");
  assert.ok(
    o.fake.state.endEvents.some((e) => String(e.reason ?? "").startsWith("main_seat_hold_ended")),
    `the session's end said by the seat's token: ${JSON.stringify(o.fake.state.endEvents)}`,
  );
  for (const end = Date.now() + 20_000; o.run(n).state !== "ended" && Date.now() < end;) {
    await o.step();
    await new Promise((d) => setTimeout(d, 300));
  }
  assert.equal(o.run(n).state, "ended");
  assert.equal(o.dshCalls().length, 1, "no continuation");
});

// LAB 8.38.1, T8-live2: `stop <seat>` returned exit 1 — the sleeping seat was «absent from its
// local session list». The machine's inventory names parked seats too; the order goes and the
// park carries it.
test("dsh park: the human's `stop <seat>` finds the parked seat and the park carries the order", async (t) => {
  const n = 495;
  const { o, seat } = await asleepSeated(t, n);
  const { spawn } = await import("node:child_process");
  const run = spawn(
    process.env.ISKRON_NODE || process.execPath,
    [BRIDGE, "stop", NAME, "--auth-dir", o.dir, "--lang", "en"],
    { env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1" }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let out = "";
  let err = "";
  run.stdout.on("data", (c) => (out += c));
  run.stderr.on("data", (c) => (err += c));
  const code = await new Promise((r) => run.once("exit", r));
  assert.equal(code, 0, `stop: ${out}${err}`);
  const posts = o.fake.state.orders.human.filter(
    (h) => h.method === "POST" && h.id === innerSeat(o.fake, seat),
  );
  assert.equal(posts.length, 1, JSON.stringify(o.fake.state.orders.human));
  const id = [...o.fake.state.orders.list.values()].find(
    (x) => x.standing_id === innerSeat(o.fake, seat),
  )?.id;
  const done = await settled(o, () => acksOf(o, id).some((a) => a.state === "stopped"));
  assert.ok(done, `the order answered: ${JSON.stringify(o.fake.state.orders.acks)}`);
  assert.equal(seatLive(o, seat), false, "the seat is off the board");
});

// PR #1097 review 1: a parked seat's snapshot named no address, so `stop @handle:name` exited 1
// «owner cannot be checked». The parked seat carries its address as the live session did.
test("dsh park: `stop @handle:name` finds the parked seat by its address and the park carries the order", async (t) => {
  const n = 497;
  const { o, seat } = await asleepSeated(t, n);
  const { spawn } = await import("node:child_process");
  const run = spawn(
    process.env.ISKRON_NODE || process.execPath,
    [BRIDGE, "stop", `@tester:${NAME}`, "--auth-dir", o.dir, "--lang", "en"],
    { env: { ...process.env, ISKRON_BRIDGE_NO_UPDATE: "1" }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let out = "";
  run.stdout.on("data", (c) => (out += c));
  run.stderr.on("data", (c) => (out += c));
  const code = await new Promise((r) => run.once("exit", r));
  assert.equal(code, 0, `stop: ${out}`);
  const id = [...o.fake.state.orders.list.values()].find(
    (x) => x.standing_id === innerSeat(o.fake, seat),
  )?.id;
  const done = await settled(o, () => acksOf(o, id).some((a) => a.state === "stopped"));
  assert.ok(done, `the order answered: ${JSON.stringify(o.fake.state.orders.acks)}`);
  assert.equal(seatLive(o, seat), false, "the seat is off the board");
});

// PR #1097 review 3: a stop frame of another seat on the park's channel locked the park's own end
// for 60 s and marked the row order_carried. Another seat's order is none of the park's.
test("dsh park: another seat's stop frame locks nothing — the sleep's own end still ends the seat by its token", async (t) => {
  const n = 499;
  const { o, seat } = await asleepSeated(t, n);
  const foreign = {
    type: "stop",
    order_id: "ord-other",
    standing_id: "r5/s899",
    reason_code: "person_request",
    by: "person",
    issued_at: new Date().toISOString(),
    ack_window_seconds: 60,
  };
  await o.fake.control({ ws_send_name: { name: NAME, text: JSON.stringify(foreign) } });
  await new Promise((d) => setTimeout(d, 500));
  // The agent's own leave ends the sleep: its seat goes by the park's own token, unlocked.
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "left", { author_standing_id: seat, payload: { reason: "leave" } }),
  ]);
  for (const end = Date.now() + 20_000; o.run(n).state !== "ended" && Date.now() < end;) {
    await o.step();
    await new Promise((d) => setTimeout(d, 300));
  }
  assert.equal(o.run(n).why, "dormant_seat_left");
  const ended = await settled(o, () => !!o.run(n).own_revoke && o.run(n).own_revoke !== "due");
  assert.ok(ended, JSON.stringify(o.run(n)));
  assert.notEqual(o.run(n).own_revoke, "order_carried", "no order of this seat was carried");
  assert.ok(
    notices(o).some((e) => e.reason === "harness_session_deleted"),
    `the seat ended by its token: ${JSON.stringify(o.fake.state.endEvents)}`,
  );
  assert.equal(acksOf(o, "ord-other").length, 0, "another seat's order is not answered");
});

// Review of 7ac5dc63, finding 3: the carrying lock counted from the order's issued_at alone, so a
// frame that came later than its window (a resend after a reconnect) locked nothing, and the
// sleep's own end ended the seat by its token while the order was still being carried.
test("dsh park: a late stop frame still locks the park's own end while the order is carried", async (t) => {
  const n = 503;
  const { o, seat } = await asleepSeated(t, n);
  // The frame alone (the account's order list does not show it to the tact: a hand's stop read
  // there ends the row by its own path); its accepted answer is held, so the order stays in flight.
  await o.fake.control({ orders_ack_delay: { accepted: 15000 } });
  const late = {
    type: "stop",
    order_id: "ord-late",
    standing_id: seat,
    reason_code: "person_request",
    by: "person",
    issued_at: new Date(Date.now() - 3600_000).toISOString(),
    ack_window_seconds: 60,
  };
  await o.fake.control({ ws_send_name: { name: NAME, text: JSON.stringify(late) } });
  await new Promise((d) => setTimeout(d, 500));
  // The agent's own leave ends the sleep while the order is in flight.
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "left", { author_standing_id: seat, payload: { reason: "leave" } }),
  ]);
  for (const end = Date.now() + 12_000; o.run(n).state !== "ended" && Date.now() < end;) {
    await o.step();
    await new Promise((d) => setTimeout(d, 500));
  }
  assert.equal(o.run(n).why, "dormant_seat_left");
  // The sleep's end asks the park to end the seat; the order is still in flight (accepted held).
  const asked = await settled(o, () => !!o.run(n).own_revoke && o.run(n).own_revoke !== "due");
  assert.ok(asked, JSON.stringify(o.run(n)));
  assert.equal(o.run(n).own_revoke, "order_carried", "the carried order locks the park's own end");
  assert.ok(
    !notices(o).some((e) => e.reason === "harness_session_deleted"),
    `no end by the park's own token over the carried order: ${JSON.stringify(o.fake.state.endEvents)}`,
  );
  const done = await settled(
    o,
    () => acksOf(o, "ord-late").some((a) => a.state === "stopped"),
    30_000,
  );
  assert.ok(done, `the order carried: ${JSON.stringify(o.fake.state.orders.acks)}`);
});

// #5042: the platform's idle_due on the raised tape retires the sleeping run — the stop order
// composition_empty goes, and the park carries it like any order (#7519): stopped, the seat off.
test("dsh park: idle_due retires the sleeping run — composition_empty order carried by the park", async (t) => {
  const n = 461;
  const { o, seat } = await asleepSeated(t, n);
  const sig = (i, cause) => ({
    id: `s${i}`,
    cursor: `c${i}`,
    n: i,
    standing: seat,
    spawned_for: { invite: n, room: ROOM },
    room: { id: ROOM },
    rooms: [],
    cause,
  });
  await o.queue([], [sig(2, "left"), sig(3, "idle_due")]);
  const out = (await o.step()).out;
  assert.match(out, new RegExp(`invite ${n}: dormant_composition_empty`), out);
  const stops = o.fake.state.orders.human.filter(
    (h) => h.method === "POST" && h.id === innerSeat(o.fake, seat),
  );
  assert.equal(stops[0]?.body.reason_code, "composition_empty", JSON.stringify(stops));
  assert.equal(o.run(n).state, "ended");
  const id = [...o.fake.state.orders.list.values()].find(
    (x) => x.standing_id === innerSeat(o.fake, seat),
  )?.id;
  const done = await settled(o, () => acksOf(o, id).some((a) => a.state === "stopped"));
  assert.ok(done, `our order carried: ${JSON.stringify(o.fake.state.orders.acks)}`);
  assert.equal(seatLive(o, seat), false, "the seat is off the board");
});

// №6685 [18]–[22]: the platform revoked the seat, invited the role ownerless [19], the lead
// withdrew it [20], and an ask to the role [22] woke the sleep into the spent pair: 422 three
// times. Now the sleep ends on the spent pair, no continuation (journal only, no real seat).
test("dsh park: a seat gone with its ownerless invite withdrawn ends the sleep, no 422 loop", async (t) => {
  const n = 441;
  const SEAT = "r5/s801";
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    caseRoom: { status: "open", entries: [share(n, SEAT), inviteEntry(n)] },
  });
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await o.room("open", [
    share(n, SEAT),
    inviteEntry(n),
    entry(n + 1, "joined", {
      author_standing_id: SEAT,
      author_karta_node_id: KARTA,
      in_reply_to: n,
    }),
    entry(n + 2, "left", {
      author_standing_id: null,
      author: null,
      line: { key: `member:${SEAT}` },
      payload: { reason: "revoked", ended_by: "self", ended_reason: "gone" },
    }),
    entry(n + 3, "invite", {
      to_karta_node_id: KARTA,
      author_standing_id: null,
      author: null,
      payload: { cause: "ownerless", gone_standing: SEAT, holon: null },
    }),
    entry(n + 4, "withdraw", { in_reply_to: n + 3 }),
    entry(n + 5, "ask", { to_karta_node_id: KARTA, payload: { text: "talk to the owner" } }),
  ]);
  const out = (await o.step()).out;
  assert.match(out, new RegExp(`invite ${n}: dormant_pair_spent`), out);
  assert.equal(o.dshCalls().length, 1, "no continuation into the spent pair");
  assert.equal(o.run(n).state, "ended");
});

// The owner's word (case №6685): a person is addressed only by an ask card in the case — a
// person never writes into cases and a channel reply cannot wake a sleeping run.
test("dsh park: the launch brief says a person only by an ask card, and no turn ends on an unsent question", async (t) => {
  const n = 451;
  const o = await leadingDsh(t, { caseRoom: { status: "open", entries: [inviteEntry(n)] } });
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const argv = o.dshCalls()[0].argv;
  const brief = argv[argv.indexOf("--json") + 1];
  for (const rule of [
    /only by an ask card in your case \(the person's karta and standing, with a recommendation\)/,
    /never by a direct channel message/,
    /a channel reply cannot wake a sleeping run/,
    /Never end a turn on a question to a person or a role without having sent it that way/,
  ])
    assert.match(brief, rule, brief);
});
