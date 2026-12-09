// Whose headless process a run names and what its stop puts out (graph @nks/nks-dev, #12904,
// #12752, #12817): the harness leads no group of its own and its MCP server lives in another, so
// the stop walks the run's process tree — the harness and its descendants — proven ours by the
// session uuid in its argv. A process a person started is never signalled; a tree in which a
// bridge stands another live seat is spared.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { exits, observeDsh } from "../bridge/orchestra-dsh-proc.ts";

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const settle = () => new Promise((d) => setTimeout(d, 400));

/** A stand-in harness: its argv carries `--session-id <id>`, its one child (the MCP server
 * stand-in) leads a group of its own; the child's pid comes on stdout. */
async function harness(t, id) {
  const inner =
    "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'}).pid";
  const root = spawn(
    process.execPath,
    ["-e", `console.log(${inner}); setInterval(() => {}, 1000)`, "--", "--session-id", id],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const child = await new Promise((done) =>
    root.stdout.once("data", (b) => done(Number(String(b).trim()))),
  );
  t.after(() => {
    for (const pid of [root.pid, child])
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
  });
  return { root: root.pid, child };
}

const stoppedRun = (pid, mark) => ({
  harness: "pi",
  standing_id: "seat-run",
  stop_outcome: "stopped",
  dsh: { pid, events: "/nonexistent", mark },
});

test("headless proc: the stop puts out the run's whole tree — the MCP child in its own group too; a person's pi beside it lives", async (t) => {
  const id = randomUUID();
  const ours = await harness(t, id);
  const person = await harness(t, randomUUID());
  exits.clear();
  const run = stoppedRun(ours.root, id);
  await observeDsh(run, () => [{ pid: process.pid, seats: ["other"], ids: ["seat-other"] }]);
  await settle();
  assert.equal(run.dsh.terminated, "stopped", JSON.stringify(run.dsh));
  assert.equal(alive(ours.root), false, "the harness is put out");
  assert.equal(alive(ours.child), false, "its MCP child in another group too");
  assert.equal(alive(person.root), true, "a person's session is never touched");
  assert.equal(alive(person.child), true);
});

test("headless proc: a row naming a person's process — another session uuid in its argv — sends no signal", async (t) => {
  const person = await harness(t, randomUUID());
  exits.clear();
  const run = stoppedRun(person.root, randomUUID());
  await observeDsh(run, () => []);
  await settle();
  assert.equal(run.dsh.terminated, undefined);
  assert.equal(run.dsh.exit, "unknown", "not proven ours");
  assert.equal(alive(person.root), true);
  assert.equal(alive(person.child), true);
});

test("headless proc: a bridge in the run's tree standing another live seat spares the tree", async (t) => {
  const id = randomUUID();
  const ours = await harness(t, id);
  exits.clear();
  const run = stoppedRun(ours.root, id);
  await observeDsh(run, () => [{ pid: ours.child, seats: ["other"], ids: ["seat-other"] }]);
  await settle();
  assert.equal(run.dsh.terminated, undefined);
  assert.match(run.dsh.spared ?? "", /^serves_other_session /);
  assert.equal(alive(ours.root), true);
  assert.equal(alive(ours.child), true);
});
