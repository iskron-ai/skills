// The daemon's own children under the two rules (graph @nks/nks-dev, #10777, #12904, #12752): a
// child is known by its pair (pid, birth) — an old row whose pid a new child took neither adopts
// it nor gets its exit — and dsh keeps its readings: an own child with no birth read stays alive
// on a refused ps; one with a recorded birth is read as before — a refused ps is an unknown exit
// and no signal. A headless row of an unread child is unknown (R2).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { alive, brokenPs, harness, settle } from "./headless-proc-kit.mjs";

const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { spawnOwn } = await import("../bridge/orchestra-own-spawn.ts");
const { passNew } = await import("../bridge/orchestra-pass.ts");

/** The person's word: no scope of the default (bridge/orchestra-pass.ts). */
const { pass: PASS } = passNew({}, null, null);
const OTHER_BIRTH = "Mon Jan  1 00:00:00 2001";

/** The child registered as the daemon's own, as either generation of the registry holds it. */
function own(t, pid, born, events) {
  const c = proc.children;
  if (c instanceof Map) c.set(pid, { born, events });
  else c.add(pid);
  t.after(() => c.delete(pid));
}

test("dsh own child: its birth not read — still alive, no exit; a headless row of it — unknown", async (t) => {
  const p = await harness(t, ["-p"]);
  proc.exits.clear();
  own(t, p.root, null, "/x");
  brokenPs(t, "lstart= -p");
  const dsh = { dsh: { pid: p.root, events: "/x", model: "/x/op.model.yml" } };
  assert.equal(await proc.dshExit(dsh), undefined, "a live dsh child is not ended by a refused ps");
  const headless = { harness: "pi", dsh: { pid: p.root, events: "/x", mark: "orchestra-x" } };
  assert.ok("unknown" in (await proc.processState(headless)), "no pair to act by");
});

test("dsh own child with a recorded birth: a refused ps — unknown exit and no signal, as before", async (t) => {
  const p = await harness(t, ["-p"]);
  proc.exits.clear();
  own(t, p.root, p.born, "/x");
  brokenPs(t, "lstart= -p");
  const dsh = { dsh: { pid: p.root, born: p.born, events: "/x", model: "/x/op.model.yml" } };
  assert.equal(await proc.dshExit(dsh), "unknown");
  await proc.dshTerminate(dsh, "stopped");
  await settle();
  assert.equal(dsh.dsh.terminated, undefined);
  assert.equal(alive(p.root), true, "no signal on an unread ps");
});

test("own child by pair: an old row on the new child's pid neither adopts it nor gets its exit", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-own-child-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const events = join(dir, "new.events.ndjson");
  const s = await spawnOwn(
    PASS,
    { worktree: dir, realm: "r5", invite: 1, room: "1317" },
    {
      bin: process.execPath,
      argv: ["-e", "setTimeout(() => process.exit(7), 700)"],
      events,
      stderr: join(dir, "new.stderr"),
    },
  );
  const pid = typeof s === "number" ? s : s.pid;
  const born = typeof s === "number" ? await proc.birthOf(pid) : s.born;
  // A row of an earlier process that had this pid: another birth, another run.
  const old = {
    dsh: { pid, born: OTHER_BIRTH, events: join(dir, "old.events.ndjson"), model: "/m" },
  };
  assert.ok(!("alive" in (await proc.processState(old))), "the new child is not the old row's");
  const mine = { dsh: { pid, born, events, model: "/m" } };
  for (const until = Date.now() + 5_000; alive(pid) && Date.now() < until;) await settle(100);
  await settle(100);
  assert.equal(await proc.dshExit(mine), "7", "the child's exit is its own row's");
  assert.notEqual(await proc.dshExit(old), "7", "never the old row's");
});
