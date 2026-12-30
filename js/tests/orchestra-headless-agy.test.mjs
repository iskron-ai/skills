// The orchestrator raises Antigravity without a window itself (graph @nks/nks-dev, #12904; surface
// #12903, agy 1.5.27): a real daemon of the built bridge, the fake NKS, a substitute agy named by
// the description. Its MCP entry is global: the bridge inherits agy's environment, the pair rides
// it. The conversation id comes from init; the turn's end is result.status. Without a login agy
// prints result ERROR and does not exit (#12907): past a short grace the daemon ends it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseLauncher } from "../bridge/orchestra-launchers.ts";
import { RN, ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless, MODELS } from "./headless-kit.mjs";

const KARTA = "r5#931";
const entry = (id, kind, extra = {}) => ({
  id,
  kind,
  to_standing_id: null,
  to_karta_node_id: null,
  in_reply_to: null,
  author_standing_id: "r5/s804",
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
const flag = (argv, f) => argv[argv.indexOf(f) + 1];

async function raised(t, n, env = {}) {
  const o = await leadingHeadless(t, "agy", {
    env: { FAKE_HEADLESS_HOLD_MS: "12000", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("agy", n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat();
  o.share = (more = []) => o.room("open", [share(n, seat), inviteEntry(n), ...more]);
  await o.share();
  await o.queue([], [{ cursor: `s-${n}`, spawned_for: { invite: n, room: ROOM }, standing: seat }]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  o.seatId = seat;
  return o;
}

test("agy describe: an offer of adapter bridge with optional mode and print_timeout; any other key — agy_invalid", () => {
  const body = (agy) =>
    JSON.stringify({ launcher: "l", adapter: "bridge", limit: 1, harnesses: { agy } });
  const l = parseLauncher(body({ models: ["m"], mode: "plan", print_timeout: "45m" }));
  assert.deepEqual(l.harnesses.agy.headless, {
    harness: "agy",
    bin: null,
    mode: "plan",
    print_timeout: "45m",
  });
  for (const bad of [{ mode: "yolo" }, { print_timeout: "soon" }, { sandbox: "read-only" }])
    assert.equal(parseLauncher(body({ models: ["m"], ...bad })).code, "agy_invalid");
});

test("agy: stream-json print mode in the run's tree, -p last with the brief, the mark as --log-file; the conversation id on the row", async (t) => {
  const o = await raised(t, 55);
  const run = o.run(55);
  const [call, ...more] = o.calls();
  assert.equal(more.length, 0);
  assert.equal(flag(call.argv, "--output-format"), "stream-json");
  assert.equal(flag(call.argv, "--model"), MODELS.agy);
  assert.equal(flag(call.argv, "--mode"), "auto", "the default mode");
  assert.match(flag(call.argv, "--print-timeout"), /^\d+s$/);
  assert.equal(call.argv.at(-3), "--dangerously-skip-permissions");
  assert.equal(call.argv.at(-2), "-p");
  assert.ok(call.argv.at(-1).startsWith(`start ${RN} #931 `), call.argv.at(-1));
  assert.equal(
    flag(call.argv, "--log-file"),
    run.dsh.mark,
    "the mark is the whole --log-file token",
  );
  assert.ok(!run.dsh.mark.startsWith(run.worktree), "the log lies outside the tree");
  assert.equal(call.cwd, run.worktree);
  assert.deepEqual(JSON.parse(call.spawned_for), {
    realm: "r5",
    spawned_for: { room: Number(ROOM), invite: 55 },
  });
  // Review round 2, finding 8: the bridge inherits agy's environment — the daemon's auth dir in it.
  assert.equal(call.auth_dir, o.dir);
  assert.deepEqual(JSON.parse(o.seats()[0].spawned_for), {
    realm: "r5",
    spawned_for: { room: Number(ROOM), invite: 55 },
  });
  assert.match(run.dsh.session, /^[0-9a-f-]{36}$/, "init's conversation_id");
});

test("agy: result SUCCESS with an open partial sleeps; a word returns to the same conversation", async (t) => {
  const o = await raised(t, 65);
  const slept = await o.until(65, (r) => r.state === "dormant", 30_000);
  assert.equal(slept.dsh.final, "completed");
  await o.share([entry(66, "said", { to_standing_id: o.seatId })]);
  const woke = await o.step();
  assert.match(woke.out, /invite 65: dormant_woken_66, launched/, woke.out);
  const [first, again] = o.calls();
  assert.equal(flag(again.argv, "--conversation"), slept.dsh.session);
  assert.equal(again.argv.at(-2), "-p");
  assert.ok(again.argv.at(-1).includes("[66]"), again.argv.at(-1));
  assert.equal(again.cwd, first.cwd);
});

test("agy: result ERROR with no exit past the grace — the daemon ends it, agy_result_error_hung (#12907)", async (t) => {
  const o = await leadingHeadless(t, "agy", {
    seat: false,
    env: {
      FAKE_AGY_MODE: "error-hang",
      FAKE_HEADLESS_HOLD_MS: "300",
      ISKRON_HEADLESS_HANG_MS: "1000",
    },
  });
  await o.queue([headlessInvite("agy", 95)]);
  assert.match((await o.step()).out, /invite 95: launched/);
  const ended = await o.until(95, (r) => r.state === "ended", 40_000);
  assert.equal(ended.why, "agy_result_error_hung", JSON.stringify(ended));
  assert.ok(ended.dsh.exit, "the process is gone");
  assert.equal(ended.dormant, undefined);
});

test("agy: mode plan omits --dangerously-skip-permissions while keeping -p last (#13196)", async (t) => {
  const o = await leadingHeadless(t, "agy", {
    offer: { mode: "plan" },
    env: { FAKE_HEADLESS_HOLD_MS: "200" },
    caseRoom: { status: "open", entries: [inviteEntry(75)] },
  });
  await o.queue([headlessInvite("agy", 75)]);
  assert.match((await o.step()).out, /invite 75: launched/);
  const [call] = o.calls();
  assert.equal(flag(call.argv, "--mode"), "plan");
  assert.ok(!call.argv.includes("--dangerously-skip-permissions"), call.argv.join(" "));
  assert.equal(call.argv.at(-2), "-p");
});

test("agy: no agy binary — agy_missing before any tree", async (t) => {
  const o = await leadingHeadless(t, "agy", { offer: { bin: "/nonexistent/agy" } });
  await o.queue([headlessInvite("agy", 85)]);
  const r = await o.step();
  assert.match(r.out, /invite 85: agy_missing/, r.out + r.err);
  assert.equal(o.run(85), undefined);
});
