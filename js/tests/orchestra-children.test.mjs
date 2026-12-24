// A lead's units that need its hand (graph @nks/nks-dev, #14774, #14775, #14778).
import assert from "node:assert/strict";
import { test } from "node:test";

import { pulseOf, stepChildren } from "../bridge/orchestra-children.ts";
import { noteSpawn, readKnown, settleChildren } from "../bridge/orchestra-children-bb.ts";
import { raisesThread } from "../shared/raisesthread.ts";
import { checkout, child, HOUR, iso, line, machine, REALM, run } from "./children-kit.mjs";

const LEAD = {
  pid: 1,
  seats: ["lead"],
  ids: ["lead-seat"],
  realms: [REALM],
  addresses: ["@a:lead"],
  thread: "lead",
};
const step = (m, runs, holders = [LEAD]) =>
  stepChildren(m.dir, m.base, "key", runs, holders, [REALM]);
const kinds = (l = LEAD) => pulseOf(l).map((u) => `${u.kind} ${u.thread}`);

test("a sleeping run that holds its line and waits for nobody is told, one that waits is not", async (t) => {
  const m = await machine(t, { cases: { room: { entries: [line(10, "seat")] } } });
  const runs = { k: run(m.bin) };
  await step(m, runs);
  assert.deepEqual(kinds(), ["asleep unit"]);
  assert.equal(pulseOf(LEAD)[0].key, "k");

  m.cases.room.entries.push({ id: 11, kind: "ask", author_standing_id: "seat" });
  runs.k.dormant.cursor = 11;
  await step(m, runs);
  assert.deepEqual(kinds(), []);
});

// The row lags behind its thread (#14753): a person's word opened it and its session took the
// seat back, while the row still says dormant.
test("a sleeping run whose thread or seat a live session already holds is not asleep", async (t) => {
  const m = await machine(t, { cases: { room: { entries: [line(10, "seat")] } } });
  const r = run(m.bin, { bb_parent: "lead" });
  const live = { pid: 2, seats: ["unit"], thread: "unit" };
  await step(m, { k: r }, [LEAD, live]);
  assert.deepEqual(kinds(), [], "its thread is held");
  await step(m, { k: r }, [LEAD, { ...live, thread: null, ids: ["seat"] }]);
  assert.deepEqual(kinds(), [], "its seat is held");
  await step(m, { k: r });
  assert.deepEqual(kinds(), ["asleep unit"]);
});

test("a line's own term is a wait until it comes", async (t) => {
  const due = new Date(Date.now() + HOUR).toISOString();
  const m = await machine(t, {
    cases: { room: { entries: [line(10, "seat", "partial", { due })] } },
  });
  const runs = { k: run(m.bin) };
  await step(m, runs);
  assert.deepEqual(kinds(), []);
  await stepChildren(m.dir, m.base, "key", runs, [LEAD], [REALM], Date.now() + 2 * HOUR);
  assert.deepEqual(kinds(), ["asleep unit"]);
});

test("another lead's units are not told, a caller without a bb thread is found by its seat", async (t) => {
  const m = await machine(t, { cases: { room: { entries: [line(10, "seat")] } } });
  await step(m, { k: run(m.bin, { bb_parent: "other" }) });
  assert.deepEqual(kinds(), []);
  const seat = { ...LEAD, thread: null };
  await step(m, { k: run(m.bin) }, [seat]);
  assert.deepEqual(kinds(seat), ["asleep unit"]);
});

test("a run fallen with its line open is told until another seat goes on with it", async (t) => {
  const m = await machine(t, { cases: { room: { entries: [line(10, "seat")] } } });
  const r = run(m.bin, { state: "ended", end: { cause: "client_exited", at: iso(HOUR) } });
  delete r.dormant;
  r.bb.final = "error";
  const runs = { k: r };
  await step(m, runs);
  assert.deepEqual(kinds(), ["fell unit"]);
  m.cases.room.entries.push(line(11, "other"));
  await step(m, runs);
  assert.deepEqual(kinds(), []);
});

test("a run ended by its need or a person is no fallen one", async (t) => {
  const m = await machine(t, { cases: { room: { entries: [line(10, "seat")] } } });
  for (const cause of ["need_exhausted", "stopped_by_person"]) {
    await step(m, { k: run(m.bin, { state: "ended", end: { cause, at: iso(HOUR) } }) });
    assert.deepEqual(kinds(), []);
  }
});

test("a thread raised past a call is told when at rest and holding nothing; a lead alive ends none", async (t) => {
  const m = await machine(t, {
    threads: {
      lead: { id: "lead", status: "active" },
      done: child("done"),
      busy: child("busy", { status: "active" }),
      background: child("background", { activity: { activeBackgroundCommandCount: 1 } }),
      fresh: child("fresh", { statusChangedAt: Date.now() }),
      unit: child("unit"),
    },
  });
  noteSpawn(m.dir, "lead", Date.now() - 2 * HOUR);
  const r = run(m.bin, { state: "raised", bb_parent: "x" });
  await step(m, { k: r });
  assert.deepEqual(kinds(), ["unreleased done"]);
  assert.equal(m.calls("thread archive").length, 0);
});

const gone = async (t, over = {}, seats = {}, spawned = true) => {
  const m = await machine(t, {
    seats,
    threads: { lead: { id: "lead", status: "idle", archivedAt: iso(HOUR) } },
  });
  m.setThread("done", child("done", { worktree: checkout(m.dir, "tree", over.dirty), ...over }));
  if (spawned) noteSpawn(m.dir, "lead", Date.now() - 2 * HOUR);
  else noteSpawn(m.dir, "lead", Date.now() - 5 * HOUR);
  return m;
};
const HERE = {
  pid: 2,
  seats: ["c"],
  ids: ["child-seat"],
  realms: [REALM],
  addresses: ["@a:c"],
  thread: "done",
};
const runs = (m) => ({ k: run(m.bin, { room: "none", state: "raised", bb_parent: "x" }) });

test("a clean thread of a lead that is gone is ended: runtime, seat, archive", async (t) => {
  const m = await gone(t, {}, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } });
  const said = await step(m, runs(m), [HERE]);
  assert.ok(m.thread("done").archivedAt);
  assert.ok(m.thread("done").runtimeStopped);
  assert.deepEqual(m.revoked, [{ id: "child-seat", realm: REALM }]);
  assert.match(said.join(), /done/);
});

for (const [why, over, seats, spawned] of [
  ["holds", {}, { "child-seat": { cases: 0, open_lines: [{}], asked_of: [] } }],
  ["tree", { dirty: true }, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } }],
  ["opener", {}, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } }, false],
  ["seat", {}, { "child-seat": { odd: true } }],
  ["error", { status: "error" }, {}],
  ["wanted", { hasPendingInteraction: true }, {}],
])
  test(`a thread left with something is not touched, only named: ${why}`, async (t) => {
    const m = await gone(t, over, seats, spawned);
    await step(m, runs(m), [HERE]);
    assert.ok(!m.thread("done").archivedAt);
    assert.deepEqual(m.revoked, []);
    assert.equal(pulseOf({ thread: "lead" })[0]?.kept, why);
  });

test("a lead off the list but alive by bb's own word ends none", async (t) => {
  const m = await gone(t);
  m.setThread("lead", { archivedAt: null, deletedAt: null });
  await step(m, runs(m), [HERE]);
  assert.ok(!m.thread("done").archivedAt);
});

test("a lead that sat in cases and sits in none is gone; one that never sat is not", async (t) => {
  const m = await gone(t, {}, { "lead-seat": { cases: 0, open_lines: [], asked_of: [] } });
  m.setThread("lead", { archivedAt: null });
  await step(m, runs(m));
  assert.ok(!m.thread("done").archivedAt);
  m.seats["lead-seat"].cases = 1;
  await step(m, runs(m));
  assert.ok(!m.thread("done").archivedAt);
  m.seats["lead-seat"].cases = 0;
  await step(m, runs(m));
  assert.ok(m.thread("done").archivedAt);
});

test("one spawn answers for one thread: a rival beside it leaves both a person's", async (t) => {
  const m = await gone(t);
  m.setThread("byhand", child("byhand", { worktree: checkout(m.dir, "second") }));
  await step(m, runs(m), [HERE]);
  assert.ok(!m.thread("done").archivedAt && !m.thread("byhand").archivedAt);
  assert.equal(readKnown(m.dir).children.done.agent, false);
});

// #14779: whose the new threads are is decided by whole groups — the commands and the threads of
// one parent joined by a thread's lying in a command's window, the join carried over. A group is
// decided once closed: a window and a skew past every thread and command of it.
const groups = (spawns, ...threads) => {
  const k = { spawns: { lead: spawns }, seats: {}, leads: {}, children: {} };
  const all = threads.map(([id, at]) => child(id, { parent: "lead", createdAt: at }));
  return {
    k,
    all,
    /** One tact at `now` over `listed`; whose the threads are, by id. */
    at: (now, listed = all) => {
      settleChildren(k, listed, now);
      return Object.fromEntries(Object.entries(k.children).map(([id, c]) => [id, c.agent]));
    },
  };
};
const tact = (after) => `T+${after / 1000} s`;

test("two commands and two threads of one group are both the agent's, decided together once it is closed", () => {
  const at = Date.now();
  const s = groups([at, at + 10_000], ["first", at + 1_000], ["second", at + 11_000]);
  for (const after of [61_000, 63_000, 73_000]) assert.deepEqual(s.at(at + after), {}, tact(after));
  assert.deepEqual(s.at(at + 74_000), { first: true, second: true });
});

test("one command and two threads of its window leave both a person's, decided together", () => {
  const at = Date.now();
  const s = groups([at], ["first", at], ["second", at + 30_000]);
  for (const [after, got] of [
    [61_000, {}],
    [63_000, {}],
    [93_000, { first: false, second: false }],
  ])
    assert.deepEqual(s.at(at + after), got, tact(after));
});

test("a group joined over two commands waits for its last thread: nothing is decided before it is closed", () => {
  const at = Date.now();
  const s = groups(
    [at, at + 58_000],
    ["first", at + 1_000],
    ["human", at + 59_000],
    ["last", at + 100_000],
  );
  for (const after of [61_000, 63_000, 100_000, 122_000, 162_000])
    assert.deepEqual(s.at(at + after), {}, tact(after));
  assert.deepEqual(s.at(at + 163_000), { first: false, human: false, last: false });
});

test("a spawn is kept until the last thread its window could have made is decided", () => {
  const at = Date.now();
  const k = { spawns: { lead: [at] }, seats: {}, leads: {}, children: {} };
  const late = child("late", { parent: "lead", createdAt: at + 60_000 });
  for (const after of [61_000, 121_000, 123_000]) settleChildren(k, [late], at + after);
  assert.equal(k.children.late?.agent, true, JSON.stringify(k));
});

test("a command is kept while its group is undecided, however long the chain of them runs", () => {
  const at = Date.now();
  // Each thread lies in the window of its own command and of the one before: all one group.
  const spawns = Array.from({ length: 5 }, (_, i) => at + i * 58_000);
  const threads = spawns.map((x, i) => [`t${i}`, x + 1_000]);
  const s = groups(spawns, ...threads);
  assert.deepEqual(s.at(at + 240_000), {}, "past four minutes of the first command");
  assert.deepEqual(s.k.spawns.lead, spawns, "no command of an open group goes");
  assert.deepEqual(s.at(at + 296_000), Object.fromEntries(threads.map(([id]) => [id, true])));
});

test("a decided group's commands stay four minutes past the decision, and no longer", () => {
  const at = Date.now();
  // The thread lies in the window of both commands: one group.
  const s = groups([at, at + 10_000], ["first", at + 9_000]);
  assert.deepEqual(s.at(at + 74_000), { first: true });
  s.at(at + 313_000);
  assert.deepEqual(s.k.spawns.lead, [at, at + 10_000]);
  s.at(at + 314_000);
  assert.deepEqual(s.k.spawns.lead, []);
});

test("a thread of a decided group's window, listed late, finds its command and is the agent's", () => {
  const at = Date.now();
  // The second command's thread is not listed yet: the command waits for it past four minutes.
  const s = groups([at, at + 10_000], ["first", at + 1_000]);
  assert.deepEqual(s.at(at + 74_000), { first: true });
  for (const after of [150_000, 299_000]) {
    s.at(at + after);
    assert.deepEqual(s.k.spawns.lead, [at, at + 10_000], tact(after));
  }
  const late = child("second", { parent: "lead", createdAt: at + 11_000 });
  assert.deepEqual(s.at(at + 300_000, [...s.all, late]), { first: true, second: true });
});

test("a command that made no listed thread goes four minutes past its window", () => {
  const at = Date.now();
  const s = groups([at]);
  s.at(at + 301_000);
  assert.deepEqual(s.k.spawns.lead, [at]);
  s.at(at + 302_000);
  assert.deepEqual(s.k.spawns.lead, []);
});

test("a thread turning up late joins a decided group and is decided by the count; the decided stay", () => {
  const at = Date.now();
  const s = groups([at], ["first", at + 1_000]);
  assert.deepEqual(s.at(at + 64_000), { first: true });
  const late = child("human", { parent: "lead", createdAt: at + 30_000 });
  assert.deepEqual(s.at(at + 300_000, [...s.all, late]), { first: true, human: false });
});

test("a shell command that raises a bb thread", () => {
  for (const c of [
    "bb thread spawn --parent-self --prompt x",
    "cd /x && bb thread create --json",
    "BB_CLI=1 /usr/local/bin/bb thread fork thr_1",
  ])
    assert.ok(raisesThread(c), c);
  for (const c of ["bb thread list", "echo 'bb thread spawn'", "bb thread spawn --help", "ls"])
    assert.ok(!raisesThread(c), c);
});

test("a spawn noted while the tact reads is not written over", async (t) => {
  const m = await gone(t, {}, { "child-seat": { cases: 0, open_lines: [{}], asked_of: [] } });
  const tact = step(m, runs(m), [HERE]);
  const until = Date.now() + 10_000;
  while (!m.reads.some((u) => u.includes("child-seat")) && Date.now() < until)
    await new Promise((d) => setTimeout(d, 1));
  noteSpawn(m.dir, "late");
  await tact;
  assert.equal(readKnown(m.dir).spawns.late?.length, 1);
});
