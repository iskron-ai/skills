// The stop's seat-holder check and its signal judge one snapshot (graph @nks/nks-dev, #12904,
// #12817; Sol round on 6823cef2, item 8): a bridge holding another session's seat that joins the
// run's tree only after the checked snapshot is not signalled on that pass — what the check did not
// judge is not put out; the next pass takes it with its own check. The readings are the daemon's
// own (PROC_IO), stood in for the probe: the first table has the root and its child, every later
// one also X, standing a foreign seat.
import assert from "node:assert/strict";
import { test } from "node:test";

import { launched } from "./proc-rules-kit.mjs";

const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { PROC_IO } = await import("../bridge/orchestra-proc-state.ts");

const CHILD = { pid: 999_930, born: "Tue Dec  1 10:00:00 2026" };
const X = { pid: 999_931, born: "Tue Dec  1 10:00:05 2026" };

test("one snapshot: a foreign-seat bridge that joins after the check is not signalled", async (t) => {
  const { p, r } = await launched(t, proc.exits);
  r.standing_id = "seat-run";
  const root = { pid: p.root, born: p.born };
  const born = (pid) =>
    pid === root.pid
      ? { born: root.born }
      : pid === CHILD.pid
        ? { born: CHILD.born }
        : { born: X.born };
  const killed = [];
  const saved = { ...PROC_IO };
  let captures = 0;
  Object.assign(PROC_IO, {
    capture: async () => (++captures === 1 ? [root, CHILD] : [root, CHILD, X]),
    birth: async (pid) => born(pid),
    birthNow: (pid) => born(pid),
    kill: (pid, s) => killed.push([pid, s]),
  });
  t.after(() => Object.assign(PROC_IO, saved));
  const holders = () => [{ ...X, seats: ["o"], ids: ["seat-other"] }];
  await proc.dshTerminate(r, "stopped", holders);
  assert.ok(
    !killed.some(([pid]) => pid === X.pid),
    `a bridge the check never judged got a signal: ${JSON.stringify(killed)}`,
  );
  assert.deepEqual(
    killed.map(([pid]) => pid).sort(),
    [root.pid, CHILD.pid].sort(),
    "the checked snapshot is what is signalled",
  );
  assert.deepEqual(r.dsh.signalled?.tree.map((q) => q.pid).sort(), [root.pid, CHILD.pid].sort());
});
