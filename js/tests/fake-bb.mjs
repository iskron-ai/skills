// Stand-in for the local `bb` CLI, modeled on observed `bb 0.52.0` JSON and flags
// (`bb guide json`, `bb thread spawn --help`, graph @nks/nks-dev, nodes #13430, #13431).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { SERVICE_ID } from "../shared/serviceid.ts";
import { bridgeClient } from "./fake-bridge-client.mjs";
import { bornOf, killAndWait, procsIn } from "./teardown-kit.mjs";

const PERMISSION_MODES = {
  "acp-opencode": ["accept-edits", "full"],
  "acp-antigravity": ["accept-edits", "full"],
  pi: ["full"],
  "claude-code": ["accept-edits", "auto", "full"],
  codex: ["accept-edits", "auto", "full"],
};
const VISIBILITIES = new Set(["visible", "hidden"]);

const stateFile = process.env.FAKE_BB_STATE;
const logFile = process.env.FAKE_BB_LOG;
/** What a probe changes between calls: {projects, machines, spawn: "refuse"|"lost"|"garbage",
 * list: "down" | "moving", others: how many newer threads the list has, threads: {id: thread},
 * parent: "refuse" — a parent bb shows alive is refused at the spawn (its depth bound),
 * authDir: the auth dir a worker's bridge joins, holdMs: this turn's hold, ms} — read
 * anew on every call. */
const control = (() => {
  try {
    return JSON.parse(readFileSync(process.env.FAKE_BB_CONTROL, "utf8"));
  } catch {
    return {};
  }
})();

/** control.threads — threads bb has beside those spawned here (a caller's, a stranger's), as the
 * probe says they are now. */
function loadState() {
  const own =
    stateFile && existsSync(stateFile)
      ? JSON.parse(readFileSync(stateFile, "utf8"))
      : { threads: {} };
  return { threads: { ...own.threads, ...control.threads } };
}

function saveState(s) {
  if (!stateFile) return;
  // Whole or not at all: the CLI and the runtimes read it while another writes.
  const next = `${stateFile}.${process.pid}`;
  writeFileSync(next, JSON.stringify(s, null, 2));
  renameSync(next, stateFile);
}

function recordCall(entry) {
  if (logFile) appendFileSync(logFile, JSON.stringify(entry) + "\n");
}

function failJson(code, message) {
  process.stdout.write(JSON.stringify({ ok: false, error: { code, message } }) + "\n");
  process.stderr.write(message + "\n");
  process.exit(1);
}

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function flagOf(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

/** Every runtime a thread ever had, as pairs beside the state: a tell starts another one and the
 * state keeps only the latest pid (#14902). After the state is saved: ps is slow on a busy machine,
 * and the runtime rewrites that state meanwhile. */
function logRuntime(thread, pid) {
  if (stateFile)
    appendFileSync(`${stateFile}.procs`, JSON.stringify({ thread, pid, born: bornOf(pid) }) + "\n");
}

async function runWorkerTurn(threadId, worktree, promptText) {
  // An idle runtime lives until `bb thread stop` unloads it, just like BB's runtime — or until its
  // state is gone with the probe's dir: then nobody is left to stop it.
  setInterval(() => {
    if (!stateFile || !existsSync(stateFile)) process.exit(0);
  }, 1_000);
  const coldIdleMs = Number(process.env.FAKE_BB_COLD_IDLE_MS || "0");
  if (coldIdleMs > 0) {
    await new Promise((r) => setTimeout(r, coldIdleMs));
    const cur0 = loadState();
    const t0 = cur0.threads[threadId];
    if (!t0 || t0.runtimeStopped) return;
    t0.status = "active";
    t0.updatedAt = new Date().toISOString();
    saveState(cur0);
  }
  const seatEnv = {
    ...process.env,
    BB_THREAD_ID: threadId,
    ...(process.env.FAKE_BB_AUTH_DIR || control.authDir
      ? { ISKRON_BRIDGE_AUTH_DIR: process.env.FAKE_BB_AUTH_DIR || control.authDir }
      : {}),
  };
  delete seatEnv.ISKRON_SPAWNED_FOR;
  let standing = null;
  let seatName = null;
  let why;
  let kept = null;
  let resumed;
  if (process.env.FAKE_SEAT_BRIDGE) {
    if (process.env.FAKE_BB_PROVISIONAL === "1") {
      const client = await bridgeClient(seatEnv);
      // As the plugin: the harness session's seat comes back by its hold record before any stand.
      if (client.child && process.env.FAKE_BB_SEAT_KEEP === "1") {
        const back = await client.call("iskron/resume", { session: threadId, cwd: worktree });
        resumed = back.result?.resumed ? (back.result.key ?? true) : false;
      }
      if (resumed) kept = client;
      else if (client.child) {
        const res = await client.call(
          "tools/call",
          {
            name: "iskron_stand",
            arguments: {
              realm: process.env.FAKE_SEAT_REALM,
              karta: process.env.FAKE_SEAT_KARTA,
              provisional: true,
            },
          },
          `${SERVICE_ID}bb-root-1`,
        );
        const s = res.result?.structuredContent?.seats?.[0];
        standing = s?.standing_seq ? `${s.realm}/s${s.standing_seq}` : null;
        seatName = s?.standing ?? null;
        if (!standing) why = JSON.stringify(res);
        // FAKE_BB_SEAT_KEEP — the runtime's bridge lives until bb unloads the runtime, as real.
        if (process.env.FAKE_BB_SEAT_KEEP === "1") kept = client;
        else client.child.stdin.end();
      }
    } else {
      const client = await bridgeClient(seatEnv);
      if (client.child) {
        const res = await client.call("tools/call", {
          name: "iskron_stand",
          arguments: {
            realm: process.env.FAKE_SEAT_REALM,
            karta: process.env.FAKE_SEAT_KARTA,
          },
        });
        const s = res.result?.structuredContent?.seats?.[0];
        standing = s?.standing_seq ? `${s.realm}/s${s.standing_seq}` : null;
        seatName = s?.standing ?? null;
        if (!standing) why = JSON.stringify(res);
        client.child.stdin.end();
      }
    }
  }
  if (logFile) {
    appendFileSync(
      `${logFile}.seats`,
      JSON.stringify({
        threadId,
        worktree,
        standing,
        seatName,
        ...(resumed !== undefined ? { resumed } : {}),
        promptHead: promptText.slice(0, 120),
        ...(why ? { why: why.slice(0, 300) } : {}),
      }) + "\n",
    );
  }
  const holdMs = Number(control.holdMs ?? process.env.FAKE_BB_HOLD_MS ?? "80");
  await new Promise((r) => setTimeout(r, holdMs));
  // FAKE_BB_BACKGROUND_MS — the first turn ends with background work still running for so long.
  const backgroundMs = Number(process.env.FAKE_BB_BACKGROUND_MS || "0");
  if (kept) {
    const first = backgroundMs > 0 && promptText.trimStart().startsWith("iskron/spawned_for:");
    const word = (background) => kept.call("iskron/pulse", { state: "idle", background });
    await word(first ? 1 : 0);
    if (first) setTimeout(() => void word(0), backgroundMs);
  }
  const cur = loadState();
  const t = cur.threads[threadId];
  if (t && !t.runtimeStopped && t.status !== "idle") {
    const failed = process.env.FAKE_BB_TURN_ERROR === "1";
    t.status = failed ? "error" : "idle";
    if (failed) t.failedTurn = { message: "simulated provider failure" };
    t.updatedAt = new Date().toISOString();
    saveState(cur);
  }
}

const argv = process.argv.slice(2);
if (argv[0] === "--worker") {
  await runWorkerTurn(argv[1], argv[2], argv[3] ?? "");
} else if (argv[0] === "--version") {
  process.stdout.write("0.52.0\n");
} else if (control.bb === "down") {
  // bb's own server is not reachable (observed 0.52.0): nothing the CLI could do was done.
  process.stderr.write(
    "Cannot connect to BB server. Ensure it is running and BB_SERVER_URL is correct.: fetch failed: connect ECONNREFUSED 127.0.0.1:45999\n",
  );
  process.exit(1);
} else if (control.bb === "hangup" && argv[1] === "tell") {
  // The connection broke with no answer: the word may have been taken (the shape is derived from
  // Node's fetch, not observed on bb).
  recordCall({ cmd: "thread tell", id: argv[2], hangup: true });
  process.stderr.write(
    "Cannot connect to BB server. Ensure it is running and BB_SERVER_URL is correct.: fetch failed: other side closed\n",
  );
  process.exit(1);
} else if (argv[0] === "project" && argv[1] === "create") {
  // BB 0.52.0 (#8576): non-Git root, standard project, external project-checkout ready.
  const path = flagOf(argv, "--root");
  recordCall({ cmd: "project create", path });
  if (control.refuseCreate || !path || !flagOf(argv, "--name")) process.exit(1);
  writeFileSync(`${stateFile}.project`, path);
  process.stdout.write(JSON.stringify({ id: "proj_empty" }));
} else if (argv[0] === "project" && argv[1] === "list") {
  const source = process.env.FAKE_BB_SOURCE;
  const repoUrl = process.env.FAKE_BB_REPO_URL || "https://github.com/probe/one.git";
  const projects = source
    ? [
        {
          id: "proj_probe",
          kind: "repository",
          name: "one",
          gitRemoteUrl: repoUrl,
          sources: [{ id: "src_1", hostId: "host_probe", path: source, isDefault: true }],
        },
      ]
    : [];
  recordCall({ cmd: "project list" });
  const list = control.projects ?? projects;
  if (existsSync(`${stateFile}.project`))
    list.push({
      id: "proj_empty",
      kind: "standard",
      gitRemoteUrl: null,
      sources: [{ hostId: "host_here", path: readFileSync(`${stateFile}.project`, "utf8") }],
    });
  process.stdout.write(JSON.stringify(list) + "\n");
} else if (argv[0] === "provider" && argv[1] === "list") {
  // `bb provider list --json` of 0.52.0: a bare array; an uninstalled harness is available: false.
  recordCall({ cmd: "provider list" });
  if (control.providersMs) await new Promise((r) => setTimeout(r, control.providersMs));
  const all = Object.keys(PERMISSION_MODES).map((id) => ({ id, available: true }));
  process.stdout.write(JSON.stringify(control.providers ?? all) + "\n");
} else if (argv[0] === "machine" && argv[1] === "list") {
  recordCall({ cmd: "machine list" });
  process.stdout.write(JSON.stringify(control.machines ?? [{ id: "host_probe" }]) + "\n");
} else if (argv[0] === "thread" && argv[1] === "list") {
  recordCall({ cmd: "thread list" });
  if (control.list === "down") failJson("error", "fetch failed: socket hang up");
  // Pages as 0.52.0 gives them: the newest first, --limit 200 by default, --offset skipping.
  const [limit, offset] = ["--limit", "--offset"].map((f) => Number(flagOf(argv, f) ?? NaN));
  const own = Object.values(loadState().threads).reverse();
  const others = (n, name) => Array.from({ length: n }, (_, i) => ({ id: `thr_${name}_${i}` }));
  const all = [
    // The list moved between two reads of it: threads left its head.
    ...others((control.others ?? 0) - (control.list === "moving" && offset > 0 ? 60 : 0), "other"),
    ...own.map(({ worktree, ...t }) => ({ ...t, environmentPath: worktree })),
    ...others(control.others ? 200 : 0, "older"),
  ];
  const from = offset || 0;
  process.stdout.write(JSON.stringify(all.slice(from, from + (limit || 200))) + "\n");
} else if (argv[0] === "thread" && argv[1] === "spawn") {
  const provider = flagOf(argv, "--provider") ?? "";
  const permissionMode = flagOf(argv, "--permission-mode") ?? "full";
  const allowed = PERMISSION_MODES[provider];
  if (!allowed || !allowed.includes(permissionMode)) {
    recordCall({ cmd: "thread spawn", error: "bad_permission_mode", provider, permissionMode });
    failJson("invalid_value", `unsupported permission mode ${permissionMode} for ${provider}`);
  }
  const rawVis = flagOf(argv, "--visibility");
  if (rawVis !== undefined && !VISIBILITIES.has(rawVis)) {
    recordCall({ cmd: "thread spawn", error: "bad_visibility", visibility: rawVis });
    failJson("invalid_value", `unsupported visibility ${rawVis}; expected visible or hidden`);
  }
  const visibility = rawVis ?? "visible";
  const project = flagOf(argv, "--project") ?? "";
  const environment = flagOf(argv, "--environment") ?? "";
  const model = flagOf(argv, "--model") ?? "";
  // Observed on 0.52.0 (#13826): an unmanaged path is a project checkout, never projectless.
  if (control.spawn === "auth") failJson("unauthenticated", "provider auth required");
  if (project === "proj_personal" || control.spawn === "refuse") {
    recordCall({ cmd: "thread spawn", error: "refused", project, environment });
    failJson(
      "invalid_request",
      'HTTP 400: The "project-checkout" environment provider does not serve projectless threads',
    );
  }
  const title = flagOf(argv, "--title") ?? null;
  // As assertValidParentThread of 0.52.0: before any thread is made.
  const parent = flagOf(argv, "--parent-thread") ?? null;
  const above = parent ? loadState().threads[parent] : null;
  if (parent && (!above || above.archivedAt || above.deletedAt || control.parent === "refuse")) {
    recordCall({ cmd: "thread spawn", error: "parent_thread_invalid", parent, environment, title });
    failJson("parent_thread_invalid", "HTTP 400: Parent thread is invalid");
  }
  const prompt =
    flagOf(argv, "--prompt-file") === "-" ? readStdin() : (flagOf(argv, "--prompt") ?? "");
  const id = `thr_${randomBytes(5).toString("hex")}`;
  const now = new Date().toISOString();
  const coldIdle = Number(process.env.FAKE_BB_COLD_IDLE_MS || "0") > 0;
  const worker = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "--worker", id, environment, prompt],
    {
      cwd: environment,
      detached: true,
      stdio: "ignore",
    },
  );
  worker.unref();
  const state = loadState();
  const thread = {
    id,
    title,
    projectId: project,
    environmentId: `env_${id.slice(4)}`,
    worktree: environment,
    provider,
    model,
    permissionMode,
    visibility,
    status: coldIdle ? "idle" : "active",
    archivedAt: null,
    deletedAt: null,
    queuedMessageCount: 0,
    activeBackgroundAgentCount: 0,
    failedTurn: null,
    runtimePid: worker.pid,
    runtimeStopped: false,
    createdAt: now,
    updatedAt: now,
  };
  state.threads[id] = thread;
  saveState(state);
  logRuntime(id, worker.pid);
  recordCall({
    cmd: "thread spawn",
    id,
    project,
    environment,
    provider,
    model,
    permissionMode,
    visibility: rawVis ?? null,
    title,
    parent,
    notifications: flagOf(argv, "--parent-notifications") ?? null,
    argv,
    prompt,
    leakedThreadEnv: Boolean(process.env.BB_THREAD_ID || process.env.BB_THREAD_TOKEN),
  });
  if ((!control.spawn || control.spawn === "delay") && process.env.FAKE_BB_SPAWN_DELAY_MS)
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.FAKE_BB_SPAWN_DELAY_MS)));
  if (control.spawn === "lost") failJson("error", "fetch failed: socket hang up");
  if (control.spawn === "garbage") {
    process.stdout.write("not json\n");
    process.exit(0);
  }
  // `bb thread spawn --json` prints the flat created thread object (`bb guide json`, #13430 v1 p.4).
  process.stdout.write(JSON.stringify(thread) + "\n");
} else if (argv[0] === "thread" && argv[1] === "show") {
  const id = argv[2];
  const state = loadState();
  const thread = state.threads[id];
  if (!thread) failJson("thread_not_found", `Thread ${id} not found`);
  // `bb thread show <id> --json` wraps thread fields under `.thread` (`bb guide json`, #13430 v1 p.5).
  process.stdout.write(JSON.stringify({ thread }) + "\n");
} else if (argv[0] === "thread" && argv[1] === "log") {
  // `bb thread log <id> --json` (0.52.0): a bare array of events, oldest first; without --all
  // only the FIRST 100, --after-seq <seq> skips past that seq. The thread's journal comes with
  // the state's thread as `log` (probes write it, the worker keeps it).
  const id = argv[2];
  const state = loadState();
  const thread = state.threads[id];
  if (!thread) failJson("thread_not_found", `Thread ${id} not found`);
  recordCall({
    cmd: "thread log",
    id,
    all: argv.includes("--all"),
    afterSeq: flagOf(argv, "--after-seq") ?? null,
  });
  if (control.log === "down") failJson("thread_log_failed", "Command thread.log failed");
  let events = Array.isArray(thread.log) ? thread.log : [];
  const after = Number(flagOf(argv, "--after-seq"));
  if (Number.isFinite(after)) events = events.filter((e) => Number((e ?? {}).seq) > after);
  process.stdout.write(
    JSON.stringify(events.slice(0, argv.includes("--all") ? undefined : 100)) + "\n",
  );
} else if (argv[0] === "thread" && argv[1] === "tell") {
  const id = argv[2];
  const state = loadState();
  const thread = state.threads[id];
  if (!thread) {
    recordCall({ cmd: "thread tell", id, error: "thread_not_found" });
    failJson("thread_not_found", `Thread ${id} not found`);
  }
  const msg =
    flagOf(argv, "--message-file") === "-" ? readStdin() : (flagOf(argv, "--message") ?? "");
  if (thread.provider === "acp-opencode" && msg.trimStart().startsWith("iskron/spawned_for:")) {
    recordCall({ cmd: "thread tell", id, error: "spawn_line_on_non_empty_session" });
    failJson("invalid_value", "spawned-for line is invalid on a non-empty opencode session");
  }
  const coldIdle = Number(process.env.FAKE_BB_COLD_IDLE_MS || "0") > 0;
  const worker = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "--worker", id, thread.worktree || process.cwd(), msg],
    {
      cwd: thread.worktree || process.cwd(),
      detached: true,
      stdio: "ignore",
    },
  );
  worker.unref();
  thread.status = coldIdle ? "idle" : "active";
  thread.runtimePid = worker.pid;
  thread.runtimeStopped = false;
  thread.updatedAt = new Date().toISOString();
  saveState(state);
  logRuntime(id, worker.pid);
  recordCall({ cmd: "thread tell", id, mode: flagOf(argv, "--mode"), msg });
  process.stdout.write(JSON.stringify({ threadId: id, delivery: "started" }) + "\n");
} else if (argv[0] === "thread" && argv[1] === "stop") {
  const id = argv[2];
  const state = loadState();
  const thread = state.threads[id];
  if (!thread) failJson("thread_not_found", `Thread ${id} not found`);
  if (thread.runtimePid) {
    try {
      process.kill(thread.runtimePid, "SIGKILL");
    } catch {
      /* already exited */
    }
  }
  thread.runtimeStopped = true;
  if (thread.status === "active" || thread.status === "starting" || thread.status === "pending") {
    thread.status = "idle";
  }
  thread.updatedAt = new Date().toISOString();
  saveState(state);
  recordCall({ cmd: "thread stop", id });
  if (stateFile) await killAndWait(procsIn(`${stateFile}.procs`).filter((p) => p.thread === id));
  process.stdout.write(JSON.stringify({ ok: true, progress: "complete", threadId: id }) + "\n");
} else if (argv[0] === "thread" && argv[1] === "archive") {
  const id = argv[2];
  const state = loadState();
  const thread = state.threads[id];
  if (!thread) failJson("thread_not_found", `Thread ${id} not found`);
  const alreadyArchived = Boolean(thread.archivedAt);
  thread.archivedAt ??= new Date().toISOString();
  thread.updatedAt = thread.archivedAt;
  saveState(state);
  recordCall({ cmd: "thread archive", id });
  process.stdout.write(
    JSON.stringify({
      ok: true,
      threadId: id,
      alreadyArchived,
      archivedAt: thread.archivedAt,
      archivedThreadIds: alreadyArchived ? [] : [id],
    }) + "\n",
  );
} else {
  failJson("unknown_command", `unknown fake-bb command: ${argv.join(" ")}`);
}
