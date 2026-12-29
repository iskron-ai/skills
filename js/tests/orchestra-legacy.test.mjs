// The launches of an earlier build after the bridge's update (graph @nks/nks-dev, node #15497):
// each is led on under its public address, or named and left as it lies — and no second agent is
// raised by its call. By the doors of a tact and of the exit observer alone, so the same file runs
// against another build.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { stepDormant } from "../bridge/orchestra-dsh-dormant.ts";
import { orchestraStatus } from "../bridge/orchestra-status.ts";
import {
  ago,
  call,
  CASE,
  FULL,
  KEY,
  machine,
  MIN,
  nameOf,
  oldKey,
  ORDER,
  OTHER,
  row,
  SEAT,
  seat,
  signal,
  slept,
  TOKEN,
  treeOf,
} from "./orchestra-legacy-kit.mjs";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const HELD = /42\b.*(held: an earlier build|задержан)/;
const coming = [signal("raised", 1), signal("joined", 2, { rooms: [42] })];

test("a live launch whose coming the tape's cursor has passed is linked and goes by idle_due", async (t) => {
  const m = await machine(
    t,
    { [oldKey()]: row({ tree: treeOf("/nowhere") }) },
    { tape: [...coming] },
  );
  m.readTo(2);
  const first = await m.tact();
  assert.equal(first.ok, true, first.said);
  const bound = m.runs()[KEY];
  assert.ok(bound, "the row lies under its public key");
  assert.deepEqual(Object.keys(m.runs()), [KEY]);
  assert.deepEqual(
    [bound.realm, bound.room, bound.standing_id, bound.holder_gen, bound.state],
    ["r5", "42", "r5/s7", 1, "raised"],
  );
  assert.deepEqual([bound.tree.realm, bound.tree.room, bound.tree.invite], ["r5", "42", 9]);
  assert.equal(bound.worktree, "/nowhere", "the rest stays as it lay");
  m.world.tape.push(signal("left", 3), signal("idle_due", 4));
  const second = await m.tact();
  const stops = m.of("/stop");
  assert.equal(stops.length, 1, second.said);
  assert.equal(stops[0].path, "/places/v1/standings/s7/stop");
  assert.deepEqual(
    [stops[0].body.reason_code, stops[0].body.holder_gen, stops[0].body.if_signal_n],
    ["composition_empty", 1, 4],
  );
  assert.equal(m.runs()[KEY].state, "stopping");
});

test("idle_due the former cursor had passed unfolded still ends the launch", async (t) => {
  const tape = [...coming, signal("left", 3), signal("idle_due", 4)];
  const m = await machine(t, { [oldKey()]: row() }, { tape, pageSize: 1 });
  m.readTo(4);
  const got = await m.tact();
  assert.equal(m.of("/stop").length, 1, got.said);
});

test("the exit observer links a launch while raising is off", async (t) => {
  const m = await machine(
    t,
    { [oldKey()]: row({ tree: treeOf("/nowhere") }) },
    { tape: [...coming] },
  );
  await m.observe();
  assert.equal(m.runs()[KEY]?.standing_id, "r5/s7");
});

test("a continuation on the platform's invite is linked by the pair it sits on, its key by the call", async (t) => {
  const now = seat(8, nameOf(CASE, 15));
  const tape = [...coming, signal("raised", 1, { invite: 15, who: now, rooms: [42] })];
  const m = await machine(t, { [oldKey()]: row({ pair: 15, n: undefined }) }, { tape });
  await m.tact();
  const r = m.runs()[KEY];
  assert.deepEqual([r?.standing_id, r?.pair, r?.invite], ["r5/s8", 15, 9]);
});

/** `bb` that takes a word and writes what it was told. */
function fakeBb(m) {
  const bin = join(m.dir, "bb");
  const log = join(m.dir, "bb.log");
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> "${log}"\ncat > /dev/null\necho '{"ok":true}'\n`);
  chmodSync(bin, 0o755);
  return { bin, told: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) };
}

/** One reading of the sleeping rows by a launcher whose bb is `bin`. */
function wakeStep(m, bin, runs = m.runs()) {
  const own = {
    launcher: "own",
    host: null,
    adapter: "bb",
    limit: 5,
    harnesses: { opencode: { models: ["m"], bb: { provider: "acp-opencode", bin } } },
    checkouts: {},
    callers: [],
    clone: null,
  };
  const cards = {
    account: "tester",
    own: new Map([["own", own]]),
    elsewhere: new Map(),
    refused: [],
  };
  return stepDormant(m.dir, m.base, TOKEN, runs, cards, undefined, undefined, undefined, ["r5"]);
}

test("a sleeping launch wakes on the word to its seat, in the same thread", async (t) => {
  const me = seat(7, nameOf(CASE, 9));
  const m = await machine(t, {}, { tape: [...coming] });
  const bb = fakeBb(m);
  writeFileSync(m.file, JSON.stringify({ runs: { [oldKey()]: slept(bb.bin) } }));
  m.world.entries = [
    { id: 9, kind: "invite", to_karta_seq: 931, author: "@tester:lead" },
    { id: 10, kind: "joined", in_reply_to: 9, author_standing: me, author_karta_seq: 931 },
    { id: 12, kind: "progress", author_standing: me, line: { key: "work", verdict: "partial" } },
    { id: 13, kind: "said", to_standing: me, author: "@tester:lead" },
  ];
  await m.tact();
  const runs = m.runs();
  if (runs[KEY]?.state === "dormant")
    assert.deepEqual(
      [runs[KEY].dormant.seats, runs[KEY].dormant.karta, runs[KEY].dormant.asks],
      [["r5/s7"], "r5#931", { 11: "r5/s7" }],
    );
  const said = await wakeStep(m, bb.bin, runs);
  assert.deepEqual(bb.told(), ["thread tell thr_1 --mode queue --message-file - --json"], said);
  assert.deepEqual([m.runs()[KEY].state, m.runs()[KEY].wakes], ["launched", 1]);
});

// The cursors of the child cases lay under the cases' database ids: whose they are cannot be told,
// so what was written before the sleep is known by its moment (#4949).
for (const [what, { word, last = 5, wakes }] of [
  ["a word the run had before its sleep does not wake it again", { word: 20, wakes: false }],
  ["a word after the sleep wakes it", { word: 1, wakes: true }],
  ["a word of no known moment wakes it", { word: null, wakes: true }],
  ["a word the earlier build still owed wakes it", { word: 20, last: 0, wakes: true }],
])
  test(`the child cases of a sleeping launch: ${what}`, async (t) => {
    const me = seat(7, nameOf(CASE, 9));
    const other = { realm: "r5", standing_seq: 8 };
    const m = await machine(t, {}, { tape: [...coming] });
    const bb = fakeBb(m);
    const old = slept(bb.bin);
    old.dormant.children[OTHER].last = last;
    writeFileSync(m.file, JSON.stringify({ runs: { [oldKey()]: old } }));
    m.world.entries = [
      { id: 9, kind: "invite", to_karta_seq: 931, author: "@tester:lead" },
      { id: 10, kind: "joined", in_reply_to: 9, author_standing: me, author_karta_seq: 931 },
      { id: 12, kind: "progress", author_standing: me, line: { key: "work", verdict: "partial" } },
    ];
    const outcome = { author_standing: other, line: { key: "part", verdict: "ok" } };
    const at = word === null ? {} : { at: ago(word * MIN) };
    m.world.children = {
      43: [
        { id: 1, kind: "opened", author_standing: me, at: ago(30 * MIN) },
        { id: 2, kind: "progress", ...outcome, ...at },
      ],
    };
    await m.tact();
    assert.ok(m.runs()[KEY], "moved");
    for (let i = 0; i < 2; i++) await wakeStep(m, bb.bin);
    assert.equal(bb.told().length, wakes ? 1 : 0);
    if (!wakes) assert.equal(m.runs()[KEY].dormant.children["r5/№43"].cursor, 2);
  });

const stoppingRow = (at) =>
  row({
    state: "stopping",
    closed: "client_exited",
    tree: treeOf("/nowhere", { exit: at, state: "retained" }),
    stopping_at: at,
    order_id: ORDER,
    orders: [ORDER],
    sent: [{ order: ORDER, seat: SEAT, reason: "client_exited" }],
  });
const order = (at, over = {}) => ({
  ...seat(7, nameOf(CASE, 9)),
  order_seq: 17,
  karta_seq: 931,
  kind: "stop",
  state: "stopped",
  reason_code: "client_exited",
  issued_at: at,
  ...over,
});

test("a stopping launch comes to its end by its own order, which is no other hand's", async (t) => {
  const at = ago(5 * MIN);
  const m = await machine(
    t,
    { [oldKey()]: stoppingRow(at) },
    { tape: coming, orders: [order(at)] },
  );
  const got = await m.tact();
  const r = m.runs()[KEY];
  assert.equal(r?.state, "ended", got.said);
  assert.equal(r.stop_outcome, "stopped");
  assert.equal(r.order_id, "r5-o17");
  assert.equal(r.foreign_stop, undefined);
  assert.equal(m.of("/stop").length, 0, "no second order");
});

test("a person's order laid after the launch's own one stays a person's", async (t) => {
  const at = ago(5 * MIN);
  const late = order(ago(1000), { order_seq: 18, reason_code: "other" });
  const m = await machine(
    t,
    { [oldKey()]: stoppingRow(at) },
    { tape: coming, orders: [order(at, { state: "expired" }), late] },
  );
  await m.tact();
  assert.equal(m.runs()[KEY]?.foreign_stop?.id, "r5-o18");
});

test("the call of a launch raises no second agent: linked — it is its own, unlinked — it is held", async (t) => {
  const linked = await machine(t, { [oldKey()]: row() }, { tape: coming, invites: [call()] });
  const a = await linked.tact();
  assert.equal(linked.of("/mcp").length, 0, `nobody asked how to raise it: ${a.said}`);
  const left = await machine(t, { [oldKey()]: row() }, { invites: [call()] });
  for (let i = 0; i < 2; i++) {
    const b = await left.tact();
    assert.equal(left.of("/mcp").length, 0, b.said);
    assert.match(b.said, HELD);
  }
});

test("only a call that may be the launch's own is held", async (t) => {
  const other = seat(30, nameOf(OTHER, 4));
  const gone = (n) => ({
    author: null,
    entry_id: 20,
    at: ago(1000),
    payload: { cause: "ownerless", gone_standing: seat(n, "x") },
  });
  for (const [what, over, held] of [
    ["the same number, made before the launch", {}, true],
    ["the same number, its moment unknown", { at: null }, true],
    ["the same number in another case, made after the launch", { at: ago(MIN) }, false],
    ["another number", { entry_id: 10 }, false],
    ["another role", { karta_seq: 48 }, false],
    ["the platform's, after a seat the tape does not know", gone(99), true],
    ["the platform's, after a seat of another launch", gone(30), false],
  ]) {
    const tape = [signal("raised", 1, { room: 77, invite: 4, who: other })];
    const m = await machine(t, { [oldKey()]: row() }, { tape, invites: [call(over)] });
    const got = await m.tact();
    assert.equal(HELD.test(got.said), held, `${what}: ${got.said}`);
    assert.equal(m.of("/mcp").length > 0, !held, what);
  }
});

test("an ended launch of an earlier build holds no call", async (t) => {
  const m = await machine(t, { [oldKey()]: row({ state: "ended" }) }, { invites: [call()] });
  await m.tact();
  assert.equal(m.of("/mcp").length > 0, true);
});

test("without the mark in the seat's name nothing is linked: named once, told by status, untouched", async (t) => {
  for (const [what, who] of [
    ["another case's seat of the same invite number", seat(7, nameOf(OTHER, 9))],
    ["a name without a mark", seat(7, "host.repo.model")],
    ["a satellite's name", seat(7, `${nameOf(CASE, 9)}.sub-1`)],
  ]) {
    const m = await machine(
      t,
      { [oldKey()]: row({ tree: treeOf("/nowhere") }) },
      { tape: [signal("raised", 1, { who }), signal("idle_due", 3, { who })] },
    );
    const before = m.disk();
    const first = await m.tact();
    const second = await m.tact();
    await m.observe();
    assert.equal(m.disk(), before, `${what}: the registry lies as it lay`);
    assert.equal(m.of("/stop").length, 0, what);
    assert.match(first.said, /earlier build|прежней сборки/, what);
    assert.doesNotMatch(second.said, /earlier build|прежней сборки/, "said once");
    const status = orchestraStatus(m.dir, []).said;
    assert.match(status, /earlier build|прежней сборки/);
    for (const said of [first.said, second.said, status]) assert.doesNotMatch(said, UUID);
  }
});

test("a former tree's path is told without its key, a present one whole", async (t) => {
  const tree = (n, operation) =>
    treeOf(`/repo/one/.worktrees/orchestra-${operation}`, {
      operation,
      state: "retained",
      why: "tree_dirty_retained",
      checked: ago(0),
      invite: n,
    });
  const op = `op_${"b".repeat(22)}`;
  const of = (n, operation, over = {}) => {
    const t = tree(n, operation);
    return row({ invite: n, worktree: t.path, tree: t, ...over });
  };
  const ended = { state: "ended", end: { cause: "other", at: ago(MIN) } };
  const m = await machine(t, {
    [oldKey(CASE, 9)]: of(9, OTHER),
    [oldKey(CASE, 10)]: of(10, OTHER, ended),
    [oldKey(CASE, 11)]: of(11, op, ended),
  });
  // What the earlier build's last tact said lies beside the cursors until the next one.
  const saved = { realms: {}, lead: `${FULL} case ${CASE} invite 9: /repo/x-${OTHER}` };
  writeFileSync(join(m.dir, "run", "orchestra-cursors.json"), JSON.stringify(saved));
  assert.doesNotMatch(orchestraStatus(m.dir, []).said, UUID, "before the first tact");
  const got = await m.tact();
  const status = orchestraStatus(m.dir, []).said;
  const state = readFileSync(join(m.dir, "run", "orchestra-cursors.json"), "utf8");
  for (const said of [got.said, status, state]) assert.doesNotMatch(said, UUID);
  assert.match(got.said, /\/repo\/one\/\.worktrees\/orchestra-…/);
  assert.match(status, /tree_dirty_retained: \/repo\/one\/\.worktrees\/orchestra-…/);
  assert.ok(status.includes(`/repo/one/.worktrees/orchestra-${op}`), status);
});

test("one mark under two names proves no seat: the launch is not linked", async (t) => {
  const twin = seat(8, nameOf(CASE, 9, "host.repo.other"));
  const tape = [...coming, signal("raised", 1, { who: twin })];
  const m = await machine(t, { [oldKey()]: row() }, { tape });
  await m.tact();
  assert.deepEqual(Object.keys(m.runs()), [oldKey()]);
});

test("an unlinked launch keeps its tree though its client is gone", async (t) => {
  const m = await machine(t, {});
  const path = join(m.dir, "tree");
  mkdirSync(path);
  const gone = { closed: "client_exited", stop_outcome: "stopped" };
  const tree = treeOf(path, { exit: ago(MIN) });
  const runs = { [oldKey()]: row({ ...gone, state: "stopping", worktree: path, tree }) };
  writeFileSync(m.file, JSON.stringify({ runs }));
  await m.tact();
  await m.observe();
  assert.equal(m.runs()[oldKey()].state, "stopping");
  assert.equal(m.runs()[oldKey()].tree.state, "ready");
  assert.equal(existsSync(path), true);
});

test("an unread tape links nothing and names nothing yet; the next tact does", async (t) => {
  const m = await machine(t, { [oldKey()]: row() }, { tape: coming, raisedStatus: 503 });
  await m.tact();
  assert.deepEqual(Object.keys(m.runs()), [oldKey()]);
  m.world.raisedStatus = 0;
  await m.tact();
  assert.deepEqual(Object.keys(m.runs()), [KEY]);
});

test("a write that did not come leaves the registry whole, and a repeat changes nothing more", async (t) => {
  const m = await machine(t, { [oldKey()]: row() }, { tape: coming });
  const before = m.disk();
  chmodSync(join(m.dir, "run"), 0o500);
  try {
    await m.tact().catch(() => {});
  } finally {
    chmodSync(join(m.dir, "run"), 0o700);
  }
  assert.equal(m.disk(), before);
  await m.tact();
  const once = m.runs();
  assert.deepEqual(Object.keys(once), [KEY]);
  await m.tact();
  await m.observe();
  assert.deepEqual(m.runs(), once);
});

test("a launch of this build under the same key is not overwritten", async (t) => {
  const lies = { ...row({ realm: "r5", room: "42", standing_id: "r5/s9", holder_gen: 2 }) };
  const m = await machine(t, { [oldKey()]: row(), [KEY]: lies }, { tape: coming });
  await m.tact();
  assert.equal(m.runs()[KEY].standing_id, "r5/s9");
  assert.equal(m.runs()[oldKey()].standing_id, SEAT);
});

test("ended launches are not read for, and their case's id is not told", async (t) => {
  const kept = treeOf("/nowhere", {
    state: "retained",
    why: "tree_dirty_retained",
    checked: ago(0),
  });
  const ended = row({ state: "ended", end: { cause: "other", at: ago(MIN) }, tree: kept });
  const m = await machine(t, { [`${FULL}|${CASE}|9`]: ended }, { tape: coming });
  const got = await m.tact();
  assert.equal(m.of("/raised").length, 1, "the tact's own reading alone");
  const status = orchestraStatus(m.dir, []).said;
  assert.match(status, /tree_dirty_retained/);
  for (const said of [got.said, status]) assert.doesNotMatch(said, UUID);
});
