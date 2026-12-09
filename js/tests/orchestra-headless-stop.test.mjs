// What the stop of a headless run may claim (graph @nks/nks-dev, #12904, #12906; review of the
// headless batch, finding 2): a tree not read is no tree to signal — nothing is signalled and the
// reason stands on the row; a signal sent is not a stop done — `terminated` only once every pid
// captured for the signal is gone, read again after it.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import * as proc from "../bridge/orchestra-dsh-proc.ts";
import { alive, harness, settle } from "./headless-proc-kit.mjs";

const { dshTerminate, exits } = proc;
const MARK = "orchestra-5b7c2a7e-0d1f-4e6a-9c3b-111111111111";
const row = (p) => ({
  harness: "pi",
  dsh: { pid: p.root, born: p.born, events: "/nonexistent", mark: MARK },
});

test("headless stop: the process tree not read — nothing is signalled, the reason stands", async (t) => {
  const ours = await harness(t, ["-p", "--name", MARK]);
  const bin = mkdtempSync(join(tmpdir(), "iskron-ps-"));
  // A ps that refuses the whole table and answers per pid.
  writeFileSync(
    join(bin, "ps"),
    '#!/bin/sh\ncase " $* " in *" -A "*) exit 1;; esac\nexec /bin/ps "$@"\n',
    {
      mode: 0o755,
    },
  );
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  });
  exits.clear();
  const run = row(ours);
  await dshTerminate(run, "no_seat");
  await settle();
  assert.equal(alive(ours.root), true, "no signal to the root alone");
  assert.equal(alive(ours.child), true);
  assert.equal(run.dsh.terminated, undefined);
  assert.equal(run.dsh.spared, "process_tree_unread");
});

test("headless stop: a child surviving SIGTERM keeps the stop unconfirmed until it is gone", async (t) => {
  const ours = await harness(t, ["-p", "--name", MARK], { stubborn: true });
  exits.clear();
  const run = row(ours);
  await dshTerminate(run, "no_seat");
  await settle();
  assert.equal(alive(ours.root), false, "the harness is put out");
  assert.equal(alive(ours.child), true, "the stand-in tool command ignores SIGTERM");
  assert.equal(run.dsh.terminated, undefined, "a signal sent is not a stop done");
  assert.deepEqual(
    run.dsh.signalled?.tree.map((p) => p.pid).sort(),
    [ours.root, ours.child].sort(),
    "the tree captured for the signal",
  );
  await proc.confirmStop(run);
  assert.equal(run.dsh.terminated, undefined, "still a live pid of the captured tree");
  process.kill(ours.child, "SIGKILL");
  await settle();
  await proc.confirmStop(run);
  assert.equal(run.dsh.terminated, "no_seat");
});
