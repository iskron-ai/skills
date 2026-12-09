// R1 at every own-process site (graph @nks/nks-dev, #12904, #12752, #7522): a process is named, and
// confirmed gone, only by its pair (pid, birth). Another birth on the pid means the captured
// process is gone — the newcomer is never signalled, never bound, never waited for as ours. One
// row per site; a pid reused between proof and act is given as a reading (`io`) or a real process
// whose birth differs from the row's.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { alive, harness, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "1";
process.env.ISKRON_HEADLESS_HANG_MS = "1";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { stopTree, confirmStop } = await import("../bridge/orchestra-headless-stop.ts");
const { bindOwnSeats } = await import("../bridge/orchestra-headless-seat.ts");
const { forceStop } = await import("../bridge/orchestra-headless-order.ts");
const { endHung } = await import("../bridge/orchestra-headless-hang.ts");

const GHOST = 999_970; // a pid no machine runs: a reading that leaks to the real ps finds it gone
const OTHER_BIRTH = "Mon Jan  1 00:00:00 2001";
const mark = () => `orchestra-${randomUUID()}`;
const row = (pid, born, m, extra = {}) => ({
  harness: "pi",
  dsh: { pid, born, events: "/nonexistent", mark: m },
  ...extra,
});
const io = ({ births = {}, trees = {}, killed = [] } = {}) => ({
  birth: async (pid) => births[pid] ?? { gone: true },
  capture: async (pid) => (pid in trees ? trees[pid] : []),
  kill: (pid, s) => killed.push([pid, s]),
});

const ROWS = [
  [
    "signal — the tree's root reads another birth: nothing signalled",
    async () => {
      const killed = [];
      const r = row(GHOST, "A", mark());
      const trees = { [GHOST]: [{ pid: GHOST, born: "A-other" }] };
      await stopTree(r, "order", io({ births: { [GHOST]: { born: "A-other" } }, trees, killed }));
      assert.deepEqual(killed, []);
      assert.equal(r.dsh.signalled, undefined);
    },
  ],
  [
    "exit wait — the row's pid lives with another birth: the run's process is gone",
    async (t) => {
      const m = mark();
      const p = await harness(t, ["-p", "--name", m]);
      proc.exits.clear();
      assert.equal(await proc.dshExit(row(p.root, OTHER_BIRTH, m)), "unknown");
    },
  ],
  [
    "binding — the tree snapshot's root reads another birth: no seat bound",
    async (t) => {
      const m = mark();
      const p = await harness(t, ["-p", "--name", m]);
      proc.exits.clear();
      const seat = randomUUID();
      const runs = {
        k: row(p.root, p.born, m, { state: "launched", seat_claims: { [seat]: {} } }),
      };
      const reused = [
        { pid: p.root, born: OTHER_BIRTH },
        { pid: p.child, born: "X" },
      ];
      const reading = {
        ...io({ trees: { [p.root]: reused } }),
        birth: async () => ({ born: p.born }),
      };
      await bindOwnSeats(runs, () => [{ pid: p.child, seats: ["s"], ids: [seat] }], reading);
      assert.equal(runs.k.standing_id, undefined, JSON.stringify(runs.k));
    },
  ],
  [
    "descendants — the run's tree root reads another birth: kept, its holders never judged by it",
    async () => {
      const r = row(GHOST, "A", mark(), { standing_id: "seat-run" });
      const trees = {
        [GHOST]: [
          { pid: GHOST, born: "A-other" },
          { pid: 4242, born: "Z" },
        ],
      };
      const got = await proc.servesOther(
        r,
        () => [{ pid: 4242, seats: ["o"], ids: ["seat-other"] }],
        undefined,
        io({ trees }),
      );
      assert.equal(got, "process_changed");
    },
  ],
  [
    "escalation — a reused pid's newcomer in the survivor's subtree joins by its own birth",
    async () => {
      const r = row(GHOST, "A", mark());
      r.dsh.signalled = {
        why: "order",
        at: "2026-12-01T10:00:00.000Z",
        tree: [
          { pid: GHOST, born: "A" },
          { pid: GHOST + 1, born: "B" },
          { pid: GHOST + 2, born: "C" },
        ],
      };
      const births = { [GHOST + 1]: { born: "B" }, [GHOST + 2]: { born: "C2" } };
      const trees = {
        [GHOST + 1]: [
          { pid: GHOST + 1, born: "B" },
          { pid: GHOST + 2, born: "C2" },
        ],
      };
      await confirmStop(r, Date.now(), io({ births, trees }));
      assert.ok(r.dsh.signalled.tree.some((p) => p.pid === GHOST + 2 && p.born === "C2"));
      assert.equal(
        await confirmStop(r, Date.now(), io({ births: { [GHOST + 2]: { born: "C2" } } })),
        false,
      );
    },
  ],
  [
    "order confirm — a captured pid now another birth is gone: stopped, the newcomer untouched",
    async (t) => {
      const m = mark();
      const p = await harness(t, ["-p", "--name", m]);
      proc.exits.clear();
      const r = row(p.root, p.born, m);
      // The stop was sent before; its captured pair on the pid is long gone.
      r.dsh.signalled = {
        why: "order",
        at: new Date().toISOString(),
        tree: [{ pid: p.root, born: OTHER_BIRTH }],
      };
      assert.deepEqual(await forceStop(r, () => []), { state: "stopped", reason: "harness_gone" });
      await settle();
      assert.equal(alive(p.root), true, "the process now on the pid is never signalled");
    },
  ],
  [
    "hang — the row's pid lives with another birth: no stop, nothing marked",
    async (t) => {
      const m = "/tmp/orchestra-r1-hang.log";
      const p = await harness(t, ["--log-file", m, "-p", "brief"]);
      proc.exits.clear();
      const r = {
        harness: "agy",
        dsh: {
          pid: p.root,
          born: OTHER_BIRTH,
          events: "/x",
          mark: m,
          final: "ERROR",
          final_at: "2026-12-01T10:00:00.000Z",
        },
      };
      await endHung(r, () => []);
      await settle();
      assert.equal(r.dsh.hung, undefined);
      assert.equal(alive(p.root), true);
    },
  ],
];

for (const [site, probe] of ROWS) test(`R1 ${site}`, probe);
