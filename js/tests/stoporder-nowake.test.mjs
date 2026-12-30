// No frame after the stop is heard (graph @nks/nks-dev, nodes #7519, #8223; r43 #6866 point 1 —
// fail-closed no-wake): the stop frame of an order the bridge takes for its own cuts its seat's
// delivery at once, not after the api answered accepted; after a hello the socket's frames wait
// for the open orders read (bounded), so an order the socket missed stops its seat first.
//
// ISKRON_BRIDGE_PATH aims the probe at any copy of the bridge.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

import { OPENCODE_CLIENT } from "../shared/clients.ts";
import { frameKey, names } from "./fake-addresses.mjs";
import { orderOut } from "./fake-orders.mjs";
import { FILE, NODE, stand, textOf, until } from "./ownseat-kit.mjs";
import { addressed, ME } from "./room-frames.mjs";
import { journal, pause, seatId, standing } from "./stoporder-kit.mjs";

const DRUGOY = "@nks/drugoy";
const word = (id) =>
  JSON.stringify({ type: "message", id, provenance: { from_person: true }, body: `word ${id}` });
const kindAt = (b, kind) => b.notifications.findIndex((n) => n.params?.data?.kind === kind);
const given = (b, id) =>
  b.notifications.filter((n) => {
    const said = JSON.stringify(n.params?.data ?? {});
    return said.includes(id) || names(said, id) || names(said, id, "r7");
  });

test("a stop frame with a slow api: a person's word after it never reaches the client", async (t) => {
  const { fake, dir, b, id } = await standing(t);
  await fake.control({ orders_ack_delay: { accepted: 1800 } });
  await fake.control({ stop_order: { id: "ord-slow", standing_id: id } });
  await pause(100);
  await fake.control({ ws_send: word("after-stop") });
  await until(() => kindAt(b, "stopped") >= 0, "the stop word", 8000);
  await pause(300);
  assert.deepEqual(given(b, "after-stop"), [], "the word was given after the stop was heard");
  assert.match(
    journal(dir),
    new RegExp(
      `frame ${frameKey("after-stop")} for proba--931--_nks_nks-dev not given: its stop order is heard`,
    ),
    "standings.log names the frame not given",
  );
});

// The main seat's stop stops the whole session: a seat beside on the same channel is cut with it.
test("a stop frame for the main seat with a slow api: a word to the seat beside never reaches the client", async (t) => {
  const { fake, b, id } = await standing(t);
  const r = await stand(b, { realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => seatId(fake, DRUGOY, "proba-b"), "the seat beside");
  const beside = seatId(fake, DRUGOY, "proba-b");
  await fake.control({ orders_ack_delay: { accepted: 1800 } });
  await fake.control({ stop_order: { id: "ord-main", standing_id: id } });
  await pause(100);
  const to = { to_standing_id: beside, to_standing: "@tester:proba-b" };
  await fake.control({ ws_send: JSON.stringify({ ...JSON.parse(word("to-beside")), ...to }) });
  await until(() => kindAt(b, "stopped") >= 0, "the stop word", 8000);
  await pause(300);
  assert.deepEqual(given(b, "to-beside"), [], "the seat beside was given a word after the stop");
});

// The main seat's heard stop marks the session: a seat beside stood after it is cut too.
test("a seat beside stood after the main seat's stop is heard gets no word before the stop", async (t) => {
  const { fake, b, id } = await standing(t);
  await fake.control({ orders_ack_delay: { accepted: 1800 } });
  await fake.control({ stop_order: { id: "ord-later", standing_id: id } });
  await pause(100);
  const r = await stand(b, { realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => seatId(fake, DRUGOY, "proba-b"), "the seat beside");
  const beside = seatId(fake, DRUGOY, "proba-b");
  const to = { to_standing_id: beside, to_standing: "@tester:proba-b" };
  await fake.control({ ws_send: JSON.stringify({ ...JSON.parse(word("late-beside")), ...to }) });
  await until(() => kindAt(b, "stopped") >= 0, "the stop word", 8000);
  await pause(300);
  assert.deepEqual(given(b, "late-beside"), [], "the later seat beside was given a word");
});

/**
 * The open orders read answers late from now on, as the fake would (fake-orders.mjs): `ms` — how
 * late, or how late the n-th page asked since now (from 0); `perPage` — at most so many orders a page.
 */
function slowReads(fake, ms, perPage = Infinity) {
  let n = 0;
  fake.state.requestHook = (req, res, u) => {
    if (u.pathname !== "/api/places/v1/me/orders" || req.method !== "GET") return false;
    fake.state.orders.reads++;
    const since = Number(u.searchParams.get("since") || 0);
    const late = typeof ms === "function" ? ms(n++) : ms;
    const answer = setTimeout(() => {
      const items = [...fake.state.orders.list.values()]
        .filter((o) => o.seq > since && ["issued", "accepted"].includes(o.state))
        .slice(0, perPage);
      res.writeHead(200, { "content-type": "application/json" });
      const out = items.map((o) => orderOut(fake.state, o));
      res.end(JSON.stringify({ items: out, next_since: items.at(-1)?.seq ?? since }));
    }, late);
    answer.unref();
    return true;
  };
}

for (const [who, clientInfo] of [
  ["an OpenCode-style client", { name: OPENCODE_CLIENT, version: "0" }],
  ["a watchdog-style client", undefined],
])
  test(`an order the socket missed, a slow read after the reconnect: no word before the stop — ${who}`, async (t) => {
    const { fake, b, id } = await standing(t, "proba", undefined, clientInfo);
    await fake.control({ stop_order: { id: "ord-missed", standing_id: id, frame: false } });
    slowReads(fake, 1500);
    const reads = fake.state.orders.reads;
    await fake.control({ ws_close: 1012 });
    await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
    await fake.control({ ws_send: word("after-reconnect") });
    await until(() => kindAt(b, "stopped") >= 0, "the stop executed by the read", 10_000);
    await pause(300);
    assert.deepEqual(given(b, "after-reconnect"), [], "the word went in before the stop");
  });

// A watchdog attaching after the stop is heard gets the seat's ring without its unread words:
// replayed, they would wake the agent after the order.
test("a watchdog attaching while the stop's accepted is slow replays no unread word of the ring", async (t) => {
  const { fake, dir, b, id } = await standing(t);
  await fake.control({ ws_send: word("ring-word") }); // no watchdog: it waits unread in the ring
  await until(() => given(b, "ring-word").length > 0, "the word into the ring");
  await fake.control({ orders_ack_delay: { accepted: 1800 } });
  await fake.control({ stop_order: { id: "ord-ring", standing_id: id } });
  await pause(200);
  const out = { text: "" };
  const proc = spawn(NODE, [FILE, "watchdog", "proba--931--_nks_nks-dev", "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  proc.stdout.on("data", (c) => (out.text += c));
  proc.stderr.on("data", (c) => (out.text += c));
  await until(
    () => proc.exitCode !== null,
    `the watchdog to leave on the stop:\n${out.text}`,
    10_000,
  );
  assert.match(out.text, /снято|taken off/, `the stop word is its last line:\n${out.text}`);
  assert.doesNotMatch(out.text, /ring-word/, `the ring's word was replayed:\n${out.text}`);
});

// A watchdog attaching while the orders read after a hello is open waits for it, as live delivery
// does: an order the socket missed cuts the seat before the ring is replayed.
test("a watchdog attaching during the orders read after a reconnect gets its ring only after the read", async (t) => {
  const { fake, dir, b, id } = await standing(t);
  await fake.control({ ws_send: word("ring-word") }); // no watchdog: it waits unread in the ring
  await until(() => given(b, "ring-word").length > 0, "the word into the ring");
  await fake.control({ stop_order: { id: "ord-gate", standing_id: id, frame: false } });
  slowReads(fake, 1500);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  const out = { text: "" };
  const proc = spawn(NODE, [FILE, "watchdog", "proba--931--_nks_nks-dev", "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  proc.stdout.on("data", (c) => (out.text += c));
  proc.stderr.on("data", (c) => (out.text += c));
  await until(
    () => proc.exitCode !== null,
    `the watchdog to leave on the stop:\n${out.text}`,
    10_000,
  );
  assert.match(out.text, /снято|taken off/, `the stop word is its last line:\n${out.text}`);
  assert.doesNotMatch(out.text, /ring-word/, `the ring's word was replayed:\n${out.text}`);
});

// Two reconnects whose reads overlap: the older read ends first, the newer still holds — the
// watchdog's ring waits for the newer one too, not only for the gate it found on attaching.
test("a watchdog attaching between two overlapping reads gets its ring only after the newer read", async (t) => {
  const { fake, dir, b, id } = await standing(t);
  await fake.control({ ws_send: word("ring-word") }); // no watchdog: it waits unread in the ring
  await until(() => given(b, "ring-word").length > 0, "the word into the ring");
  slowReads(fake, (n) => (n === 0 ? 4500 : 4000)); // each within the per-page bound (5 s)
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the first reconnect's read", 10_000);
  const asked = Date.now();
  const out = { text: "" };
  const proc = spawn(NODE, [FILE, "watchdog", "proba--931--_nks_nks-dev", "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  proc.stdout.on("data", (c) => (out.text += c));
  proc.stderr.on("data", (c) => (out.text += c));
  await pause(500); // attached while the first read holds
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads + 1, "the second reconnect's read", 10_000);
  assert.ok(Date.now() < asked + 4400, "the second read is asked while the first holds");
  await pause(Math.max(0, asked + 4700 - Date.now())); // the first read answered, without the order
  await fake.control({ stop_order: { id: "ord-newer", standing_id: id, frame: false } });
  await until(
    () => proc.exitCode !== null,
    `the watchdog to leave on the stop:\n${out.text}`,
    15_000,
  );
  assert.match(out.text, /снято|taken off/, `the stop word is its last line:\n${out.text}`);
  assert.doesNotMatch(out.text, /ring-word/, `the ring's word was replayed:\n${out.text}`);
});

/** A watchdog of the seat `proba`, its stdout and stderr in `out.text`. */
function watchdog(t, dir) {
  const out = { text: "" };
  const proc = spawn(NODE, [FILE, "watchdog", "proba--931--_nks_nks-dev", "--auth-dir", dir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => proc.kill("SIGKILL"));
  proc.stdout.on("data", (c) => (out.text += c));
  proc.stderr.on("data", (c) => (out.text += c));
  return { proc, out };
}

// One gate for every way out of a door: a batch whose timer fires while the gate is closed —
// the socket dropped, the orders read after the hello open — waits, and goes to no one if the
// read stops the seat.
test("a stale batch whose timer fires during the orders read after a reconnect goes to no one when the read stops the seat", async (t) => {
  const { fake, b, id } = await standing(t);
  const stale = {
    stale: true,
    room: { seq: 1, entry_id: 1 },
    provenance: { via: "room", from_karta_seq: 5 },
  };
  await fake.control({ ws_send: JSON.stringify({ ...JSON.parse(word("stale-one")), ...stale }) });
  await pause(150); // in the stale batch; its timer fires in 1.5 s
  await fake.control({ stop_order: { id: "ord-stale", standing_id: id, frame: false } });
  slowReads(fake, 3000);
  await fake.control({ ws_close: 1012 });
  await until(() => kindAt(b, "stopped") >= 0, "the stop executed by the read", 15_000);
  await pause(300);
  assert.deepEqual(given(b, "stale-one"), [], "the stale batch went out during the read");
});

// The gate is closed from the drop, not from the next hello: a watchdog attaching in between
// gets no ring.
test("a watchdog attaching between a drop and the next hello gets no ring", async (t) => {
  const { fake, dir, b } = await standing(t);
  await fake.control({ ws_send: word("ring-word") }); // no watchdog: it waits unread in the ring
  await until(() => given(b, "ring-word").length > 0, "the word into the ring");
  const upgrades = fake.state.counts.ws_upgrades;
  await fake.control({ ws_mute: true }); // the next socket opens, its hello does not come
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.counts.ws_upgrades > upgrades, "the socket reopened", 10_000);
  const { out } = watchdog(t, dir);
  await pause(1500);
  assert.doesNotMatch(out.text, /ring-word/, `the ring went out before the hello:\n${out.text}`);
});

// Held frames go out in their original order, whichever of two overlapping reads ends first.
test("frames held across two overlapping reads go out in their original order when the newer read ends first", async (t) => {
  const { fake, b } = await standing(t);
  slowReads(fake, (n) => (n === 0 ? 4500 : 500)); // each within the per-page bound (5 s)
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the first reconnect's read", 10_000);
  const asked = Date.now();
  await fake.control({ ws_send: word("held-one") });
  await pause(100);
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads + 1, "the second reconnect's read", 10_000);
  await fake.control({ ws_send: word("held-two") });
  assert.ok(Date.now() < asked + 4000, "the second read is asked while the first holds");
  await until(() => given(b, "held-one").length && given(b, "held-two").length, "both", 10_000);
  const at = (id) =>
    b.notifications.findIndex((n) => JSON.stringify(n.params?.data ?? {}).includes(id));
  assert.ok(at("held-one") < at("held-two"), "the frames went out of their order");
});

// A watchdog attaching while the gate is closed gets its ring first, then what the gate held,
// live: more held words than the ring keeps (20) all reach it, once each, in order.
test("a watchdog attaching while the gate holds 25 words gets all 25, once each, in order", async (t) => {
  const { fake, dir } = await standing(t);
  slowReads(fake, 3000);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  const ids = Array.from({ length: 25 }, (_, i) => `held-${String(i).padStart(2, "0")}`);
  await fake.control({ ws_send_many: ids.map((id) => word(id)) });
  const { out } = watchdog(t, dir);
  // The watchdog paces separate words (300 ms apart): 25 take some 8 s after the read.
  await until(() => ids.every((id) => out.text.includes(`word ${id}\n`)), "all 25", 30_000).catch(
    () => {},
  );
  await pause(500);
  const counts = ids.map((id) => out.text.split(`word ${id}\n`).length - 1);
  assert.deepEqual(
    counts,
    ids.map(() => 1),
    `each once:\n${out.text}`,
  );
  const at = ids.map((id) => out.text.indexOf(`word ${id}\n`));
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
    "in their order",
  );
});

// The read's first page stops the last seat beside; a frame addressed to it, coming while the
// next page is pending, goes to no one — not to the main seat, though no seat beside is left.
test("a frame for the last seat beside stopped by the read's first page goes to no one, not to the main seat", async (t) => {
  const { fake, b } = await standing(t);
  const r = await stand(b, { realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => seatId(fake, DRUGOY, "proba-b"), "the seat beside");
  const beside = seatId(fake, DRUGOY, "proba-b");
  await fake.control({ stop_order: { id: "ord-last", standing_id: beside, frame: false } });
  slowReads(fake, (n) => (n === 0 ? 0 : 3000), 1);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads + 1, "the read's second page", 10_000);
  await until(() => /that seat beside is forgotten/.test(b.stderr), "the seat beside stopped");
  const to = { to_standing_id: beside, to_standing: "@tester:proba-b" };
  await fake.control({ ws_send: JSON.stringify({ ...JSON.parse(word("to-gone")), ...to }) });
  await pause(3500); // the second page answered, the gate open
  assert.deepEqual(given(b, "to-gone"), [], "the gone seat's frame went to the main seat");
});

// A socket's retransmission of a frame still unread in the ring, held by the gate: the attaching
// watchdog gets exactly one copy (#5842) — the ring's; the held one is judged again when given.
test("a retransmission held by the gate of a frame unread in the ring reaches an attaching watchdog exactly once", async (t) => {
  const { fake, dir, id } = await standing(t);
  const frame = JSON.stringify({ ...addressed(93, ME), event_id: "ev-93", to_standing_id: id });
  await fake.control({ ws_send: frame }); // no watchdog: unread in the ring
  await pause(200);
  slowReads(fake, 3000);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  await fake.control({ ws_send: frame }); // the same frame again: held by the gate
  const { out } = watchdog(t, dir);
  await pause(5000); // the read through, what it held given
  const copies = out.text.split("тайное слово 93").length - 1;
  assert.equal(copies, 1, `exactly one copy:\n${out.text}`);
});

// The read's page cap (50) reached while the cursor still moves ends one pass, not the wait: the
// next pass goes on from the cursor reached, the frames still held.
test("an own order on page 51 behind 50 other bridges' orders: no word before the stop", async (t) => {
  const { fake, b, id } = await standing(t);
  const others = Array.from({ length: 50 }, (_, i) => ({
    id: `ord-other-${i}`,
    standing_id: `another-seat-${i}`,
    frame: false,
  }));
  await fake.control({ stop_orders: [...others, { id: "ord-51", standing_id: id, frame: false }] });
  slowReads(fake, 0, 1);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  await fake.control({ ws_send: word("past-cap") });
  await until(() => kindAt(b, "stopped") >= 0, "the stop executed by page 51", 10_000);
  await pause(300);
  assert.ok(fake.state.orders.reads > reads + 50, "the own order came past the cap");
  assert.deepEqual(given(b, "past-cap"), [], "the word went in before the stop");
});

// The bound is per page: pages that keep answering, each within the timeout, keep the frames
// waiting even when the whole read takes longer than one timeout.
test("an order the socket missed on the read's second page, each page 3 s: no word before the stop", async (t) => {
  const { fake, b, id } = await standing(t);
  await fake.control({
    stop_order: { id: "ord-other", standing_id: "another-seat", frame: false },
  });
  await fake.control({ stop_order: { id: "ord-own", standing_id: id, frame: false } });
  slowReads(fake, 3000, 1);
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  await fake.control({ ws_send: word("two-pages") });
  await until(() => kindAt(b, "stopped") >= 0, "the stop executed by the second page", 15_000);
  await pause(300);
  assert.ok(fake.state.orders.reads > reads + 1, "the own order came on the second page");
  assert.deepEqual(given(b, "two-pages"), [], "the word went in before the stop");
});

test("frames after a hello wait for the orders read no longer than its timeout, and then go in order", async (t) => {
  const { fake, b } = await standing(t);
  slowReads(fake, 60_000); // never answered within the probe
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  await fake.control({ ws_send_many: [word("w1"), word("w2")] });
  await pause(1000);
  assert.deepEqual(given(b, "w1"), [], "held while the read is open");
  await until(() => given(b, "w2").length > 0, "given after the bound", 10_000);
  const at = (id) =>
    b.notifications.findIndex((n) => JSON.stringify(n.params?.data ?? {}).includes(id));
  assert.ok(at("w1") >= 0 && at("w1") < at("w2"), "in their order");
});

// A held frame keeps its seat: the read's first page stops the seat beside, its second page is
// slow; the seat beside's frame held meanwhile goes to no one — not to the main seat instead.
test("a frame held for a seat beside the read stopped goes to no one, not to the main seat", async (t) => {
  const { fake, b } = await standing(t);
  const r = await stand(b, { realm: DRUGOY, karta: 48, name: "proba-b" });
  assert.ok(!r.result?.isError, textOf(r));
  await until(() => seatId(fake, DRUGOY, "proba-b"), "the seat beside");
  const beside = seatId(fake, DRUGOY, "proba-b");
  await fake.control({ stop_order: { id: "ord-beside", standing_id: beside, frame: false } });
  slowReads(fake, (n) => (n === 0 ? 800 : 2500));
  const reads = fake.state.orders.reads;
  await fake.control({ ws_close: 1012 });
  await until(() => fake.state.orders.reads > reads, "the read on the new hello", 10_000);
  const to = { to_standing_id: beside, to_standing: "@tester:proba-b" };
  await fake.control({ ws_send: JSON.stringify({ ...JSON.parse(word("held-beside")), ...to }) });
  await until(() => /that seat beside is forgotten/.test(b.stderr), "the seat beside stopped");
  assert.ok(fake.state.orders.reads > reads + 1, "the second page is asked, not answered yet");
  await pause(3000); // the second page answered, the held frame released
  assert.deepEqual(given(b, "held-beside"), [], "the held frame was re-addressed");
});
