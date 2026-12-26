// No process of a run outlives it (graph @nks/nks-dev, #14902): the fake bb's runtimes — each one,
// not only the thread's latest — go with the kit's teardown, and whatever a probe leaves behind by
// ending green, failing, hanging into its timeout or dying goes with the runner, or with its guard
// when the runner itself is killed. A process of another run is left alone.
// ISKRON_RUN_TESTS points the probes at another runner. The match by environment only looks here.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { RUN_ENV } from "../../scripts/test-leftovers.mjs";
import { bb, CALL } from "./bb-raise-kit.mjs";
import { BUILT_BRIDGE } from "./built.mjs";
import { invite } from "./dsh-kit.mjs";
import { alive } from "./headless-proc-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const BRIDGE = process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE;
const RUNNER =
  process.env.ISKRON_RUN_TESTS ||
  fileURLToPath(new URL("../../scripts/run-tests.mjs", import.meta.url));
const FAKE_BB = fileURLToPath(new URL("./fake-bb.mjs", import.meta.url));
const posix = { skip: process.platform === "win32" && "no ps environment on Windows" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** The living processes whose command line or, with `env`, whose environment holds the text. */
const holding = (text, { env = false } = {}) =>
  execFileSync("ps", [env ? "axeww" : "axww", "-o", "pid=,command="], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
    .split("\n")
    .filter((l) => l.includes(text))
    .map((l) => Number(l.trim().split(/\s+/)[0]))
    .filter((pid) => pid !== process.pid && alive(pid));

async function none(look, ms = 15_000) {
  for (const end = Date.now() + ms; look().length && Date.now() < end;) await pause(200);
  return look();
}

test("the bb kit puts down every runtime a thread had, not only its latest", posix, async (t) => {
  let thread;
  await t.test("the probe", async (t2) => {
    // A turn that never ends here: an idle thread the orchestrator stops, with all its runtimes.
    const o = await bb(t2, { env: { FAKE_BB_HOLD_MS: "120000" } });
    await o.queue([invite(1, CALL)]);
    const { out } = await o.step();
    assert.match(out, /launched/, out);
    thread = o.spawns()[0].id;
    await o.tell(thread, "one");
    await o.tell(thread, "two");
    assert.ok(holding(`--worker ${thread}`).length >= 2, "the runtimes told over live on");
  });
  const left = holding(`--worker ${thread}`);
  t.after(() => left.forEach((pid) => alive(pid) && process.kill(pid, "SIGKILL")));
  assert.deepEqual(left, []);
});

/** A probe file that leaves three runtimes of one thread and a daemon behind, then ends so. */
const leaky = (box, end) => `
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
const env = { ...process.env, FAKE_BB_STATE: ${JSON.stringify(join(box, "state"))} };
const bb = (...a) => JSON.parse(execFileSync(${JSON.stringify(NODE)}, [${JSON.stringify(FAKE_BB)}, "thread", ...a], { env }));
test("leaves its processes", async () => {
  const { id } = bb("spawn", "--provider", "pi", "--project", "p", "--environment", ${JSON.stringify(box)}, "--prompt", "x");
  bb("tell", id, "--message", "one");
  bb("tell", id, "--message", "two");
  const dir = ${JSON.stringify(join(box, "auth"))};
  mkdirSync(dir);
  writeFileSync(dir + "/server", "http://127.0.0.1:9/mcp\\n");
  // As the install probes start a program of a clean machine: nothing of ISKRON_* handed on.
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/^iskron_/i.test(k)));
  Object.assign(clean, { ISKRON_BRIDGE_NO_UPDATE: "1", ISKRON_ORCHESTRA_DEFAULT: "0" });
  spawn(${JSON.stringify(NODE)}, [${JSON.stringify(BRIDGE)}, "daemon", "--auth-dir", dir], { env: clean, detached: true, stdio: "ignore" }).unref();
  const lock = dir + "/run/daemon.lock";
  while (!existsSync(lock) || !readFileSync(lock, "utf8")) await new Promise((r) => setTimeout(r, 50));
  writeFileSync(${JSON.stringify(join(box, "ready"))}, "");
  ${end}
});
`;

/** The runner over that probe; its processes are told by a mark of this probe's own. */
async function ran(t, end, { args = [], kill = false } = {}) {
  const box = mkdtempSync(join(tmpdir(), "iskron-left-"));
  const mark = `PROBE_LEFTOVERS=${randomUUID()}`;
  t.after(() => {
    holding(mark, { env: true }).forEach((pid) => alive(pid) && process.kill(pid, "SIGKILL"));
    removeDir(box);
  });
  const file = join(box, "leaky.test.mjs");
  writeFileSync(file, leaky(box, end));
  const env = { ...process.env, PROBE_LEFTOVERS: mark.split("=")[1], PROBES_GRACE_MS: "1000" };
  delete env.NODE_TEST_CONTEXT; // else the inner `node --test` takes itself for a file of ours
  const p = spawn(process.execPath, [RUNNER, ...args, file], {
    env,
    stdio: ["ignore", "ignore", "pipe"],
  });
  let err = "";
  p.stderr.on("data", (c) => (err += c));
  const ended = new Promise((r) => p.once("exit", (code) => r(code)));
  if (kill) {
    for (const until = Date.now() + 30_000; !existsSync(join(box, "ready"));) {
      assert.ok(Date.now() < until, `the probe never got ready: ${err}`);
      await pause(50);
    }
    p.kill("SIGKILL");
  }
  const code = await ended;
  // A killed runner cannot wait for its guard; a runner that ended has nothing left to wait for.
  const look = () => holding(mark, { env: true });
  return { code, err, left: kill ? await none(look) : look() };
}

for (const [name, end, args] of [
  ["ends green", "", []],
  ["fails", "throw new Error('probe failure');", []],
  [
    "hangs into its timeout",
    "await new Promise((r) => setTimeout(r, 10_000));",
    ["--test-timeout=5000"],
  ],
  ["dies", "process.kill(process.pid, 'SIGKILL');", []],
])
  test(`the runner leaves nothing of a probe that ${name}`, posix, async (t) => {
    const r = await ran(t, end, { args });
    assert.deepEqual(r.left, [], r.err);
    assert.match(r.err, /run-tests: .*left/, "the leftovers are told");
    assert.notEqual(r.code, 0, "a leak fails the run");
  });

test("a runner killed mid-run leaves nothing either", posix, async (t) => {
  const r = await ran(t, "await new Promise((r) => setTimeout(r, 60_000));", { kill: true });
  assert.deepEqual(r.left, []);
});

test("a process of another run is left alone", posix, async (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-other-"));
  const state = join(box, "state");
  writeFileSync(state, '{"threads":{}}');
  const other = spawn(NODE, [FAKE_BB, "--worker", "thr_other", box, ""], {
    env: { ...process.env, FAKE_BB_STATE: state, [RUN_ENV]: randomUUID() },
    stdio: "ignore",
  });
  t.after(() => {
    other.kill("SIGKILL");
    removeDir(box);
  });
  const r = await ran(t, "");
  assert.deepEqual(r.left, [], r.err);
  assert.equal(alive(other.pid), true, "another run's runtime was put down");
});

test("a runtime left without its probe's state ends by itself", posix, async (t) => {
  const box = mkdtempSync(join(tmpdir(), "iskron-gone-"));
  const state = join(box, "state");
  writeFileSync(state, '{"threads":{}}');
  const p = spawn(NODE, [FAKE_BB, "--worker", "thr_gone", box, ""], {
    env: { ...process.env, FAKE_BB_STATE: state },
    stdio: "ignore",
  });
  t.after(() => p.kill("SIGKILL"));
  await pause(1_500);
  assert.equal(alive(p.pid), true, "with its state there the runtime waits to be stopped");
  removeDir(box);
  assert.deepEqual(await none(() => (alive(p.pid) ? [p.pid] : [])), []);
});
