// The orchestrator raises Claude Code without a window itself (graph @nks/nks-dev, #12904;
// surface #12900): a real daemon of the built bridge, the fake NKS, a substitute claude named by
// the description. Our bridge rides --mcp-config under --strict-mcp-config, the plugin's hooks
// stay (no --bare, no --safe-mode); the turn's end is the `result` event.
import assert from "node:assert/strict";
import { test } from "node:test";

import { REALM, ROOM } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless, MODELS } from "./headless-kit.mjs";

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
    line: { key: "probe-share", verdict: "partial" },
    payload: { verdict: "partial" },
  });
const inviteEntry = (n) => entry(n, "invite", { to_karta_node_id: KARTA });
const seatSignal = (n, seat) => ({
  cursor: `s-${n}`,
  spawned_for: { invite: n, room: ROOM },
  standing: seat,
});
const flag = (argv, f) => argv[argv.indexOf(f) + 1];

/** Launched; the MCP entry's bridge stood the call's seat and the run bound it (#12904). */
async function raised(t, n, { env = {}, offer = {} } = {}) {
  const o = await leadingHeadless(t, "claude", {
    offer,
    env: { FAKE_HEADLESS_HOLD_MS: "12000", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  await o.queue([headlessInvite("claude", n)]);
  const first = await o.step();
  assert.match(first.out, new RegExp(`invite ${n}: launched`), first.out + first.err);
  const seat = await o.seat();
  o.share = (entries = []) => o.room("open", [share(n, seat), inviteEntry(n), ...entries]);
  await o.share();
  await o.queue([], [seatSignal(n, seat)]);
  await o.step();
  await o.until(n, (r) => r.standing_id === seat, 20_000);
  o.seatId = seat;
  return o;
}

test("claude: launched -p stream-json with its own session uuid, our bridge alone over MCP, hooks kept", async (t) => {
  const o = await raised(t, 52, { env: { ISKRON_ORCHESTRA_AUTO: "" } });
  const run = o.run(52);
  assert.equal(run.harness, "claude");
  const [call, ...more] = o.calls();
  assert.equal(more.length, 0);
  assert.deepEqual(call.argv.slice(0, 5), [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--session-id",
  ]);
  const id = flag(call.argv, "--session-id");
  assert.match(id, UUID);
  assert.equal(flag(call.argv, "--model"), MODELS.claude);
  assert.equal(flag(call.argv, "--permission-mode"), "acceptEdits", "the careful mode");
  assert.ok(call.argv.includes("--strict-mcp-config"));
  assert.ok(!call.argv.includes("--bare") && !call.argv.includes("--safe-mode"));
  const servers = Object.values(call.mcp?.mcpServers ?? {});
  assert.equal(servers.length, 1, JSON.stringify(call.mcp));
  assert.match(servers[0].args.at(-1), /\.mjs$/, "the bridge file");
  // Review round 2, finding 8: the MCP entry names the daemon's auth dir itself.
  assert.equal(servers[0].env?.ISKRON_BRIDGE_AUTH_DIR, o.dir, JSON.stringify(servers[0]));
  // The daemon's server named outright in the entry's env (D1), never left to what Claude passes.
  assert.equal(servers[0].env?.ISKRON_BRIDGE_URL, `${o.fake.base}/mcp`, JSON.stringify(servers[0]));
  assert.equal(call.cwd, run.worktree);
  assert.deepEqual(JSON.parse(call.spawned_for), { invite: 52, room: ROOM });
  assert.equal(call.orchestra, null);
  assert.ok(call.argv.at(-1).startsWith(`start ${REALM} #931 `), call.argv.at(-1));
  assert.equal(run.dsh.session, id, "the init event's session id is recorded on the row");
  assert.equal(o.orcaCalls().length, 0);
});

test("claude: the description's permission mode rides the launch", async (t) => {
  const o = await raised(t, 53, { offer: { permission_mode: "bypassPermissions" } });
  assert.equal(flag(o.calls()[0].argv, "--permission-mode"), "bypassPermissions");
});

test("claude: a clean result with an open partial sleeps; a word to the call's seat resumes the same session", async (t) => {
  const o = await raised(t, 62);
  const slept = await o.until(62, (r) => r.state === "dormant", 30_000);
  assert.equal(slept.dsh.final, "completed");
  assert.equal(o.fake.state.orders.human.filter((h) => h.body?.reason_code).length, 0);
  await o.share([entry(63, "said", { to_standing_id: o.seatId })]);
  const woke = await o.step();
  assert.match(woke.out, /invite 62: dormant_woken_63, launched/, woke.out);
  const [first, again] = o.calls();
  assert.equal(flag(again.argv, "--resume"), flag(first.argv, "--session-id"), "claude --resume");
  assert.ok(!again.argv.includes("--session-id"));
  assert.equal(again.cwd, first.cwd);
});

test("claude: result is_error with exit 1 is no clean end — no sleep", async (t) => {
  const o = await raised(t, 72, {
    env: { FAKE_CLAUDE_MODE: "error", FAKE_HEADLESS_HOLD_MS: "8000" },
  });
  const gone = await o.until(72, (r) => !!r.dsh?.exit, 30_000);
  assert.equal(gone.dsh.exit, "1");
  assert.notEqual(gone.dsh.final, "completed");
  await o.step();
  const after = await o.until(72, (r) => r.state !== "launched" && r.state !== "raised", 30_000);
  assert.notEqual(after.state, "dormant", JSON.stringify(after));
});

test("claude: no claude binary — claude_missing before any tree", async (t) => {
  const o = await leadingHeadless(t, "claude", { offer: { bin: "/nonexistent/claude" } });
  await o.queue([headlessInvite("claude", 82)]);
  const r = await o.step();
  assert.match(r.out, /invite 82: claude_missing/, r.out + r.err);
  assert.equal(o.run(82), undefined);
  assert.equal(o.calls().length, 0);
});
