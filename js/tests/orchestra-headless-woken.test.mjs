// A woken headless run takes its seat back (graph @nks/nks-dev, #12904; LAB, Claude Code after a
// wake: the continuation answered 422 standing_not_held). The continuation's bridge is new and its
// agent stands nothing; before the agent's first own call the bridge returns the seat its launch
// stood on — the hold record whose spawned_for is the launch's pair — and holds it.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const KARTA = "22222222-2222-4222-8222-222222222222";
const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: "33333333-3333-4333-8333-333333333333",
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

test("woken: the continuation's bridge holds its run's seat before its agent's first call", async (t) => {
  const n = 102;
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "3000", FAKE_CLAUDE_WOKEN: "case" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: seat }),
  ]);
  const woke = await o.step();
  assert.match(woke.out, new RegExp(`invite ${n}: dormant_woken_${n + 1}, launched`), woke.out);
  let back;
  for (const end = Date.now() + 20_000; !back && Date.now() < end;) {
    back = lines(`${o.log}.woken`)[0];
    if (!back) await new Promise((d) => setTimeout(d, 100));
  }
  assert.ok(back, "the continuation reached its first call");
  assert.equal(back.first_ok, true, JSON.stringify(back));
  assert.equal(back.holding, true, `the run's seat is held again: ${JSON.stringify(back)}`);
  // The first launch's own seat (its stand-in stood `claude-<pid>`), not another's.
  assert.match(String(back.key), new RegExp(`^claude-${o.seats()[0].harness}--`), back.key);
});
