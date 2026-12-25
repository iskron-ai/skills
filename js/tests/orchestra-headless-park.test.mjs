// The owner's rule of a sleep is not per harness (graph @nks/nks-dev, #5042, #7493 v9, #12963,
// #13573): a headless run whose continuation returns to the same session (pi
// `--session`, Claude Code `--resume`, `codex exec resume`, agy `--conversation`) sleeps on a seat
// the daemon parks, as a dsh run does (dshpark.ts) — the death window no longer ends it and the
// role is no longer raised again only an hour later; a closed case ends nothing; a word to the
// seat wakes the continuation on the same seat.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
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

/** A headless run that stood its seat, ended its turn on an open share, and sleeps. */
async function asleepParked(t, harness, n, env = {}) {
  const name = `${harness}-probe`;
  const o = await leadingHeadless(t, harness, {
    env: {
      FAKE_HEADLESS_HOLD_MS: "1500",
      FAKE_SEAT_NAME: name,
      ISKRON_BRIDGE_DEATH_MS: "300",
      ...env,
    },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  // As LAB's api: the dead session's notice keeps the seat waiting for its holder.
  o.fake.state.endVest = true;
  await o.queue([headlessInvite(harness, n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  // Past the death window: a seat the window would close is closed by now.
  await new Promise((d) => setTimeout(d, 1500));
  return { o, seat, name };
}

const held = (o, name) => [...o.fake.state.ws].filter((s) => o.fake.state.wsNames.get(s) === name);
const notices = (o) => o.fake.state.endEvents.filter((e) => e.event === "session_ended");

function parkProbe(harness, n) {
  test(`${harness}: the sleeping seat is parked — held past the death window, a closed case ends nothing, a word wakes the same seat`, async (t) => {
    const { o, seat, name } = await asleepParked(t, harness, n);
    assert.equal(held(o, name).length, 1, "the daemon still holds the seat's socket");
    assert.deepEqual(notices(o), [], "no end notice for the seat");
    await o.room("closed", [share(n, seat), inviteEntry(n)]);
    await o.step();
    assert.equal(o.run(n).state, "dormant", "a closed case ends nothing");
    await o.fake.control({ ws_say: { name, text: "the owner's answer", id: `w-${n}` } });
    let out = "";
    for (const end = Date.now() + 20_000; Date.now() < end;) {
      out += (await o.step()).out;
      if (/dormant_woken_seat_1, launched/.test(out)) break;
      await new Promise((d) => setTimeout(d, 300));
    }
    assert.match(out, new RegExp(`invite ${n}: dormant_woken_seat_1, launched`), out);
    assert.equal(o.calls().length, 2, "one continuation");
    for (const end = Date.now() + 20_000; o.seats().length < 2 && Date.now() < end;)
      await new Promise((d) => setTimeout(d, 100));
    assert.equal(o.seats()[1]?.standing, seat, `the same seat: ${JSON.stringify(o.seats())}`);
  });
}

// The park lets the socket go to the continuation; one the harness refuses (#12946) leaves no MCP
// session of ours on the seat: it ends by the handed socket's token, by the seat itself — no
// person's DELETE, no stop order, no seat left waiting its holder's term.
function refusedProbe(harness, n) {
  test(`${harness}: a continuation the harness refuses ends the handed seat by its own token`, async (t) => {
    const mode = { [`FAKE_${harness.toUpperCase()}_MODE`]: "fail-continue" };
    const { o, seat } = await asleepParked(t, harness, n, mode);
    await o.room("open", [
      share(n, seat),
      inviteEntry(n),
      entry(n + 1, "said", { to_standing_id: seat }),
    ]);
    const woke = await o.step();
    assert.match(woke.out, new RegExp(`dormant_woken_${n + 1}, ${harness}_exit_1`), woke.out);
    const ended = await o.until(n, (r) => !!r.own_revoke && r.own_revoke !== "due", 30_000);
    assert.equal(ended.own_revoke, "revoked", JSON.stringify(ended));
    const st = o.fake.state;
    // The vest form on LAB's api (endreport.ts): session_ended, reason harness_session_deleted.
    const own = st.endEvents.filter(
      (e) => e.event === "session_deleted" || e.reason === "harness_session_deleted",
    );
    assert.equal(own.length, 1, JSON.stringify(st.endEvents));
    assert.deepEqual(st.orders.human, [], "no DELETE, no stop order");
    assert.ok(!st.holderGone?.has(seat), "the seat does not wait for a holder");
  });
}

parkProbe("pi", 611);
refusedProbe("pi", 621);
parkProbe("claude", 612);
refusedProbe("claude", 622);
parkProbe("codex", 613);
refusedProbe("codex", 623);
parkProbe("agy", 614);
refusedProbe("agy", 624);
