// A live row whose Orca terminal is gone no longer holds the launcher's limit (graph
// @nks/nks-dev, #11685, #7513): seen on a machine — dead raised/stopping rows, their reap
// exhausted, refused every call limit_reached. The row is marked, never ended. A real daemon
// against the fake NKS and a substitute `orca` (orchestra-raise-kit.mjs); the registry is laid
// before the tact. The exec, held-seat, race, clearing and bound guards are markAbsent's own,
// probed on the source with Orca and the daemon injected.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  ASKS_PER_TACT,
  markAbsent,
  markHolds,
  ROWS_PER_TACT,
} from "../bridge/orchestra-reap-absent.ts";
import { heldBy } from "../bridge/orchestra-reap-held.ts";
import {
  cli,
  describe,
  GOOD,
  invite,
  leading,
  REALM,
  REPO,
  RN,
  ROOM,
  terminalBridge,
} from "./orchestra-raise-kit.mjs";

const DEAD = `${RN}|${ROOM}|5`;
const row = (over) => ({
  realm: RN,
  room: ROOM,
  invite: 5,
  karta: 931,
  launcher: "probe-mac",
  harness: "opencode",
  model: GOOD.model,
  repository: REPO,
  worktree: "/gone/tree",
  terminal: "term_dead",
  runtime: "rt_fake",
  orca_local: true,
  at: "2026-11-13T10:00:00Z",
  standing_id: "r5/s800",
  holder_gen: 1,
  sat: true,
  rooms: 0,
  // Its tree, as a launch of these days had one: kept until the client's end is proven.
  tree: {
    operation: "0b8f4c1e-2a6d-4c55-9f0e-6a1d2b3c4d5e",
    source: "/gone",
    path: "/gone/tree",
    commonDir: "/gone/.git",
    baseOID: "0".repeat(40),
    realm: RN,
    room: ROOM,
    invite: 5,
    state: "ready",
    incarnation: "inc_dead",
  },
  ...over,
});
/** Days dead on 16-m3: seat over by the server, the reap exhausted. */
const RAISED = { state: "raised", seat_ended: true, reaped: "reap_exhausted", reap_tries: 3 };
/** A stop order expired, the reap exhausted, the seat not ended by any read. */
const STOPPING = {
  state: "stopping",
  stop_outcome: "expired",
  stopping_at: "2026-11-13T10:05:00Z",
  reaped: "reap_exhausted",
  reap_tries: 3,
};

test("absent: an unseated unclear launch frees its slot when its terminal is stale", async () => {
  const r = row({
    state: "ambiguity",
    standing_id: undefined,
    terminal_absent: "now",
    launch_unclear: true,
  });
  assert.equal(markHolds(r, {}), true);
  let asks = 0;
  await markAbsent(
    { [DEAD]: r },
    undefined,
    async () => {
      asks++;
      return "stale";
    },
    undefined,
    {},
  );
  assert.equal(asks, 1);
  assert.ok(r.terminal_absent);
  assert.equal(markHolds({ ...r, terminal_absent: "now", closed: "client_exited" }, {}), true);
});

for (const stale of [false, true])
  test(`absent: an unclear launch's ${stale ? "stale" : "shown"} terminal ${stale ? "frees" : "keeps"} its slot`, async (t) => {
    const o = await leading(t, {
      descriptions: () => [describe({ body: { limit: 1 } })],
      env: {
        FAKE_ORCA_PROMPT_DELIVERY: "none",
        FAKE_ORCA_WAIT_EXIT: "0",
        ...(stale ? { FAKE_ORCA_TERMINALS_GONE: "term_fake" } : {}),
      },
    });
    await o.queue([invite(9, GOOD)]);
    await o.step();
    await o.queue([invite(10, GOOD)]);
    const r = await o.step();
    if (stale) {
      assert.match(r.out, /invite 9: terminal_absent/);
      assert.ok(o.runs()[`${RN}|${ROOM}|9`].terminal_absent);
      // The fake names every terminal alike, so the second launch's own binding fails too.
      assert.doesNotMatch(r.out, /invite 10: (launch_unclear|limit_reached)/);
      assert.equal(o.launches().length, 2);
    } else {
      assert.match(r.out, /invite 10: launch_unclear/);
      assert.equal(o.launches().length, 1);
    }
  });

test("absent: an unreadable holder is read only once across all rows", async () => {
  let reads = 0;
  const held = heldBy(
    () => [{ pid: 123, seats: ["seat"] }],
    async () => {
      reads++;
      return { refused: "unreadable" };
    },
  );
  const runs = Object.fromEntries(
    Array.from({ length: 5 }, (_, i) => [`snapshot-${i}`, row({ ...RAISED, terminal: `t${i}` })]),
  );
  await markAbsent(runs, undefined, async () => "stale", held);
  assert.equal(reads, 1);
  assert.ok(Object.values(runs).every((r) => !r.terminal_absent));
});

async function laid(t, shape, env = {}, queued = true) {
  const o = await leading(t, { descriptions: () => [describe({ body: { limit: 1 } })], env });
  writeFileSync(
    join(o.dir, "run", "orchestra-runs.json"),
    JSON.stringify({ runs: { [DEAD]: row(shape) } }),
  );
  // The seat of the laid row is known to the api and ended (410), never unknown (404).
  o.fake.state.addresses.seat("r5/s800");
  if (queued) await o.queue([invite(9, GOOD)]);
  return o;
}

test("absent: a marked row whose terminal a seat of this daemon now stands in is counted again", async (t) => {
  const o = await laid(t, RAISED, { FAKE_ORCA_TERMINALS_GONE: "term_dead" }, false);
  const first = await o.step();
  assert.match(first.out, /invite 5: terminal_absent \(seat_ended\), not counted/, first.out);
  const agent = await terminalBridge(o, "term_dead", "16-m3.infra.opus-5-5");
  await o.queue([invite(9, GOOD)]);
  const r = await o.step();
  assert.match(r.out, /invite 5: seat_held, counted/, r.out);
  assert.match(r.out, /invite 9: limit_reached/, r.out);
  assert.equal(o.runs()[DEAD].terminal_absent, undefined);
  assert.equal(o.launches().length, 0);
  await agent.stop();
});

/** The review's case: an OpenCode row whose client exited and whose order expired, its seat not
 * ended by any read — the exit path must still stop that seat once more (#9256). */
const EXITED = {
  state: "stopping",
  stop_outcome: "expired",
  stopping_at: "2026-11-13T10:05:00Z",
  closed: "client_exited",
  reaped: "client_exited",
};

for (const [name, shape, state] of [
  ["raised, seat ended", RAISED, "raised"],
  ["stopping, order expired", STOPPING, "stopping"],
])
  test(`absent: a ${name} row whose terminal Orca calls stale is marked and frees the limit`, async (t) => {
    const o = await laid(t, shape, { FAKE_ORCA_TERMINALS_GONE: "term_dead" });
    const r = await o.step();
    assert.match(
      r.out,
      /invite 5: terminal_absent \((seat_ended|seat_not_held)\), not counted/,
      r.out,
    );
    assert.match(r.out, /invite 9: launched/, r.out);
    const dead = o.runs()[DEAD];
    assert.equal(dead.state, state, "the row's state is not touched");
    assert.ok(Date.parse(dead.terminal_absent), JSON.stringify(dead));
    assert.equal(dead.closed, undefined);
    assert.equal(dead.why, undefined);
    assert.equal(dead.tree.state, "ready", "no client exit is claimed: the tree stays");
    assert.equal(o.launches().length, 1);
    assert.equal(o.closes().length, 0, "nothing to close");
    assert.equal(o.runs()[`${RN}|${ROOM}|9`].orca_local, true, "the local launch is recorded");
  });

test("absent: a row launched before the local record is never marked, and holds its slot", async (t) => {
  const o = await laid(
    t,
    { ...RAISED, orca_local: undefined, runtime: "rt_paired" },
    {
      FAKE_ORCA_TERMINALS_GONE: "term_dead",
    },
  );
  const r = await o.step();
  assert.doesNotMatch(r.out, /terminal_absent/, r.out);
  assert.match(r.out, /invite 9: limit_reached/, r.out);
  assert.equal(o.runs()[DEAD].terminal_absent, undefined);
  assert.ok(!o.terminals().some((a) => a[1] === "show" && a[3] === "term_dead"), "not asked");
});

test("absent: a launch made with a pairing variable is not recorded local", async (t) => {
  const o = await leading(t, { env: { ORCA_ENVIRONMENT: "box" } });
  await o.queue([invite(9, GOOD)]);
  const r = await o.step();
  assert.match(r.out, /invite 9: launched/, r.out);
  assert.equal(o.runs()[`${RN}|${ROOM}|9`].orca_local, undefined);
});

test("absent: step --only honours no stored mark while a pairing variable is set", async (t) => {
  const o = await laid(t, MARKED, { ORCA_ENVIRONMENT: "box" });
  const r = await cli(o.dir, ["step", "--realm", REALM, "--only", `${ROOM}/9`]);
  assert.match(r.err + r.out, /invite 9: limit_reached/);
  assert.equal(o.launches().length, 0);
});

test("absent: a stored mark without the local record frees no slot under step --only", async (t) => {
  const o = await laid(t, { ...MARKED, orca_local: undefined });
  const r = await cli(o.dir, ["step", "--realm", REALM, "--only", `${ROOM}/9`]);
  assert.match(r.err + r.out, /invite 9: limit_reached/);
  assert.equal(o.launches().length, 0);
});

test("absent: an exited client's row with an expired order stays live for its re-stop", async (t) => {
  const o = await laid(
    t,
    { ...EXITED, tree: { ...row({}).tree, exit: "2026-11-13T10:06:00Z" } },
    { FAKE_ORCA_TERMINALS_GONE: "term_dead" },
  );
  const r = await o.step();
  assert.match(r.out, /invite 5: terminal_absent \(seat_not_held\), not counted/, r.out);
  assert.match(r.out, /invite 9: launched/, r.out);
  const dead = o.runs()[DEAD];
  assert.notEqual(dead.state, "ended", JSON.stringify(dead));
  assert.equal(dead.closed, "client_exited", "the exit fact the re-stop needs stays");
  // The daemon's exit observer (its own 5 s timer) stops the marked row's seat once more.
  const stops = () =>
    o.fake.state.orders.human.filter((h) => h.method === "POST" && h.id === "r5/s800");
  assert.equal(stops().length, 0, "not stopped before the mark");
  const until = Date.now() + 15_000;
  while (!stops().length && Date.now() < until) await new Promise((d) => setTimeout(d, 100));
  assert.equal(stops().length, 1, "the re-stop reached the api");
  assert.equal(stops()[0].body?.reason_code, "client_exited");
});

/** A marked row, laid as an earlier tact left it: confirmed gone, its slot free. */
const MARKED = { ...RAISED, terminal_absent: "2026-12-03T00:00:00Z" };

test("absent: an inconclusive Orca answer for a marked row counts it again", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "iskron-down-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const down = join(scratch, "down");
  writeFileSync(down, "");
  const o = await laid(t, MARKED, {
    FAKE_ORCA_TERMINALS_GONE: "term_dead",
    FAKE_ORCA_SHOW_FAIL_FILE: down,
  });
  const r = await o.step();
  assert.match(r.out, /invite 5: terminal_unconfirmed, counted/, r.out);
  assert.match(r.out, /invite 9: limit_reached/, r.out);
  assert.equal(o.runs()[DEAD].terminal_absent, undefined);
});

for (const paired of ["ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE"])
  test(`absent: with ${paired} set every mark is cleared, nothing asked`, async (t) => {
    const o = await laid(t, MARKED, { FAKE_ORCA_TERMINALS_GONE: "term_dead", [paired]: "box" });
    const r = await o.step();
    assert.match(r.out, /invite 5: orca_not_local, counted/, r.out);
    assert.match(r.out, /invite 9: limit_reached/, r.out);
    assert.equal(o.runs()[DEAD].terminal_absent, undefined);
    assert.ok(!o.terminals().some((a) => a[1] === "show" && a[3] === "term_dead"));
  });

/** markAbsent alone: `held` is the daemon's word on the terminal, `ask` the local Orca's. */
const stale = async () => "stale";
const ended = { state: "raised", seat_ended: true, reaped: "reap_exhausted" };

test("absent: a native exec row is never marked, even with its seat over", async () => {
  const runs = {
    [DEAD]: row({ ...ended, exec: { attempt: "a", receipt: "r", server: "s", model: {} } }),
  };
  const said = await markAbsent(runs, undefined, stale, async () => null, {});
  assert.deepEqual(said, []);
  assert.equal(runs[DEAD].terminal_absent, undefined);
});

test("absent: a seat that stood in the terminal while Orca answered — no mark", async () => {
  const runs = { [DEAD]: row(ended) };
  let seated = false;
  const said = await markAbsent(
    runs,
    undefined,
    async () => ((seated = true), "stale"),
    async () => (seated ? "client_holds_seat seat-new" : null),
    {},
  );
  assert.deepEqual(said, []);
  assert.equal(runs[DEAD].terminal_absent, undefined);
});

for (const after of ["client_holds_seat seat-new", "client_hold_unknown (ps_timeout)"])
  test(`absent: a marked row, stale again but ${after.split(" ")[0]} after the answer, is counted`, async () => {
    const runs = { [DEAD]: row({ ...ended, terminal_absent: "2026-12-03T00:00:00Z" }) };
    let answered = false;
    const said = await markAbsent(
      runs,
      undefined,
      async () => ((answered = true), "stale"),
      async () => (answered ? after : null),
      {},
    );
    assert.match(said.join(), /seat_held, counted/);
    assert.equal(runs[DEAD].terminal_absent, undefined);
  });

test("absent: a mark not reached this tact stays; a reached one stands only on stale again", async () => {
  const runs = Object.fromEntries(
    [0, 1, 2, 3, 4].map((i) => [
      `kept|${i}`,
      row({ ...ended, invite: 90 + i, terminal: `k${i}`, terminal_absent: "2026-12-03T00:00:00Z" }),
    ]),
  );
  await markAbsent(runs, undefined, stale, async () => null, {});
  assert.ok(
    Object.values(runs).every((r) => r.terminal_absent),
    "stale again keeps every mark",
  );
  const asks = [];
  await markAbsent(
    runs,
    undefined,
    async (h) => (asks.push(h), "unknown"),
    async () => null,
    {},
  );
  assert.equal(asks.length, ASKS_PER_TACT);
  for (const [key, r] of Object.entries(runs))
    assert.equal(!!r.terminal_absent, !asks.includes(r.terminal), key);
});

test("absent: a later ask that finds the terminal shown clears the mark", async () => {
  const runs = { [DEAD]: row(ended) };
  await markAbsent(runs, undefined, stale, async () => null, {});
  assert.ok(runs[DEAD].terminal_absent);
  const said = await markAbsent(
    runs,
    undefined,
    async () => "shown",
    async () => null,
    {},
  );
  assert.match(said.join(), /terminal_shown, counted/);
  assert.equal(runs[DEAD].terminal_absent, undefined);
  await markAbsent(
    runs,
    undefined,
    async () => "unknown",
    async () => null,
    {},
  );
  assert.equal(runs[DEAD].terminal_absent, undefined, "no answer marks nothing");
});

test(`absent: at most ${ASKS_PER_TACT} Orca asks a tact, the least recently asked first`, async () => {
  const runs = Object.fromEntries(
    [0, 1, 2, 3, 4, 5].map((i) => [
      `bound|${i}`,
      row({ ...ended, invite: 50 + i, terminal: `t${i}` }),
    ]),
  );
  const tact = async () => {
    const asks = [];
    await markAbsent(
      runs,
      undefined,
      async (h) => (asks.push(h), "shown"),
      async () => null,
      {},
    );
    return asks;
  };
  assert.deepEqual(await tact(), ["t0", "t1", "t2", "t3"]);
  assert.deepEqual(await tact(), ["t4", "t5", "t0", "t1"], "the rows behind are not starved");
  assert.ok(Object.values(runs).every((r) => !r.terminal_absent));
});

test("absent: no row starts 10 s past the step's start; the rest come first next tact", async () => {
  const runs = Object.fromEntries(
    [0, 1, 2, 3, 4].map((i) => [
      `slow|${i}`,
      row({ ...ended, invite: 110 + i, terminal: `s${i}` }),
    ]),
  );
  // A clock of its own: each seat holder's read takes 4 s of it.
  let at = 0;
  const tact = async () => {
    const begun = at,
      asks = [];
    await markAbsent(
      runs,
      undefined,
      async (h) => (asks.push(h), "shown"),
      async () => ((at += 4_000), null),
      {},
      begun,
      begun,
      () => at,
    );
    return { asks, took: at - begun };
  };
  const one = await tact();
  assert.deepEqual(one.asks, ["s0", "s1"]);
  assert.ok(one.took <= 12_000, `the step's check took ${one.took} ms`);
  const two = await tact();
  // s2 was read when the time ran out: its turn moved, the rows never read come first.
  assert.deepEqual(two.asks, ["s3", "s4"], "the unreached rows come first");
  assert.ok(two.took <= 12_000);
});

test("absent: a holder read that uses up the tact does not hold the queue's head", async () => {
  const runs = Object.fromEntries(
    [0, 1, 2].map((i) => [`head|${i}`, row({ ...ended, invite: 130 + i, terminal: `q${i}` })]),
  );
  let at = 0;
  const tacts = [];
  for (let i = 0; i < 3; i++) {
    const begun = at,
      reads = [],
      asks = [];
    await markAbsent(
      runs,
      undefined,
      async (h) => (asks.push(h), "shown"),
      async (h) => (reads.push(h), h === "q0" ? (at += 10_001) : (at += 1), null),
      {},
      begun,
      begun,
      () => at,
    );
    tacts.push({ reads, asks });
  }
  assert.deepEqual(tacts[0], { reads: ["q0"], asks: [] }, "q0's read used up the first tact");
  assert.equal(
    tacts[1].reads[0],
    "q1",
    `the next tact begins with the next row: ${tacts[1].reads}`,
  );
  assert.deepEqual(tacts[1].asks, ["q1", "q2"], "the rows behind it are asked");
});

test(`absent: at most ${ROWS_PER_TACT} rows' seats read a tact, the least recently read first`, async () => {
  const runs = Object.fromEntries(
    [...Array(10).keys()].map((i) => [
      `heldbound|${i}`,
      row({ ...ended, invite: 70 + i, terminal: `h${i}`, terminal_absent: "2026-12-03T00:00:00Z" }),
    ]),
  );
  const tact = async () => {
    const reads = [];
    const said = await markAbsent(
      runs,
      undefined,
      async () => assert.fail("a held terminal asks no Orca"),
      async (h) => (reads.push(h), "client_hold_unknown (ps_timeout)"),
      {},
    );
    return { reads, said };
  };
  const one = await tact();
  assert.deepEqual(one.reads, ["h0", "h1", "h2", "h3", "h4", "h5", "h6", "h7"]);
  assert.equal(one.said.filter((s) => /seat_held, counted/.test(s)).length, 8);
  assert.equal(
    runs["heldbound|8"].terminal_absent,
    "2026-12-03T00:00:00Z",
    "unread keeps its mark",
  );
  const two = await tact();
  assert.deepEqual(two.reads.slice(0, 2), ["h8", "h9"], "the rows behind are read next");
  assert.ok(Object.values(runs).every((r) => !r.terminal_absent));
});

for (const kept of ["client_holds_seat seat-new", "client_hold_unknown (ps_timeout)"])
  test(`absent: a seat over by the server but ${kept.split(" ")[0]} on this daemon — no mark`, async () => {
    const runs = { [DEAD]: row(ended) };
    let asked = 0;
    const said = await markAbsent(
      runs,
      undefined,
      async () => (asked++, "stale"),
      async () => kept,
      {},
    );
    assert.deepEqual(said, []);
    assert.equal(runs[DEAD].terminal_absent, undefined);
    assert.equal(asked, 0, "no Orca asked for a held terminal");
  });

test("absent: a row whose terminal Orca still shows keeps the limit", async (t) => {
  const o = await laid(t, RAISED);
  const r = await o.step();
  assert.match(r.out, /invite 9: limit_reached/, r.out);
  assert.equal(o.runs()[DEAD].state, "raised");
  assert.equal(o.launches().length, 0);
  assert.ok(
    o.terminals().some((a) => a[1] === "show" && a[3] === "term_dead"),
    "Orca was asked",
  );
});

for (const paired of ["ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE"])
  test(`absent: with ${paired} set the CLI may answer for a paired server — nothing is asked`, async (t) => {
    const o = await laid(t, RAISED, { FAKE_ORCA_TERMINALS_GONE: "term_dead", [paired]: "box" });
    const r = await o.step();
    assert.match(r.out, /invite 9: limit_reached/, r.out);
    assert.equal(o.runs()[DEAD].state, "raised");
    assert.ok(
      !o.terminals().some((a) => a[1] === "show" && a[3] === "term_dead"),
      "no terminal show for the row",
    );
  });

test("absent: an Orca that does not answer proves nothing — the row stays", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "iskron-down-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const down = join(scratch, "down");
  writeFileSync(down, "");
  const o = await laid(t, RAISED, {
    FAKE_ORCA_TERMINALS_GONE: "term_dead",
    FAKE_ORCA_SHOW_FAIL_FILE: down,
  });
  const r = await o.step();
  assert.match(r.out, /invite 9: limit_reached/, r.out);
  assert.doesNotMatch(r.out, /terminal_absent/, r.out);
  assert.equal(o.runs()[DEAD].state, "raised");
  assert.equal(o.launches().length, 0);
});
