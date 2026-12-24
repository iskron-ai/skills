// The file lock on a disk without hard links (js/shared/seam-entrance.ts; graph @nks/nks-dev,
// #14646): there it is created empty and filled after, so a writer stopped in between may wake to
// find the name another's. `held` is said only of a name that is one's own: not every caller asks
// `owned` before it writes (js/bridge/homewriter.ts).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { asWriter, homeWriterLock } from "../bridge/homewriter.ts";
import { takeFileLock } from "../shared/seam-entrance.ts";
import { withoutLinks } from "./file-lock-kit.mjs";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "file-lock-kit.mjs");
const real = { ...fs };
const cell = new Int32Array(new SharedArrayBuffer(4));
const stall = (ms) => Atomics.wait(cell, 0, 0, ms);
const LIVE = JSON.stringify({ pid: process.pid, token: "live", started_at: Date.now() });

function place(t) {
  const dir = real.mkdtempSync(join(tmpdir(), "iskron-lock-"));
  t.after(() => real.rmSync(dir, { recursive: true, force: true }));
  return { dir, path: join(dir, "writer.lock") };
}

/** This process's first creation of the lock stops while it is empty; `meanwhile`, then it wakes. */
function stopsEmpty(t, path, meanwhile) {
  let stopped = false;
  const writeFileSync = (file, body, options) => {
    if (stopped || file !== path || options?.flag !== "wx")
      return real.writeFileSync(file, body, options);
    stopped = true;
    const fd = real.openSync(file, "wx", options.mode);
    try {
      stall(1_200); // longer than an empty lock is let be
      meanwhile();
      real.writeSync(fd, body);
    } finally {
      real.closeSync(fd);
    }
  };
  t.after(withoutLinks({ writeFileSync }));
  return () => stopped;
}

/** A live process that takes the lock and holds it; leave() — it lets go. */
function neighbour(t, path) {
  let child;
  let ended;
  const leave = async () => {
    child?.stdin.end();
    await ended;
  };
  t.after(leave);
  return {
    leave,
    pid: () => child.pid,
    take() {
      child = spawn(process.execPath, [...process.execArgv, KIT, path], {
        stdio: ["pipe", "ignore", "inherit"],
      });
      ended = new Promise((r) => child.once("close", r));
      const said = `${path}.neighbour`;
      for (let i = 0; !(real.existsSync(said) && real.readFileSync(said, "utf8")); i++) {
        assert.ok(i < 1_000, "the neighbour took nothing");
        stall(10);
      }
      const got = JSON.parse(real.readFileSync(said, "utf8"));
      assert.deepEqual(got, { held: true, owned: true });
    },
  };
}

test("a taker that wakes after its empty lock went to a live neighbour is told it is held", (t) => {
  const { dir, path } = place(t);
  const other = neighbour(t, path);
  const stopped = stopsEmpty(t, path, () => other.take());
  const mine = takeFileLock(path, 60_000);
  assert.ok(stopped());
  assert.equal(mine.held, false);
  assert.equal(mine.fault, null, "held by another, no fault of the disk");
  assert.equal(mine.holder?.pid, other.pid());
  assert.equal(JSON.parse(real.readFileSync(path, "utf8")).pid, other.pid(), "left to its owner");
  assert.deepEqual(real.readdirSync(dir).sort(), [basename(path), `${basename(path)}.neighbour`]);
});

test("the writer of the home does not write beside a live one; it waits and writes after", async (t) => {
  const { dir } = place(t);
  const was = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: dir, USERPROFILE: dir });
  t.after(() => {
    for (const [name, v] of Object.entries(was))
      if (v === undefined) delete process.env[name];
      else process.env[name] = v;
  });
  const path = homeWriterLock();
  assert.ok(path.startsWith(dir), "the probe's own home");
  const other = neighbour(t, path);
  stopsEmpty(t, path, () => other.take());
  let gone = false;
  const wrote = asWriter(() => gone);
  await new Promise((r) => setTimeout(r, 500));
  gone = true;
  await other.leave();
  assert.equal(await wrote, true, "written only after the neighbour let go");
  assert.equal(real.existsSync(path), false);
});

test("a taker that wakes to find its lock still its own holds it", (t) => {
  const { path } = place(t);
  const stopped = stopsEmpty(t, path, () => {});
  const mine = takeFileLock(path, 60_000);
  assert.ok(stopped());
  assert.deepEqual([mine.held, mine.held && mine.owned()], [true, true]);
  mine.release();
  assert.equal(real.existsSync(path), false);
});

test("a lock filled between two looks at it is not carried away from its live owner", (t) => {
  const { path } = place(t);
  real.writeFileSync(path, "");
  let looks = 0;
  const filled = (look) => (file, options) => {
    const seen = look(file, options);
    if (file === path && ++looks === 1) real.writeFileSync(path, LIVE);
    return seen;
  };
  const carried = [];
  const renameSync = (from, to) => {
    carried.push(basename(from));
    return real.renameSync(from, to);
  };
  const [readFileSync, statSync] = [filled(real.readFileSync), filled(real.statSync)];
  t.after(withoutLinks({ readFileSync, statSync, renameSync }));
  const mine = takeFileLock(path, 60_000);
  assert.ok(looks > 1);
  assert.deepEqual([mine.held, mine.fault, carried], [false, null, []]);
  assert.equal(real.readFileSync(path, "utf8"), LIVE);
});
