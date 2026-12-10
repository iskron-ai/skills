// Whose headless process a run names and what its stop puts out (graph @nks/nks-dev, #12904,
// #12752, #12817): the harness leads no group of its own and its MCP server lives in another, so
// the stop walks the run's process tree — the harness and its descendants — proven ours by the
// launch's mark after --name in its argv. A process a person started is never signalled; a tree
// in which a bridge stands another live seat is spared.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { confirmStop, exits, observeDsh } from "../bridge/orchestra-dsh-proc.ts";
import { alive, harness, settle, stoppedRun } from "./headless-proc-kit.mjs";

const launched = (mark) => ["-p", "--session-id", randomUUID(), "--name", mark, "brief"];
const newMark = () => `orchestra-${randomUUID()}`;

test("headless proc: the stop puts out the run's whole tree — the MCP child in its own group too; a person's pi beside it lives", async (t) => {
  const mark = newMark();
  const ours = await harness(t, launched(mark));
  const person = await harness(t, launched(newMark()));
  exits.clear();
  const run = stoppedRun(ours.root, mark, "pi", ours.born);
  await observeDsh(run, () => [{ pid: process.pid, seats: ["other"], ids: ["seat-other"] }]);
  await settle();
  // The stop is done once the whole captured tree reads gone.
  await confirmStop(run);
  assert.equal(run.dsh.terminated, "stopped", JSON.stringify(run.dsh));
  assert.equal(alive(ours.root), false, "the harness is put out");
  assert.equal(alive(ours.child), false, "its MCP child in another group too");
  assert.equal(alive(person.root), true, "a person's session is never touched");
  assert.equal(alive(person.child), true);
});

test("headless proc: a row naming a person's process — another mark in its argv — sends no signal", async (t) => {
  const person = await harness(t, launched(newMark()));
  exits.clear();
  const run = stoppedRun(person.root, newMark(), "pi", person.born);
  await observeDsh(run, () => []);
  await settle();
  assert.equal(run.dsh.terminated, undefined);
  // Its pair lives without the run's mark: not provably ours — no exit claimed, no signal.
  assert.equal(run.dsh.exit, undefined);
  assert.equal(run.dsh.spared, "process_unknown ownership_unproven");
  assert.equal(alive(person.root), true);
  assert.equal(alive(person.child), true);
});

test("headless proc: a bridge in the run's tree standing another live seat spares the tree", async (t) => {
  const mark = newMark();
  const ours = await harness(t, launched(mark));
  exits.clear();
  const run = stoppedRun(ours.root, mark, "pi", ours.born);
  await observeDsh(run, () => [
    { pid: ours.child, born: ours.childBorn, seats: ["other"], ids: ["seat-other"] },
  ]);
  await settle();
  assert.equal(run.dsh.terminated, undefined);
  assert.match(run.dsh.spared ?? "", /^serves_other_session /);
  assert.equal(alive(ours.root), true);
  assert.equal(alive(ours.child), true);
});
