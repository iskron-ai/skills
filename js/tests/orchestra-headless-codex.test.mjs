// The orchestrator raises Codex without a window itself (graph @nks/nks-dev, #12904; surface
// #12901, codex-cli 0.153.4): a real daemon of the built bridge, the fake NKS, a substitute codex
// named by the description. Codex filters its MCP server's environment (#12905): the call's pair
// rides `-c mcp_servers.<n>.env.ISKRON_SPAWNED_FOR=`; the thread id comes from thread.started; the
// launch's mark is `-c <product>_run="…"` (Codex takes an unknown key silently, observed live).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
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
const configs = (argv) => argv.flatMap((a, i) => (argv[i - 1] === "-c" ? [a] : []));

async function raised(t, n, env = {}, temporary = false) {
  const o = await leadingHeadless(t, "codex", {
    env: { FAKE_HEADLESS_HOLD_MS: "12000", ...env },
    caseRoom: { status: "open", entries: [inviteEntry(n)] },
  });
  const call = headlessInvite("codex", n);
  if (temporary) call.payload = {};
  await o.queue([call]);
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

test("codex describe: an offer of adapter bridge with an optional sandbox; any other key — codex_invalid", () => {
  const body = (codex) =>
    JSON.stringify({ launcher: "l", adapter: "bridge", limit: 1, harnesses: { codex } });
  const l = parseLauncher(body({ models: ["m"], sandbox: "read-only" }));
  assert.deepEqual(l.harnesses.codex.headless, {
    harness: "codex",
    bin: null,
    sandbox: "read-only",
  });
  for (const bad of [{ sandbox: "none" }, { permission_mode: "plan" }, { bin: "codex" }])
    assert.equal(parseLauncher(body({ models: ["m"], ...bad })).code, "codex_invalid");
});

test("codex: exec --json in the run's tree, the pair in the MCP server's env, the mark in -c; the thread id on the row", async (t) => {
  const o = await raised(t, 54, { ISKRON_ORCHESTRA_AUTO: "" });
  const run = o.run(54);
  const [call, ...more] = o.calls();
  assert.equal(more.length, 0);
  assert.ok(!call.argv.includes("--skip-git-repo-check"));
  assert.deepEqual(call.argv.slice(0, 4), ["exec", "--json", "-m", MODELS.codex]);
  assert.equal(flag(call.argv, "-s"), "workspace-write", "the careful sandbox");
  assert.equal(
    flag(call.argv, "--add-dir"),
    realpathSync.native(join(o.checkout, ".git")),
    "the tree's shared git-dir is writable for its commits",
  );
  const c = configs(call.argv);
  const pair = c.find((x) => /^mcp_servers\.[^.]+\.env\.ISKRON_SPAWNED_FOR=/.test(x));
  assert.deepEqual(JSON.parse(JSON.parse(pair.slice(pair.indexOf("=") + 1))), {
    realm: "r5",
    spawned_for: { room: Number(ROOM), invite: 54 },
  });
  assert.ok(
    c.some((x) => /^mcp_servers\.[^.]+\.args=\[".*\.mjs"\]$/.test(x)),
    c.join(" "),
  );
  // Review round 2, finding 8: Codex hands its server only its config's env — the auth dir rides it.
  const auth = c.find((x) => /^mcp_servers\.[^.]+\.env\.ISKRON_BRIDGE_AUTH_DIR=/.test(x));
  assert.equal(auth && JSON.parse(auth.slice(auth.indexOf("=") + 1)), o.dir, c.join(" "));
  // LAB (D1): a bridge handed nothing of the parent's, and no server file in the auth dir, fell
  // to the default production server. The daemon's server rides the config outright.
  const url = c.find((x) => /^mcp_servers\.[^.]+\.env\.ISKRON_BRIDGE_URL=/.test(x));
  assert.equal(url && JSON.parse(url.slice(url.indexOf("=") + 1)), `${o.fake.base}/mcp`);
  assert.equal(o.seats()[0].why, undefined, "never a bridge bound for the default server");
  // LAB (D2): under `codex exec`'s approval policy never, our server's tools are approved outright.
  assert.ok(c.some((x) => /^mcp_servers\.[^.]+\.default_tools_approval_mode="approve"$/.test(x)));
  assert.match(run.dsh.mark, /^[a-z]+_run="orchestra-[0-9a-f-]{36}"$/);
  assert.ok(c.includes(run.dsh.mark), "the mark is the whole -c token");
  assert.equal(call.cwd, run.worktree);
  assert.ok(call.argv.at(-1).startsWith(`start ${RN} #931 `), call.argv.at(-1));
  assert.match(run.dsh.session, /^[0-9a-f-]{36}$/, "thread.started's thread_id");
  assert.deepEqual(
    JSON.parse(o.seats()[0].spawned_for),
    {
      realm: "r5",
      spawned_for: { room: Number(ROOM), invite: 54 },
    },
    "the bridge got the pair",
  );
});

test("codex: turn.completed with an open partial sleeps; a word resumes the same thread — exec resume, sandbox by -c", async (t) => {
  const o = await raised(t, 64, { ISKRON_ORCHESTRA_AUTO: "" });
  const slept = await o.until(64, (r) => r.state === "dormant", 30_000);
  assert.equal(slept.dsh.final, "completed");
  await o.share([entry(65, "said", { to_standing_id: o.seatId })]);
  const woke = await o.step();
  assert.match(woke.out, /invite 64: dormant_woken_65, launched/, woke.out);
  const [first, again] = o.calls();
  assert.deepEqual(again.argv.slice(0, 3), ["exec", "resume", "--json"]);
  assert.equal(again.argv.at(-2), slept.dsh.session, "the same thread");
  assert.ok(again.argv.at(-1).includes("[65]"), again.argv.at(-1));
  for (const f of ["-s", "-C", "--add-dir"]) assert.ok(!again.argv.includes(f), f);
  assert.ok(configs(again.argv).includes('sandbox_mode="workspace-write"'), again.argv.join(" "));
  assert.equal(again.cwd, first.cwd);
});

for (const replaced of [false, true])
  test(`codex temporary: sleep and wake with ${replaced ? "replacement" : "original folder"}`, async (t) => {
    const n = 74;
    const o = await raised(t, n, { ISKRON_ORCHESTRA_AUTO: "" }, true);
    const { worktree: path } = await o.until(n, (r) => r.state === "dormant", 30000);
    t.after(() => rmSync(path, { recursive: true, force: true }));
    assert.ok(o.calls()[0].argv.includes("--skip-git-repo-check"));
    if (replaced) {
      renameSync(path, `${path}-old`);
      t.after(() => rmSync(`${path}-old`, { recursive: true, force: true }));
      mkdirSync(path);
    }
    await o.share([entry(n + 1, "said", { to_standing_id: o.seatId })]);
    const woke = await o.step();
    if (replaced) {
      assert.match(woke.out, /tree_identity_unverified/, woke.out);
      await o.until(n, (r) => r.tree?.state === "retained");
      assert.equal(o.calls().length, 1);
      assert.ok(existsSync(path));
      return;
    }
    assert.match(woke.out, /dormant_woken_75, launched/, woke.out);
    const slept = await o.until(
      n,
      (r) => r.state === "dormant" && r.dormant.cursor === n + 1,
      30000,
    );
    const again = o.calls()[1];
    assert.equal(again.cwd, path);
    assert.equal(again.argv[1], "resume");
    assert.ok(again.argv.includes("--skip-git-repo-check"));
    await o.queue(
      [],
      ["left", "idle_due"].map((cause, i) => ({
        cursor: `idle-${i}`,
        n: i + 2,
        cause,
        rooms: [],
        standing: slept.standing_id,
        spawned_for: { invite: n, room: ROOM },
      })),
    );
    await o.step();
    await o.until(n, (r) => r.state === "ended" && r.tree?.state === "removed");
    assert.ok(!existsSync(path));
  });

test("codex: turn.failed with exit 1 is no clean end — no sleep", async (t) => {
  const o = await raised(t, 74, { FAKE_CODEX_MODE: "error", FAKE_HEADLESS_HOLD_MS: "8000" });
  const gone = await o.until(74, (r) => !!r.dsh?.exit, 30_000);
  assert.equal(gone.dsh.exit, "1");
  assert.equal(gone.dsh.final, "failed");
  await o.step();
  const after = await o.until(74, (r) => r.state !== "launched" && r.state !== "raised", 30_000);
  assert.notEqual(after.state, "dormant", JSON.stringify(after));
});

test("codex: no codex binary — codex_missing before any tree", async (t) => {
  const o = await leadingHeadless(t, "codex", { offer: { bin: "/nonexistent/codex" } });
  await o.queue([headlessInvite("codex", 84)]);
  const r = await o.step();
  assert.match(r.out, /invite 84: codex_missing/, r.out + r.err);
  assert.equal(o.run(84), undefined);
});
