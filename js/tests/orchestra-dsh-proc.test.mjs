// Whose dsh process a run names (graph @nks/nks-dev, #10777): after a restart the pid alone proves
// nothing — only the command line carrying this run's model overlay does. Another's process
// living on a reused pid gets no signal and is not taken for ours.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as proc from "../bridge/orchestra-dsh-proc.ts";
import { dshSleepable } from "../bridge/orchestra-sleepable.ts";

const { birthOf, dshExit, dshTerminate, exits, observeDsh } = proc;
const servesOther = (...a) => proc.servesOther(...a);

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function started(t, args) {
  const child = spawn(process.execPath, args, { detached: true, stdio: "ignore" });
  const exited = new Promise((done) => child.once("exit", (code, signal) => done(signal ?? code)));
  t.after(() => {
    if (alive(child.pid)) process.kill(child.pid, "SIGKILL");
  });
  return new Promise((done) => child.once("spawn", () => done({ pid: child.pid, exited })));
}

test("dsh proc: after a restart a live process on the run's pid with another command line is not ours — no signal", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const other = await started(t, ["-e", "setInterval(() => {}, 1000)"]);
  exits.clear(); // a restarted daemon: no child of its own
  const run = { dsh: { pid: other.pid, events: join(dir, "op.events.ndjson"), model } };
  await dshTerminate(run, "no_seat");
  await new Promise((d) => setTimeout(d, 300));
  assert.equal(alive(other.pid), true, "another's process gets no signal");
  assert.equal(run.dsh.terminated, undefined);
  assert.equal(await dshExit(run), "unknown", "an unproven process is not ours");
});

test("dsh proc: after a restart the process whose command line carries the run's model overlay is ours — it gets the signal", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const own = await started(t, ["-e", "setInterval(() => {}, 1000)", "--", "--patch", model]);
  exits.clear();
  const run = { dsh: { pid: own.pid, events: join(dir, "op.events.ndjson"), model } };
  assert.equal(await dshExit(run), undefined, "ours and alive");
  await dshTerminate(run, "no_seat");
  assert.equal(await own.exited, "SIGTERM");
  assert.equal(run.dsh.terminated, "no_seat");
});

test("dsh proc: a final written between the event read and the exit is not lost — the clean end stays sleepable", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const own = await started(t, ["-e", "setInterval(() => {}, 1000)"]);
  const events = join(dir, "op.events.ndjson");
  writeFileSync(events, JSON.stringify({ type: "session", sessionId: "s-1" }) + "\n");
  const run = { dsh: { pid: own.pid, born: "Mon Jan  1 00:00:00 2001", events } };
  // The events are read before the first await; the turn ends while the process is being asked.
  const seen = observeDsh(run);
  appendFileSync(events, JSON.stringify({ type: "final", reason: { kind: "completed" } }) + "\n");
  exits.set(`${run.dsh.pid} ${run.dsh.born}`, "0");
  assert.equal(await seen, true, "the exit is seen");
  assert.deepEqual([run.dsh.exit, run.dsh.session, run.dsh.final], ["0", "s-1", "completed"]);
  assert.equal(dshSleepable(run), true);
});

test("dsh proc: the run's pid born at another time is not ours — even with the model overlay in its command line (#12752)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const own = await started(t, ["-e", "setInterval(() => {}, 1000)", "--", "--patch", model]);
  exits.clear();
  const born = "Mon Jan  1 00:00:00 2001";
  const run = { dsh: { pid: own.pid, events: join(dir, "op.events.ndjson"), model, born } };
  assert.equal(await dshExit(run), "unknown", "a pid born at another time is another process");
  await dshTerminate(run, "no_seat");
  await new Promise((d) => setTimeout(d, 300));
  assert.equal(alive(own.pid), true, "no signal");
  assert.equal(run.dsh.terminated, undefined);
});

test("dsh proc: the birth time read at launch matches the live process — ours, it gets the signal (#12752)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const own = await started(t, ["-e", "setInterval(() => {}, 1000)", "--", "--patch", model]);
  exits.clear();
  const born = await birthOf(own.pid);
  assert.ok(born, "ps tells the birth time");
  const run = { dsh: { pid: own.pid, events: join(dir, "op.events.ndjson"), model, born } };
  assert.equal(await dshExit(run), undefined);
  await dshTerminate(run, "no_seat");
  assert.equal(await own.exited, "SIGTERM");
});

// A dsh group whose leader carries the run's model overlay and starts one more process of its
// group — the stand-in of a bridge serving a session there; its pid comes on stdout.
async function group(t, model) {
  const inner =
    "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).pid";
  const child = spawn(
    process.execPath,
    ["-e", `console.log(${inner}); setInterval(() => {}, 1000)`, "--", "--patch", model],
    { detached: true, stdio: ["ignore", "pipe", "ignore"] },
  );
  const exited = new Promise((done) => child.once("exit", (code, signal) => done(signal ?? code)));
  const inside = await new Promise((done) =>
    child.stdout.once("data", (b) => done(Number(String(b).trim()))),
  );
  t.after(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      /* gone */
    }
  });
  return { pid: child.pid, inside, exited };
}

const stoppedRun = (dir, pid, model) => ({
  standing_id: "seat-run",
  stop_outcome: "stopped",
  dsh: { pid, events: join(dir, "op.events.ndjson"), model },
});

test("dsh proc: the stop of the run's seat leaves the group alive while a bridge inside it stands another session's seat (#12817)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const g = await group(t, model);
  exits.clear();
  const run = stoppedRun(dir, g.pid, model);
  const holders = () => [{ pid: g.inside, seats: ["other"], ids: ["seat-other"] }];
  await observeDsh(run, holders);
  await new Promise((d) => setTimeout(d, 300));
  assert.equal(alive(g.pid), true, "the group serving another session is not put out");
  assert.equal(alive(g.inside), true);
  assert.equal(run.dsh.terminated, undefined);
  assert.match(run.dsh.spared, /^serves_other_session /);
});

test("dsh proc: alone in its group — only the run's own seat there, others outside — the stop puts the group out (#12817)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-dsh-proc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, "op.model.yml");
  const g = await group(t, model);
  exits.clear();
  const run = stoppedRun(dir, g.pid, model);
  const holders = () => [
    { pid: g.inside, seats: ["own"], ids: ["seat-run"] },
    { pid: process.pid, seats: ["other"], ids: ["seat-other"] },
  ];
  await observeDsh(run, holders);
  assert.equal(await g.exited, "SIGTERM");
  assert.equal(run.dsh.terminated, "stopped");
});

test("dsh proc: a holder's process group not read — the process is not put out (#12817)", async () => {
  const run = { standing_id: "seat-run", dsh: { pid: 4242, events: "x" } };
  const holders = () => [{ pid: 777, seats: ["other"], ids: ["seat-other"] }];
  assert.match(await servesOther(run, holders, async () => undefined), /^process_group_unread /);
  assert.equal(
    await servesOther(run, holders, async () => null),
    null,
    "a holder gone is no holder",
  );
  assert.equal(
    await servesOther(run, () => {
      throw new Error("x");
    }),
    "seat_holders_unread",
  );
  const unknownId = () => [{ pid: 777, seats: ["own"], ids: [null] }];
  assert.match(await servesOther(run, unknownId, async () => 4242), /^serves_other_session /);
});
