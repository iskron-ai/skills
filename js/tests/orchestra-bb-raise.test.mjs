// The bb adapter around the take (graph @nks/nks-dev, #13826): the checkout is found by this
// machine's own id in bb; a checkout bb has no project for is refused before the take, with the
// command that adds it; a launch that failed after the take is launched again by its own row,
// then refused in the case — never lost, never raised twice.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { invite, leadingDsh, MODEL, ROOM } from "./dsh-kit.mjs";
import { removeDir } from "./teardown-kit.mjs";

const NODE = process.env.ISKRON_NODE || process.execPath;
const FAKE_BB = join(dirname(fileURLToPath(import.meta.url)), "fake-bb.mjs");
const HERE = "host_here";
const CALL = { harness: "opencode", model: MODEL };

/** sources(checkout) — [hostId, path] of the one project of the probe repository. */
async function bb(t, { sources, limit, mapped = false, hostFile = true, machines, env = {} } = {}) {
  const box = mkdtempSync(join(tmpdir(), "iskron-bbr-"));
  t.after(() => removeDir(box));
  const [bin, state, log, control] = ["bb", "state", "log", "control"].map((n) => join(box, n));
  writeFileSync(bin, `#!/bin/sh\nexec "${NODE}" "${FAKE_BB}" "$@"\n`, { mode: 0o755 });
  const o = await leadingDsh(t, {
    adapter: "bb",
    orca: false,
    mapped,
    ...(limit ? { limit } : {}),
    harnesses: () => ({ opencode: { models: [MODEL], bin } }),
    env: { FAKE_BB_STATE: state, FAKE_BB_LOG: log, FAKE_BB_CONTROL: control, ...env },
    processes: () =>
      existsSync(state)
        ? Object.values(JSON.parse(readFileSync(state, "utf8")).threads).map((th) => ({
            pid: th.runtimePid,
          }))
        : [],
  });
  if (hostFile) {
    mkdirSync(join(o.dir, "bb-data"));
    writeFileSync(join(o.dir, "bb-data", "host-id"), `${HERE}\n`);
  }
  const said = {
    projects: (sources ?? ((c) => [[HERE, c]]))(o.checkout).map(([hostId, path], i) => ({
      id: `proj_${i}`,
      gitRemoteUrl: "https://github.com/probe/one.git",
      sources: [{ id: `src_${i}`, hostId, path, isDefault: true }],
    })),
    ...(machines ? { machines } : {}),
  };
  const set = (over) => writeFileSync(control, JSON.stringify(Object.assign(said, over)));
  set({});
  const calls = (cmd) =>
    (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [])
      .map(JSON.parse)
      .filter((c) => c.cmd === cmd);
  return {
    ...o,
    set,
    calls,
    spawns: () => calls("thread spawn"),
    reasons: () => o.fake.state.refuses.map((r) => r.body.reason),
  };
}

for (const hostFile of [true, false])
  test(`bb: the checkout is this machine's source by its id — ${hostFile ? "bb's own host-id" : "the only machine bb lists"}`, async (t) => {
    const o = await bb(t, {
      hostFile,
      machines: [{ id: HERE }],
      sources: (c) => [
        ["host_other", "/elsewhere/one"],
        [HERE, c],
      ],
    });
    await o.queue([invite(1, CALL)]);
    const r = await o.step();
    assert.match(r.out, /invite 1: launched/, r.out);
    assert.equal(o.spawns()[0].project, "proj_1");
    assert.ok(o.spawns()[0].environment.startsWith(o.checkout));
  });

test("bb: another machine's source never serves", async (t) => {
  const o = await bb(t, { sources: (c) => [["host_other", c]] });
  await o.queue([invite(1, CALL)]);
  assert.match((await o.step()).out, /invite 1: no_checkout/);
  assert.deepEqual([o.fake.state.takes, o.spawns()], [[], []]);
});

test("bb: this machine's id unknown — refused so, not as a missing project", async (t) => {
  const o = await bb(t, { hostFile: false, machines: [{ id: HERE }, { id: "host_other" }] });
  await o.queue([invite(1, CALL)]);
  const r = await o.step();
  assert.match(r.out, /invite 1: bb_host_unknown \(refused in the case\) — .*host-id/, r.out);
  assert.deepEqual(o.reasons(), ["bb_host_unknown"]);
  assert.deepEqual([o.fake.state.takes, o.spawns()], [[], []]);
});

test("bb: a checkout without a project is refused before the take, with the command that adds it", async (t) => {
  // The same repository known to bb on another machine alone is no project for this checkout.
  const o = await bb(t, { mapped: true, sources: () => [["host_other", "/elsewhere/one"]] });
  await o.queue([invite(1, CALL)]);
  const r = await o.step();
  const line = `bb project create --name checkout --root ${o.checkout}`;
  assert.match(r.out, /invite 1: bb_project_missing \(refused in the case\)/, r.out);
  assert.ok(r.out.includes(line), r.out);
  assert.deepEqual(o.reasons(), ["bb_project_missing"]);
  assert.deepEqual([o.fake.state.takes, o.spawns(), o.calls("project create")], [[], [], []]);
  assert.equal(o.run(1), undefined);
  // The person added it: the same call rises.
  o.set({ projects: [{ id: "proj_new", sources: [{ hostId: HERE, path: o.checkout }] }] });
  assert.match((await o.step()).out, /invite 1: launched/);
  assert.equal(o.spawns()[0].project, "proj_new");
});

test("bb: a failed spawn keeps the taken call's row, and the next tact launches it", async (t) => {
  const o = await bb(t, { mapped: true });
  o.set({ spawn: "refuse" });
  await o.queue([invite(1, CALL)]);
  assert.match((await o.step()).out, /invite 1: bb_spawn_failed_1, retry/);
  await o.queue([]); // a taken call is not handed out again
  const kept = o.run(1);
  assert.equal(kept?.state, "preparing", JSON.stringify(kept));
  assert.ok(existsSync(kept.worktree));
  o.set({ spawn: undefined });
  const again = await o.step();
  assert.match(again.out, /invite 1: launched/, again.out);
  assert.deepEqual(
    o.spawns().map((s) => s.environment),
    [kept.worktree, kept.worktree],
  );
  assert.equal(o.run(1).relaunch, undefined);
  assert.deepEqual(o.reasons(), []);
  await o.step();
  assert.equal(o.spawns().length, 2, "a launched row is not launched again");
});

test("bb: a spawn that keeps failing is refused in the case and frees its slot and tree", async (t) => {
  const o = await bb(t, { mapped: true, limit: 1 });
  o.set({ spawn: "refuse" });
  await o.queue([invite(1, CALL)]);
  await o.step();
  const tree = o.run(1)?.worktree;
  await o.queue([invite(2, CALL)]);
  assert.match((await o.step()).out, /invite 2: limit_reached/, "the waiting row holds its slot");
  await o.step();
  assert.equal(o.spawns().length, 3);
  assert.deepEqual(o.reasons(), []);
  o.set({ spawn: undefined });
  const last = await o.step();
  assert.match(last.out, /invite 1: bb_spawn_failed_1/, last.out);
  assert.match(last.out, /invite 2: launched/, last.out);
  assert.deepEqual(
    o.fake.state.refuses.map((r) => r.body),
    [{ room: ROOM, invite: 1, reason: "bb_spawn_failed_1" }],
  );
  assert.equal(o.run(1).state, "refused");
  assert.equal(o.run(1).tree.state, "removed");
  assert.equal(existsSync(tree), false);
  await o.step();
  assert.equal(o.reasons().length, 1, "told once");
});

test("bb: a spawn whose answer was lost is found in bb's list, never raised twice", async (t) => {
  const o = await bb(t, { mapped: true, env: { FAKE_BB_HOLD_MS: "20000" } });
  o.set({ spawn: "lost" });
  await o.queue([invite(1, CALL)]);
  await o.step();
  await o.queue([]);
  // The list does not read: nothing is known, nothing is launched.
  o.set({ spawn: undefined, list: "down" });
  assert.match((await o.step()).out, /invite 1: bb_threads_unreadable, retry/);
  assert.equal(o.spawns().length, 1);
  o.set({ list: undefined });
  const r = await o.step();
  assert.match(r.out, /invite 1: launched \(bb_thread_found\)/, r.out);
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).bb.thread, o.spawns()[0].id);
  assert.deepEqual(o.reasons(), []);
});

test("bb: an answer that does not parse stays unclear — neither repeated nor refused", async (t) => {
  const o = await bb(t, { mapped: true, env: { FAKE_BB_HOLD_MS: "20000" } });
  o.set({ spawn: "garbage" });
  await o.queue([invite(1, CALL)]);
  assert.match((await o.step()).out, /invite 1: bb_spawn_unparsed/);
  await o.queue([]);
  o.set({ spawn: undefined });
  await o.step();
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).state, "ambiguity");
  assert.deepEqual(o.reasons(), []);
});

test("bb: a call closed while its launch waited is not raised", async (t) => {
  const o = await bb(t, { mapped: true });
  o.set({ spawn: "refuse" });
  await o.queue([invite(1, CALL)]);
  await o.step();
  await o.queue([]);
  o.set({ spawn: undefined });
  o.fake.state.takeAnswer = { status: 409, body: { code: "call_not_open" } };
  assert.match((await o.step()).out, /invite 1: call_not_open/);
  assert.equal(o.spawns().length, 1);
  assert.equal(o.run(1).state, "refused");
  assert.deepEqual(o.reasons(), []);
});

test("bb: a tree that was not laid after the take is told in the case", async (t) => {
  const o = await bb(t, { mapped: true });
  writeFileSync(join(o.checkout, ".worktrees"), "a file where the trees' directory goes");
  await o.queue([invite(1, CALL)]);
  const r = await o.step();
  assert.match(r.out, /invite 1: tree_parent_unverified \(refused in the case\)/, r.out);
  assert.equal(o.fake.state.takes.length, 1);
  assert.deepEqual(o.reasons(), ["tree_parent_unverified"]);
});
