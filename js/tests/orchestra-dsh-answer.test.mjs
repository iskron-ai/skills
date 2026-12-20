// A person's answer to a sleeping dsh run's own question wakes it (graph @nks/nks-dev, #10995,
// #12607; case №6685 [32]–[34], 20.12): the run asked the owner a yes_no card and slept; the owner
// answered it, and the next tact ended the run `seat_revoked` instead of waking it. The case
// carried the platform's revoke of an earlier run's seat of the same role; the raise judged that
// revoke against the whole registry (that earlier run's own end), the wake only against the
// sleeping row itself — so the earlier seat read as a person's revoke of the role.
import assert from "node:assert/strict";
import { test } from "node:test";

import { invite, leadingDsh, ROOM } from "./dsh-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const EARLIER = "44444444-4444-4444-8444-444444444444";
const SEAT = "11111111-1111-4111-8111-111111111111";
const PERSON = "55555555-5555-4555-8555-555555555555";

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
  entry(n, "progress", {
    author_standing_id: seat,
    line: { key: `share-${seat.slice(0, 4)}`, verdict: "partial" },
    payload: { verdict: "partial" },
  });
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const joined = (n, seat, via) =>
  entry(n, "joined", { author_standing_id: seat, author_karta_node_id: KARTA, in_reply_to: via });

test("dsh: a person's answer to the sleeping run's own ask wakes it, past an earlier seat of its role the platform ended", async (t) => {
  const first = 10;
  const o = await leadingDsh(t, {
    env: { FAKE_DSH_HOLD_MS: "1500" },
    caseRoom: { status: "open", entries: [inviteEntry(first)] },
  });
  // An earlier run of the role, asleep on its open share.
  await o.queue([invite(first)]);
  assert.match((await o.step()).out, new RegExp(`invite ${first}: launched`));
  await o.room("open", [inviteEntry(first), joined(11, EARLIER, first), share(12, EARLIER)]);
  await o.queue(
    [],
    [{ cursor: "s-1", spawned_for: { invite: first, room: ROOM }, standing: EARLIER }],
  );
  await o.step();
  await o.until(first, (r) => r.state === "dormant", 30_000);
  // The platform ends that seat after its holder's hour (as №6685 [18]), and the lead invites the
  // role again; the raise judges the revoke against the whole registry: the earlier run's own end.
  const revoke = entry(13, "left", {
    author_standing_id: null,
    author: null,
    line: { key: `member:${EARLIER}` },
    payload: { reason: "revoked" },
  });
  const n = 14;
  const history = [inviteEntry(first), joined(11, EARLIER, first), share(12, EARLIER), revoke];
  await o.room("open", [...history, inviteEntry(n)]);
  await o.queue([invite(n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const ask = entry(16, "ask", {
    author_standing_id: SEAT,
    to_standing_id: PERSON,
    line: { key: "merge-536", verdict: "partial" },
    payload: { form: "yes_no", text: "merge and release #536 now?" },
  });
  const mine = [...history, inviteEntry(n), joined(15, SEAT, n), ask];
  await o.room("open", mine);
  await o.queue([], [{ cursor: "s-2", spawned_for: { invite: n, room: ROOM }, standing: SEAT }]);
  await o.step();
  await o.until(n, (r) => r.state === "dormant" && r.dormant?.asks?.["16"] === SEAT, 30_000);
  // The person answers the card, to the run's seat.
  await o.room("open", [
    ...mine,
    entry(17, "answer", {
      author_standing_id: PERSON,
      author: "@person",
      to_standing_id: SEAT,
      in_reply_to: 16,
      payload: { choice: "yes" },
    }),
  ]);
  const out = (await o.step()).out;
  assert.match(out, new RegExp(`invite ${n}: dormant_woken_17, launched`), out);
  assert.notEqual(o.run(n).state, "ended");
  const calls = o.dshCalls();
  assert.equal(calls.length, 3);
  assert.ok(calls[2].argv.includes("--session-id"), "the same dsh session continues");
});
