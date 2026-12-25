// The orchestrator raises pi without a window itself (graph @nks/nks-dev, #12904; surface #12902):
// a real daemon of the built bridge, the fake NKS, a substitute pi named by the description. The
// session id is the bridge's own uuid, recorded on the row; the turn's end is read from the
// events, not from the exit code — pi exits 0 when the model failed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { REALM, ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless, MODELS } from "./headless-kit.mjs";

const PERSON_SEAT = "44444444-4444-4444-8444-444444444444";
const KARTA = "22222222-2222-4222-8222-222222222222";
const LEAD = "33333333-3333-4333-8333-333333333333";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
const seatSignal = (n, seat) => ({
  cursor: `s-${n}`,
  spawned_for: { invite: n, room: ROOM },
  standing: seat,
});
const stopsSent = (o) => o.fake.state.orders.human.filter((h) => h.body?.reason_code);

/** Launched; the substitute's bridge stood the call's seat, the tape named it, and the run
 * bound it — the seat its own process holds (#12904). */
async function raised(t, n, env = {}) {
  const o = await leadingHeadless(t, "pi", {
    env: { FAKE_HEADLESS_HOLD_MS: "12000", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("pi", n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat();
  await o.room("open", [share(n, seat), inviteEntry(n)]);
  await o.queue([], [seatSignal(n, seat)]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  return { o, seat };
}

test("pi: launched as -p --mode json with its own session uuid, the extension and the model, in the run's tree", async (t) => {
  const { o } = await raised(t, 51);
  const run = o.run(51);
  assert.equal(run.harness, "pi");
  const [call, ...more] = o.calls();
  assert.equal(more.length, 0, "exactly one pi process");
  const id = call.argv[call.argv.indexOf("--session-id") + 1];
  assert.match(id, UUID, "the bridge's own uuid names the session");
  assert.deepEqual(call.argv.slice(0, 3), ["-p", "--mode", "json"]);
  assert.equal(call.argv[call.argv.indexOf("--model") + 1], MODELS.pi);
  assert.equal(call.argv[call.argv.indexOf("-e") + 1], o.extension);
  assert.equal(call.cwd, run.worktree);
  assert.deepEqual(JSON.parse(call.spawned_for), { invite: 51, room: ROOM });
  assert.equal(call.orchestra, null, "the raised agent gets no raising consent");
  // Review round 2, finding 8: the bridge pi's extension raises finds this daemon, not the home's.
  assert.equal(call.auth_dir, o.dir, "the daemon's auth dir in pi's environment");
  const brief = call.argv.at(-1);
  assert.ok(brief.startsWith(`start ${REALM} #931 `), brief);
  assert.equal(run.dsh.session, id, "the session id is recorded on the row");
  assert.ok(Number.isSafeInteger(run.dsh.pid) && run.dsh.pid > 1);
  assert.equal(o.orcaCalls().length, 0, "orca is never asked for a pi call");
});

test("pi: a clean turn end with an open partial sleeps — no stop order; a word to a person's seat wakes nothing; a word to the call's seat continues the same session in the same tree", async (t) => {
  const { o, seat } = await raised(t, 61);
  const slept = await o.until(61, (r) => r.state === "dormant", 30_000);
  assert.equal(slept.dsh.final, "completed");
  assert.equal(slept.dsh.exit, "0");
  assert.equal(stopsSent(o).length, 0, "no stop before the sleep is judged");
  assert.equal(slept.order_id, undefined);
  const room = (entries) => o.room("open", [share(61, seat), inviteEntry(61), ...entries]);
  await room([entry(62, "said", { to_standing_id: PERSON_SEAT })]);
  await o.step();
  assert.equal(o.calls().length, 1, "a word to a seat no run of ours has wakes nothing");
  await room([
    entry(62, "said", { to_standing_id: PERSON_SEAT }),
    entry(63, "said", { to_standing_id: seat }),
  ]);
  const woke = await o.step();
  assert.match(woke.out, /invite 61: dormant_woken_63, launched/, woke.out);
  const [first, again] = o.calls();
  const id = first.argv[first.argv.indexOf("--session-id") + 1];
  assert.equal(again.argv[again.argv.indexOf("--session") + 1], id, "pi --session of the same id");
  assert.ok(!again.argv.includes("--session-id"));
  assert.equal(again.cwd, first.cwd, "from the same tree — pi's id is per directory");
  assert.ok(again.argv.at(-1).includes("[63]"), again.argv.at(-1));
  assert.equal(o.run(61).dsh.session, id);
});

test("pi: exit 0 with stopReason error is no clean end — no sleep, the run ends as an exit", async (t) => {
  const { o } = await raised(t, 71, { FAKE_PI_MODE: "error", FAKE_HEADLESS_HOLD_MS: "8000" });
  const gone = await o.until(71, (r) => !!r.dsh?.exit, 30_000);
  assert.equal(gone.dsh.exit, "0", "pi exits 0 although the model failed");
  assert.equal(gone.dsh.final, "error");
  await o.step();
  const after = await o.until(71, (r) => r.state !== "launched" && r.state !== "raised", 30_000);
  assert.notEqual(after.state, "dormant", JSON.stringify(after));
  assert.equal(after.dormant, undefined);
});

// Review of the headless batch, finding 3: the session the events name must be the one the launch
// assigned; another is never recorded and never resumed.
test("pi: the session header names another session than the launch assigned — pi_session_mismatch, never resumed", async (t) => {
  const o = await leadingHeadless(t, "pi", {
    seat: false,
    env: { FAKE_PI_MODE: "mismatch", FAKE_HEADLESS_HOLD_MS: "20000" },
  });
  await o.queue([headlessInvite("pi", 91)]);
  const r = await o.step();
  assert.match(r.out, /invite 91: pi_session_mismatch/, r.out + r.err);
  const run = o.run(91);
  assert.equal(run.dsh.session, undefined, "the foreign id is no session of the run");
  assert.equal(run.dsh.mismatch, "11111111-2222-4333-8444-555555555555");
  const ended = await o.until(91, (x) => x.state === "ended", 30_000);
  assert.equal(ended.why, "pi_session_mismatch");
  assert.equal(ended.dormant, undefined);
  assert.equal(o.calls().length, 1, "nothing resumes it");
});

test("pi: no pi binary — pi_missing before any tree, no process", async (t) => {
  const o = await leadingHeadless(t, "pi", { offer: { bin: "/nonexistent/pi" } });
  await o.queue([headlessInvite("pi", 81)]);
  const r = await o.step();
  assert.match(r.out, /invite 81: pi_missing/, r.out + r.err);
  assert.equal(o.run(81), undefined);
  assert.equal(o.calls().length, 0);
});
