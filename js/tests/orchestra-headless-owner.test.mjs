// Whose headless process a row names (graph @nks/nks-dev, #12904, #12752; review of the headless
// batch, finding 1): after a restart the run's mark proves the pid ours only as a whole argv
// token after the marker flag — `--name <mark>` the launch gave it — never as a substring, and a
// person resuming the same session by hand (`--resume <id>`, `--session <id>`) is not ours. Each
// pid of the captured tree is checked again by its birth time right before its signal.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { dshExit, dshTerminate, exits, processState } from "../bridge/orchestra-dsh-proc.ts";
import * as tree from "../bridge/orchestra-proc-tree.ts";
import { alive, harness, settle } from "./headless-proc-kit.mjs";

const row = (harnessName, p, mark) => ({
  harness: harnessName,
  dsh: { pid: p.root, born: p.born, events: "/nonexistent", mark },
});

for (const [name, args] of [
  ["claude", (id) => ["-p", "--resume", id, "a word"]],
  ["pi", (id) => ["-p", "--mode", "json", "--session", id, "a word"]],
])
  test(`headless owner: a person resuming the same ${name} session by hand is not ours — no signal`, async (t) => {
    const id = randomUUID();
    const person = await harness(t, args(id));
    exits.clear();
    // A row as the first batch wrote it: the session id was the mark.
    const run = row(name, person, id);
    // Its pair lives, the run's mark is not in it: not provably ours — no exit claimed either.
    assert.equal(await dshExit(run), undefined);
    await dshTerminate(run, "no_seat");
    assert.equal(run.dsh.spared, "process_unknown ownership_unproven");
    await settle();
    assert.equal(run.dsh.terminated, undefined);
    assert.equal(run.dsh.signalled, undefined);
    assert.equal(alive(person.root), true);
    assert.equal(alive(person.child), true);
  });

test("headless owner: the mark inside a longer token is not the mark", async (t) => {
  const mark = `orchestra-${randomUUID()}`;
  const other = await harness(t, ["-p", "--name", `${mark}x`, "--session-id", randomUUID()]);
  exits.clear();
  const run = row("pi", other, mark);
  assert.equal(await dshExit(run), undefined, "not provably ours, not exited");
  assert.deepEqual(await processState(run), { unknown: "ownership_unproven" });
});

test("headless owner: our launch — the mark as the token after --name — is ours", async (t) => {
  const mark = `orchestra-${randomUUID()}`;
  const ours = await harness(t, ["-p", "--session-id", randomUUID(), "--name", mark, "brief"]);
  exits.clear();
  assert.equal(await dshExit(row("claude", ours, mark)), undefined);
});

test("headless owner: a captured pid born again at another time gets no signal; a signal's failure is named", async () => {
  assert.equal(typeof tree.signalTree, "function", "the verified signal of a captured tree");
  const sent = [];
  const kill = (pid) => {
    if (pid === 30) throw Object.assign(new Error("x"), { code: "EPERM" });
    sent.push(pid);
  };
  const captured = [
    { pid: 10, born: "A" },
    { pid: 20, born: "B" },
    { pid: 30, born: "C" },
  ];
  const now = { 10: "A", 20: "B-reused", 30: "C" };
  const got = await tree.signalTree(captured, "SIGTERM", {
    birth: async (pid) => now[pid] ?? null,
    kill,
  });
  assert.deepEqual(sent, [10], "only the pid still born as captured; the root last");
  assert.deepEqual(got.failed, ["30 EPERM"]);
  assert.deepEqual(got.skipped, [20]);
});
