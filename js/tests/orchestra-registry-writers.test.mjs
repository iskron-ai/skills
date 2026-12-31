// The registry of launches has more than one writer (#14533): a daemon leaving for its successor
// and a full bridge past the daemon. No write is lost, and the successor never takes our own stop
// order for a stranger's.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { readRuns } from "../bridge/orchestra-runs.ts";
import { BUILT_BRIDGE } from "./built.mjs";
import { orderKey } from "./fake-addresses.mjs";
import {
  GOOD,
  idleSignal,
  invite,
  leading,
  REALM,
  RN,
  ROOM,
  signal,
} from "./orchestra-raise-kit.mjs";

const WRITER = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "registry-writer.mjs");

async function until(what, check, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`never: ${what}`);
}

test("registry: two processes writing at once lose no row", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-reg-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const writers = ["a", "b"].map((name) =>
    spawn(process.execPath, [WRITER, dir, name, "60"], { stdio: ["pipe", "pipe", "inherit"] }),
  );
  t.after(() => writers.forEach((w) => w.kill("SIGKILL")));
  await Promise.all(writers.map((w) => new Promise((resolve) => w.stdout.once("data", resolve))));
  const ends = writers.map((w) => new Promise((resolve) => w.once("exit", resolve)));
  for (const w of writers) w.stdin.write("go\n");
  assert.deepEqual(await Promise.all(ends), [0, 0]);
  assert.equal(Object.keys(readRuns(dir)).length, 120);
  assert.deepEqual(
    readdirSync(join(dir, "run")).filter((f) => f.includes(".lock")),
    [],
  );
});

test("registry: a lock left by a dead process holds no write", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-reg-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "run"), { mode: 0o700 });
  const dead = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => dead.once("exit", resolve));
  writeFileSync(
    join(dir, "run", "orchestra-runs.json.lock"),
    JSON.stringify({ pid: dead.pid, token: "left", started_at: Date.now() }),
  );
  const w = spawn(process.execPath, [WRITER, dir, "a", "1"], {
    stdio: ["pipe", "ignore", "inherit"],
  });
  const began = Date.now();
  w.stdin.write("go\n");
  await new Promise((resolve) => w.once("exit", resolve));
  assert.ok(Date.now() - began < 4_000, "the dead holder was not waited for");
  assert.equal(Object.keys(readRuns(dir)).length, 1);
});

for (const at of ["read", "rename"])
  test(
    `registry: a holder stopped at its ${at} past the lock's term does not write over the one that took it`,
    { skip: process.platform === "win32" },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "iskron-reg-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const write = (name, env = {}) => {
        const w = spawn(process.execPath, [WRITER, dir, name, "1"], {
          stdio: ["pipe", "ignore", "inherit"],
          env: { ...process.env, ...env },
        });
        t.after(() => w.kill("SIGKILL"));
        w.stdin.write("go\n");
        return { w, end: new Promise((resolve) => w.once("exit", resolve)) };
      };
      assert.equal(await write("first").end, 0);
      const stopped = write("a", { STOP_IN_WRITE: at });
      await until("the lock taken", () => existsSync(join(dir, "run", "orchestra-runs.json.lock")));
      assert.equal(await write("b").end, 0);
      assert.deepEqual(Object.keys(readRuns(dir)).sort(), ["b-0", "first-0"]);
      stopped.w.kill("SIGCONT");
      assert.equal(await stopped.end, 0);
      assert.deepEqual(Object.keys(readRuns(dir)).sort(), ["a-0", "b-0", "first-0"]);
      assert.deepEqual(
        readdirSync(join(dir, "run")).filter((f) => /lock|staged/.test(f)),
        [],
      );
    },
  );

test("registry: the successor rises after our stop order in flight is written", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "iskron-reg-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const o = await leading(t, {
    env: {
      HOME: home,
      ISKRON_BRIDGE_NO_UPDATE: "",
      ISKRON_BRIDGE_DAEMON_HOME_CHECK_MS: "100",
      FAKE_ORCA_WAIT_EXIT: "0",
    },
  });
  await o.queue([invite(9, GOOD)]);
  await o.step();
  await o.queue([], [signal(1, 9, [ROOM])]);
  await o.step();
  const key = `${RN}|${ROOM}|9`;
  assert.equal(o.runs()[key].state, "raised");
  const order = "ord-in-flight";
  await o.fake.control({
    orders_stop_answer: { status: 201, body: { id: order, state: "issued" }, delay: 4_000 },
  });
  await o.queue([], [signal(1, 9, [ROOM]), signal(2, 9, []), idleSignal(3, 9, "idle_due")]);
  const leavingStep = o.step();
  await until("the stop order sent", () =>
    o.fake.state.orders.human.some((h) => h.method === "POST"),
  );
  await o.fake.control({
    stop_order: { id: order, standing_id: "seat-raised", realm: REALM, by: "agent", frame: false },
  });
  // A newer home copy: the daemon hands over while its order is unanswered.
  const code = readFileSync(process.env.ISKRON_BRIDGE_PATH || BUILT_BRIDGE, "utf8");
  const newer = code.replace(/^((?:const|let|var)\s+VERSION\s*=\s*)"[^"]+"/m, '$1"99.0.0"');
  assert.notEqual(newer, code);
  mkdirSync(join(home, ".iskron-bridge"));
  writeFileSync(join(home, ".iskron-bridge", "iskron-bridge.mjs"), newer);
  const journal = join(o.dir, "run", "daemon.log");
  const logs = () => (existsSync(journal) ? readFileSync(journal, "utf8") : "");
  await until("the successor", () => /v99\.0\.0\+\S+ listening .*\(successor\)/.test(logs()));
  assert.deepEqual(
    o.runs()[key].orders,
    [orderKey(order)],
    "our order is written before the successor rises",
  );
  await leavingStep;
  await o.step();
  assert.equal(o.runs()[key].foreign_stop, undefined, "our own order is no stranger's");
});
