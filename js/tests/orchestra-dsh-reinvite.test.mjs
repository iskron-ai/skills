// The continuation registers on the call's own ownerless invite (graph @nks/nks-dev, #10995).
// The form is the platform's, seen in the live run of 8.14.0 on LAB (case journal of the dsh
// step, .scratch/live-8140/logs/dsh.log; the api holder's word, case 5608): our exit stop
// revokes the seat — a left with reason revoked — and with the role's lines still open the
// platform invites the role again, author null, payload {cause: "ownerless", gone_standing:
// <the ended seat>, holon: null}. The first pair is closed with it: a continuation on it was
// refused 422 spawned_for_unknown. Another live seat on the ownerless invite — 409
// spawned_for_claimed: the call ends instead of sleeping again.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { foldTape } from "../bridge/orchestra-quench.ts";
import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";

const SEAT = "r5/s801";
const NEXT_SEAT = "r5/s805";
const OTHER_SEAT = "r5/s802";
const KARTA = "r5#931";
const LEAD = "r5/s804";

const lead = { author_standing_id: LEAD, author: "@tester:lead" };
const inviteEntry = (n) => ({
  id: n,
  kind: "invite",
  to_standing_id: null,
  to_karta_node_id: KARTA,
  in_reply_to: null,
  ...lead,
  payload: {},
});
const share = (n) => ({
  id: n - 1,
  kind: "progress",
  author_standing_id: SEAT,
  line: {
    key: "probe-share",
    verdict: "partial",
    due: new Date(Date.now() + 60 * 60_000).toISOString(),
  },
  payload: { verdict: "partial" },
});
/** Our exit stop's trace: the seat revoked by the platform. */
const revoked = (n) => ({
  id: n,
  kind: "left",
  author_standing_id: SEAT,
  author: null,
  payload: { reason: "revoked" },
});
/** The platform's invite of the role after the seat's end, as the journal carries it. */
const ownerless = (n, gone = SEAT) => ({
  id: n,
  kind: "invite",
  to_standing_id: null,
  to_karta_node_id: KARTA,
  in_reply_to: null,
  author_standing_id: null,
  author: null,
  line: { key: "invite:3", verdict: "partial" },
  payload: { cause: "ownerless", gone_standing: gone, holon: null },
});
/** The same invite as GET /realms/{r}/invites serves it (LAB, entry [8]). */
const ownerlessRow = (n, gone = SEAT) => ({
  ...invite(n),
  author: null,
  author_name: null,
  payload: { cause: "ownerless", gone_standing: gone, holon: null },
  attrs: {},
});
const askRole = (n) => ({
  id: n,
  kind: "ask",
  to_standing_id: null,
  to_karta_node_id: KARTA,
  in_reply_to: null,
  ...lead,
  line: { key: "probe-word", verdict: "partial" },
  payload: { text: "2+2?" },
});
const said = (n) => ({ id: n, kind: "said", to_standing_id: SEAT, in_reply_to: null, ...lead });
const joined = (n, seat, via) => ({
  id: n,
  kind: "joined",
  author_standing_id: seat,
  in_reply_to: via,
});
const pairOf = (call) => JSON.parse(call.spawned_for);

async function asleep(t, n, env = {}) {
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "6000", ...env },
    caseRoom: { status: "open", entries: [share(n), inviteEntry(n)] },
  });
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant", 30_000);
  return o;
}

test("dsh: a revoked joined role is not continued on its ownerless invite", async (t) => {
  const o = await asleep(t, 201);
  await o.room("open", [
    share(201),
    inviteEntry(201),
    { ...joined(202, SEAT, 201), author_karta_node_id: KARTA },
    { ...revoked(203), author_standing_id: LEAD, line: { key: `member:${SEAT}` } },
    ownerless(204),
    askRole(205),
  ]);
  await o.queue([ownerlessRow(204)]);
  const out = (await o.step()).out;
  assert.match(out, /invite 201: seat_revoked/, out);
  assert.equal(o.dshCalls().length, 1);
});

test("dsh: platform-authored own exit revoke uses the registry and continues", async (t) => {
  const o = await asleep(t, 301);
  await o.room("open", [
    share(301),
    inviteEntry(301),
    { ...joined(302, SEAT, 301), author_karta_node_id: KARTA },
    { ...revoked(303), author_standing_id: null, line: { key: `member:${SEAT}` } },
    ownerless(304),
    askRole(305),
  ]);
  await o.queue([ownerlessRow(304)]);
  const out = (await o.step()).out;
  assert.match(out, /invite 301: dormant_woken_305, launched/, out);
  assert.equal(o.dshCalls().length, 2);
});

// The left's by.id (nks-api cdffdc29): the seat whose session revoked it; satellite_of (nks-api
// b1e5fdcd): the seat the left seat was raised next to. The seat itself and that parent are its
// own release; any other seat — the call's run seat too — is foreign, whatever the registry says.
const SATELLITE = "r5/s808";
const byId = (n, seat, by, satelliteOf) => ({
  ...revoked(n),
  author_standing_id: null,
  line: { key: `member:${seat}` },
  payload: {
    reason: "revoked",
    by: { id: by },
    karta: { id: KARTA, seq: 931 },
    ...(satelliteOf && { satellite_of: satelliteOf }),
  },
});
for (const [what, seat, by, blocked, satelliteOf] of [
  ["another seat's session is foreign despite the registry's own exit", SEAT, OTHER_SEAT, true],
  ["the run seat revoking its satellite, no satellite_of, is foreign", SATELLITE, SEAT, true],
  ["the parent revoking its satellite (satellite_of) is own", SATELLITE, SEAT, false, SEAT],
  ["satellite_of present, a third seat revoking, is foreign", SATELLITE, OTHER_SEAT, true, SEAT],
  ["satellite_of without the seat's number is absent", SATELLITE, SEAT, true, { realm: "r5" }],
  ["a satellite revoking its parent is foreign", SEAT, SATELLITE, true],
  ["the run seat revoking an unrelated seat of the role is foreign", OTHER_SEAT, SEAT, true],
  ["a satellite revoking itself is its own release", SATELLITE, SATELLITE, false],
]) {
  test(`dsh: by.id — ${what}`, async (t) => {
    const o = await asleep(t, 601);
    await o.room("open", [
      share(601),
      inviteEntry(601),
      { ...joined(602, SEAT, 601), author_karta_node_id: KARTA },
      { ...joined(603, SATELLITE, null), author_karta_node_id: KARTA },
      byId(604, seat, by, satelliteOf),
      ...(seat === SEAT ? [ownerless(605)] : []),
      askRole(606),
    ]);
    if (seat === SEAT) await o.queue([ownerlessRow(605)]);
    const out = (await o.step()).out;
    assert.match(
      out,
      blocked ? /invite 601: seat_revoked/ : /invite 601: dormant_woken_606, launched/,
      out,
    );
    assert.equal(o.dshCalls().length, blocked ? 1 : 2);
  });
}

test("dsh: the continuation registers on the ownerless invite its seat left, not the revoked pair", async (t) => {
  const o = await asleep(t, 201);
  await o.room("open", [
    share(201),
    inviteEntry(201),
    { ...joined(202, SEAT, 201), author_karta_node_id: KARTA },
    { ...revoked(203), line: { key: `member:${SEAT}` } },
    ownerless(204),
    askRole(205),
  ]);
  await o.queue([ownerlessRow(204)]);
  const out = (await o.step()).out;
  assert.match(out, /invite 201: dormant_woken_205, launched/, out);
  const calls = o.dshCalls();
  assert.equal(calls.length, 2);
  assert.deepEqual(
    pairOf(calls[1]),
    {
      realm: "r5",
      spawned_for: { room: Number(ROOM), invite: 204 },
    },
    "the open pair of the role",
  );
  assert.deepEqual(pairOf(calls[0]), {
    realm: "r5",
    spawned_for: { room: Number(ROOM), invite: 201 },
  });
  // The continuation's seat signals on its own pair: it folds into the call's row.
  await o.queue(
    [],
    [{ cursor: "s-2", spawned_for: { invite: 204, room: ROOM }, standing: NEXT_SEAT }],
  );
  await o.step();
  const row = o.run(201);
  assert.equal(row.standing_id, NEXT_SEAT, "the continuation's seat is the call's");
  assert.equal(o.run(204), undefined, "no second row for the call's share");
});

test("the tape: the first seat of the continuation's pair takes the row, no other seat after it", () => {
  const key = `r5|${ROOM}|1`;
  const run = { realm: "r5", room: ROOM, invite: 1, karta: 931, harness: "dsh", state: "launched" };
  const hears = (seat, invite, n = 7) => {
    const standing_seq = Number(seat.split("/s")[1]);
    const standing = { realm: "r5", standing_seq, channel_seq: 1, holder_gen: 1, standing: "@t:a" };
    const [room, seq] = [Number(ROOM), Number(ROOM)];
    const spawned_for = { room, invite };
    const said = { n, cause: "idle_due", rooms: [] };
    foldTape("r5", [{ standing, room: { realm: "r5", seq }, spawned_for, ...said }], {
      [key]: run,
    });
    return run.standing_id;
  };
  assert.equal(hears(SEAT, 1), SEAT);
  assert.equal(hears(OTHER_SEAT, 1), SEAT, "another seat on the same pair");
  run.pair = 4;
  assert.equal(hears(OTHER_SEAT, 1), SEAT, "another seat on the pair left behind");
  assert.equal(hears(NEXT_SEAT, 4, 1), NEXT_SEAT);
  assert.equal(run.n, 1, "the new seat's signals are counted from its own first");
  assert.equal(hears(OTHER_SEAT, 4), NEXT_SEAT, "another seat on the continuation's pair");
  assert.equal(hears(SEAT, 1), NEXT_SEAT, "a late signal of the ended seat");
});

test("dsh: a continuation whose pair another seat took (409 spawned_for_claimed) ends, not sleeps", async (t) => {
  const o = await asleep(t, 221, { FAKE_DSH_HOLD_MS: "1500" });
  const before = [share(221), inviteEntry(221), revoked(222), ownerless(223), askRole(224)];
  await o.room("open", before);
  assert.match((await o.step()).out, /invite 221: dormant_woken_224, launched/);
  // The continuation's register met another live seat on the pair: only the journal tells.
  await o.room("open", [...before, joined(225, OTHER_SEAT, 223)]);
  let ended;
  for (const end = Date.now() + 30_000; !ended && Date.now() < end;) {
    await o.step();
    const r = o.run(221);
    if (r.state === "ended") ended = r;
    else await new Promise((d) => setTimeout(d, 300));
  }
  assert.ok(ended, JSON.stringify(o.run(221)));
  assert.equal(ended.why, "dormant_share_claimed");
  await o.until(221, (r) => r.tree?.state === "removed");
  assert.equal(o.dshCalls().length, 2, "no further continuation");
});

test("dsh: another seat in on the call's ownerless invite ends the sleep without a waking word", async (t) => {
  // The reviewer's scenario (PR 845): the ownerless invite already lies behind the cursor, then
  // another seat comes in on it — no said, ask or answer follows.
  const o = await asleep(t, 501);
  const before = [share(501), inviteEntry(501), revoked(502), ownerless(503)];
  await o.room("open", before);
  await o.step();
  const slept = o.run(501);
  assert.equal(slept.state, "dormant");
  assert.equal(slept.dormant.cursor, 503, "the ownerless invite is behind the cursor");
  await o.room("open", [...before, joined(504, OTHER_SEAT, 503)]);
  assert.match((await o.step()).out, /invite 501: dormant_share_claimed/);
  const ended = await o.until(501, (r) => r.state === "ended");
  assert.equal(ended.why, "dormant_share_claimed");
  await o.until(501, (r) => r.tree?.state === "removed");
  assert.equal(existsSync(ended.worktree), false);
  assert.equal(o.dshCalls().length, 1, "no continuation");
});

test("dsh: another seat in on a different invite leaves the sleep alone", async (t) => {
  const o = await asleep(t, 551);
  await o.room("open", [
    share(551),
    inviteEntry(551),
    inviteEntry(552),
    joined(553, OTHER_SEAT, 552),
  ]);
  await o.step();
  const row = o.run(551);
  assert.equal(row.state, "dormant", row.why);
  assert.equal(row.tree.state, "ready");
});

test("dsh: no ownerless invite — the continuation keeps the call's pair", async (t) => {
  const o = await asleep(t, 251);
  // Another seat's ownerless invite is not the call's.
  await o.room("open", [share(251), inviteEntry(251), ownerless(252, OTHER_SEAT), said(253)]);
  assert.match((await o.step()).out, /invite 251: dormant_woken_253, launched/);
  assert.deepEqual(pairOf(o.dshCalls()[1]), {
    realm: "r5",
    spawned_for: { room: Number(ROOM), invite: 251 },
  });
});

test("dsh: the ownerless invite of a sleeping call raises no fresh agent", async (t) => {
  const o = await asleep(t, 301);
  await o.room("open", [share(301), inviteEntry(301), revoked(302), ownerless(303)]);
  await o.queue([ownerlessRow(303)]);
  const out = (await o.step()).out;
  assert.match(out, /invite 303: dormant_share/, out);
  assert.equal(o.dshCalls().length, 1, "nothing launched for the call's share");
  assert.equal(o.run(303), undefined);
  assert.equal(o.run(301).state, "dormant", "the call sleeps on");
});

test("dsh: the ownerless invite claimed by another seat ends the call, the tree goes", async (t) => {
  const o = await asleep(t, 401);
  await o.room("open", [
    share(401),
    inviteEntry(401),
    revoked(402),
    ownerless(403),
    joined(404, OTHER_SEAT, 403),
    askRole(405),
  ]);
  const out = (await o.step()).out;
  assert.match(out, /invite 401: dormant_share_claimed/, out);
  const ended = await o.until(401, (r) => r.state === "ended");
  assert.equal(ended.why, "dormant_share_claimed");
  await o.until(401, (r) => r.tree?.state === "removed");
  assert.equal(existsSync(ended.worktree), false);
  assert.equal(o.dshCalls().length, 1, "no continuation on a claimed pair");
});
