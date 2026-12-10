// A fast headless turn sleeps (graph @nks/nks-dev, #12904; LAB, Claude Code, a clean turn of ~5 s):
// the seat is bound the moment the run's own session registers it — its thin bridge, by its pair,
// in the run's proven tree — not on an observer pass that finds the process alive. A turn that
// ends before any pass leaves the row with its seat, and its clean end with an open partial is a
// sleep, not an end.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("fast turn: the seat is bound at its registration; the turn ends before any pass — the run sleeps", async (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-fast-"));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const hold = join(box, "hold");
  writeFileSync(hold, "");
  const n = 92;
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_FILE: hold, FAKE_HEADLESS_HOLD_MS: "0" },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat(0, 20_000);
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  rmSync(hold); // the turn ends now — no observer pass needed to see it alive
  const harness = o.seats()[0].harness;
  for (const end = Date.now() + 10_000; Date.now() < end;) {
    try {
      process.kill(harness, 0);
    } catch {
      break;
    }
    await new Promise((d) => setTimeout(d, 50));
  }
  const bound = await o.until(n, (r) => r.standing_id === seat, 15_000);
  assert.equal(bound.seat_claims, undefined, JSON.stringify(bound));
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  const slept = await o.until(n, (r) => r.state === "dormant", 30_000);
  assert.equal(slept.standing_id, seat);
  assert.equal(slept.dsh.final, "completed");
});
