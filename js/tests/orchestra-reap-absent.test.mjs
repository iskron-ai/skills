// A live row whose Orca terminal is gone no longer holds the launcher's limit (graph
// @nks/nks-dev, #11685, #7513): seen on a machine — dead raised/stopping rows, their reap
// exhausted, refused every call limit_reached. A real daemon against the fake NKS and a
// substitute `orca` (orchestra-raise-kit.mjs); the registry is laid before the tact. The exec and
// held-seat guards are endAbsent's own, probed on the source with Orca and the daemon injected.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ASKS_PER_TACT, endAbsent } from "../bridge/orchestra-reap-absent.ts";
import { describe, GOOD, invite, leading, REALM, REPO, ROOM } from "./orchestra-raise-kit.mjs";

const DEAD = `${REALM}|${ROOM}|5`;
const row = (over) => ({
  realm: REALM,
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
  at: "2026-11-13T10:00:00Z",
  standing_id: "seat-old",
  sat: true,
  rooms: 0,
  // Its tree, as a launch of these days had one: kept until the client's end is proven.
  tree: {
    operation: "0b8f4c1e-2a6d-4c55-9f0e-6a1d2b3c4d5e",
    source: "/gone",
    path: "/gone/tree",
    commonDir: "/gone/.git",
    baseOID: "0".repeat(40),
    realm: REALM,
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

async function laid(t, shape, env = {}) {
  const o = await leading(t, { descriptions: () => [describe({ body: { limit: 1 } })], env });
  writeFileSync(
    join(o.dir, "run", "orchestra-runs.json"),
    JSON.stringify({ runs: { [DEAD]: row(shape) } }),
  );
  await o.queue([invite(9, GOOD)]);
  return o;
}

for (const [name, shape] of [
  ["raised, seat ended", RAISED],
  ["stopping, order expired", STOPPING],
])
  test(`absent: a ${name} row whose terminal Orca does not know ends and frees the limit`, async (t) => {
    const o = await laid(t, shape, { FAKE_ORCA_TERMINALS_GONE: "term_dead" });
    const r = await o.step();
    assert.match(r.out, /invite 5: terminal_absent \((seat_ended|seat_not_held)\), ended/, r.out);
    assert.match(r.out, /invite 9: launched/, r.out);
    const dead = o.runs()[DEAD];
    assert.equal(dead.state, "ended", JSON.stringify(dead));
    assert.equal(dead.closed, "terminal_absent");
    assert.equal(dead.tree.state, "ready", "no client exit is claimed: the tree stays");
    assert.equal(dead.why, "terminal_absent", "the tree cleanup keeps the reason");
    assert.equal(o.launches().length, 1);
    assert.equal(o.closes().length, 0, "nothing to close");
    await o.step();
    assert.equal(o.runs()[DEAD].why, "terminal_absent", "and keeps it on the next tact");
  });

/** endAbsent alone: Orca says every handle stale; `held` is the daemon's word on the terminal. */
const stale = async () => true;
const ended = { state: "raised", seat_ended: true, reaped: "reap_exhausted" };

test("absent: a native exec row is never ended here, even with its seat over", async () => {
  const runs = {
    [DEAD]: row({ ...ended, exec: { attempt: "a", receipt: "r", server: "s", model: {} } }),
  };
  const said = await endAbsent(runs, undefined, stale, async () => null, {});
  assert.deepEqual(said, []);
  assert.equal(runs[DEAD].state, "raised");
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
    await endAbsent(
      runs,
      undefined,
      async (h) => (asks.push(h), false),
      async () => null,
      {},
    );
    return asks;
  };
  assert.deepEqual(await tact(), ["t0", "t1", "t2", "t3"]);
  assert.deepEqual(await tact(), ["t4", "t5", "t0", "t1"], "the rows behind are not starved");
  assert.ok(Object.values(runs).every((r) => r.state === "raised"));
});

for (const kept of ["client_holds_seat seat-new", "client_hold_unknown (ps_timeout)"])
  test(`absent: a seat over by the server but ${kept.split(" ")[0]} on this daemon stays`, async () => {
    const runs = { [DEAD]: row(ended) };
    let asked = 0;
    const said = await endAbsent(
      runs,
      undefined,
      async () => (asked++, true),
      async () => kept,
      {},
    );
    assert.deepEqual(said, []);
    assert.equal(runs[DEAD].state, "raised");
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
