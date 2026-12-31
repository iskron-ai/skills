// A child the daemon spawned reports its exit code from its own exit event (graph @nks/nks-dev,
// #12946, #12752; CI run 48576677144 on 02bf2271, Linux under load: a wake the harness refused
// with exit 1 read `claude_exit_unknown`, so the refusal cost three tacts instead of one). The
// exit poll read the process by ps while the child exited: the exit event landed during that
// reading, and the reading — taken after the reap — said gone, read as an unknown exit. The exit
// is read again after the reading, and an unreaped child of ours is never gone by a ps reading.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { spawnOwn } = await import("../bridge/orchestra-own-spawn.ts");
const { passNew } = await import("../bridge/orchestra-pass.ts");

/** The person's word: no scope of the default (bridge/orchestra-pass.ts). */
const { pass: PASS } = passNew({}, null, null);
const { PROC_IO } = await import("../bridge/orchestra-proc-state.ts");

const sleep = (ms) => new Promise((d) => setTimeout(d, ms));

async function child(t, ms, code) {
  const dir = mkdtempSync(join(tmpdir(), "iskron-own-exit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const events = join(dir, "events.ndjson");
  const s = await spawnOwn(
    PASS,
    { worktree: dir, realm: "r5", invite: 1, room: "1317" },
    {
      bin: process.execPath,
      argv: ["-e", `setTimeout(() => process.exit(${code}), ${ms})`],
      events,
      stderr: join(dir, "stderr"),
    },
  );
  assert.ok(s?.born, "the child's birth read at its start");
  return { harness: "claude", dsh: { pid: s.pid, born: s.born, events, mark: "orchestra-x" } };
}

const realBirth = PROC_IO.birth;
for (const [what, birth] of [
  // The reading waits past the child's exit, then reads the pid reaped: gone.
  [
    "a slow ps reading during which the child exits",
    async (pid) => (await sleep(800), realBirth(pid)),
  ],
  // A ps that does not list the child before its reap (a zombie, a birth read another way).
  ["a ps that says gone before the reap", async () => ({ gone: true })],
])
  test(`own child: ${what} — the exit is its code, never unknown (#12946)`, async (t) => {
    const r = await child(t, 300, 1);
    // The daemon's own reading, slowed or blind as under load: every site reads through PROC_IO.
    PROC_IO.birth = birth;
    t.after(() => (PROC_IO.birth = realBirth));
    const seen = [];
    for (const until = Date.now() + 5_000; Date.now() < until;) {
      const exit = await proc.dshExit(r);
      if (exit) {
        seen.push(exit);
        break;
      }
      await sleep(50);
    }
    assert.deepEqual(seen, ["1"], "the child's own exit code");
  });
