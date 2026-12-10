// The confirmation set of a headless stop lives on the row across tacts (graph @nks/nks-dev,
// #7522, #12904, #12752): what escalation found — the survivor's descendants, as pairs — and what
// it killed is written even while the stop is not yet confirmed, an ended row's too; the next tact
// waits for the whole set, never only the set first captured.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { alive, birthOf, settle } from "./headless-proc-kit.mjs";

process.env.ISKRON_ORDER_FORCE_MS = "1";
const { observeExec } = await import("../bridge/exec-exit.ts");
const { readRuns, writeRuns } = await import("../bridge/orchestra-runs.ts");

/** A survivor ignoring SIGTERM with a child it started after the stop's capture. */
async function survivor(t) {
  const kid = `require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).pid`;
  const p = spawn(
    process.execPath,
    ["-e", `process.on('SIGTERM',()=>{});console.log(${kid});setInterval(()=>{},1000)`],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const child = await new Promise((done) =>
    p.stdout.once("data", (b) => done(Number(String(b).trim()))),
  );
  t.after(() => {
    for (const pid of [p.pid, child])
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* gone */
      }
  });
  return { pid: p.pid, born: await birthOf(p.pid), child, childBorn: await birthOf(child) };
}

test("persist: an ended row's escalation writes the pairs it found and killed, unconfirmed", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iskron-persist-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const s = await survivor(t);
  const at = "2026-12-01T10:00:00.000Z"; // the stop sent long past the grace
  writeRuns(dir, {
    k: {
      realm: "r5",
      room: "room",
      invite: 1,
      state: "failed",
      at: "start",
      harness: "codex",
      dsh: {
        pid: s.pid,
        born: s.born,
        events: join(dir, "events"),
        signalled: { why: "order", at, tree: [{ pid: s.pid, born: s.born }] },
      },
    },
  });
  await observeExec(dir, "", null);
  const d = readRuns(dir).k.dsh;
  assert.ok(
    d.signalled.tree.some((p) => p.pid === s.child && p.born === s.childBorn),
    `the descendant found joins the stored set: ${JSON.stringify(d)}`,
  );
  assert.ok(d.forced?.pids?.includes(s.child), "the kills are on the row");
  await settle();
  assert.equal(alive(s.child), false);
});
