// A case record is given to a seat once (graph @nks/nks-dev, nodes #6574, #11359): the
// stale wake-ups of 2026-11-26 06:59–07:06Z (one OpenCode seat of #931) re-counted records
// already given — the server's stale replay and the role's copies carry new frame ids, so the
// id memory let them through, and each stale batch counted them again. The real bridge,
// a pi-type client on the seam (its notification is the delivery), the fake dispatcher.
import assert from "node:assert/strict";
import { test } from "node:test";

import { refsOf } from "../bridge/batchlog.ts";
import { recordKeyOf } from "../shared/seen.ts";
import { frameKey } from "./fake-addresses.mjs";
import { channelOf, muxCarrying, sleep, textOf, waitFor, withMux } from "./mux-kit.mjs";
import { progress } from "./room-frames.mjs";

const REALM = "nks-dev";
const ok = (r, what) => assert.ok(r.result && !r.result.isError, `${what}: ${textOf(r)}`);

/** The channel's notifications to the session: kind and the frames or the one frame. */
const events = (s) =>
  s.frames
    .filter((f) => f.t === "rpc" && f.msg?.method === "notifications/message")
    .map((f) => f.msg.params?.data)
    .filter((d) => d && ["frame", "stale", "backlog"].includes(d.kind));
const framesOf = (ev) => (ev.kind === "frame" ? [ev.frame] : (ev.frames ?? []));
/** How many times the record (case 7, entry n) reached the session. */
const given = (s, n) =>
  events(s)
    .flatMap(framesOf)
    .filter((f) => f?.entry_id === n).length;
/** A count frame of case 7: a progress line of its own key, not to the seat. */
const record = (channel_id, n, id, extra = {}) => ({
  ...progress(n, `key-${n}`),
  channel_id,
  id,
  ...extra,
});

async function seat(fake, mux, session, name) {
  const s = await session();
  ok(await s.stand({ realm: REALM, karta: 931, name }), "stands");
  const channel_id = channelOf(fake, name);
  await muxCarrying(fake, mux, [channel_id]);
  return { s, channel_id };
}

test("100 copies of one frame id are one delivery", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const { s, channel_id } = await seat(fake, mux, session, "once-id");
    for (let i = 0; i < 100; i++) mux.push(record(channel_id, 30, "same-id"));
    await waitFor("the first copy", () => given(s, 30));
    await sleep(500);
    assert.equal(given(s, 30), 1, "one frame id — one item");
  });
});

test("100 copies of one record under new frame ids are one count", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const { s, channel_id } = await seat(fake, mux, session, "once-rec");
    for (let i = 0; i < 100; i++) mux.push(record(channel_id, 31, `live-${i}`));
    await waitFor("the first copy", () => given(s, 31));
    for (let i = 0; i < 100; i++) mux.push(record(channel_id, 31, `stale-${i}`, { stale: true }));
    mux.push(record(channel_id, 99, "fence"));
    await waitFor("the fence", () => given(s, 99));
    await sleep(2000); // the stale window (1.5 s) closes
    assert.equal(given(s, 31), 1, "one record — one item, live or stale");
  });
});

// The breakdown (record-once probe of the 06:59–07:06Z stale batches): records 12–16 of a
// case given as live counts; then the stale replay brings 11–16 again under new ids, and a
// record of the case never given. The given ones are no news; the one never given is
// counted once however old (no order is inferred, #11359), and its repeat is a given one.
test("a stale replay of given records wakes nothing; a record never given is counted once, however old", async () => {
  await withMux(async ({ fake, mux, session, journal }) => {
    const { s, channel_id } = await seat(fake, mux, session, "once-replay");
    for (let n = 12; n <= 16; n++) mux.push(record(channel_id, n, `first-${n}`));
    await waitFor("the live counts", () => given(s, 16));
    for (let n = 12; n <= 16; n++) mux.push(record(channel_id, n, `again-${n}`, { stale: true }));
    await sleep(2500);
    assert.deepEqual(
      events(s).filter((e) => e.kind === "stale"),
      [],
      "no stale batch of records already counted",
    );
    for (let n = 12; n <= 16; n++) assert.equal(given(s, n), 1, `record ${n} once`);
    // The journal names each dropped copy by frame id and record key, with its time (#11359).
    const dropped = (id, n) =>
      new RegExp(`dropped as given to \\S+: ${frameKey(id)}→\\S*7/${n} `.replaceAll("|", "\\|"));
    assert.match(journal(), dropped("again-12", 12));
    mux.push(record(channel_id, 11, "old-11", { stale: true }));
    await waitFor("the never-given record", () => given(s, 11), 5000);
    mux.push(record(channel_id, 11, "old-11-again", { stale: true }));
    await sleep(2500);
    assert.equal(given(s, 11), 1, "a record never given is counted once, its repeat dropped");
    assert.match(journal(), dropped("old-11-again", 11));
  });
});

// The batch is the server's frames grouped by case, no head of the bridge's own (#11359).
test("a whole stale batch and a whole wake-up batch carry no head of the bridge's own", async () => {
  await withMux(async ({ fake, mux, session, journal }) => {
    const { s, channel_id } = await seat(fake, mux, session, "no-head");
    const platform = { provenance: { via: "platform" }, type: "message", channel_id };
    mux.push({ ...platform, id: "old-1", body: "ЛЕЖАЛОЕ-ТЕЛО", stale: true });
    await waitFor("the stale batch", () => events(s).find((e) => e.kind === "stale"), 5000);
    mux.push({ ...platform, id: "wake-1", body: "ПОБУДКА-ТЕЛО" });
    await waitFor("the wake batch", () => events(s).find((e) => e.kind === "backlog"), 5000);
    for (const kind of ["stale", "backlog"]) {
      const { text } = events(s).find((e) => e.kind === kind);
      assert.doesNotMatch(text, /Лежалых кадров|Побудка: кадров|Stale frames|Wake-up:/, text);
      assert.match(
        text,
        kind === "stale" ? /^[^\n]*\nЛЕЖАЛОЕ-ТЕЛО/ : /^[^\n]*\nПОБУДКА-ТЕЛО/,
        text,
      );
    }
    // Each batch handed is one journal line with its frame ids, no bodies (#11359).
    await waitFor("the journal lines", () => /wake-up batch to/.test(journal()), 3000);
    const one = (id) => new RegExp(`batch to \\S+: 1 frame\\(s\\): ${frameKey(id)}\n`);
    assert.match(journal(), new RegExp(`stale ${one("old-1").source}`));
    assert.match(journal(), new RegExp(`wake-up ${one("wake-1").source}`));
    assert.doesNotMatch(journal(), /ЛЕЖАЛОЕ-ТЕЛО|ПОБУДКА-ТЕЛО/, "no bodies in the journal");
  });
});

// The record's contract key is (graph, case, entry_id) and what happened to it (#15406: the kind of
// the transition); a frame with event_id goes by its event.
test("the record mark is the case's address and entry_id; a frame with event_id writes none", () => {
  assert.equal(recordKeyOf(record("c", 12, "a")), "rec:r5|7|12|progress");
  assert.equal(recordKeyOf(record("c", 12, "b", { realm: "r7" })), "rec:r5|7|12|progress");
  assert.equal(recordKeyOf(record("c", 12, "e", { event_id: 5 })), "");
  assert.equal(recordKeyOf(record("c", 12, "r", { repeat: true })), "");
});

test("the journal line names at most 50 ids, the rest by count", () => {
  const frames = Array.from({ length: 60 }, (_, i) => record("c", i + 1, `f-${i}`));
  const line = refsOf(frames);
  assert.match(line, /^f-0→\S*7\/1, f-1→\S*7\/2, /);
  assert.match(line, /f-49→\S*7\/50 … \+10$/);
  assert.doesNotMatch(line, /f-50/);
});

test("a repeated card (repeat: true) still comes, and a text record is not taken for a count", async () => {
  await withMux(async ({ fake, mux, session }) => {
    const { s, channel_id } = await seat(fake, mux, session, "once-card");
    mux.push(record(channel_id, 40, "card-first"));
    await waitFor("the first", () => given(s, 40));
    mux.push(record(channel_id, 40, "card-repeat", { repeat: true, repeat_n: 1 }));
    await waitFor("the server's repeat", () => given(s, 40) === 2);
  });
});
