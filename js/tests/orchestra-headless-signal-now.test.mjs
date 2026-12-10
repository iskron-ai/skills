// The check before each signal of a headless tree is that one pid's birth, read synchronously
// right before its kill, nothing awaited between (graph @nks/nks-dev, #12904, #12752): the window
// between check and kill is kept minimal — not closed, there is no pidfd on macOS.
import assert from "node:assert/strict";
import { test } from "node:test";

import { alive, harness, settle } from "./headless-proc-kit.mjs";

const { signalTree } = await import("../bridge/orchestra-proc-tree.ts");
const { PROC_IO } = await import("../bridge/orchestra-proc-state.ts");

const A = { pid: 999_940, born: "A" };
const B = { pid: 999_941, born: "B" };

test("signal now: each pid's synchronous birth reading comes right before its own kill", async () => {
  const trace = [];
  const io = {
    birth: async (pid) => (trace.push(["birth", pid]), { born: pid === A.pid ? "A" : "B" }),
    birthNow: (pid) => (trace.push(["now", pid]), { born: pid === A.pid ? "A" : "B" }),
    kill: (pid) => trace.push(["kill", pid]),
  };
  const got = await signalTree([A, B], "SIGKILL", io);
  assert.deepEqual(got.sent, [B.pid, A.pid]);
  assert.deepEqual(trace, [
    ["now", B.pid],
    ["kill", B.pid],
    ["now", A.pid],
    ["kill", A.pid],
  ]);
});

test("signal now: another birth at the last reading — skipped; not read — failed; never killed", async () => {
  const killed = [];
  const io = {
    birth: async () => ({ born: "A" }),
    birthNow: (pid) => (pid === A.pid ? { born: "A-again" } : { unread: "ps_timeout" }),
    kill: (pid) => killed.push(pid),
  };
  const got = await signalTree([A, B], "SIGTERM", io);
  assert.deepEqual(killed, []);
  assert.deepEqual(got.skipped, [A.pid]);
  assert.deepEqual(got.failed, [`${B.pid} ps_timeout`]);
});

test("signal now: the daemon's readings carry it, and it signals a real process by its pair", async (t) => {
  assert.equal(typeof PROC_IO.birthNow, "function");
  const p = await harness(t, ["-p"]);
  const got = await signalTree([{ pid: p.root, born: p.born }], "SIGKILL", PROC_IO);
  assert.deepEqual(got.sent, [p.root]);
  await settle();
  assert.equal(alive(p.root), false);
});
