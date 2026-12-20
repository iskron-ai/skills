// A platform revoke of a seat whose row we hold is no person's word (graph @nks/nks-dev, #12607,
// #12745, #5042; case №6688, 20.12, machine daemon 8.38.0): our run's seat was ended by the
// platform at [13] («стояние отозвано», no author), the role was invited ownerless [14], the run's
// continuation took it on a new seat and lives — and a fresh invite [24] of the same role was
// refused seat_revoked. The rule of #12607 counted the old seat as ours only while its row lay
// exited (closed client_exited); the continuation had cleared that, so the platform's revoke read
// as a person's.
import assert from "node:assert/strict";
import { test } from "node:test";

import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const OLD = "11111111-1111-4111-8111-111111111111";
const NEW = "55555555-5555-4555-8555-555555555555";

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
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const joined = (n, seat, via) =>
  entry(n, "joined", { author_standing_id: seat, author_karta_node_id: KARTA, in_reply_to: via });

test("a fresh invite of the role is raised past the platform's revoke of our own row's earlier seat", async (t) => {
  const first = 5;
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    limit: 3,
    caseRoom: { status: "open", entries: [inviteEntry(first)] },
  });
  await o.queue([invite(first)]);
  assert.match((await o.step()).out, new RegExp(`invite ${first}: launched`));
  const lines = [
    inviteEntry(first),
    joined(6, OLD, first),
    entry(7, "progress", {
      author_standing_id: OLD,
      line: { key: "share", verdict: "partial" },
      payload: { verdict: "partial" },
    }),
  ];
  await o.room("open", lines);
  await o.queue([], [{ cursor: "s1", spawned_for: { invite: first, room: ROOM }, standing: OLD }]);
  await o.step();
  await o.until(first, (r) => r.state === "dormant", 30_000);
  // [13]: the platform ends the old seat; [14]: the role invited ownerless; a word wakes the run.
  const revoked = entry(13, "left", {
    author_standing_id: null,
    author: null,
    line: { key: `member:${OLD}` },
    payload: { reason: "revoked" },
  });
  const ownerless = entry(14, "invite", {
    to_karta_node_id: KARTA,
    author_standing_id: null,
    author: null,
    payload: { cause: "ownerless", gone_standing: OLD, holon: null },
  });
  const history = [...lines, revoked, ownerless];
  await o.room("open", [...history, entry(15, "ask", { to_karta_node_id: KARTA })]);
  const woke = (await o.step()).out;
  assert.match(woke, new RegExp(`invite ${first}: dormant_woken_15, launched`), woke);
  // The continuation stands on the ownerless pair with a new seat and lives.
  const live = [...history, entry(15, "ask", { to_karta_node_id: KARTA }), joined(16, NEW, 14)];
  await o.room("open", live);
  await o.queue([], [{ cursor: "s2", spawned_for: { invite: 14, room: ROOM }, standing: NEW }]);
  await o.step();
  await o.until(first, (r) => r.standing_id === NEW && r.pair === 14, 20_000);
  // [24]: a fresh invite of the same role — raised, not refused seat_revoked.
  await o.room("open", [...live, inviteEntry(24)]);
  await o.queue([invite(24)]);
  const out = (await o.step()).out;
  assert.doesNotMatch(out, /seat_revoked/, out);
  assert.match(out, /invite 24: launched/, out);
});

// №6688, invite [24]: refused seat_revoked at 13:00:33, taken at 13:04:31 when the next pass judged
// it otherwise. A refusal our account named in the case stands for us: no later pass takes it.
test("a call our account refused in its case is not taken on a later pass that judges it otherwise", async (t) => {
  const n = 24;
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  // The queue carries our account's refusal from an earlier pass; today nothing refuses it.
  const refusal = {
    reason: "seat_revoked",
    by_user: "tester",
    at: "2026-12-20T13:00:33Z",
    entry_id: 26,
  };
  await o.queue([{ ...invite(n), refusals: [refusal] }]);
  const out = (await o.step()).out;
  assert.doesNotMatch(out, /launched/, out);
  assert.match(out, /invite 24: .*seat_revoked/, out);
  assert.equal(o.dshCalls().length, 0, "nothing raised");
  assert.equal(o.run(n), undefined, "no run row");
  assert.equal(o.fake.state.refuses.length, 0, "the refusal is not posted again");
});
