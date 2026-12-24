// A lead's units that need its hand (graph @nks/nks-dev, #14774, #14775).
import assert from "node:assert/strict";
import { test } from "node:test";

import { pulseOf, stepChildren } from "../bridge/orchestra-children.ts";
import { child, HOUR, iso, line, machine, REALM, run } from "./children-kit.mjs";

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

test("a thread raised past a call is told when at rest and holding nothing", async (t) => {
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
});

const HERE = {
  pid: 2,
  seats: ["c"],
  ids: ["child-seat"],
  realms: [REALM],
  addresses: ["@a:c"],
  thread: "done",
};
const raised = (m) => ({ k: run(m.bin, { room: "none", state: "raised", bb_parent: "x" }) });

test("a thread whose seat holds something is not told, after its session is gone too", async (t) => {
  const m = await machine(t, {
    seats: { "child-seat": { holds: { cases: 0, open_lines: [{}], asked_of: [] } } },
    threads: { lead: { id: "lead", status: "active" }, done: child("done") },
  });
  await step(m, raised(m), [LEAD, HERE]);
  assert.deepEqual(kinds(), []);
  await step(m, raised(m));
  assert.deepEqual(kinds(), [], "its seat is remembered");
  m.seats["child-seat"].holds.open_lines = [];
  await step(m, raised(m));
  assert.deepEqual(kinds(), ["unreleased done"]);
});

// #14896: nothing proves who opened such a thread — the bridge never ends one.
for (const [what, lead, holders] of [
  ["alive", { status: "active" }, [LEAD, HERE]],
  ["gone", { status: "idle", archivedAt: iso(HOUR) }, [HERE]],
])
  test(`a clean thread raised past a call is never stopped or archived: its lead ${what}`, async (t) => {
    const m = await machine(t, {
      seats: { "child-seat": { holds: { cases: 0, open_lines: [], asked_of: [] } } },
      threads: { lead: { id: "lead", ...lead }, done: child("done") },
    });
    for (let n = 0; n < 2; n++) await step(m, raised(m), holders);
    assert.deepEqual([...m.calls("thread stop"), ...m.calls("thread archive")], []);
    assert.deepEqual(m.revoked, []);
  });
