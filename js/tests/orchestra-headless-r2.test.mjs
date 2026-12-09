// R2 at every own-process site (graph @nks/nks-dev, #12904, #7522): a read of process state that
// failed — ps refused or timed out, a tree not read, holders not read — is unknown: neither gone
// nor alive. Nothing is done on it (no signal, no binding, no "stopped"), the reason is recorded,
// and the next pass reads again. One row per site; the failing read is a real ps refusing.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { alive, brokenPs, settle } from "./headless-proc-kit.mjs";
import { hungAgy, launched as standIn, readings } from "./proc-rules-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "1";
process.env.ISKRON_HEADLESS_HANG_MS = "1";
const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { confirmStop } = await import("../bridge/orchestra-headless-stop.ts");
const { bindOwnSeats } = await import("../bridge/orchestra-headless-seat.ts");
const { forceStop } = await import("../bridge/orchestra-headless-order.ts");
const { endHung } = await import("../bridge/orchestra-headless-hang.ts");

const BIRTH = "lstart= -p"; // a pid's own birth reading
const TREE = "-A"; // the whole table
const launched = (t) => standIn(t, proc.exits);

const ROWS = [
  [
    "signal — the tree not read: nothing signalled, the reason stands",
    async (t) => {
      const { p, r } = await launched(t);
      brokenPs(t, TREE);
      await proc.dshTerminate(r, "order");
      await settle();
      assert.equal(alive(p.root), true);
      assert.equal(r.dsh.spared, "process_tree_unread");
    },
  ],
  [
    "terminate — the process itself not read: nothing signalled, the reason stands",
    async (t) => {
      const { p, r } = await launched(t);
      brokenPs(t, BIRTH);
      await proc.dshTerminate(r, "order");
      await settle();
      assert.equal(alive(p.root), true);
      assert.match(r.dsh.spared ?? "", /^process_unknown ps_/, JSON.stringify(r.dsh));
    },
  ],
  [
    "exit wait — the process not read: no exit claimed",
    async (t) => {
      const { r } = await launched(t);
      brokenPs(t, BIRTH);
      assert.equal(await proc.dshExit(r), undefined);
    },
  ],
  [
    "binding — the process not read: no seat bound, the reason stands, the next pass binds",
    async (t) => {
      const { p, r } = await launched(t);
      const seat = randomUUID();
      const runs = { k: { ...r, state: "launched", seat_claims: { [seat]: {} } } };
      const holders = () => [{ pid: p.child, born: p.childBorn, seats: ["s"], ids: [seat] }];
      const heal = brokenPs(t, BIRTH);
      await bindOwnSeats(runs, holders);
      assert.equal(runs.k.standing_id, undefined);
      assert.match(runs.k.dsh.bind_unknown ?? "", /^process_unknown ps_/);
      heal();
      await bindOwnSeats(runs, holders);
      assert.equal(runs.k.standing_id, seat);
    },
  ],
  [
    "descendants — holders or the tree not read: the process kept",
    async (t) => {
      const { r } = await launched(t);
      r.standing_id = "seat-run";
      const other = () => [{ pid: 4242, seats: ["o"], ids: ["seat-other"] }];
      assert.equal(
        await proc.servesOther(r, () => {
          throw new Error("x");
        }),
        "seat_holders_unread",
      );
      brokenPs(t, TREE);
      assert.equal(await proc.servesOther(r, other), "process_tree_unread");
    },
  ],
  [
    "escalation — a survivor's subtree not read: no SIGKILL, recorded, tried again next pass",
    async () => {
      const at = "2026-12-01T10:00:00.000Z";
      const S = 999_961;
      const r = {
        harness: "codex",
        dsh: {
          pid: 999_960,
          events: "/x",
          signalled: { why: "order", at, tree: [{ pid: S, born: "B" }] },
        },
      };
      const killed = [];
      const reading = (tree) =>
        readings({ births: { [S]: { born: "B" } }, trees: { [S]: tree }, killed });
      await confirmStop(r, Date.now(), reading(null));
      assert.deepEqual(killed, []);
      assert.deepEqual(r.dsh.forced?.unknown, [`${S} process_tree_unread`], JSON.stringify(r.dsh));
      await confirmStop(r, Date.now(), reading([{ pid: S, born: "B" }]));
      assert.deepEqual(killed, [[S, "SIGKILL"]], "the next pass escalates");
    },
  ],
  [
    "order confirm — the process not read: failed with the reason, never stopped",
    async (t) => {
      const { p, r } = await launched(t);
      brokenPs(t, BIRTH);
      const got = await forceStop(r, () => []);
      assert.equal(got.state, "failed");
      assert.match(got.reason, /^process_unknown ps_/);
      assert.equal(alive(p.root), true);
    },
  ],
  [
    "order — the pair lives without the run's mark: not provably ours, failed, never stopped",
    async (t) => {
      const { p, r } = await launched(t);
      r.dsh.mark = `orchestra-${p.root}-not-in-argv`;
      const got = await forceStop(r, () => []);
      assert.deepEqual(got, { state: "failed", reason: "process_unknown ownership_unproven" });
      await settle();
      assert.equal(alive(p.root), true, "no signal");
    },
  ],
  [
    "hang — the tree not read: nothing marked, the next pass stops it",
    async (t) => {
      const { p, r } = await hungAgy(t, proc.exits);
      const heal = brokenPs(t, TREE);
      await endHung(r, () => []);
      assert.equal(r.dsh.hung, undefined);
      heal();
      await endHung(r, () => []);
      await settle();
      assert.equal(r.dsh.hung, true);
      assert.equal(alive(p.root), false);
    },
  ],
];

for (const [site, probe] of ROWS) test(`R2 ${site}`, probe);
