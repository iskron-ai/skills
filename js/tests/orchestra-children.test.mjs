// A lead's units that need its hand (graph @nks/nks-dev, #14774, #14775, #14778, #14779).
import assert from "node:assert/strict";
import { test } from "node:test";

import { readArgs, setConfig } from "../bridge/config.ts";
import { pulseOf, stepChildren } from "../bridge/orchestra-children.ts";
import { changeKnown, readKnown } from "../bridge/orchestra-children-bb.ts";
import { stageOfHarness } from "../bridge/stagegate.ts";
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
  const r = run(m.bin, { state: "raised", bb_parent: "x" });
  await step(m, { k: r });
  assert.deepEqual(kinds(), ["unreleased done"]);
  assert.equal(m.calls("thread archive").length, 0);
});

/** The bridge's proof that the agent of `lead` raised these threads by a command run at `at`; the
 * lead is known with it, as that command's start makes it. */
const proved = (dir, ids, at) =>
  changeKnown(dir, (k) => {
    k.leads.lead ??= { at: Date.now() - 2 * HOUR };
    for (const id of ids)
      (k.raised ??= {})[id] = { parent: "lead", from: at, to: at, at: Date.now() };
  });

/** The scene of a lead that is gone; its thread `id` is the agent's own (`raised`) or not. */
const gone = async (t, over = {}, seats = {}, raised = true, id = "done") => {
  const m = await machine(t, {
    seats,
    threads: { lead: { id: "lead", status: "idle", archivedAt: iso(HOUR) } },
  });
  m.setThread(id, child(id, { worktree: checkout(m.dir, "tree", over.dirty), ...over }));
  proved(m.dir, raised ? [id] : [], m.thread(id).createdAt);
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
const at = (thread) => ({ ...HERE, thread });
const runs = (m) => ({ k: run(m.bin, { room: "none", state: "raised", bb_parent: "x" }) });

test("a clean thread of a lead that is gone is ended: runtime, seat, archive", async (t) => {
  const m = await gone(t, {}, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } });
  const said = await step(m, runs(m), [HERE]);
  assert.ok(m.thread("done").archivedAt);
  assert.ok(m.thread("done").runtimeStopped);
  assert.deepEqual(m.revoked, [{ id: "child-seat", realm: REALM }]);
  assert.match(said.join(), /done/);
});

for (const [why, over, seats, raised] of [
  ["holds", {}, { "child-seat": { cases: 0, open_lines: [{}], asked_of: [] } }, true],
  ["tree", { dirty: true }, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } }, true],
  ["opener", {}, { "child-seat": { cases: 0, open_lines: [], asked_of: [] } }, false],
  ["seat", {}, { "child-seat": { odd: true } }, true],
  ["error", { status: "error" }, {}, true],
  ["wanted", { hasPendingInteraction: true }, {}, true],
])
  test(`a thread left with something is not touched, only named: ${why}`, async (t) => {
    const m = await gone(t, over, seats, raised);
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

// #14779: a thread is the agent's only by the proof of its own raise command — the command asked
// of the gate before it ran and told after with the ids it printed. Time and counts prove nothing.
test("a person's thread beside the agent's own is kept as the opener's, the own one is ended", async (t) => {
  const m = await gone(t);
  m.setThread("byhand", child("byhand", { worktree: checkout(m.dir, "second") }));
  await step(m, runs(m), [HERE]);
  assert.ok(m.thread("done").archivedAt && !m.thread("byhand").archivedAt);
  assert.equal(pulseOf({ thread: "lead" }).find((u) => u.thread === "byhand")?.kept, "opener");
});

/** In the session of `own` under bb, its bridge configured on `dir`. */
const sessionOf = async (dir, own, fn) => {
  setConfig(readArgs(["http://127.0.0.1:9/mcp", "--auth-dir", dir, "--no-browser"]));
  const had = process.env.BB_THREAD_ID;
  process.env.BB_THREAD_ID = own;
  try {
    return await fn();
  } finally {
    if (had === undefined) delete process.env.BB_THREAD_ID;
    else process.env.BB_THREAD_ID = had;
  }
};
/** The session of `own` asks the gate of its raise command before it runs and tells it after,
 * with what the command printed; `between` — what bb made meanwhile. */
const raise = (dir, command, output, between = () => {}, own = "lead") =>
  sessionOf(dir, own, async () => {
    const call = { tool: "shell", input: { command } };
    await stageOfHarness({ ...call, phase: "before" });
    between();
    return stageOfHarness({ ...call, phase: "after", output });
  });
const RAISE = "bb thread spawn --parent-self --prompt x";
const kept = () => pulseOf({ thread: "lead" }).map((u) => `${u.kind} ${u.thread} ${u.kept ?? ""}`);
/** A tact a minute on: time proves nothing, only the proof does. */
const later = (m, holders = [HERE]) =>
  stepChildren(m.dir, m.base, "key", runs(m), holders, [REALM], Date.now() + 70_000);

// The review's counterexample: three commands in a minute, three threads, the early one a
// person's — as many commands as threads proves no thread.
test("three raise commands, three threads, an early one a person opened: only what a command printed is the agent's", async (t) => {
  const m = await gone(t, {}, {}, false, "thr_done");
  const now = () => Date.now();
  await raise(m.dir, RAISE, "✓ thr_done", () => {
    m.setThread("thr_done", { createdAt: now() });
    m.setThread("early", child("early", { worktree: checkout(m.dir, "second"), createdAt: now() }));
  });
  await raise(m.dir, RAISE, "", () => {}); // failed: nothing made, nothing printed
  await raise(m.dir, RAISE, "✓ thr_late", () =>
    m.setThread(
      "thr_late",
      child("thr_late", { worktree: checkout(m.dir, "third"), createdAt: now() }),
    ),
  );
  await later(m, [at("thr_done")]);
  assert.ok(m.thread("thr_done").archivedAt && m.thread("thr_late").archivedAt, "the printed ones");
  assert.ok(!m.thread("early").archivedAt, "the person's");
  assert.deepEqual(kept(), ["unreleased early opener"]);
});

test("a raise with another call of bb beside it proves nothing, whatever ids its output carries", async (t) => {
  const m = await gone(t, {}, {}, false, "thr_done");
  await raise(m.dir, `${RAISE}; bb thread list`, "thr_done thr_byhand", () =>
    m.setThread("thr_done", { createdAt: Date.now() }),
  );
  assert.deepEqual(readKnown(m.dir).raised ?? {}, {});
  await later(m, [at("thr_done")]);
  assert.ok(!m.thread("thr_done").archivedAt);
  assert.deepEqual(kept(), ["unreleased thr_done opener"]);
});

test("one raise that printed two new ids proves neither", async (t) => {
  const m = await gone(t, {}, {}, false, "thr_done");
  m.setThread("thr_byhand", child("thr_byhand", { worktree: checkout(m.dir, "second") }));
  await raise(m.dir, RAISE, "✓ thr_done ✓ thr_byhand", () => {
    m.setThread("thr_done", { createdAt: Date.now() });
    m.setThread("thr_byhand", { createdAt: Date.now() });
  });
  assert.deepEqual(readKnown(m.dir).raised ?? {}, {});
  await later(m, [at("thr_done")]);
  assert.ok(!m.thread("thr_done").archivedAt && !m.thread("thr_byhand").archivedAt);
});

test("a raise that printed no id, or told after with no start before it, proves nothing", async (t) => {
  const m = await gone(t, {}, {}, false, "thr_done");
  m.setThread("thr_done", { createdAt: Date.now() });
  await sessionOf(m.dir, "lead", () =>
    stageOfHarness({
      tool: "shell",
      input: { command: RAISE },
      phase: "after",
      output: "✓ thr_done",
    }),
  );
  await raise(m.dir, RAISE, "spawned in the background", () => {});
  assert.deepEqual(readKnown(m.dir).raised ?? {}, {});
  await later(m, [at("thr_done")]);
  assert.ok(!m.thread("thr_done").archivedAt);
  assert.deepEqual(kept(), ["unreleased thr_done opener"]);
});

test("the session's own thread and an id the command carries are no proof", async (t) => {
  const m = await machine(t, {
    threads: { thr_lead: { id: "thr_lead", status: "idle", archivedAt: iso(HOUR) } },
  });
  m.setThread(
    "thr_new",
    child("thr_new", {
      parentThreadId: "thr_lead",
      worktree: checkout(m.dir, "tree"),
      createdAt: Date.now() - HOUR,
    }),
  );
  await raise(
    m.dir,
    "bb thread fork thr_old --prompt x",
    "thr_lead forked thr_old as thr_new",
    () => m.setThread("thr_new", { createdAt: Date.now() }),
    "thr_lead",
  );
  assert.deepEqual(Object.keys(readKnown(m.dir).raised ?? {}), ["thr_new"]);
  await later(m, [at("thr_new")]);
  assert.ok(m.thread("thr_new").archivedAt);
});

test("an id the command printed is no proof of a thread made before the command started", async (t) => {
  const m = await gone(t, {}, {}, false, "thr_done");
  await raise(m.dir, RAISE, "✓ thr_done", () =>
    m.setThread("thr_done", { createdAt: Date.now() - 60_000 }),
  );
  await later(m, [at("thr_done")]);
  assert.ok(!m.thread("thr_done").archivedAt);
  assert.deepEqual(kept(), ["unreleased thr_done opener"]);
});

test("a proof of another parent is no proof", async (t) => {
  const m = await gone(t, {}, {}, false);
  const at = m.thread("done").createdAt;
  proved(m.dir, [], at);
  changeKnown(m.dir, (k) => {
    (k.raised ??= {}).done = { parent: "someone", from: at, to: at, at: Date.now() };
  });
  await step(m, runs(m), [HERE]);
  assert.ok(!m.thread("done").archivedAt);
  assert.equal(pulseOf({ thread: "lead" })[0]?.kept, "opener");
});

test("a proof and its lead go after a week, as the rest", async (t) => {
  const m = await gone(t);
  changeKnown(m.dir, () => {}, Date.now() + 8 * 24 * HOUR);
  assert.deepEqual(readKnown(m.dir).raised, {});
  assert.deepEqual(readKnown(m.dir).leads, {});
});

test("a proof noted while the tact reads is not written over", async (t) => {
  const m = await gone(t, {}, { "child-seat": { cases: 0, open_lines: [{}], asked_of: [] } });
  const tact = step(m, runs(m), [HERE]);
  const until = Date.now() + 10_000;
  while (!m.reads.some((u) => u.includes("child-seat")) && Date.now() < until)
    await new Promise((d) => setTimeout(d, 1));
  await raise(m.dir, RAISE, "✓ thr_late", () => {});
  await tact;
  assert.ok(readKnown(m.dir).raised?.thr_late, JSON.stringify(readKnown(m.dir)));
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
