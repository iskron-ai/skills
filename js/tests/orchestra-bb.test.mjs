// Behavioral probes for adapter: "bb" in the bridge orchestrator
// (graph @nks/nks-dev, nodes #13430, #13431, #10096 v6; case №6620):
//   1. `adapter: "bb"` validates provider permission modes, strict harness keys, and `visible|hidden`
//      visibility, and rejects `dsh` with `harness_adapter_mismatch`.
//   2. Raises `opencode` (`acp-opencode`) without Orca on PATH from flat `bb thread spawn --json`
//      output, survives a cold-start transitional `idle` window without premature `bb thread stop`,
//      binds `.run-<12 hex>` + `spawned_for` on the daemon without `ISKRON_SPAWNED_FOR` in child env,
//      sleeps on `idle` with `bb thread stop`, wakes via `bb thread tell --mode auto` (without
//      `SPAWN_LINE`), and archives + removes the clean `.worktrees/orchestra-*` tree on case close.
//   3. If a sleeping thread disappears before `bb thread tell`, `wakeFailed` immediately ends the
//      run (`wake_failed_bb_tell_1`), schedules `own_revoke`, and cleans up the worktree instead of
//      looping for 3 hours (#12946).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parseLauncher } from "../bridge/orchestra-launchers.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { cli, invite, leadingDsh, MODEL } from "./dsh-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const HERE = dirname(fileURLToPath(import.meta.url));

const readLines = (f) =>
  existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse) : [];

async function waitFor(fn, why, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const got = await fn();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${why}`);
}

test("adapter bb: parseLauncher validates provider permission modes, visibility, and unknown keys (#13430)", () => {
  const ok = parseLauncher(
    JSON.stringify({
      launcher: "mac-bb",
      adapter: "bb",
      limit: 4,
      harnesses: {
        opencode: { models: ["openai/gpt-6.1-terra"], visibility: "hidden" },
        agy: {
          models: ["gemini-4-carbon"],
          permission_mode: "accept-edits",
          visibility: "visible",
        },
        pi: { models: ["pi-fast"] },
        dsh: { models: ["p/m"] },
      },
    }),
  );
  assert.equal(ok.adapter, "bb");
  assert.equal(ok.harnesses.opencode.bb?.provider, "acp-opencode");
  assert.equal(
    ok.harnesses.opencode.bb?.permission_mode,
    undefined,
    "the machine decides (#14845)",
  );
  assert.equal(ok.harnesses.opencode.bb?.visibility, "hidden");
  assert.equal(ok.harnesses.agy.bb?.provider, "acp-antigravity");
  assert.equal(ok.harnesses.agy.bb?.permission_mode, "accept-edits");
  assert.equal(ok.harnesses.agy.bb?.visibility, "visible");
  assert.equal(ok.harnesses.pi.bb?.provider, "pi");
  assert.equal(ok.harnesses.pi.bb?.visibility, undefined);
  assert.equal(ok.harnesses.dsh.bb, undefined, "dsh stays bare under bb");

  for (const bad of [
    { opencode: { models: ["m"], permission_mode: "auto" } },
    { agy: { models: ["m"], permission_mode: "auto" } },
    { pi: { models: ["m"], permission_mode: "accept-edits" } },
    { opencode: { models: ["m"], visibility: "background" } },
    { opencode: { models: ["m"], permissionMode: "accept-edits" } },
  ]) {
    const res = parseLauncher(
      JSON.stringify({ launcher: "mac-bb", adapter: "bb", limit: 2, harnesses: bad }),
    );
    assert.ok("code" in res, `expected refusal for ${JSON.stringify(bad)}`);
  }
});

test("adapter bb: raises opencode from flat spawn JSON across cold-idle startup, sleeps with runtime stop, wakes via bb thread tell, and archives + cleans worktree (#13430, #13431)", async (t) => {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-bb-")));
  t.after(() => removeDir(box));
  const bbBin = join(box, "bb");
  const bbState = join(box, "bb-state.json");
  const bbLog = join(box, "bb-calls.log");
  const authHolder = join(box, "auth-dir.txt");
  const sourceHolder = join(box, "source-dir.txt");
  writeFileSync(
    bbBin,
    `#!/bin/sh\nFAKE_BB_AUTH_DIR="$(cat "${authHolder}" 2>/dev/null)" FAKE_BB_SOURCE="$(cat "${sourceHolder}" 2>/dev/null)" exec "${NODE}" "${join(HERE, "fake-bb.mjs")}" "$@"\n`,
    { mode: 0o755 },
  );

  const o = await leadingDsh(t, {
    adapter: "bb",
    orca: false,
    harnesses: () => ({
      opencode: { models: [MODEL], bin: bbBin, visibility: "hidden" },
      agy: { models: ["gemini-4-carbon"], bin: bbBin },
      pi: { models: ["pi-fast"], bin: bbBin },
    }),
    env: {
      FAKE_BB_STATE: bbState,
      FAKE_BB_LOG: bbLog,
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_COLD_IDLE_MS: "500",
      FAKE_BB_HOLD_MS: "1500",
      BB_THREAD_ID: "thr_parent_leak",
      BB_THREAD_TOKEN: "tok_parent_leak",
    },
    serverFile: false,
    processes: () => {
      if (!existsSync(bbState)) return [];
      const s = JSON.parse(readFileSync(bbState, "utf8"));
      return Object.values(s.threads)
        .filter((th) => th.runtimePid)
        .map((th) => ({ pid: th.runtimePid }));
    },
  });
  writeFileSync(authHolder, o.dir);
  writeFileSync(sourceHolder, o.checkout);
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];

  await o.queue([invite(1, { harness: "opencode", model: MODEL })]);
  const plan = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(plan.code, 0, plan.err || plan.out);
  assert.match(plan.out, /thread spawn[\s\S]*--provider acp-opencode/);

  const step1 = await o.step();
  assert.equal(step1.code, 0, step1.err || step1.out);
  assert.match(step1.out, /launched/, step1.out);

  const spawnedCall = await waitFor(
    () => readLines(bbLog).find((c) => c.cmd === "thread spawn"),
    "bb thread spawn call",
  );
  assert.equal(spawnedCall.provider, "acp-opencode");
  assert.equal(spawnedCall.project, "proj_probe");
  assert.equal(spawnedCall.permissionMode, "full");
  assert.equal(spawnedCall.visibility, "hidden");
  assert.equal(spawnedCall.leakedThreadEnv, false, "BB_THREAD_ID/TOKEN must be stripped");
  assert.match(spawnedCall.prompt, /^iskron\/spawned_for:/);
  const worktreePath = spawnedCall.environment;
  assert.ok(existsSync(worktreePath), `expected worktree ${worktreePath}`);

  // Worker survived the 500ms cold-idle window without premature `bb thread stop` and stood `.run-<12 hex>`:
  const seat1 = await waitFor(() => readLines(`${bbLog}.seats`)[0], "turn 1 seat registration");
  assert.ok(seat1.standing, `expected standing id, got: ${JSON.stringify(seat1)}`);
  assert.match(seat1.seatName ?? "", /\.run-[0-9a-f]{12}$/);

  const entries = [
    { id: 1, kind: "invite", author: "@tester:lead", to_karta_node_id: "role-931" },
    { id: 2, kind: "joined", author_standing_id: seat1.standing },
    {
      id: 3,
      kind: "progress",
      line: { key: "probe-slice", verdict: "partial" },
      payload: { verdict: "partial" },
      author_standing_id: seat1.standing,
    },
  ];
  await o.room("open", entries);
  await o.queue([]);

  const dormantRow = await o.until(1, (r) => r.state === "dormant");
  assert.equal(dormantRow.bb?.thread, spawnedCall.id);
  const stop1 = readLines(bbLog).find((c) => c.cmd === "thread stop" && c.id === spawnedCall.id);
  assert.ok(stop1, "idle turn must call bb thread stop to unload runtime RAM");

  // Wake via `bb thread tell` across cold-idle window:
  entries.push({
    id: 4,
    kind: "ask",
    author: "@tester:lead",
    to_standing_id: seat1.standing,
    body: "Проверь ещё один крайний случай",
  });
  await o.room("open", entries);

  const stepWake = await o.step();
  assert.equal(stepWake.code, 0, stepWake.err || stepWake.out);
  assert.match(stepWake.out, /dormant_woken_4, launched/, stepWake.out);

  const tellCall = readLines(bbLog).find((c) => c.cmd === "thread tell");
  assert.ok(tellCall, `expected bb thread tell: ${JSON.stringify(readLines(bbLog))}`);
  assert.equal(
    tellCall.mode,
    "queue",
    "the dormant wake queues behind a live turn, never steers it",
  );
  assert.ok(
    !tellCall.msg.trimStart().startsWith("iskron/spawned_for:"),
    "continuation must never send SPAWN_LINE to non-empty opencode thread",
  );

  // Turn 2 worker must actually run (not be stopped prematurely during cold-idle):
  const seat2 = await waitFor(() => readLines(`${bbLog}.seats`)[1], "turn 2 worker execution");
  assert.ok(seat2, "turn 2 worker ran after wake");

  await o.until(1, (r) => r.state === "dormant" && r.dormant?.cursor === 4);

  // Delete the sleeping thread from bb state and send word #5 -> wakeFailed must end immediately (#12946):
  const curState = JSON.parse(readFileSync(bbState, "utf8"));
  delete curState.threads[spawnedCall.id];
  writeFileSync(bbState, JSON.stringify(curState, null, 2));

  entries.push({
    id: 5,
    kind: "ask",
    author: "@tester:lead",
    to_standing_id: seat1.standing,
    body: "Второй вопрос после удаления треда",
  });
  await o.room("open", entries);

  const stepDeadWake = await o.step();
  assert.equal(stepDeadWake.code, 0, stepDeadWake.err || stepDeadWake.out);
  assert.match(stepDeadWake.out, /dormant_woken_5, bb_tell_1/, stepDeadWake.out);

  const endedRow = await o.until(1, (r) => r.state === "ended" && r.tree?.state === "removed");
  assert.equal(endedRow.end?.cause, "session_lost");
  assert.ok(endedRow.own_revoke, `expected own_revoke to settle, got: ${JSON.stringify(endedRow)}`);
  assert.equal(existsSync(worktreePath), false, "worktree cleaned up after dead thread wakeFailed");
});

test("adapter bb: early seat registration while bb thread spawn is still in preparing survives into raised/dormant without false no_seat (#13431)", async (t) => {
  const box = realpathSync.native(mkdtempSync(join(tmpdir(), "iskron-bb-race-")));
  t.after(() => removeDir(box));
  const bbBin = join(box, "bb");
  const bbState = join(box, "bb-state.json");
  const bbLog = join(box, "bb-calls.log");
  const authHolder = join(box, "auth-dir.txt");
  const sourceHolder = join(box, "source-dir.txt");
  // Delay CLI exit on `thread spawn` by 2s so the worker registers its seat BEFORE `bbRun` returns:
  writeFileSync(
    bbBin,
    `#!/bin/sh
OUT=$(FAKE_BB_AUTH_DIR="$(cat "${authHolder}" 2>/dev/null)" FAKE_BB_SOURCE="$(cat "${sourceHolder}" 2>/dev/null)" "${NODE}" "${join(HERE, "fake-bb.mjs")}" "$@")
CODE=$?
if [ "$1" = "thread" ] && [ "$2" = "spawn" ]; then
  sleep 2
fi
printf '%s\\n' "$OUT"
exit $CODE
`,
    { mode: 0o755 },
  );

  const o = await leadingDsh(t, {
    adapter: "bb",
    orca: false,
    harnesses: () => ({
      opencode: { models: [MODEL], bin: bbBin, visibility: "hidden" },
    }),
    env: {
      FAKE_BB_STATE: bbState,
      FAKE_BB_LOG: bbLog,
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
      FAKE_BB_COLD_IDLE_MS: "0",
      FAKE_BB_HOLD_MS: "800",
    },
    serverFile: false,
    processes: () => {
      if (!existsSync(bbState)) return [];
      const s = JSON.parse(readFileSync(bbState, "utf8"));
      return Object.values(s.threads)
        .filter((th) => th.runtimePid)
        .map((th) => ({ pid: th.runtimePid }));
    },
  });
  writeFileSync(authHolder, o.dir);
  writeFileSync(sourceHolder, o.checkout);
  o.fake.state.structured = true;
  o.fake.state.futureArgs.iskron_channel = ["spawned_for"];

  await o.queue([invite(1, { harness: "opencode", model: MODEL })]);
  const step1 = await o.step();
  assert.equal(step1.code, 0, step1.err || step1.out);
  assert.match(step1.out, /launched/, step1.out);

  const seat1 = await waitFor(() => readLines(`${bbLog}.seats`)[0], "early turn 1 seat");
  assert.ok(seat1.standing, `expected standing id, got: ${JSON.stringify(seat1)}`);

  const spawnedCall = readLines(bbLog).find((c) => c.cmd === "thread spawn");
  assert.ok(spawnedCall, "expected thread spawn call");
  assert.ok(existsSync(spawnedCall.environment), "worktree must still exist");

  await o.room("open", [
    { id: 1, kind: "invite", author: "@tester:lead", to_karta_node_id: "role-931" },
    { id: 2, kind: "joined", author_standing_id: seat1.standing },
    {
      id: 3,
      kind: "progress",
      line: { key: "early-race-slice", verdict: "partial" },
      payload: { verdict: "partial" },
      author_standing_id: seat1.standing,
    },
  ]);
  await o.queue([]);

  const dormantRow = await o.until(1, (r) => r.state === "dormant" || r.state === "ended");
  assert.equal(dormantRow.state, "dormant", `expected dormant, got: ${JSON.stringify(dormantRow)}`);
  assert.equal(dormantRow.standing_id, seat1.standing, "early standing_id must be preserved");
  assert.equal(dormantRow.bb?.thread, spawnedCall.id);
  assert.equal(existsSync(spawnedCall.environment), true, "worktree must NOT be deleted");
  const archived = readLines(bbLog).find((c) => c.cmd === "thread archive");
  assert.equal(archived, undefined, "thread must NOT be archived while partial share is open");
});
