// The default's measure holds at the moment an agent is born, not when the tact began (graph
// @nks/nks-dev, #14646): the person's root may leave while a call is taken, its tree laid, the
// harness asked. Each way of making a process or a thread looks again right before it; the taken
// call waits by its own row, as after a launch that did not begin.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { launchExec } from "../bridge/exec-launch.ts";
import { spawnThread } from "../bridge/orchestra-bb-spawn.ts";
import { orcaLaunch } from "../bridge/orchestra-orca.ts";
import { launchOwn } from "../bridge/orchestra-own-launch.ts";
import { passNew } from "../bridge/orchestra-pass.ts";
import { invite, REALM } from "./dsh-kit.mjs";
import { execFixture } from "./exec-fixture.mjs";
import { HOST, machine } from "./orchestra-default-kit.mjs";

const DEFAULT = { on: true, realms: [], consent: { by: "default", at: "2026-12-24T00:00:00Z" } };
const CALL = { launcher: `bb-${HOST}`, harness: "claude", model: "default" };

test("the root leaves while the call is taken: no thread; the root back — one", async (t) => {
  const m = await machine(t, { root: false, flag: DEFAULT });
  const root = await m.seat();
  let left;
  m.fake.state.onTake = () => (left ??= root.leave());
  await m.queue([invite(1, CALL)]);
  const r = await m.step();
  await left;
  const raised = () => m.spawns().filter((s) => !s.error).length;
  assert.equal(raised(), 0, r.out);
  assert.match(r.out, /invite 1: outside_default, retry/);
  await m.queue([]); // taken: the queue no longer hands it out
  assert.match((await m.step()).out, /tact is empty|invite 1: outside_default/);
  assert.equal(raised(), 0);
  await m.seat();
  assert.match((await m.step()).out, /invite 1: launched/);
  assert.equal(raised(), 1);
});

test("the person switches off while the call is taken: nobody is raised", async (t) => {
  const m = await machine(t, { flag: DEFAULT });
  const file = join(m.dir, "run", "orchestra.json");
  m.fake.state.onTake = () => writeFileSync(file, JSON.stringify({ on: false, realms: [] }));
  await m.queue([invite(1, CALL)]);
  await m.step();
  assert.deepEqual(m.spawns(), []);
});

/** A pass given while the root lived; `gone` — the file that says it left since. */
function early(t) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-race-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gone = join(dir, "gone");
  const scope = { open: () => (existsSync(gone) ? [] : [REALM]) };
  const got = passNew(
    { realm: REALM, author: "@tester:lead" },
    { account: "tester", own: new Map() },
    scope,
  );
  const log = join(dir, "log");
  const bin = join(dir, "orca");
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
  const script = (body) =>
    writeFileSync(bin, `#!/bin/sh\necho "$1 $2" >> "${log}"\n${body}\n`, { mode: 0o755 });
  script("exit 0");
  return { dir, pass: got.pass, bin, calls, script, gone, leave: () => writeFileSync(gone, "") };
}
const BB = { provider: "codex", permission_mode: "auto" };
const THREAD = { project: "p", worktree: "/w", model: "m", title: "t" };

test("bb: a pass outlived by its root makes no thread", async (t) => {
  const e = early(t);
  e.leave();
  const r = await spawnThread(e.bin, BB, THREAD, "brief", e.pass);
  assert.deepEqual([r.withheld, e.calls()], ["outside_default", []]);
});

test("bb: the second spawn, after a refused parent, looks again too", async (t) => {
  const e = early(t);
  e.script(
    `[ "$2" = show ] && { echo '{"thread":{}}'; exit 0; }\ntouch "${e.gone}"\necho parent_thread_invalid >&2\nexit 1`,
  );
  const r = await spawnThread(e.bin, BB, { ...THREAD, parent: "thr_1" }, "brief", e.pass);
  assert.equal(r.withheld, "outside_default");
  assert.deepEqual(e.calls(), ["thread show", "thread spawn"]);
});

test("Orca: a pass outlived by its root starts no terminal", async (t) => {
  const e = early(t);
  const path = process.env.PATH;
  process.env.PATH = `${e.dir}:${path}`;
  t.after(() => (process.env.PATH = path));
  e.leave();
  const r = await orcaLaunch(["agent", "launch"], e.pass);
  assert.deepEqual([r.outcome, r.why, e.calls()], ["withheld", "outside_default", []]);
});

test("the bridge's own process: not started, the row waits for the next tact", async (t) => {
  const e = early(t);
  const run = {
    realm: REALM,
    room: "r",
    invite: 1,
    harness: "claude",
    worktree: e.dir,
    state: "preparing",
    at: new Date().toISOString(),
  };
  const runs = { k: run };
  const prepare = () => {
    e.leave(); // the last thing before the start
    const at = (n) => join(e.dir, n);
    return { bin: e.bin, argv: ["own", "run"], events: at("events"), stderr: at("stderr") };
  };
  const why = await launchOwn(e.dir, e.pass, runs, "k", "claude", prepare);
  assert.match(why, /^outside_default, retry/);
  assert.deepEqual([e.calls(), run.state, run.relaunch.fails], [[], "preparing", 0]);
});

test("exec: no terminal and no attempt laid", async (t) => {
  const e = early(t);
  const f = await execFixture(t);
  e.leave();
  const why = await launchExec(f.auth, e.pass, f.runs, f.key, f.host, f.spec, "brief", f.bridge);
  assert.equal(why, "outside_default");
  assert.equal(f.runs[f.key].exec, undefined);
});
