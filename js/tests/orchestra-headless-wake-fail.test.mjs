// A headless wake that cannot return to its session ends the run (graph @nks/nks-dev, #12748 →
// #12741, #12946; LAB 10.12 on 8.26.0, lab-12899-need c/35-failed-wake-loop.txt: a continuation
// the harness refused rolled back to dormant and was retried every tact until the 3 h window).
// The harness's refusal of the resume itself — a non-zero exit before the session event — ends
// the row at once, `wake_failed_<code>`, its tree cleaned as usual; so do three failed attempts
// of the same word. A transient failure before the harness starts keeps the sleep and the retry.
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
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

/** A headless Claude Code run raised, seated, slept on its open share. */
async function asleep(t, n, env = {}) {
  const o = await leadingHeadless(t, "claude", {
    env: { FAKE_HEADLESS_HOLD_MS: "1000", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  assert.match((await o.step()).out, new RegExp(`invite ${n}: launched`));
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  await o.until(n, (r) => r.state === "dormant", 30_000);
  return { o, seat };
}

test("headless: the harness refusing the resume ends the run, not a sleep retried to the window", async (t) => {
  const n = 202;
  const { o, seat } = await asleep(t, n, { FAKE_CLAUDE_MODE: "fail-continue" });
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: seat }),
  ]);
  const woke = await o.step();
  assert.match(
    woke.out,
    new RegExp(`invite ${n}: dormant_woken_${n + 1}, claude_exit_1`),
    woke.out,
  );
  const ended = o.run(n);
  assert.equal(ended.state, "ended", JSON.stringify(ended));
  assert.equal(ended.why, "wake_failed_claude_exit_1");
  const gone = await o.until(n, (r) => r.tree?.state === "removed", 30_000);
  assert.equal(existsSync(gone.worktree), false, "the tree goes as usual");
  assert.equal(gone.end?.cause, "session_lost", JSON.stringify(gone.end));
  await o.step();
  assert.equal(o.calls().length, 2, "no retry after the refusal");
});

test("headless: a transient failure before the harness starts keeps the sleep and retries", async (t) => {
  const n = 212;
  const { o, seat } = await asleep(t, n);
  const script = readFileSync(o.bin, "utf8");
  writeFileSync(o.bin, "#!/nonexistent/interpreter\n");
  chmodSync(o.bin, 0o755);
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(n + 1, "said", { to_standing_id: seat }),
  ]);
  assert.match((await o.step()).out, new RegExp(`dormant_woken_${n + 1}, claude_spawn_failed`));
  assert.equal(o.run(n).state, "dormant");
  assert.equal(o.run(n).why, "dormant_wake_claude_spawn_failed");
  writeFileSync(o.bin, script);
  assert.match((await o.step()).out, new RegExp(`dormant_woken_${n + 1}, launched`));
});

test("headless: three wakes of one word that start and name no session end the run; the ownerless call raises anew", async (t) => {
  const n = 222;
  const word = n + 1;
  const { o, seat } = await asleep(t, n, { FAKE_CLAUDE_MODE: "empty-continue" });
  await o.room("open", [
    share(n, seat),
    inviteEntry(n),
    entry(word, "said", { to_standing_id: seat }),
  ]);
  const outs = [];
  for (let i = 0; i < 3; i++) {
    const step = await o.step();
    outs.push(step.out);
    // The exit code is the child's when the daemon saw it exit, else unknown (a ps reading found
    // the pair gone first, under load): both are an attempt that named no session.
    assert.match(step.out, new RegExp(`dormant_woken_${word}, claude_exit_(0|unknown)`), step.out);
  }
  const ended = o.run(n);
  assert.equal(ended.state, "ended", `${JSON.stringify(ended)}\n${outs.join("\n")}`);
  assert.match(ended.why, /^wake_failed_claude_exit_(0|unknown)$/);
  assert.equal(o.calls().length, 4, "the first launch and three attempts, no fourth");
  // The platform's ownerless call of the role in the same case: raised by the ended row's admission.
  const call = n + 2;
  await o.queue([{ ...headlessInvite("claude", call), author: null, attrs: {} }]);
  const next = await o.step();
  assert.match(next.out, new RegExp(`invite ${call}: launched`), next.out + next.err);
  assert.doesNotMatch(next.out, /caller_unknown/);
});

test("three failed attempts of the same word end the run; another word counts anew", async () => {
  const { wakeFailed } = await import("../bridge/orchestra-wake-fail.ts");
  const row = () => ({ state: "dormant", dormant: { since: "t", cursor: 5 } });
  const r = row();
  assert.equal(wakeFailed(r, 6, "pi_no_session"), false);
  assert.equal(wakeFailed(r, 6, "pi_spawn_failed"), false, "no attempt: not counted");
  assert.equal(wakeFailed(r, 6, "pi_no_session"), false);
  assert.equal(r.state, "dormant");
  assert.equal(wakeFailed(r, 6, "pi_exit_unknown"), true);
  assert.equal(r.state, "ended");
  assert.equal(r.why, "wake_failed_pi_exit_unknown");
  const s = row();
  wakeFailed(s, 6, "pi_no_session");
  wakeFailed(s, 6, "pi_no_session");
  assert.equal(wakeFailed(s, 7, "pi_no_session"), false, "a new word counts from one");
  assert.equal(s.state, "dormant");
  assert.equal(wakeFailed(row(), 6, "codex_exit_1"), true, "a refusal ends at once");
});
