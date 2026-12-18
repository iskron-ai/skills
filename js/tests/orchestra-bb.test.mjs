// Behavioral probes for adapter: "bb" in the bridge orchestrator
// (graph @nks/nks-dev, nodes #13430, #13431, #10096 v6; case №6620):
//   1. `adapter: "bb"` raises opencode (`acp-opencode`), agy (`acp-antigravity`), and pi (`pi`)
//      without Orca on PATH, resolving checkouts & projectId from `bb project list --json`,
//      stripping inherited `BB_THREAD_*` env, and deriving `.run-<12 hex>` + `spawned_for` on the
//      daemon via `BB_THREAD_ID` / worktree binding without `ISKRON_SPAWNED_FOR` in child env.
//   2. Once a turn settles to `idle`, the observer unloads the idle runtime (`bb thread stop`),
//      enters `dormant` while the case share remains open (e.g. a `partial` line), wakes via
//      `bb thread tell --mode auto` (without `SPAWN_LINE` on Turn 2!) when a waking case word
//      arrives, and archives the thread (`bb thread archive`) + removes the clean
//      `.worktrees/orchestra-*` tree when the case closes or the share finishes.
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

test("adapter bb: parseLauncher validates provider permission modes and rejects dsh with harness_adapter_mismatch (#13430)", () => {
  const ok = parseLauncher(
    JSON.stringify({
      launcher: "mac-bb",
      adapter: "bb",
      limit: 4,
      harnesses: {
        opencode: { models: ["openai/gpt-6.1-terra"] },
        agy: { models: ["gemini-4-carbon"], permission_mode: "accept-edits" },
        pi: { models: ["pi-fast"] },
        dsh: { models: ["p/m"] },
      },
    }),
  );
  assert.equal(ok.adapter, "bb");
  assert.equal(ok.harnesses.opencode.bb?.provider, "acp-opencode");
  assert.equal(ok.harnesses.opencode.bb?.permission_mode, "full");
  assert.equal(ok.harnesses.agy.bb?.provider, "acp-antigravity");
  assert.equal(ok.harnesses.agy.bb?.permission_mode, "accept-edits");
  assert.equal(ok.harnesses.pi.bb?.provider, "pi");
  assert.equal(ok.harnesses.dsh.bb, undefined, "dsh stays bare under bb");

  // `acp-opencode` and `acp-antigravity` reject `auto`; `pi` rejects `accept-edits`:
  for (const bad of [
    { opencode: { models: ["m"], permission_mode: "auto" } },
    { agy: { models: ["m"], permission_mode: "auto" } },
    { pi: { models: ["m"], permission_mode: "accept-edits" } },
  ]) {
    const res = parseLauncher(
      JSON.stringify({ launcher: "mac-bb", adapter: "bb", limit: 2, harnesses: bad }),
    );
    assert.ok("code" in res, `expected invalid permission_mode refusal for ${JSON.stringify(bad)}`);
  }
});

test("adapter bb: raises opencode via bb without Orca, binds spawned_for + .run-<hex> seat without env, sleeps on idle with runtime stop, wakes via bb thread tell, and archives + cleans worktree on close (#13430, #13431)", async (t) => {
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
      opencode: { models: [MODEL], bin: bbBin },
      agy: { models: ["gemini-4-carbon"], bin: bbBin },
      pi: { models: ["pi-fast"], bin: bbBin },
    }),
    env: {
      FAKE_BB_STATE: bbState,
      FAKE_BB_LOG: bbLog,
      FAKE_SEAT_BRIDGE: BRIDGE,
      FAKE_BB_PROVISIONAL: "1",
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

  // Queue invite #1 for opencode and verify dry-run plan line:
  await o.queue([invite(1, { harness: "opencode", model: MODEL })]);
  const plan = await cli(o.dir, ["step", "--dry-run"]);
  assert.equal(plan.code, 0, plan.err || plan.out);
  assert.match(plan.out, /thread spawn[\s\S]*--provider acp-opencode/);

  // 1. Live tact raises opencode via `bb thread spawn` and resolves projectId `proj_probe` from `bb project list`!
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
  assert.equal(spawnedCall.visibility, "background");
  assert.equal(spawnedCall.leakedThreadEnv, false, "BB_THREAD_ID/TOKEN must be stripped");
  assert.match(spawnedCall.prompt, /^iskron\/spawned_for:/);
  const worktreePath = spawnedCall.environment;
  assert.ok(existsSync(worktreePath), `expected worktree ${worktreePath}`);

  // 2. Worker stood `.run-<12 hex>` seat WITHOUT ISKRON_SPAWNED_FOR in env:
  const seat1 = await waitFor(() => readLines(`${bbLog}.seats`)[0], "turn 1 seat registration");
  assert.ok(seat1.standing, `expected standing id, got: ${JSON.stringify(seat1)}`);
  assert.match(seat1.seatName ?? "", /\.run-[0-9a-f]{12}$/);

  // Record joined + open `partial` line on the case BEFORE the 600ms turn finishes so share is open:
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

  // 3. Observer sees thread `idle` -> unloads runtime (`bb thread stop`) and puts run to `dormant`:
  const dormantRow = await o.until(1, (r) => r.state === "dormant");
  assert.equal(dormantRow.bb?.thread, spawnedCall.id);
  const stop1 = readLines(bbLog).find((c) => c.cmd === "thread stop" && c.id === spawnedCall.id);
  assert.ok(stop1, "idle turn must call bb thread stop to unload runtime RAM");

  // 4. Add a waking `ask` addressed to the seat -> `step` wakes via `bb thread tell`!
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
  assert.equal(tellCall.mode, "auto");
  assert.ok(
    !tellCall.msg.trimStart().startsWith("iskron/spawned_for:"),
    "continuation must never send SPAWN_LINE to non-empty opencode thread",
  );

  // Wait for Turn 2 to settle back to dormant, then close the case -> ends, archives thread, removes worktree!
  await o.until(1, (r) => r.state === "dormant" && r.dormant?.cursor === 4);

  entries.push({ id: 5, kind: "closed", author: "@tester:lead" });
  await o.room("closed", entries);

  const stepEnd = await o.step();
  assert.equal(stepEnd.code, 0, stepEnd.err || stepEnd.out);
  assert.match(stepEnd.out, /dormant_case_closed/, stepEnd.out);

  await waitFor(
    () => readLines(bbLog).find((c) => c.cmd === "thread archive" && c.id === spawnedCall.id),
    "bb thread archive on ended run",
  );
  await waitFor(() => !existsSync(worktreePath), "clean orchestra worktree removed after end");
});
