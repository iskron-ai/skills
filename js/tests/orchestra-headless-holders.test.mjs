// Seat holders in a headless run's tree by pair, read in agreement (graph @nks/nks-dev, #12904,
// #12817, #12752): a holder is a member of the tree only when its bridge's birth equals the
// member's on that pid, and only where the holders read before and after the tree's snapshot agree.
// A stale holder on a pid since reused by a member neither binds a seat nor spares the tree; a
// holding that changed between the readings is unknown — nothing bound, the process kept.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { launched, readings } from "./proc-rules-kit.mjs";

const proc = await import("../bridge/orchestra-dsh-proc.ts");
const { bindOwnSeats } = await import("../bridge/orchestra-headless-seat.ts");

/** The run's real process, and a reading whose tree has `member` (pid, birth) under it. */
async function run(t, member) {
  const { p, r } = await launched(t, proc.exits);
  const io = {
    ...readings({ trees: { [p.root]: [{ pid: p.root, born: p.born }, member] } }),
    birth: async () => ({ born: p.born }),
  };
  return { p, r, io };
}
/** Holders as each reading in turn gives them (the last repeats). */
const sequence = (...lists) => {
  let i = 0;
  return () => lists[Math.min(i++, lists.length - 1)];
};
const MEMBER = { pid: 999_950, born: "Tue Dec  1 10:00:00 2026" };
const holder = (born, ids) => ({ pid: MEMBER.pid, ...(born ? { born } : {}), seats: ["s"], ids });

const claimed = (r, seat) => ({ k: { ...r, state: "launched", seat_claims: { [seat]: {} } } });

const ROWS = [
  [
    "binding — a holder on a member's pid with another birth (a gone bridge's pid reused): no seat",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      const seat = randomUUID();
      const runs = claimed(r, seat);
      await bindOwnSeats(runs, () => [holder("Mon Jan  1 00:00:00 2001", [seat])], io);
      assert.equal(runs.k.standing_id, undefined, JSON.stringify(runs.k));
    },
  ],
  [
    "binding — the holder read before the tree is gone after it: unknown, no seat",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      const seat = randomUUID();
      const runs = claimed(r, seat);
      await bindOwnSeats(runs, sequence([holder(MEMBER.born, [seat])], []), io);
      assert.equal(runs.k.standing_id, undefined, JSON.stringify(runs.k));
      assert.equal(runs.k.dsh.bind_unknown, `seat_holders_changed ${MEMBER.pid}`);
    },
  ],
  [
    "binding — both readings agree on the member's pair: bound",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      const seat = randomUUID();
      const runs = claimed(r, seat);
      await bindOwnSeats(runs, () => [holder(MEMBER.born, [seat])], io);
      assert.equal(runs.k.standing_id, seat);
    },
  ],
  [
    "descendants — a stale holder of another seat on a member's pid: the tree not kept for it",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      r.standing_id = "seat-run";
      const stale = () => [holder("Mon Jan  1 00:00:00 2001", ["seat-other"])];
      assert.equal(await proc.servesOther(r, stale, undefined, io), null);
    },
  ],
  [
    "descendants — another seat held in both readings by the member's pair: kept",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      r.standing_id = "seat-run";
      const other = () => [holder(MEMBER.born, ["seat-other"])];
      assert.equal(
        await proc.servesOther(r, other, undefined, io),
        `serves_other_session ${MEMBER.pid}`,
      );
    },
  ],
  [
    "descendants — the holding changed between the readings, or its birth unread: kept, unknown",
    async (t) => {
      const { r, io } = await run(t, MEMBER);
      r.standing_id = "seat-run";
      const changed = sequence([holder(MEMBER.born, ["seat-run"])], [holder(MEMBER.born, ["x"])]);
      assert.equal(
        await proc.servesOther(r, changed, undefined, io),
        `seat_holders_changed ${MEMBER.pid}`,
      );
      const unread = () => [holder(undefined, ["seat-other"])];
      assert.equal(
        await proc.servesOther(r, unread, undefined, io),
        `holder_birth_unread ${MEMBER.pid}`,
      );
    },
  ],
];

for (const [site, probe] of ROWS) test(`holders ${site}`, probe);
