// Behavioural probes for Iteration 2 of narrow skills, rituals, agy headless, and strict-schema
// placeholders (graph @nks/nks-dev: #13194, #13196, #13197, #13208).
// Mock provenance (#3600 row 5):
// - git push deletion lines (` - [deleted] <ref>`): observed on git 2.x stderr and live dsh wake4 run (`f683b186.wake4.events.ndjson`, #13194);
// - dsh `tools/post-execute` & `session/event` (`turn/start`): @deepseek-ai/dsh 0.2.2-rc.1 SDK & live wake4 run (#11071, #13194);
// - agy `--dangerously-skip-permissions` before `-p`: observed live on agy 1.5.27 print mode (#12903, #13196);
// - OpenAI Responses strict-schema `iskron_stand` envelope (`spawned_for: {invite: 0, room: ""}`, `status: ""`): observed live in Wave A dsh runs `5b5c2573` / `45688dc5` / `c19dc05c` on `gpt-6.1-sol` (#13197).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { AGY } from "../bridge/orchestra-headless-agy.ts";
import { ORCHESTRA } from "../delivery/index.ts";
import { riteLines } from "../dsh/rites.ts";
import { pushed, pushedAgain, pushedTo } from "../shared/ritualjudge.ts";
import * as spawnedForMod from "../shared/spawned-for.ts";
import { namesTrunk, toTrunk, unreadRefLines } from "../shared/trunkpush.ts";
import { BUILT } from "./built.mjs";
import { startFakeNks } from "./fake-nks.mjs";
import { FILE, NODE, PAT, textOf } from "./ownseat-kit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const REALM = "@nks/nks-dev";

function makeGitMainRepo(t) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "iter2-git-")));
  const origin = join(base, "origin.git");
  const repo = join(base, "work");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["clone", "-q", origin, repo]);
  execFileSync("git", ["-C", repo, "config", "user.email", "p@x"]);
  execFileSync("git", ["-C", repo, "config", "user.name", "p"]);
  execFileSync("git", ["-C", repo, "commit", "-q", "--allow-empty", "-m", "init"]);
  execFileSync("git", ["-C", repo, "push", "-q", "-u", "origin", "main"]);
  return repo;
}

function spawnBridge(t, serverUrl, authDir, cwd, extraEnv = {}) {
  const proc = spawn(NODE, [FILE, serverUrl, "--no-browser", "--auth-dir", authDir], {
    cwd,
    env: {
      ...process.env,
      ISKRON_BRIDGE_TOKEN: PAT,
      ISKRON_BRIDGE_NO_UPDATE: "1",
      ISKRON_BRIDGE_NO_BROWSER: "1",
      ISKRON_BRIDGE_DAEMON: "0",
      ...extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const waiters = new Map();
  let buf = "";
  let seq = 0;
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) waiters.get(msg.id)?.(msg);
    }
  });
  t.after(async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const exited = new Promise((r) => proc.once("exit", r));
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(timer);
  });
  return {
    call(method, params = {}) {
      const id = ++seq;
      const p = new Promise((res, rej) => {
        waiters.set(id, res);
        setTimeout(() => rej(new Error(`timeout on ${method}`)), 15_000).unref();
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      return p;
    },
  };
}

test("#13194: git push --delete / :ref never wakes push or trunk rituals, while mixed pushes preserve branch/trunk and pushedAgain", (t) => {
  const mainRepo = makeGitMainRepo(t);

  // 1. trunkpush: deletion refspecs are skipped and never turned into HEAD or trunk.
  assert.equal(namesTrunk(["origin :main"]), false);
  assert.equal(namesTrunk(["origin +:refs/heads/main"]), false);
  assert.equal(namesTrunk(["origin --delete main"]), false);
  assert.equal(namesTrunk(["origin -d master"]), false);
  assert.equal(namesTrunk(["origin feat/new :main"]), false);
  assert.equal(namesTrunk(["origin main :feat/old"]), true);
  assert.equal(toTrunk(["origin :feat/x"], "", mainRepo), false);

  // 2. unreadRefLines: `- [deleted] <ref>` is a known report line, not unread; truncated `- [deleted]` stays unread.
  const mixedRepeatOut =
    "To github.com:o/r.git\n   a1b2c3d..e4f5a6b  feat/x -> feat/x\n - [deleted]         feat/old";
  assert.equal(unreadRefLines(mixedRepeatOut), 0);
  assert.equal(
    pushedAgain({ command: "git push origin feat/x :feat/old", output: mixedRepeatOut, exit: 0 }),
    true,
  );
  const cutDeleteOut =
    "To github.com:o/r.git\n   a1b2c3d..e4f5a6b  feat/x -> feat/x\n - [deleted]   ";
  assert.equal(unreadRefLines(cutDeleteOut), 1);
  assert.equal(
    pushedAgain({ command: "git push origin feat/x :feat/old", output: cutDeleteOut, exit: 0 }),
    false,
  );

  // 3. Pure deletion reports and pure deletion arguments return pushed === false.
  const delOut = "To github.com:o/r.git\n - [deleted]         feat/x";
  const delAndEqOut =
    "To github.com:o/r.git\n = [up to date]      main -> main\n - [deleted]         feat/x";
  for (const call of [
    { command: "git push origin --delete feat/x", output: delOut, exit: 0 },
    { command: "git push origin -d feat/x 2>&1 | tail -3", output: delOut, exit: 0 },
    { command: "git push origin :feat/x", output: delOut, exit: 0 },
    { command: "git push origin :refs/heads/feat/x", output: "", exit: 0 },
    { command: "git push origin +:feat/x", output: "", exit: 0 },
    { command: "git push -q origin --delete feat/x", output: "", exit: 0 },
    { command: "git push -q -d origin feat/x", output: "", exit: 0 },
    { command: "git push -q origin :feat/x", output: "", exit: 0 },
    { command: "git push origin tag v1 :feat/x", output: "", exit: 0 },
    { command: "git push --prune origin", output: delOut, exit: 0 },
    { command: "git push --prune origin", output: delAndEqOut, exit: 0 },
  ]) {
    assert.equal(pushed(call, mainRepo), false, JSON.stringify(call));
    assert.equal(pushedTo(call, mainRepo), null, JSON.stringify(call));
  }

  // 4. Mixed push (`main :feat/old`, in either output order and with empty output) still ships to trunk.
  for (const out of [
    "To github.com:o/r.git\n   a1b2c3d..e4f5a6b  main -> main\n - [deleted]         feat/old",
    "To github.com:o/r.git\n - [deleted]         feat/old\n   a1b2c3d..e4f5a6b  main -> main",
    "",
  ]) {
    const call = { command: "git push origin main :feat/old", output: out, exit: 0 };
    assert.equal(pushed(call, mainRepo), true, out);
    assert.equal(pushedTo(call, mainRepo), "trunk", out);
  }
  const mixedBranch = { command: "git push origin feat/new :main", output: "", exit: 0 };
  assert.equal(pushed(mixedBranch, mainRepo), true);
  assert.equal(pushedTo(mixedBranch, mainRepo), "branch");
});

test("#13194: dsh plugin deduplicates push and merge rituals within one turn, suppresses post-merge push, and resets on turn/start", async (t) => {
  const dshPluginPath =
    process.env.ISKRON_DSH_PLUGIN ||
    join(BUILT, "skills", "establish-mcp", "references", "dsh-plugin", "index.js");
  const { apply: applyDsh } = await import(`${dshPluginPath}?iter2-dsh-dedup`);
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "iter2-dsh-rites-")));
  const authDir = join(dir, "auth");
  mkdirSync(join(authDir, "standings"), { recursive: true });
  mkdirSync(join(dir, ".git"));
  writeFileSync(
    join(dir, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );
  writeFileSync(join(dir, "AGENTS.md"), "# probe\n");

  const was = { cwd: process.cwd(), auth: process.env.ISKRON_BRIDGE_AUTH_DIR };
  process.env.ISKRON_BRIDGE_AUTH_DIR = authDir;
  process.chdir(dir);
  t.after(() => {
    process.chdir(was.cwd);
    if (was.auth === undefined) delete process.env.ISKRON_BRIDGE_AUTH_DIR;
    else process.env.ISKRON_BRIDGE_AUTH_DIR = was.auth;
    rmSync(dir, { recursive: true, force: true });
  });

  const handlers = new Map();
  const sent = [];
  const session = { id: "session-iter2-rites" };
  const agent = {
    session,
    send: (m, target, wakeup) => void sent.push({ m, target, wakeup }),
    ctx: { systemPrompt: { section: () => {} } },
  };
  applyDsh({ on: (name, fn) => handlers.set(name, fn), logger: { info: () => {} } });
  t.after(() => handlers.get("session/disposed")?.(session));
  handlers.get("agent/created")?.({ agent, source: "startup" });

  const runBash = async (command, { stdout = "", stderr = "", exitCode = 0 } = {}) => {
    const exec = { callId: "c", rootCallId: "c", name: "bash", arguments: { command }, agent };
    const result = {
      isError: false,
      value: {
        kind: "foreground",
        cwd: dir,
        exitCode,
        stdout: { text: stdout, truncated: false },
        stderr: { text: stderr, truncated: false },
      },
    };
    await handlers.get("tools/post-execute")(exec, result, async () => ({ kind: "accept" }));
    await new Promise((r) => setTimeout(r, 50));
  };

  // Direct riteLines 4-arg backwards compatibility and 5-arg skip predicate.
  const pushExec = { name: "bash", arguments: { command: "git push origin feat/x" } };
  const pushRes = {
    isError: false,
    value: {
      kind: "foreground",
      exitCode: 0,
      stdout: { text: "" },
      stderr: { text: "To github.com:o/r.git\n * [new branch]      feat/x -> feat/x" },
    },
  };
  assert.match(riteLines(pushExec, pushRes, dir, authDir) ?? "", /пуш|push/i);
  assert.equal(
    riteLines(pushExec, pushRes, dir, authDir, (k) => k === "push"),
    null,
  );

  // Turn 1: multiple pushes -> 1 push reminder; merge + pull + branch delete + another push -> 1 merge reminder.
  handlers.get("session/event")?.(session, { type: "turn/start" });
  await runBash("git push -u origin feat/x", {
    stderr: "To github.com:o/r.git\n * [new branch]      feat/x -> feat/x",
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.content[0].text, /пуш|push/i);

  await runBash("git push origin feat/x", {
    stderr: "To github.com:o/r.git\n   a1b2c3d..e4f5a6b  feat/x -> feat/x",
  });
  assert.equal(sent.length, 1, "second push in same turn must be suppressed");

  await runBash("gh pr merge 12 --squash", {
    stdout: "✓ Squashed and merged pull request #12",
  });
  assert.equal(sent.length, 2, "merge in same turn after push still fires once");
  assert.match(sent[1].m.content[0].text, /мерж|merge/i);

  await runBash("git checkout main && git pull", { stdout: "Already up to date." });
  await runBash("git push origin --delete feat/x", {
    stderr: "To github.com:o/r.git\n - [deleted]         feat/x",
  });
  await runBash("git push origin feat/after-merge", {
    stderr: "To github.com:o/r.git\n * [new branch]      feat/after-merge -> feat/after-merge",
  });
  assert.equal(sent.length, 2, "second merge, branch delete, and post-merge push stay silent");

  // Turn 2: turn/start resets state; merge first also suppresses any subsequent push in that turn.
  handlers.get("session/event")?.(session, { type: "turn/start" });
  await runBash("gh pr merge 13 --squash", {
    stdout: "✓ Squashed and merged pull request #13",
  });
  assert.equal(sent.length, 3, "next turn emits merge again");
  await runBash("git push origin feat/y", {
    stderr: "To github.com:o/r.git\n * [new branch]      feat/y -> feat/y",
  });
  assert.equal(sent.length, 3, "merge marks push as seen in the same turn");

  // Turn 3: push works again on a fresh turn.
  handlers.get("session/event")?.(session, { type: "turn/start" });
  await runBash("git push -u origin feat/z", {
    stderr: "To github.com:o/r.git\n * [new branch]      feat/z -> feat/z",
  });
  assert.equal(sent.length, 4, "fresh turn emits push again");
});

test("#13196: AGY.argv includes --dangerously-skip-permissions in auto and accept-edits modes, omits it in plan mode", () => {
  const base = {
    model: "gemini-2.5-pro",
    brief: "start @nks/nks-dev #931 case abc",
    session: "conv-1",
    resume: false,
    mark: "/tmp/agy.log",
  };

  for (const mode of [null, "auto", "accept-edits"]) {
    const argv = AGY.argv({
      ...base,
      spec: { harness: "agy", bin: null, mode, print_timeout: null },
    });
    assert.ok(argv.includes("--dangerously-skip-permissions"), `mode=${mode}: ${argv.join(" ")}`);
    assert.equal(argv.at(-3), "--dangerously-skip-permissions");
    assert.equal(argv.at(-2), "-p");
    assert.equal(argv.at(-1), base.brief);
  }

  const planArgv = AGY.argv({
    ...base,
    resume: true,
    spec: { harness: "agy", bin: null, mode: "plan", print_timeout: "30m" },
  });
  assert.ok(!planArgv.includes("--dangerously-skip-permissions"), planArgv.join(" "));
  assert.equal(planArgv.at(-2), "-p");
  assert.equal(planArgv.at(-1), base.brief);
});

test("#13197: OpenAI strict-schema placeholders (spawned_for={invite:0,room:''}, status='') preserve env launch basis, root mind access, and active busy status, plus 2-step narrow dshBrief", async (t) => {
  // 1. Unit contract on isEmptySpawnPlaceholder & parseSpawn.
  assert.equal(typeof spawnedForMod.isEmptySpawnPlaceholder, "function");
  const { isEmptySpawnPlaceholder, parseSpawn } = spawnedForMod;
  const empties = [
    { invite: 0, room: "" },
    { invite: null, room: null },
    {},
    { invite: 0 },
    { room: "" },
    { invite: "", room: "" },
  ];
  for (const v of empties) assert.equal(isEmptySpawnPlaceholder(v), true, JSON.stringify(v));
  const bads = [
    { invite: 1, room: "" },
    { invite: 0, room: "not-empty" },
    { invite: -1, room: "" },
    { extra: 1 },
    "str",
    123,
    [],
    null,
    undefined,
  ];
  for (const v of bads) {
    assert.equal(isEmptySpawnPlaceholder(v), false, JSON.stringify(v));
    assert.throws(() => parseSpawn(v));
  }

  // 2. Spawned bridge with ISKRON_SPAWNED_FOR in env + strict-schema placeholder on iskron_stand.
  const fake = await startFakeNks({ pat: PAT });
  fake.state.structured = true;
  fake.state.futureArgs.iskron_channel = ["spawned_for"];
  t.after(async () => {
    await fake.stop();
  });

  const cwd = mkdtempSync(join(tmpdir(), "iter2-strict-cwd-"));
  const spawnAuth = mkdtempSync(join(tmpdir(), "iter2-spawn-auth-"));
  const rootAuth = mkdtempSync(join(tmpdir(), "iter2-root-auth-"));
  t.after(() => {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(spawnAuth, { recursive: true, force: true });
    rmSync(rootAuth, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, ".iskron.yaml"),
    "graph: '@nks/nks-dev'\nholon: '1506'\nagent_role: '931'\n",
  );

  const envPair = { invite: 77, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" };
  const initParams = {
    protocolVersion: "2025-06-18",
    capabilities: { experimental: { "iskron/structured": {} } },
    clientInfo: { name: "strict-probe", version: "1" },
  };
  const strictEnvelope = {
    realm: REALM,
    karta: "#931",
    name: "",
    model: "gpt-5.4",
    cwd: "",
    room: "",
    room_karta: "",
    repeat_knock: false,
    take: false,
    mute_siblings: false,
    status: "",
    satellite_of: "",
    context_restored: false,
    spawned_for: { invite: 0, room: "" },
  };
  const spawned = spawnBridge(t, fake.mcpUrl, spawnAuth, cwd, {
    ISKRON_SPAWNED_FOR: JSON.stringify(envPair),
  });
  await spawned.call("initialize", initParams);
  const strictStandSpawned = await spawned.call("tools/call", {
    name: "iskron_stand",
    arguments: strictEnvelope,
  });
  assert.ok(!strictStandSpawned.result?.isError, textOf(strictStandSpawned));
  const spawnRegs = fake.state.calls.filter(
    (c) => c.name === "iskron_channel" && c.arguments.action === "register",
  );
  assert.deepEqual(spawnRegs.at(-1)?.arguments?.spawned_for, envPair);

  // Repeated strict-schema iskron_stand on the spawned bridge (with model="gpt-5.4" or model="")
  // must return launchSeatAnswer immediately without sending a second channel(register)!
  fake.state.registerRefuseNext = [
    { text: "spawned_for_claimed", status: 409, rule: "spawned_for_claimed" },
  ];
  for (const model of ["gpt-5.4", ""]) {
    const again = await spawned.call("tools/call", {
      name: "iskron_stand",
      arguments: { ...strictEnvelope, model },
    });
    assert.ok(
      !again.result?.isError,
      `repeated strict stand (model=${JSON.stringify(model)}): ${textOf(again)}`,
    );
    const regsNow = fake.state.calls.filter(
      (c) => c.name === "iskron_channel" && c.arguments.action === "register",
    );
    assert.equal(
      regsNow.length,
      spawnRegs.length,
      `repeated strict stand (model=${JSON.stringify(model)}) must not send another register`,
    );
  }
  fake.state.registerRefuseNext = [];

  // 3. Root bridge without ISKRON_SPAWNED_FOR: placeholder never fences mind, never leaks on wire,
  //    strict seating envelope with status="" never wipes active status, and normal clear still clears.
  const root = spawnBridge(t, fake.mcpUrl, rootAuth, cwd);
  await root.call("initialize", initParams);
  const rootStood = await root.call("tools/call", {
    name: "iskron_stand",
    arguments: { ...strictEnvelope, name: "strict-root-seat", status: "пишу фикс #13197" },
  });
  assert.ok(!rootStood.result?.isError, textOf(rootStood));
  const rootReg = fake.state.calls
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
    .at(-1);
  assert.equal(rootReg?.arguments?.spawned_for, undefined, "placeholder must not reach the wire");
  assert.equal(fake.state.status, "пишу фикс #13197");

  // Root can still write to personal mind after standing with placeholder spawned_for.
  const mindWrite = await root.call("tools/call", {
    name: "iskron_add_phenomenon",
    arguments: {
      realm: "mind",
      name: "Правило из strict-root",
      given_as: "grundsatz",
      description: "Корень не заблокирован пустой заглушкой spawned_for.",
      reasoning: "Прямое слово человека",
    },
  });
  assert.ok(!mindWrite.result?.isError, textOf(mindWrite));

  // Strict-schema seating envelope with status="" must go through standOnce and NOT erase active status.
  const postsBeforeReseat = fake.state.counts.status_posts;
  const reseat = await root.call("tools/call", {
    name: "iskron_stand",
    arguments: {
      realm: REALM,
      karta: "#931",
      name: "strict-root-seat",
      model: "gpt-5.4",
      repeat_knock: false,
      mute_siblings: false,
      status: "",
      spawned_for: { invite: 0, room: "" },
    },
  });
  assert.ok(!reseat.result?.isError, textOf(reseat));
  assert.equal(fake.state.counts.status_posts, postsBeforeReseat, "must not wipe active status");
  assert.equal(fake.state.status, "пишу фикс #13197");

  // Fast-path busy update with placeholder spawned_for takes standStatusOnly (no new channel calls).
  const callsBeforeFastStatus = fake.state.calls.length;
  const fastStatus = await root.call("tools/call", {
    name: "iskron_stand",
    arguments: {
      realm: REALM,
      karta: "#931",
      status: "гоняю пробы",
      spawned_for: { invite: 0, room: "" },
    },
  });
  assert.ok(!fastStatus.result?.isError, textOf(fastStatus));
  assert.equal(fake.state.calls.length, callsBeforeFastStatus, "must use standStatusOnly");
  assert.equal(fake.state.status, "гоняю пробы");

  // Normal status clear (without seating envelope) still clears busy status via standStatusOnly.
  for (const clearArgs of [
    { realm: REALM, status: "" },
    { realm: REALM, karta: "#931", status: "" },
  ]) {
    await root.call("tools/call", {
      name: "iskron_stand",
      arguments: { realm: REALM, status: "занят" },
    });
    assert.equal(fake.state.status, "занят");
    const cleared = await root.call("tools/call", { name: "iskron_stand", arguments: clearArgs });
    assert.ok(!cleared.result?.isError, textOf(cleared));
    assert.equal(fake.state.status, "");
  }

  // Direct iskron_channel(action="register", spawned_for=null) strips null so it never reaches the wire.
  const directNullReg = await root.call("tools/call", {
    name: "iskron_channel",
    arguments: {
      action: "register",
      realm: REALM,
      karta: "#931",
      name: "strict-root-seat",
      spawned_for: null,
    },
  });
  assert.ok(!directNullReg.result?.isError, textOf(directNullReg));
  const lastDirectReg = fake.state.calls
    .filter((c) => c.name === "iskron_channel" && c.arguments.action === "register")
    .at(-1);
  assert.equal(
    lastDirectReg?.arguments?.spawned_for,
    undefined,
    "null spawned_for must not reach the wire",
  );
  assert.equal(
    Object.hasOwn(lastDirectReg?.arguments ?? {}, "spawned_for"),
    false,
    "spawned_for key must be stripped when null",
  );

  // Malformed non-empty spawned_for is still rejected aloud.
  const malformed = await root.call("tools/call", {
    name: "iskron_stand",
    arguments: { realm: REALM, karta: "#931", spawned_for: { invite: -1, room: "" } },
  });
  assert.equal(malformed.result?.isError, true);

  // 4. dshBrief (oracle_collab & oracle_case) and narrow SKILL.md texts encode no-repeat seating & 2-step entry.
  const uuid = "70efab85-1f3b-46a2-a279-c9e806a9b371";
  for (const lang of ["ru", "en"]) {
    const collabBrief = ORCHESTRA[lang].dshBrief(REALM, 931, uuid, "oracle_collab");
    assert.doesNotMatch(collabBrief, /iskron_case/);
    assert.match(collabBrief, /\boracle\b[\s\S]*\bwork\b[\s\S]*\bcollab\b/);
    assert.match(collabBrief, /spawned_for=\{invite:0,room:""\}/);
    assert.match(collabBrief, /take/);
    assert.match(collabBrief, /плагин|plugin/i);

    const caseBrief = ORCHESTRA[lang].dshBrief(REALM, 931, uuid, "oracle_case");
    assert.match(caseBrief, /spawned_for=\{invite:0,room:""\}/);
    assert.match(caseBrief, /плагин|plugin/i);
  }
  for (const skill of ["collab", "work"]) {
    const md = readFileSync(join(ROOT, "skills", skill, "SKILL.md"), "utf8");
    assert.match(md, /spawned_for=\{invite:0,room:""\}/, `${skill}/SKILL.md placeholder warning`);
  }
  const oracleMd = readFileSync(join(ROOT, "skills", "oracle", "SKILL.md"), "utf8");
  assert.doesNotMatch(
    oracleMd,
    /spawned_for|satellite_of/,
    "oracle base carries no wire detail (#13360)",
  );
  assert.match(
    oracleMd,
    /без пустых заглушек/,
    "oracle/SKILL.md placeholder warning in plain words",
  );
  const collabMd = readFileSync(join(ROOT, "skills", "collab", "SKILL.md"), "utf8");
  assert.match(collabMd, /первым[\s\S]*вторым/i, "collab/SKILL.md two-step collab entry");
  const workMd = readFileSync(join(ROOT, "skills", "work", "SKILL.md"), "utf8");
  assert.match(
    workMd,
    /двухшаговый вход по скиллу `collab`/,
    "work points to collab's two-step entry",
  );
});
