// Lifecycle of a thread raised through the local `bb` CLI (graph @nks/nks-dev, #13430, #13431).
import { type NarrowBriefMode, ORCHESTRA, SPAWN_LINE } from "../delivery/index.ts";
import { words } from "../shared/lang.ts";
import { bbBin, bbRun, bbSpawnArgv, type BbSpec } from "./orchestra-bb.ts";
import type { Launcher } from "./orchestra-launcher-types.ts";
import { freshLife } from "./orchestra-own-slept.ts";
import { homeLine, homeOf } from "./orchestra-raise-gates.ts";
import { readRuns, type Run, runIdentity, writeRuns } from "./orchestra-runs.ts";
import { dropUnlaunched } from "./orchestra-tree-drop.ts";

const STARTUP_GRACE_MS = 3_000;

interface ShownThread {
  id?: string;
  environmentId?: string;
  status?: string;
  archivedAt?: string | null;
  deletedAt?: string | null;
  queuedMessageCount?: number;
  activeBackgroundAgentCount?: number;
  updatedAt?: string;
}

function parseThread(raw: string): ShownThread | null {
  try {
    const x = JSON.parse(raw) as { thread?: ShownThread } | null;
    return x && typeof x === "object" && x.thread && typeof x.thread === "object" ? x.thread : null;
  } catch {
    return null;
  }
}

export async function launchBb(
  authDir: string,
  runs: Record<string, Run>,
  key: string,
  own: Launcher,
  spec: BbSpec,
  project: string,
  narrow?: NarrowBriefMode,
): Promise<string> {
  const run = runs[key];
  const bin = bbBin(spec.bin);
  if (!bin) {
    const kept = await dropUnlaunched(authDir, runs, key);
    if (!kept) return "bb_missing, retry";
    run.state = "ambiguity";
    run.why = kept;
    writeRuns(authDir, runs);
    return `bb_missing, ${kept}`;
  }
  const dispatched = new Date().toISOString();
  // Persist run.bb before spawning so a fast agent stand inside run.worktree sees its pair at once.
  run.bb = {
    provider: spec.provider,
    project,
    ...(spec.bin ? { bin: spec.bin } : {}),
    dispatched_at: dispatched,
  };
  writeRuns(authDir, runs);
  const home = !!homeOf(own, run.realm, run.karta);
  const pair = { invite: run.invite, room: run.room, ...(home ? { karta: run.karta } : {}) };
  const brief = words(ORCHESTRA).dshBrief(run.realm, run.karta, run.room, narrow);
  const prompt =
    run.harness === "opencode"
      ? `${SPAWN_LINE} ${JSON.stringify(pair)}\n${brief}`
      : `${homeLine(own, run)}${brief}`;
  const title = `${run.realm} #${run.karta} (${run.room.slice(0, 8)}#${run.invite})`;
  const res = await bbRun(
    bin,
    bbSpawnArgv(spec, project, run.worktree, run.model, title),
    prompt,
    60_000,
  );
  const thread = res.code === 0 ? parseThread(res.out) : null;
  if (thread?.id) {
    run.bb = {
      ...run.bb,
      thread: thread.id,
      ...(typeof thread.environmentId === "string" && thread.environmentId
        ? { environment: thread.environmentId }
        : {}),
    };
    run.state = "launched";
    writeRuns(authDir, runs);
    return "launched";
  }
  if (res.code === "timeout") {
    run.state = "ambiguity";
    run.why = "bb_spawn_timeout";
    writeRuns(authDir, runs);
    return run.why;
  }
  delete run.bb;
  const kept = await dropUnlaunched(authDir, runs, key);
  const why = `bb_spawn_failed_${res.code}`;
  if (!kept) return `${why}, retry`;
  run.state = "ambiguity";
  run.why = `${why}, ${kept}`;
  writeRuns(authDir, runs);
  return run.why;
}

export async function wakeBb(
  authDir: string,
  runs: Record<string, Run>,
  key: string,
  spec: BbSpec,
  task: string,
): Promise<string> {
  const run = runs[key];
  const curBb = run.bb;
  const thread = curBb?.thread;
  const bin = bbBin(spec.bin ?? curBb?.bin);
  if (!curBb || !thread || !bin) return !thread ? "bb_thread_missing" : "bb_missing";
  const before = structuredClone(run);
  const expected = runIdentity(run);
  const latest = readRuns(authDir)[key];
  if (!latest || runIdentity(latest) !== expected) return "dormant_wake_superseded";
  freshLife(run);
  run.wakes = (run.wakes ?? 0) + 1;
  run.bb = {
    ...curBb,
    ...(spec.bin ? { bin: spec.bin } : {}),
    dispatched_at: new Date().toISOString(),
    active_seen: false,
  };
  delete run.bb.final;
  delete run.bb.exit;
  delete run.bb.stopped;
  run.state = "launched";
  writeRuns(authDir, runs);
  const res = await bbRun(
    bin,
    ["thread", "tell", thread, "--mode", "auto", "--message-file", "-", "--json"],
    task,
    30_000,
  );
  if (res.code === 0) return "launched";
  Object.assign(run, before);
  for (const k of Object.keys(run) as (keyof Run)[]) if (!(k in before)) delete run[k];
  run.why = `dormant_wake_bb_tell_${res.code}`;
  writeRuns(authDir, runs);
  return `bb_tell_${res.code}`;
}

async function stopRuntime(bin: string, id: string): Promise<boolean> {
  const r = await bbRun(bin, ["thread", "stop", id, "--json"], undefined, 15_000);
  return r.code === 0 || /not found/i.test(r.err);
}

async function archiveThread(bin: string, id: string): Promise<boolean> {
  const r = await bbRun(bin, ["thread", "archive", id, "--json"], undefined, 15_000);
  return r.code === 0 || /not found|already archived/i.test(r.err);
}

export async function observeBb(r: Run, now = Date.now()): Promise<boolean> {
  const b = r.bb;
  if (!b?.thread || b.exit) return false;
  const bin = bbBin(b.bin);
  if (!bin) return false;
  const finish = (final: string, exit: string): boolean => {
    const at = new Date(now).toISOString();
    b.final = final;
    b.exit = exit;
    b.stopped = at;
    return true;
  };
  if (r.state === "stopping" || r.foreign_stop) {
    if (!(await stopRuntime(bin, b.thread))) return false;
    if (await archiveThread(bin, b.thread)) b.archived = new Date(now).toISOString();
    return finish("stopped", "stopped");
  }
  const shown = await bbRun(bin, ["thread", "show", b.thread, "--json"], undefined, 10_000);
  if (shown.code !== 0) {
    if (/not found/i.test(shown.err)) return finish("deleted", "deleted");
    return false;
  }
  const t = parseThread(shown.out);
  if (!t) return false;
  if (t.deletedAt) return finish("deleted", "deleted");
  if (t.archivedAt) {
    b.archived ??= t.archivedAt;
    if (!(await stopRuntime(bin, b.thread))) return false;
    return finish("archived", "archived");
  }
  const busy =
    t.status === "pending" ||
    t.status === "starting" ||
    t.status === "active" ||
    t.status === "stopping" ||
    (t.queuedMessageCount ?? 0) > 0 ||
    (t.activeBackgroundAgentCount ?? 0) > 0;
  if (busy) {
    b.active_seen = true;
    return false;
  }
  if (t.status === "error") {
    if (!(await stopRuntime(bin, b.thread))) return false;
    return finish("error", "1");
  }
  if (t.status !== "idle") return false;
  const dispatchedMs = Date.parse(b.dispatched_at);
  const updatedMs = t.updatedAt ? Date.parse(t.updatedAt) : NaN;
  const settled =
    Boolean(b.active_seen) ||
    r.state === "raised" ||
    (Number.isFinite(updatedMs) && Number.isFinite(dispatchedMs) && updatedMs > dispatchedMs) ||
    !Number.isFinite(dispatchedMs) ||
    now - dispatchedMs >= STARTUP_GRACE_MS;
  if (!settled) return false;
  if (!(await stopRuntime(bin, b.thread))) return false;
  return finish("completed", "0");
}

export async function terminateBbNoSeat(r: Run, now = Date.now()): Promise<boolean> {
  const b = r.bb;
  if (!b?.thread || b.exit) return false;
  const bin = bbBin(b.bin);
  if (!bin || !(await stopRuntime(bin, b.thread))) return false;
  const at = new Date(now).toISOString();
  if (await archiveThread(bin, b.thread)) b.archived = at;
  b.final = "no_seat";
  b.exit = "no_seat";
  b.stopped = at;
  r.closed = "client_exited";
  if (r.tree) r.tree.exit = at;
  r.state = "no_seat";
  return true;
}

export async function archiveEndedBb(
  runs: Record<string, Run>,
  now = Date.now(),
): Promise<boolean> {
  let moved = false;
  for (const r of Object.values(runs)) {
    const b = r.bb;
    if ((r.state !== "ended" && r.state !== "no_seat") || !b?.thread || b.archived) continue;
    const bin = bbBin(b.bin);
    if (!bin) continue;
    if (!b.stopped && !(await stopRuntime(bin, b.thread))) continue;
    const at = new Date(now).toISOString();
    b.stopped ??= at;
    b.exit ??= "0";
    r.closed ??= "client_exited";
    if (r.tree) r.tree.exit ??= at;
    if (await archiveThread(bin, b.thread)) {
      b.archived = at;
      moved = true;
    }
  }
  return moved;
}
